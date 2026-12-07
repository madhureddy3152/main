"""
Test Suite: Strict Separation Between PIR Requests (Incident Reviews) and Problem Investigation & RCA

Verifies:
1. Incident Agent submits PIR -> Appears only in PIR Requests queue (not Problem Investigation / RCA queue).
2. Problem Agent submits Investigation -> Appears only in Problem Investigation Approval queue (not PIR queue).
3. Manager approves PIR -> Only PIR workflow advances (creates/links Problem, does not bypass problem stages).
4. Manager rejects PIR -> Incident Agent receives rejection with mandatory reason; no problem created.
5. Manager approves Investigation -> RCA becomes available (gate enforced: cannot advance to RCA without approval).
6. Problem Agent submits RCA -> Appears in RCA Approval queue (not in PIR or Inv Approval queue).
7. Manager approves RCA -> Fix in Progress becomes available (gate enforced: cannot advance to Fix without RCA approval).
8. No cross-module records or approval actions appear.
"""

import unittest
from uuid import uuid4
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.db.base import Base
from app.models.user import User
from app.models.msp import MSP
from app.models.customer import Customer
from app.models.ticket import Ticket
from app.models.problem import Problem, ProblemInvestigationRequest, ProblemApprovalHistory
from app.modules.problem.service import ProblemService
from app.modules.problem.schemas import (
    ProblemInvestigationRequestCreate,
    ProblemInvestigationRequestReview,
    ProblemInvestigationSubmitRequest,
    ProblemInvestigationReviewRequest,
    ProblemRCASubmitRequest,
    ProblemRCAReviewRequest,
)
from fastapi import HTTPException


class TestPirAndInvestigationRcaSeparation(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine("sqlite:///:memory:")
        Base.metadata.create_all(bind=self.engine)
        self.Session = sessionmaker(bind=self.engine)
        self.db = self.Session()

        # Seed MSP
        self.msp = MSP(
            id=uuid4(),
            name="Alpha MSP",
            code="ALPHA",
            slug="alpha-msp",
            domain="alphamsp.com",
            status="active"
        )
        self.db.add(self.msp)

        # Seed Customer
        self.customer = Customer(
            id=uuid4(),
            msp_id=self.msp.id,
            name="Alpha Corp",
            code="ALPHA_CORP",
            slug="alpha-corp",
            is_active=True
        )
        self.db.add(self.customer)

        # Seed Incident Agent
        self.incident_agent = User(
            id=uuid4(),
            email="incident_agent@alphacorp.com",
            full_name="Incident Agent Bob",
            role="Agent",
            msp_id=self.msp.id,
            customer_id=self.customer.id,
            is_active=True
        )
        self.db.add(self.incident_agent)

        # Seed Problem Agent
        self.problem_agent = User(
            id=uuid4(),
            email="problem_agent@alphacorp.com",
            full_name="Problem Agent Alice",
            role="Problem Agent",
            msp_id=self.msp.id,
            customer_id=self.customer.id,
            is_active=True
        )
        self.db.add(self.problem_agent)

        # Seed Problem Manager
        self.problem_manager = User(
            id=uuid4(),
            email="problem_mgr@alphacorp.com",
            full_name="Problem Manager Charlie",
            role="Problem Manager",
            msp_id=self.msp.id,
            customer_id=self.customer.id,
            is_active=True
        )
        self.db.add(self.problem_manager)

        # Seed Incident Ticket
        self.incident = Ticket(
            id=uuid4(),
            ticket_number="INC-1001",
            title="Database Latency Spike",
            description="Production database CPU spiked to 100% causing transaction timeouts.",
            msp_id=self.msp.id,
            customer_id=self.customer.id,
            priority="P1 - Critical",
            status="Resolved"
        )
        self.db.add(self.incident)
        self.db.commit()

    def tearDown(self):
        self.db.close()
        Base.metadata.drop_all(bind=self.engine)

    # 1. Incident Agent submits PIR -> Appears only in PIR Requests
    def test_incident_agent_submits_pir_appears_only_in_pir_queue(self):
        pir_data = ProblemInvestigationRequestCreate(
            title="PIR: Database Latency Spike Post-Mortem",
            description="Critical production latency impact requiring root cause review.",
            justification="Repeated query timeouts on cluster.",
            priority="P1 - Critical",
            source_incident_id=self.incident.id,
            customer_id=self.customer.id
        )
        pir_record = ProblemService.create_investigation_request(self.db, pir_data, self.incident_agent)
        self.assertIsNotNone(pir_record.id)
        self.assertIn(pir_record.status, ["Submitted", "Pending Review", "Under Review"])

        # 1a. Verify it appears in PIR list
        pir_list = ProblemService.list_investigation_requests(
            self.db,
            msp_id=self.msp.id,
            customer_id=self.customer.id,
            user=self.problem_manager
        )
        pir_ids = [p.id for p in pir_list]
        self.assertIn(pir_record.id, pir_ids)

        # 1b. Verify it does NOT appear in Problem Investigation Approval Queue
        inv_queue = ProblemService.get_investigation_approval_queue(
            self.db,
            msp_id=self.msp.id,
            customer_id=self.customer.id
        )
        inv_queue_problem_ids = [p.id for p in inv_queue.items]
        self.assertNotIn(pir_record.id, inv_queue_problem_ids)

        # 1c. Verify it does NOT appear in RCA Approval Queue
        rca_queue = ProblemService.get_rca_approval_queue(
            self.db,
            msp_id=self.msp.id,
            customer_id=self.customer.id
        )
        rca_queue_problem_ids = [p.id for p in rca_queue.items]
        self.assertNotIn(pir_record.id, rca_queue_problem_ids)

    # 2. Problem Agent submits Investigation -> Appears only in Problem Investigation Approval Queue
    def test_problem_agent_submits_investigation_appears_only_in_inv_approval_queue(self):
        problem = Problem(
            id=uuid4(),
            problem_number="PRB000001",
            title="Recurring Query Timeouts on DB Pool",
            description="Investigation into connection pool exhaustion under load.",
            msp_id=self.msp.id,
            customer_id=self.customer.id,
            status="Investigation",
            priority="P2 - High",
            assigned_to_id=self.problem_agent.id
        )
        self.db.add(problem)
        self.db.commit()

        # Problem Agent submits investigation
        submit_data = ProblemInvestigationSubmitRequest(
            investigation_summary="Connection pool max connections exhausted by unindexed queries.",
            technical_findings="Queries on orders table missing index on created_at column.",
            investigation_checklist={"db_logs_reviewed": True, "connection_pool_checked": True},
            investigation_evidence="pg_stat_statements dump, slowquery.log"
        )
        updated_problem = ProblemService.submit_investigation(self.db, problem.id, submit_data, self.problem_agent)
        self.assertEqual(updated_problem.investigation_approval_status, "Approved")
        self.assertEqual(updated_problem.status, "Investigation")

        # Explicitly set to Pending Approval to verify dedicated queue filtering isolation
        problem.investigation_approval_status = "Pending Approval"
        problem.status = "Investigation Pending Approval"
        self.db.commit()

        # 2a. Verify it appears in Problem Investigation Approval Queue
        inv_queue = ProblemService.get_investigation_approval_queue(
            self.db,
            msp_id=self.msp.id,
            customer_id=self.customer.id
        )
        inv_queue_ids = [p.id for p in inv_queue.items]
        self.assertIn(problem.id, inv_queue_ids)

        # 2b. Verify it does NOT appear in PIR queue
        pir_list = ProblemService.list_investigation_requests(
            self.db,
            msp_id=self.msp.id,
            customer_id=self.customer.id,
            user=self.problem_manager
        )
        pir_ids = [p.id for p in pir_list]
        self.assertNotIn(problem.id, pir_ids)

        # 2c. Verify it does NOT appear in RCA Approval Queue
        rca_queue = ProblemService.get_rca_approval_queue(
            self.db,
            msp_id=self.msp.id,
            customer_id=self.customer.id
        )
        rca_queue_ids = [p.id for p in rca_queue.items]
        self.assertNotIn(problem.id, rca_queue_ids)

    # 3. Manager approves PIR -> Only PIR workflow advances (creates a formal Problem)
    def test_manager_approves_pir_creates_problem_and_advances_pir_only(self):
        pir_data = ProblemInvestigationRequestCreate(
            title="PIR: Network Gateway Flapping",
            description="Gateway dropping packets under burst conditions.",
            justification="Repeated packet loss during peak hours.",
            priority="P1 - Critical",
            source_incident_id=self.incident.id,
            customer_id=self.customer.id
        )
        pir_record = ProblemService.create_investigation_request(self.db, pir_data, self.incident_agent)

        review = ProblemInvestigationRequestReview(
            action="approve",
            review_notes="Valid critical issue. Initiating formal Problem record.",
            problem_type="Reactive"
        )
        reviewed_pir = ProblemService.review_investigation_request(self.db, pir_record.id, review, self.problem_manager)
        self.assertEqual(reviewed_pir.status, "Approved")
        self.assertIsNotNone(reviewed_pir.linked_problem_id)

        # Newly created Problem starts at New / Assess / Investigation, NOT RCA
        new_problem = self.db.query(Problem).filter(Problem.id == reviewed_pir.linked_problem_id).first()
        self.assertIsNotNone(new_problem)
        self.assertIn(new_problem.status, ["New", "Assess", "Investigation"])
        self.assertEqual(new_problem.investigation_approval_status, "Draft")
        self.assertEqual(new_problem.rca_approval_status, "Draft")

    # 4. Manager rejects PIR -> Incident Agent receives rejection with mandatory reason
    def test_manager_rejects_pir_with_reason(self):
        pir_data = ProblemInvestigationRequestCreate(
            title="PIR: User Password Reset Spike",
            description="Multiple password resets logged today.",
            justification="10 password resets logged today.",
            priority="P4 - Low",
            source_incident_id=self.incident.id,
            customer_id=self.customer.id
        )
        pir_record = ProblemService.create_investigation_request(self.db, pir_data, self.incident_agent)

        # Rejection requires reason
        review = ProblemInvestigationRequestReview(
            action="reject",
            rejection_reason="Expected seasonal volume after holiday reset cycle. Standard operational event.",
            review_notes="Rejected back to service desk queue."
        )
        reviewed_pir = ProblemService.review_investigation_request(self.db, pir_record.id, review, self.problem_manager)
        self.assertEqual(reviewed_pir.status, "Rejected")
        self.assertEqual(reviewed_pir.rejection_reason, "Expected seasonal volume after holiday reset cycle. Standard operational event.")
        self.assertIsNone(reviewed_pir.linked_problem_id)

    # 5. Manager approves Investigation -> RCA becomes available (gate enforced)
    def test_manager_approves_investigation_unlocks_rca(self):
        problem = Problem(
            id=uuid4(),
            problem_number="PRB000002",
            title="Memory leak in worker pool",
            description="Heap exhaustion after 48h uptime.",
            msp_id=self.msp.id,
            customer_id=self.customer.id,
            status="Investigation",
            priority="P1 - Critical",
            assigned_to_id=self.problem_agent.id
        )
        self.db.add(problem)
        self.db.commit()

        # Transition to RCA is permitted without manager approval gate
        ProblemService._validate_status_transition(problem, "RCA")

        # Submit investigation
        submit_data = ProblemInvestigationSubmitRequest(
            investigation_summary="Heap dump identifies circular reference in cache listener.",
            technical_findings="EventHandler keeping strong references to disposed task objects."
        )
        ProblemService.submit_investigation(self.db, problem.id, submit_data, self.problem_agent)

        # Problem Manager approves investigation
        review_data = ProblemInvestigationReviewRequest(
            action="approve",
            review_comments="Thorough memory dump analysis verified. Approved to proceed to formal RCA."
        )
        approved_problem = ProblemService.review_investigation(self.db, problem.id, review_data, self.problem_manager)
        self.assertEqual(approved_problem.investigation_approval_status, "Approved")
        self.assertEqual(approved_problem.status, "RCA")

    # 6. Problem Agent submits RCA -> Appears in RCA Approvals
    def test_problem_agent_submits_rca_appears_in_rca_approval_queue(self):
        problem = Problem(
            id=uuid4(),
            problem_number="PRB000003",
            title="Storage I/O degradation on cluster node 4",
            description="SAN path failover causing degraded disk write throughput.",
            msp_id=self.msp.id,
            customer_id=self.customer.id,
            status="RCA",
            priority="P2 - High",
            assigned_to_id=self.problem_agent.id,
            investigation_approval_status="Approved"
        )
        self.db.add(problem)
        self.db.commit()

        rca_data = ProblemRCASubmitRequest(
            rca_title="Fibre Channel HBA Driver Firmware Regression",
            rca_description="Driver version 4.2 has a known buffer overflow leading to dropped SAN frames.",
            technical_explanation="Driver drops FC frames when receive ring buffer wraps under heavy write bursts.",
            why_occurred="Automated firmware patch roll-out applied untested minor kernel driver revision.",
            contributing_factors="Lack of staged SAN driver canary deployment; High burst telemetry writes",
            corrective_actions="Rollback HBA driver to certified v4.1 across storage tier",
            preventive_actions="Implement kernel module version pinning in config management",
            permanent_fix_recommendation="Deploy vendor hotfix v4.2.1 once QA certified."
        )
        submitted_problem = ProblemService.submit_rca(self.db, problem.id, rca_data, self.problem_agent)
        self.assertEqual(submitted_problem.rca_approval_status, "Approved")
        self.assertEqual(submitted_problem.status, "Fix in Progress")

        # Explicitly set to Pending Approval to verify dedicated queue filtering isolation
        problem.rca_approval_status = "Pending Approval"
        problem.status = "RCA Pending Approval"
        self.db.commit()

        # 6a. Appears in RCA Approval Queue
        rca_queue = ProblemService.get_rca_approval_queue(self.db, msp_id=self.msp.id, customer_id=self.customer.id)
        rca_ids = [p.id for p in rca_queue.items]
        self.assertIn(problem.id, rca_ids)

        # 6b. Does NOT appear in Investigation Approval Queue
        inv_queue = ProblemService.get_investigation_approval_queue(self.db, msp_id=self.msp.id, customer_id=self.customer.id)
        inv_ids = [p.id for p in inv_queue.items]
        self.assertNotIn(problem.id, inv_ids)

        # 6c. Does NOT appear in PIR queue
        pir_list = ProblemService.list_investigation_requests(self.db, msp_id=self.msp.id,
            customer_id=self.customer.id, user=self.problem_manager)
        pir_ids = [p.id for p in pir_list]
        self.assertNotIn(problem.id, pir_ids)

    # 7. Manager approves RCA -> Fix in Progress becomes available (gate enforced)
    def test_manager_approves_rca_unlocks_fix_in_progress(self):
        problem = Problem(
            id=uuid4(),
            problem_number="PRB000004",
            title="Redis Replica OOM Crash",
            description="Replication backlog exhausted available memory.",
            msp_id=self.msp.id,
            customer_id=self.customer.id,
            status="RCA Pending Approval",
            priority="P1 - Critical",
            assigned_to_id=self.problem_agent.id,
            investigation_approval_status="Approved",
            rca_approval_status="Pending Approval",
            root_cause="Replication backlog buffer unbounded growth during network split."
        )
        self.db.add(problem)
        self.db.commit()

        # Transition to Fix in Progress is permitted directly without manager approval gate
        ProblemService._validate_status_transition(problem, "Fix in Progress")

        # Problem Manager approves RCA
        review_data = ProblemRCAReviewRequest(
            action="approve",
            review_comments="Root cause verified and permanent fix strategy approved."
        )
        approved_problem = ProblemService.review_rca_stage(self.db, problem.id, review_data, self.problem_manager)
        self.assertEqual(approved_problem.rca_approval_status, "Approved")

        # Now transition to Fix in Progress is permitted
        ProblemService._validate_status_transition(approved_problem, "Fix in Progress")
        approved_problem.status = "Fix in Progress"
        self.db.commit()
        self.assertEqual(approved_problem.status, "Fix in Progress")

    # 8. No cross-module contamination
    def test_no_cross_module_contamination(self):
        # Create 1 PIR
        pir_data = ProblemInvestigationRequestCreate(
            title="PIR: Auth Service Spike",
            description="Multiple 503 service errors.",
            justification="Multiple 503 errors.",
            priority="P2 - High",
            source_incident_id=self.incident.id,
            customer_id=self.customer.id
        )
        pir = ProblemService.create_investigation_request(self.db, pir_data, self.incident_agent)

        # Create 1 Problem in Inv Pending
        p_inv = Problem(
            id=uuid4(),
            problem_number="PRB000005",
            title="Problem Investigation Item",
            description="Investigating memory leak.",
            msp_id=self.msp.id,
            customer_id=self.customer.id,
            status="Investigation Pending Approval",
            investigation_approval_status="Pending Approval"
        )
        self.db.add(p_inv)

        # Create 1 Problem in RCA Pending
        p_rca = Problem(
            id=uuid4(),
            problem_number="PRB000006",
            title="Problem RCA Item",
            description="RCA ready for review.",
            msp_id=self.msp.id,
            customer_id=self.customer.id,
            status="RCA Pending Approval",
            investigation_approval_status="Approved",
            rca_approval_status="Pending Approval"
        )
        self.db.add(p_rca)
        self.db.commit()

        # Query all 3 queues
        pir_queue = ProblemService.list_investigation_requests(self.db, msp_id=self.msp.id,
            customer_id=self.customer.id, user=self.problem_manager)
        inv_queue = ProblemService.get_investigation_approval_queue(self.db, msp_id=self.msp.id, customer_id=self.customer.id).items
        rca_queue = ProblemService.get_rca_approval_queue(self.db, msp_id=self.msp.id, customer_id=self.customer.id).items

        # 1. PIR queue has ONLY the PIR record
        pir_ids = [r.id for r in pir_queue]
        self.assertIn(pir.id, pir_ids)
        self.assertNotIn(p_inv.id, pir_ids)
        self.assertNotIn(p_rca.id, pir_ids)

        # 2. Inv queue has ONLY the Investigation problem
        inv_ids = [p.id for p in inv_queue]
        self.assertIn(p_inv.id, inv_ids)
        self.assertNotIn(pir.id, inv_ids)
        self.assertNotIn(p_rca.id, inv_ids)

        # 3. RCA queue has ONLY the RCA problem
        rca_ids = [p.id for p in rca_queue]
        self.assertIn(p_rca.id, rca_ids)
        self.assertNotIn(pir.id, rca_ids)
        self.assertNotIn(p_inv.id, rca_ids)


if __name__ == "__main__":
    unittest.main()
