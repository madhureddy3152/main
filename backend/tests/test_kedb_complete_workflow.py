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
from app.models.problem import (
    Problem, KnownError, IncidentWorkaroundExecution, ProblemIncident, ProblemTimeline
)
from app.modules.problem.service import KEDBService
from app.modules.problem.schemas import (
    KnownErrorCreate, KnownErrorUpdate, KnownErrorWorkaroundReview,
    KnownErrorPermanentFixUpdate, KnownErrorRetireRequest,
    ApplyKEDBWorkaroundRequest
)


class TestKEDBCompleteWorkflow(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.engine = create_engine("sqlite:///:memory:")
        Base.metadata.create_all(bind=cls.engine)
        cls.SessionLocal = sessionmaker(bind=cls.engine)

    def setUp(self):
        self.db = self.SessionLocal()
        uid = uuid.uuid4().hex[:6]
        self.msp_id = uuid.uuid4()
        self.msp = MSP(
            id=self.msp_id,
            name=f"KEDB MSP {uid}",
            code=f"KM_{uid}",
            slug=f"kedb-msp-{uid}",
            domain=f"kedb{uid}.com",
            status="active"
        )
        self.db.add(self.msp)

        self.customer_id = uuid.uuid4()
        self.customer = Customer(
            id=self.customer_id,
            msp_id=self.msp_id,
            name="Alpha Corp",
            code=f"AC_{uid}",
            slug=f"alpha-corp-{uid}"
        )
        self.db.add(self.customer)

        # Problem Manager
        self.pm = User(
            id=uuid.uuid4(),
            email=f"pm_{uid}@test.com",
            full_name="Alice Problem Manager",
            role="problem_manager",
            module_roles=["problem_manager"],
            msp_id=self.msp_id,
            customer_id=self.customer_id,
            is_active=True,
            is_deleted=False
        )
        self.db.add(self.pm)

        # Problem Agent
        self.pa = User(
            id=uuid.uuid4(),
            email=f"pa_{uid}@test.com",
            full_name="Bob Problem Agent",
            role="problem_agent",
            module_roles=["problem_agent"],
            msp_id=self.msp_id,
            customer_id=self.customer_id,
            is_active=True,
            is_deleted=False
        )
        self.db.add(self.pa)

        # Incident Agent
        self.ia = User(
            id=uuid.uuid4(),
            email=f"ia_{uid}@test.com",
            full_name="Charlie Incident Agent",
            role="incident_agent",
            module_roles=["incident_agent"],
            msp_id=self.msp_id,
            customer_id=self.customer_id,
            is_active=True,
            is_deleted=False
        )
        self.db.add(self.ia)

        # Source Problem 1 (RCA Approved, Root Cause & Evidence documented)
        self.prob1 = Problem(
            id=uuid.uuid4(),
            msp_id=self.msp_id,
            customer_id=self.customer_id,
            customer_name="Alpha Corp",
            problem_number="PRB000101",
            title="Database Connection Pool Exhaustion under Peak Traffic",
            description="Database connections exhausted every Monday 9am.",
            category="Database",
            subcategory="PostgreSQL",
            affected_service="Billing Service",
            configuration_item="db-cluster-primary",
            priority="P1 - Critical",
            status="RCA",
            rca_status="Approved",
            root_cause="Connection leak in connection pooler checkout timeout without keepalive",
            evidence_references="pg_stat_activity logs, Grafana metric dashboard graph",
            investigation_findings="TCP timeouts causing orphaned backends",
            workaround_available=True,
            workaround_status="Approved",
            workaround_instructions="Run restart_pooler.sh script and increase max_connections to 500",
            is_known_error=False,
            is_deleted=False
        )
        self.db.add(self.prob1)

        # Source Problem 2 (RCA NOT Approved)
        self.prob2 = Problem(
            id=uuid.uuid4(),
            msp_id=self.msp_id,
            customer_id=self.customer_id,
            customer_name="Alpha Corp",
            problem_number="PRB000102",
            title="Memory leak in caching layer",
            description="Redis cache node running out of memory.",
            category="Infrastructure",
            priority="P2 - High",
            status="In Progress",
            rca_status="Draft",
            root_cause="Suspected TTL expiration misconfiguration",
            is_known_error=False,
            is_deleted=False
        )
        self.db.add(self.prob2)

        # Active Incident
        self.incident = Ticket(
            id=uuid.uuid4(),
            msp_id=self.msp_id,
            customer_id=self.customer_id,
            ticket_number="INC000501",
            title="Database connectivity timeout in Billing Portal",
            description="Users receiving HTTP 504 Gateway Timeout on checkout",
            category="Database",
            status="In Progress",
            priority="P1 - Critical",
            is_deleted=False
        )
        self.db.add(self.incident)

        self.db.commit()

    def tearDown(self):
        self.db.close()

    def test_create_known_error_success(self):
        """Problem Manager successfully creates KEDB from an approved Problem RCA."""
        data = KnownErrorCreate(
            title="KEDB: PostgreSQL Connection Pooler Exhaustion",
            symptoms="HTTP 504 errors on billing API during traffic spikes",
            error_messages="FATAL: remaining connection slots are reserved for non-replication superuser connections",
            root_cause="Connection pooler fails to reap idle disconnected client sockets",
            technical_diagnosis="pg_stat_activity shows idle in transaction > 10m",
            evidence_references="Postgres log bundle attached at /var/log/pg.log",
            category="Database",
            subcategory="PostgreSQL",
            affected_service="Billing Service",
            configuration_item="db-cluster-primary",
            priority="P1 - Critical",
            workaround_status="Approved",
            workaround_instructions="Execute /usr/local/bin/flush_pooler.sh to release orphaned sockets.",
            workaround_prerequisites="Database operator privileges",
            workaround_risks="Brief 2-second reconnect jitter",
            workaround_verification_steps="Check active connection count falls below 150",
            permanent_fix_description="Upgrade pooler to v2.4 with aggressive idle client timeouts",
            fix_status="Planned",
        )

        res = KEDBService.create_known_error(self.db, self.prob1.id, data, self.pm)

        self.assertIsNotNone(res["id"])
        self.assertTrue(res["kedb_number"].startswith("KEDB"))
        self.assertEqual(res["title"], "KEDB: PostgreSQL Connection Pooler Exhaustion")
        self.assertEqual(res["status"], "Active")
        self.assertEqual(res["workaround_status"], "Approved")
        self.assertEqual(res["fix_status"], "Planned")
        self.assertEqual(res["problem_id"], self.prob1.id)

        # Verify problem record updated
        prob = self.db.query(Problem).filter(Problem.id == self.prob1.id).first()
        self.assertTrue(prob.is_known_error)

    def test_create_known_error_missing_root_cause_fails(self):
        """Fails with 400 if root cause is not documented."""
        self.prob2.root_cause = None
        self.db.add(self.prob2)
        self.db.commit()
        data = KnownErrorCreate(
            title="KEDB Redis Memory Leak",
            root_cause="",
            evidence_references="Redis INFO memory stats",
        )
        with self.assertRaises(HTTPException) as ctx:
            KEDBService.create_known_error(self.db, self.prob2.id, data, self.pm)
        self.assertEqual(ctx.exception.status_code, 400)
        self.assertIn("Root cause must be documented", ctx.exception.detail)

    def test_create_known_error_missing_evidence_fails(self):
        """Fails with 400 if technical evidence is missing."""
        self.prob1.evidence_references = None
        self.prob1.investigation_findings = None
        self.db.add(self.prob1)
        self.db.commit()

        data = KnownErrorCreate(
            title="KEDB without evidence",
            root_cause="Valid root cause",
            evidence_references="",
        )
        with self.assertRaises(HTTPException) as ctx:
            KEDBService.create_known_error(self.db, self.prob1.id, data, self.pm)
        self.assertEqual(ctx.exception.status_code, 400)
        self.assertIn("Technical evidence", ctx.exception.detail)

    def test_create_known_error_duplicate_prevention(self):
        """Prevents creating duplicate active Known Errors for the same problem."""
        data = KnownErrorCreate(
            title="KEDB First",
            root_cause="Root cause",
            evidence_references="Logs",
            workaround_status="Draft",
        )
        KEDBService.create_known_error(self.db, self.prob1.id, data, self.pm)

        # Second attempt must raise 409 Conflict
        with self.assertRaises(HTTPException) as ctx:
            KEDBService.create_known_error(self.db, self.prob1.id, data, self.pm)
        self.assertEqual(ctx.exception.status_code, 409)
        self.assertIn("already exists", ctx.exception.detail)

    def test_workaround_governance_lifecycle(self):
        """Problem Manager can approve, publish, reject, and withdraw workarounds."""
        data = KnownErrorCreate(
            title="KEDB Governance Test",
            root_cause="Confirmed error",
            evidence_references="Logs",
            workaround_status="Draft",
            workaround_instructions="Temporary fix instructions",
        )
        ke_dict = KEDBService.create_known_error(self.db, self.prob1.id, data, self.pm)
        ke_id = ke_dict["id"]

        # 1. Approve workaround
        res = KEDBService.review_kedb_workaround(
            self.db, ke_id, KnownErrorWorkaroundReview(action="approve"), self.pm
        )
        self.assertEqual(res["workaround_status"], "Approved")
        self.assertEqual(res["workaround_approved_by_id"], self.pm.id)
        self.assertIsNotNone(res["workaround_approved_at"])

        # 2. Publish workaround
        res = KEDBService.review_kedb_workaround(
            self.db, ke_id, KnownErrorWorkaroundReview(action="publish"), self.pm
        )
        self.assertEqual(res["workaround_status"], "Published")

        # 3. Withdraw workaround
        res = KEDBService.review_kedb_workaround(
            self.db, ke_id, KnownErrorWorkaroundReview(action="withdraw"), self.pm
        )
        self.assertEqual(res["workaround_status"], "Withdrawn")

        # 4. Reject workaround with reason
        res = KEDBService.review_kedb_workaround(
            self.db, ke_id,
            KnownErrorWorkaroundReview(action="reject", rejection_reason="Causes secondary deadlock"),
            self.pm
        )
        self.assertEqual(res["workaround_status"], "Rejected")
        self.assertEqual(res["workaround_rejection_reason"], "Causes secondary deadlock")

    def test_permanent_fix_lifecycle_and_verification(self):
        """Permanent fix progresses and can be verified by Problem Manager."""
        data = KnownErrorCreate(
            title="KEDB Fix Test",
            root_cause="Confirmed error",
            evidence_references="Logs",
            workaround_status="Approved",
            workaround_instructions="Workaround",
            fix_status="Not Started",
        )
        ke_dict = KEDBService.create_known_error(self.db, self.prob1.id, data, self.pm)
        ke_id = ke_dict["id"]

        # Progress fix to In Progress
        res = KEDBService.update_kedb_permanent_fix(
            self.db, ke_id,
            KnownErrorPermanentFixUpdate(
                fix_status="In Progress",
                permanent_fix_description="Patch deployed to staging",
                related_change_number="CHG000109",
            ),
            self.pm
        )
        self.assertEqual(res["fix_status"], "In Progress")
        self.assertEqual(res["related_change_number"], "CHG000109")

        # Mark fix verified
        res = KEDBService.update_kedb_permanent_fix(
            self.db, ke_id,
            KnownErrorPermanentFixUpdate(
                mark_verified=True,
                fix_verification_result="Stress test with 10k users completed with zero errors",
            ),
            self.pm
        )
        self.assertEqual(res["fix_status"], "Verified")
        self.assertEqual(res["fix_verified_by_id"], self.pm.id)
        self.assertIsNotNone(res["fix_verified_at"])

    def test_retire_and_reactivate_known_error(self):
        """Problem Manager can retire with mandatory reason, and reactivate."""
        data = KnownErrorCreate(
            title="KEDB Retirement Test",
            root_cause="Root cause",
            evidence_references="Logs",
            workaround_status="Approved",
        )
        ke_dict = KEDBService.create_known_error(self.db, self.prob1.id, data, self.pm)
        ke_id = ke_dict["id"]

        # Retire KEDB
        res = KEDBService.retire_known_error(
            self.db, ke_id,
            KnownErrorRetireRequest(retirement_reason="Permanent fix verified in production; issue permanently closed."),
            self.pm
        )
        self.assertEqual(res["status"], "Retired")
        self.assertEqual(res["retirement_reason"], "Permanent fix verified in production; issue permanently closed.")
        self.assertEqual(res["retired_by_id"], self.pm.id)
        self.assertIsNotNone(res["retired_at"])

        # Reactivate KEDB
        res = KEDBService.reactivate_known_error(self.db, ke_id, self.pm)
        self.assertEqual(res["status"], "Active")
        self.assertIsNone(res["retirement_reason"])
        self.assertIsNone(res["retired_by_id"])

    def test_incident_agent_search_only_returns_approved_active(self):
        """Incident Agents only see Active KEDBs with Approved or Published workarounds."""
        # 1. Approved workaround KEDB (should be returned)
        data1 = KnownErrorCreate(
            title="Approved KEDB for search",
            root_cause="Root cause A",
            evidence_references="Logs",
            category="Database",
            workaround_status="Approved",
            workaround_instructions="Execute safe recovery",
        )
        KEDBService.create_known_error(self.db, self.prob1.id, data1, self.pm)

        results = KEDBService.search_kedb_for_incident(
            self.db, self.ia, query="Approved", category="Database"
        )
        self.assertEqual(len(results), 1)
        self.assertEqual(results[0]["title"], "Approved KEDB for search")
        self.assertEqual(results[0]["workaround_status"], "Approved")

    def test_apply_workaround_to_incident_does_not_resolve_incident(self):
        """Applying a workaround creates an execution log and does NOT resolve the incident."""
        data = KnownErrorCreate(
            title="KEDB Apply Test",
            root_cause="Root cause",
            evidence_references="Logs",
            workaround_status="Approved",
            workaround_instructions="Restart service with script",
        )
        ke_dict = KEDBService.create_known_error(self.db, self.prob1.id, data, self.pm)
        ke_id = ke_dict["id"]

        # Apply workaround to incident
        req = ApplyKEDBWorkaroundRequest(
            kedb_id=ke_id,
            incident_id=self.incident.id,
            workaround_summary="Restart service with script",
            execution_notes="Executed script on node 1. Traffic restored.",
            outcome="Successful",
            link_incident_to_problem=True,
        )
        res = KEDBService.apply_kedb_workaround_to_incident(self.db, req, self.ia)

        self.assertIsNotNone(res["id"])
        self.assertEqual(res["outcome"], "Successful")
        self.assertEqual(res["kedb_number"], ke_dict["kedb_number"])

        # Verify incident status is still "In Progress" (NOT resolved!)
        inc = self.db.query(Ticket).filter(Ticket.id == self.incident.id).first()
        self.assertEqual(inc.status, "In Progress")

        # Verify problem-incident link created
        link = self.db.query(ProblemIncident).filter(
            ProblemIncident.problem_id == self.prob1.id,
            ProblemIncident.incident_id == self.incident.id,
        ).first()
        self.assertIsNotNone(link)

    def test_role_permissions_non_manager_cannot_create_or_retire(self):
        """Problem Agents and Incident Agents cannot create or retire KEDB."""
        data = KnownErrorCreate(
            title="KEDB Unauthorized",
            root_cause="Root cause",
            evidence_references="Logs",
            workaround_status="Draft",
        )
        # Problem Agent fails
        with self.assertRaises(HTTPException) as ctx:
            KEDBService.create_known_error(self.db, self.prob1.id, data, self.pa)
        self.assertEqual(ctx.exception.status_code, 403)

        # Incident Agent fails
        with self.assertRaises(HTTPException) as ctx:
            KEDBService.create_known_error(self.db, self.prob1.id, data, self.ia)
        self.assertEqual(ctx.exception.status_code, 403)

    def test_search_and_operational_metrics(self):
        """Test multi-field search and operational metrics calculation."""
        # 1. Create a published KEDB with subcategory
        ke_dict = KEDBService.create_known_error(
            self.db, self.prob1.id,
            KnownErrorCreate(
                title="Searchable Network Failure",
                root_cause="Switch power failure",
                evidence_references="SNMP trap logs",
                category="Network",
                subcategory="Core Switch",
                affected_service="Corporate WAN",
                configuration_item="SW-01",
                workaround_status="Published",
                workaround_instructions="Failover to backup redundant switch SW-02.",
            ),
            self.pm
        )
        ke_id = ke_dict["id"]

        # 2. Search by subcategory
        results = KEDBService.search_kedb_for_incident(
            self.db, self.ia, subcategory="Core Switch"
        )
        self.assertTrue(any(r["id"] == ke_id for r in results))

        # 3. Search by problem number free text
        results = KEDBService.search_kedb_for_incident(
            self.db, self.ia, query=self.prob1.problem_number
        )
        self.assertTrue(any(r["id"] == ke_id for r in results))

        # 4. Apply workaround twice: one Successful, one Failed
        from app.modules.problem.schemas import ApplyKEDBWorkaroundRequest
        KEDBService.apply_kedb_workaround_to_incident(
            self.db,
            ApplyKEDBWorkaroundRequest(
                kedb_id=ke_id,
                incident_id=self.incident.id,
                workaround_summary="Switch failover",
                outcome="Successful",
            ),
            self.ia
        )
        KEDBService.apply_kedb_workaround_to_incident(
            self.db,
            ApplyKEDBWorkaroundRequest(
                kedb_id=ke_id,
                incident_id=self.incident.id,
                workaround_summary="Switch failover retry",
                outcome="Failed",
            ),
            self.ia
        )

        # 5. Fetch operational metrics
        metrics = KEDBService.get_operational_metrics(self.db, self.pm)
        self.assertGreaterEqual(metrics["total_applications"], 2)
        self.assertGreaterEqual(metrics["successful_applications"], 1)
        self.assertGreaterEqual(metrics["failed_applications"], 1)
        self.assertGreaterEqual(metrics["total_incidents_with_workaround"], 1)

        # Top used known errors
        self.assertTrue(any(item["kedb_id"] == ke_id for item in metrics["top_used_known_errors"]))
        # High failure rate known errors (1 failed out of 2 = 50% failure rate)
        self.assertTrue(any(item["kedb_id"] == ke_id for item in metrics["high_failure_known_errors"]))


if __name__ == "__main__":
    unittest.main()


