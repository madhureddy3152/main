import unittest
from datetime import datetime, timedelta
import uuid
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from fastapi import HTTPException

from app.db.base import Base
from app.models.user import User
from app.models.msp import MSP
from app.models.customer import Customer
from app.models.ticket import Ticket
from app.models.assignment_group import AssignmentGroup
from app.models.problem import (
    Problem, ProblemInvestigationRequest, ProblemIncident, ProblemTimeline, ProblemRelationship
)
from app.modules.problem.service import ProblemService
from app.modules.problem.schemas import (
    ProblemInvestigationRequestCreate, ProblemInvestigationRequestReview,
    ProblemInvestigationRequestTransfer, ProblemInvestigationRequestProvideInfo,
    ProblemOwnershipTransferRequest, ProblemRelationshipCreate,
    BulkCreateProblemFromPIRsRequest, BulkLinkPIRsToProblemRequest
)


class TestPIRGovernanceAndTransfers(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.engine = create_engine("sqlite:///:memory:")
        Base.metadata.create_all(bind=cls.engine)
        cls.SessionLocal = sessionmaker(bind=cls.engine)

    def setUp(self):
        self.db = self.SessionLocal()
        uid = uuid.uuid4().hex[:6]
        self.msp_id = uuid.uuid4()
        self.msp = MSP(id=self.msp_id, name=f"Test MSP {uid}", code=f"M_{uid}", slug=f"msp-{uid}", domain=f"{uid}.com", status="active")
        self.db.add(self.msp)

        self.customer1_id = uuid.uuid4()
        self.customer1 = Customer(id=self.customer1_id, msp_id=self.msp_id, name="Client A", code=f"A_{uid}", slug=f"client-a-{uid}")
        self.db.add(self.customer1)

        self.customer2_id = uuid.uuid4()
        self.customer2 = Customer(id=self.customer2_id, msp_id=self.msp_id, name="Client B", code=f"B_{uid}", slug=f"client-b-{uid}")
        self.db.add(self.customer2)

        # Users
        self.pm1 = User(
            id=uuid.uuid4(),
            email=f"pm1_{uid}@msp.com",
            full_name="Problem Manager 1",
            role="problem_manager",
            msp_id=self.msp_id,
            customer_id=self.customer1_id,
            is_active=True,
            is_deleted=False
        )
        self.pm2 = User(
            id=uuid.uuid4(),
            email=f"pm2_{uid}@msp.com",
            full_name="Problem Manager 2",
            role="problem_manager",
            msp_id=self.msp_id,
            customer_id=self.customer1_id,
            is_active=True,
            is_deleted=False
        )
        self.pm_other_tenant = User(
            id=uuid.uuid4(),
            email=f"pm_clientb_{uid}@msp.com",
            full_name="PM Client B",
            role="problem_manager",
            msp_id=self.msp_id,
            customer_id=self.customer2_id,
            is_active=True,
            is_deleted=False
        )
        self.agent1 = User(
            id=uuid.uuid4(),
            email=f"agent1_{uid}@msp.com",
            full_name="Incident Agent 1",
            role="agent",
            msp_id=self.msp_id,
            customer_id=self.customer1_id,
            is_active=True,
            is_deleted=False
        )
        self.db.add_all([self.pm1, self.pm2, self.pm_other_tenant, self.agent1])

        # Problem Assignment Group
        self.prob_group = AssignmentGroup(
            id=uuid.uuid4(),
            name=f"Network Problem Team {uid}",
            module_type="problem",
            msp_id=self.msp_id,
            customer_id=self.customer1_id,
            is_deleted=False
        )
        self.db.add(self.prob_group)

        # Incident Ticket
        self.ticket1 = Ticket(
            id=uuid.uuid4(),
            ticket_number=f"INC-{uid.upper()}",
            title="Database Latency Spikes",
            description="Database connection latency spikes across multiple client services",
            status="In Progress",
            msp_id=self.msp_id,
            customer_id=self.customer1_id,
            is_deleted=False
        )
        self.db.add(self.ticket1)
        self.db.commit()

    def tearDown(self):
        self.db.rollback()
        self.db.close()

    def test_01_create_pir_auto_routing_and_sla(self):
        """Scenario: PIR creation routes to customer PM and initializes SLA."""
        req_in = ProblemInvestigationRequestCreate(
            title="Database Connection Pool Exhaustion",
            description="Recurring connection pool spikes causing 500 errors",
            category="Database",
            priority="P2 - High",
            customer_id=self.customer1_id,
            source_incident_id=self.ticket1.id
        )
        resp = ProblemService.create_investigation_request(self.db, req_in, self.agent1)
        self.assertIsNotNone(resp.id)
        self.assertIn(resp.status, ["Pending Review", "Under Review"])
        self.assertEqual(resp.assigned_reviewer_id, self.pm1.id)
        self.assertIsNotNone(resp.sla_start_date)
        self.assertIsNotNone(resp.sla_due_date)
        self.assertFalse(resp.sla_paused)
        self.assertGreaterEqual(len(resp.review_history), 2)

    def test_02_pir_transfer_between_problem_managers(self):
        """Scenario: Transfer PIR review to another PM in same tenant, preserving SLA."""
        req_in = ProblemInvestigationRequestCreate(
            title="Intermittent Network Dropouts",
            description="Packet loss on gateway",
            category="Network",
            customer_id=self.customer1_id
        )
        pir = ProblemService.create_investigation_request(self.db, req_in, self.agent1)
        initial_sla_start = pir.sla_start_date
        initial_sla_due = pir.sla_due_date

        transfer_data = ProblemInvestigationRequestTransfer(
            new_reviewer_id=self.pm2.id,
            transfer_reason="Routing to Network Specialist Problem Manager",
            additional_comments="Please check gateway logs"
        )
        transferred = ProblemService.transfer_investigation_request(self.db, pir.id, transfer_data, self.pm1)
        self.assertEqual(transferred.assigned_reviewer_id, self.pm2.id)
        self.assertEqual(transferred.status, "Under Review")
        self.assertEqual(transferred.sla_start_date, initial_sla_start)
        self.assertEqual(transferred.sla_due_date, initial_sla_due)
        self.assertEqual(len(transferred.transfer_history), 1)
        self.assertEqual(transferred.transfer_history[0]["reason"], "Routing to Network Specialist Problem Manager")

    def test_03_pir_transfer_cross_tenant_rejected(self):
        """Scenario: Cross-tenant PIR transfer is rejected with HTTP 400."""
        req_in = ProblemInvestigationRequestCreate(
            title="Isolated Client Issue",
            description="Customer specific issue",
            customer_id=self.customer1_id
        )
        pir = ProblemService.create_investigation_request(self.db, req_in, self.agent1)
        transfer_data = ProblemInvestigationRequestTransfer(
            new_reviewer_id=self.pm_other_tenant.id,
            transfer_reason="Invalid transfer to different customer"
        )
        with self.assertRaises(HTTPException) as ctx:
            ProblemService.transfer_investigation_request(self.db, pir.id, transfer_data, self.pm1)
        self.assertEqual(ctx.exception.status_code, 400)
        self.assertIn("Cross-tenant", ctx.exception.detail)

    def test_04_pir_review_request_info_and_resume(self):
        """Scenario: Problem Manager requests info (pauses SLA), submitter provides info (unpauses SLA)."""
        req_in = ProblemInvestigationRequestCreate(
            title="Storage I/O Degradation",
            description="Disks reporting high wait times",
            customer_id=self.customer1_id
        )
        pir = ProblemService.create_investigation_request(self.db, req_in, self.agent1)

        # Request Info
        review_data = ProblemInvestigationRequestReview(
            action="request_info",
            more_info_notes="Please provide disk queue length and iostat logs."
        )
        paused = ProblemService.review_investigation_request(self.db, pir.id, review_data, self.pm1)
        self.assertEqual(paused.status, "More Information Required")
        self.assertTrue(paused.sla_paused)

        # Provide Info
        info_data = ProblemInvestigationRequestProvideInfo(
            additional_info="Attached iostat logs showing 95% utilization on volume /dev/sdb",
            supporting_evidence="iostat -x 1 60 logs"
        )
        resumed = ProblemService.provide_investigation_request_info(self.db, pir.id, info_data, self.agent1)
        self.assertIn(resumed.status, ["Resubmitted", "Under Review"])
        self.assertFalse(resumed.sla_paused)
        self.assertIn("utilization on volume", resumed.investigation_notes)

    def test_05_pir_link_to_existing_problem_preserves_ownership(self):
        """Scenario: Linking PIR to existing Problem preserves target ownership and records timeline."""
        # Create existing Problem owned by PM2
        existing_problem = Problem(
            msp_id=self.msp_id,
            customer_id=self.customer1_id,
            problem_number="PRB1001",
            title="Database Connection Pool Failure",
            description="Exhaustion of database connections under high load",
            status="Under Investigation",
            category="Database",
            problem_manager_id=self.pm2.id,
            assignment_group_id=self.prob_group.id,
            is_deleted=False
        )
        self.db.add(existing_problem)
        self.db.commit()

        # New PIR reviewed by PM1
        req_in = ProblemInvestigationRequestCreate(
            title="Network Connection Timeout to DB",
            description="Recurring timeout connecting to database pool",
            category="Network",
            customer_id=self.customer1_id,
            source_incident_id=self.ticket1.id
        )
        pir = ProblemService.create_investigation_request(self.db, req_in, self.agent1)

        # PM1 links PIR to PRB1001 owned by PM2
        review_data = ProblemInvestigationRequestReview(
            action="link_existing",
            linked_problem_id=existing_problem.id,
            relationship_type="Duplicate / Same Underlying Issue",
            linking_justification="Timeouts correspond directly to the database connection pool exhaustion incident."
        )
        linked = ProblemService.review_investigation_request(self.db, pir.id, review_data, self.pm1)
        self.assertEqual(linked.status, "Linked to Existing Problem")
        self.assertEqual(linked.linked_problem_id, existing_problem.id)
        self.assertEqual(linked.relationship_type, "Duplicate / Same Underlying Issue")

        # Verify target Problem was NOT seized by PM1
        target = self.db.query(Problem).filter(Problem.id == existing_problem.id).first()
        self.assertEqual(target.problem_manager_id, self.pm2.id)
        self.assertEqual(target.status, "Under Investigation")

        # Verify incident is linked to existing problem
        link_entry = self.db.query(ProblemIncident).filter(
            ProblemIncident.problem_id == existing_problem.id,
            ProblemIncident.incident_id == self.ticket1.id
        ).first()
        self.assertIsNotNone(link_entry)

        # Verify timeline recorded on target problem
        timeline = self.db.query(ProblemTimeline).filter(
            ProblemTimeline.problem_id == existing_problem.id,
            ProblemTimeline.action_type == "pir_linked"
        ).first()
        self.assertIsNotNone(timeline)
        self.assertIn("linked as 'Duplicate / Same Underlying Issue'", timeline.description)

    def test_06_pir_link_cross_tenant_rejected(self):
        """Scenario: Linking PIR to a Problem in another tenant is rejected."""
        foreign_problem = Problem(
            msp_id=self.msp_id,
            customer_id=self.customer2_id,
            problem_number="PRB2001",
            title="Client B Problem",
            description="Client B specific issue",
            status="Under Investigation",
            problem_manager_id=self.pm_other_tenant.id,
            is_deleted=False
        )
        self.db.add(foreign_problem)
        self.db.commit()

        req_in = ProblemInvestigationRequestCreate(
            title="Client A PIR",
            description="Client A incident",
            customer_id=self.customer1_id
        )
        pir = ProblemService.create_investigation_request(self.db, req_in, self.agent1)

        review_data = ProblemInvestigationRequestReview(
            action="link_existing",
            linked_problem_id=foreign_problem.id,
            relationship_type="Related Problem",
            linking_justification="Invalid cross-tenant link attempt"
        )
        with self.assertRaises(HTTPException) as ctx:
            ProblemService.review_investigation_request(self.db, pir.id, review_data, self.pm1)
        self.assertEqual(ctx.exception.status_code, 400)
        self.assertIn("Cross-tenant", ctx.exception.detail)

    def test_07_pir_review_approve_with_assessment(self):
        """Scenario: PIR Approval saves structured assessment and initializes ownership history."""
        req_in = ProblemInvestigationRequestCreate(
            title="Core Switch Failover Glitch",
            description="Switch 2 took 45s to elect primary",
            category="Network",
            customer_id=self.customer1_id
        )
        pir = ProblemService.create_investigation_request(self.db, req_in, self.agent1)

        checklist = {
            "recurrence": {"status": "Yes", "notes": "3rd failover glitch this month"},
            "business_impact": {"status": "Yes", "notes": "High financial impact during market hours"},
            "incident_evidence": {"status": "Yes", "notes": "Syslogs collected"},
            "technical_symptoms": {"status": "Yes", "notes": "Spanning tree reconvergence delay"},
            "common_service_ci": {"status": "Yes", "notes": "SW-CORE-01/02"},
            "root_cause_uncertainty": {"status": "Yes", "notes": "Firmware or timer mismatch"},
            "existing_problem_check": {"status": "No", "notes": "No matching active problem found"},
            "investigation_value": {"status": "Yes", "notes": "High priority investigation"}
        }

        review_data = ProblemInvestigationRequestReview(
            action="approve",
            assignment_group_id=self.prob_group.id,
            assessment=checklist
        )
        approved = ProblemService.review_investigation_request(self.db, pir.id, review_data, self.pm1)
        self.assertEqual(approved.status, "Approved")
        self.assertIsNotNone(approved.linked_problem_id)
        self.assertEqual(approved.assessment["recurrence"]["status"], "Yes")

        created_prob = self.db.query(Problem).filter(Problem.id == approved.linked_problem_id).first()
        self.assertIsNotNone(created_prob)
        self.assertEqual(created_prob.problem_manager_id, self.pm1.id)
        self.assertEqual(len(created_prob.problem_manager_ownership_history), 1)

    def test_08_problem_ownership_transfer(self):
        """Scenario: Controlled Problem Ownership Transfer updates manager and audit history."""
        prob = Problem(
            msp_id=self.msp_id,
            customer_id=self.customer1_id,
            problem_number="PRB3001",
            title="Payment Gateway Timeout",
            description="Recurring timeout contacting upstream payment gateway",
            status="Under Investigation",
            problem_manager_id=self.pm1.id,
            is_deleted=False
        )
        self.db.add(prob)
        self.db.commit()

        transfer_in = ProblemOwnershipTransferRequest(
            new_problem_manager_id=self.pm2.id,
            transfer_reason="Ownership realignment to Payments Problem Manager",
            comments="Transferred after initial triage"
        )
        updated = ProblemService.transfer_problem_ownership(self.db, prob.id, transfer_in, self.pm1)
        self.assertEqual(updated.problem_manager_id, self.pm2.id)
        self.assertEqual(len(updated.problem_manager_ownership_history), 1)
        self.assertEqual(updated.problem_manager_ownership_history[0]["reason"], "Ownership realignment to Payments Problem Manager")

    def test_09_problem_relationships_crud(self):
        """Scenario: Controlled Problem Relationships create, list, and delete without merging."""
        p1 = Problem(
            msp_id=self.msp_id,
            customer_id=self.customer1_id,
            problem_number="PRB4001",
            title="Primary API Gateway Latency",
            description="High latency on API gateway",
            status="Under Investigation",
            problem_manager_id=self.pm1.id,
            is_deleted=False
        )
        p2 = Problem(
            msp_id=self.msp_id,
            customer_id=self.customer1_id,
            problem_number="PRB4002",
            title="Secondary API Rate Limit Truncation",
            description="Truncation due to rate limit bugs",
            status="Under Investigation",
            problem_manager_id=self.pm2.id,
            is_deleted=False
        )
        self.db.add_all([p1, p2])
        self.db.commit()

        rel_in = ProblemRelationshipCreate(
            target_problem_id=p2.id,
            relationship_type="Related Problem",
            reason="Shared backend microservice dependencies"
        )
        rel_resp = ProblemService.create_problem_relationship(self.db, p1.id, rel_in, self.pm1)
        self.assertIsNotNone(rel_resp.id)
        self.assertEqual(rel_resp.relationship_type, "Related Problem")

        # List
        rels = ProblemService.list_problem_relationships(self.db, p1.id, self.msp_id)
        self.assertEqual(len(rels), 1)

        # Delete
        ProblemService.delete_problem_relationship(self.db, p1.id, rel_resp.id, self.pm1)
        rels_after = ProblemService.list_problem_relationships(self.db, p1.id, self.msp_id)
        self.assertEqual(len(rels_after), 0)

    def test_10_eligible_reviewers_listing(self):
        """Scenario: Eligible reviewers returns active Problem Managers in the organization."""
        reviewers = ProblemService.get_eligible_reviewers(self.db, self.msp_id, self.customer1_id)
        reviewer_ids = [r.id for r in reviewers]
        self.assertIn(self.pm1.id, reviewer_ids)
        self.assertIn(self.pm2.id, reviewer_ids)
        # Agent1 should NOT be in eligible reviewers list
        self.assertNotIn(self.agent1.id, reviewer_ids)

    def test_11_bulk_create_problem_from_pirs(self):
        """Scenario: Problem Manager selects multiple PIRs and creates a consolidated Problem linking all source incidents."""
        # Create two incidents and PIRs
        inc1 = Ticket(
            id=uuid.uuid4(),
            msp_id=self.msp_id,
            customer_id=self.customer1_id,
            ticket_number="INC-B1",
            title="Database Connection Pool Exhaustion",
            description="Exhausted connection pool under peak traffic",
            status="Resolved",
            priority="P1 - Critical",
            is_deleted=False
        )
        inc2 = Ticket(
            id=uuid.uuid4(),
            msp_id=self.msp_id,
            customer_id=self.customer1_id,
            ticket_number="INC-B2",
            title="Database Read Replica Desync",
            description="Replica desync under high replication lag",
            status="Resolved",
            priority="P2 - High",
            is_deleted=False
        )
        self.db.add_all([inc1, inc2])
        self.db.commit()

        pir1 = ProblemInvestigationRequest(
            msp_id=self.msp_id,
            customer_id=self.customer1_id,
            request_number="PIR-B1",
            source_incident_id=inc1.id,
            requested_by_id=self.agent1.id,
            assigned_reviewer_id=self.pm1.id,
            title="PIR Database Exhaustion",
            description="Pool exhausted under peak load",
            status="Submitted",
            priority="P1 - Critical",
            is_deleted=False
        )
        pir2 = ProblemInvestigationRequest(
            msp_id=self.msp_id,
            customer_id=self.customer1_id,
            request_number="PIR-B2",
            source_incident_id=inc2.id,
            requested_by_id=self.agent1.id,
            assigned_reviewer_id=self.pm1.id,
            title="PIR Replica Desync",
            description="Replica fell 15 mins behind",
            status="Submitted",
            priority="P2 - High",
            is_deleted=False
        )
        self.db.add_all([pir1, pir2])
        self.db.commit()

        # Problem Manager performs bulk create
        bulk_req = BulkCreateProblemFromPIRsRequest(
            pir_ids=[pir1.id, pir2.id],
            title="Consolidated Database Reliability Investigation",
            description="Multiple incidents reported database pool exhaustion and replication desync.",
            priority="P1 - Critical",
            impact="High",
            urgency="Critical",
            affected_service="PostgreSQL Core Cluster"
        )
        res = ProblemService.bulk_create_problem_from_pirs(self.db, bulk_req, self.pm1)

        self.assertTrue(res.success)
        self.assertEqual(res.processed_count, 2)
        self.assertIsNotNone(res.problem_id)
        self.assertIsNotNone(res.problem_number)

        # Verify created problem
        problem = self.db.query(Problem).filter(Problem.id == res.problem_id).first()
        self.assertIsNotNone(problem)
        self.assertEqual(problem.title, "Consolidated Database Reliability Investigation")
        self.assertEqual(problem.status, "New")

        # Verify both incidents are linked to the problem
        links = self.db.query(ProblemIncident).filter(ProblemIncident.problem_id == problem.id).all()
        linked_inc_ids = {l.incident_id for l in links}
        self.assertIn(inc1.id, linked_inc_ids)
        self.assertIn(inc2.id, linked_inc_ids)

        # Verify both PIRs are marked Approved
        self.db.refresh(pir1)
        self.db.refresh(pir2)
        self.assertEqual(pir1.status, "Approved")
        self.assertEqual(pir2.status, "Approved")
        self.assertEqual(pir1.linked_problem_id, problem.id)
        self.assertEqual(pir2.linked_problem_id, problem.id)

    def test_12_bulk_link_pirs_to_existing_problem(self):
        """Scenario: Problem Manager links multiple PIRs and their source incidents to an existing active Problem."""
        target_problem = Problem(
            msp_id=self.msp_id,
            customer_id=self.customer1_id,
            problem_number="PRB-EXIST-99",
            title="Known Redis Cache Eviction Bug",
            description="Redis evicts keys prematurely under memory spike",
            status="Under Investigation",
            problem_manager_id=self.pm1.id,
            is_deleted=False
        )
        self.db.add(target_problem)
        self.db.commit()

        inc3 = Ticket(
            id=uuid.uuid4(),
            msp_id=self.msp_id,
            customer_id=self.customer1_id,
            ticket_number="INC-B3",
            title="Redis OOM error in auth service",
            description="Redis OOM error in session cache",
            status="Resolved",
            priority="P2 - High",
            is_deleted=False
        )
        self.db.add(inc3)
        self.db.commit()

        pir3 = ProblemInvestigationRequest(
            msp_id=self.msp_id,
            customer_id=self.customer1_id,
            request_number="PIR-B3",
            source_incident_id=inc3.id,
            requested_by_id=self.agent1.id,
            assigned_reviewer_id=self.pm1.id,
            title="PIR Redis OOM",
            description="Auth service failed due to Redis OOM",
            status="Submitted",
            priority="P2 - High",
            is_deleted=False
        )
        self.db.add(pir3)
        self.db.commit()

        bulk_link_req = BulkLinkPIRsToProblemRequest(
            pir_ids=[pir3.id],
            target_problem_id=target_problem.id,
            relationship_type="Duplicate / Same Underlying Issue",
            linking_justification="Identical stack trace for Redis OOM bug in production"
        )
        res = ProblemService.bulk_link_pirs_to_problem(self.db, bulk_link_req, self.pm1)

        self.assertTrue(res.success)
        self.assertEqual(res.processed_count, 1)

        # Verify PIR status
        self.db.refresh(pir3)
        self.assertEqual(pir3.status, "Linked to Existing Problem")
        self.assertEqual(pir3.linked_problem_id, target_problem.id)

        # Verify incident is linked to target problem
        link = self.db.query(ProblemIncident).filter(
            ProblemIncident.problem_id == target_problem.id,
            ProblemIncident.incident_id == inc3.id
        ).first()
        self.assertIsNotNone(link)


if __name__ == "__main__":
    unittest.main()
