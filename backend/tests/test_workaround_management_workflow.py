import unittest
import uuid
from datetime import datetime
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from fastapi import HTTPException

from app.db.base import Base
from app.models.msp import MSP
from app.models.customer import Customer
from app.models.user import User
from app.models.ticket import Ticket
from app.models.problem import Problem, KnownError, ProblemWorkaround, IncidentWorkaroundExecution
from app.modules.problem.service import ProblemService, WorkaroundService
from app.modules.problem.schemas import (
    ProblemWorkaroundCreateRequest,
    ProblemWorkaroundUpdateRequest,
    ProblemWorkaroundReviewRequest,
    ProblemWorkaroundRetireRequest,
    ProblemWorkaroundApplyRequest,
)

class TestWorkaroundManagementWorkflow(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine("sqlite:///:memory:")
        self.SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=self.engine)
        Base.metadata.create_all(bind=self.engine)
        self.db = self.SessionLocal()

        self.msp = MSP(
            id=uuid.uuid4(),
            name="Test MSP",
            code="MSP01",
            slug="test-msp",
            domain="testmsp.com",
            subdomain="testmsp",
            is_active=True
        )
        self.db.add(self.msp)

        self.customer = Customer(
            id=uuid.uuid4(),
            msp_id=self.msp.id,
            name="Customer One",
            code="CUST01",
            slug="customer-one",
            is_active=True
        )
        self.db.add(self.customer)

        self.problem_manager = User(
            id=uuid.uuid4(),
            msp_id=self.msp.id,
            email="manager@testmsp.com",
            full_name="Problem Manager",
            role="problem_manager",
            is_active=True
        )
        self.problem_agent = User(
            id=uuid.uuid4(),
            msp_id=self.msp.id,
            email="agent@testmsp.com",
            full_name="Problem Agent",
            role="problem_agent",
            is_active=True
        )
        self.incident_agent = User(
            id=uuid.uuid4(),
            msp_id=self.msp.id,
            email="incagent@testmsp.com",
            full_name="Incident Agent",
            role="incident_agent",
            is_active=True
        )
        self.db.add_all([self.problem_manager, self.problem_agent, self.incident_agent])
        self.db.commit()

        self.problem = Problem(
            id=uuid.uuid4(),
            msp_id=self.msp.id,
            customer_id=self.customer.id,
            problem_number="PRB000001",
            title="Database Connection Pool Exhaustion",
            description="Services unable to establish DB connections during peak load",
            category="Database",
            status="Investigation",
            priority="P1 - Critical",
            is_deleted=False
        )
        self.db.add(self.problem)

        self.incident = Ticket(
            id=uuid.uuid4(),
            msp_id=self.msp.id,
            customer_id=self.customer.id,
            ticket_number="INC000001",
            title="Payment gateway timing out",
            description="Users unable to checkout",
            status="Open",
            priority="P1 - Critical",
            is_deleted=False
        )
        self.db.add(self.incident)
        self.db.commit()

    def tearDown(self):
        self.db.close()
        Base.metadata.drop_all(bind=self.engine)

    def test_complete_workaround_lifecycle_and_kedb_integration(self):
        # 1. Problem Agent creates a draft workaround
        create_req = ProblemWorkaroundCreateRequest(
            problem_id=self.problem.id,
            title="Restart PG Pooler Service and Clear Dead Connections",
            summary="Interim bypass while permanent connection leak is fixed",
            instructions="1. SSH to pgpooler-01\n2. Run systemctl restart pgpool\n3. Verify healthy pool",
            prerequisites="Root SSH access, maintenance notification",
            impact="10 seconds of connection retry for active queries",
            rollback_steps="Re-point DNS to backup pooler node if restart fails",
            verification_steps="Check pg_stat_activity count drops below 100",
            save_as_draft=True
        )
        draft = WorkaroundService.create_workaround(self.db, create_req, self.problem_agent)
        self.assertEqual(draft.status, "Draft")
        self.assertTrue(draft.workaround_number.startswith("WRK"))
        self.assertEqual(draft.problem_number, "PRB000001")

        # 2. Problem Agent submits workaround for review
        update_req = ProblemWorkaroundUpdateRequest(submit_for_review=True)
        pending = WorkaroundService.update_workaround(self.db, draft.id, update_req, self.problem_agent)
        self.assertEqual(pending.status, "Pending Review")
        self.assertIsNotNone(pending.submitted_at)

        # 3. Problem Manager requests changes
        review_req = ProblemWorkaroundReviewRequest(
            action="request_changes",
            changes_requested_comments="Please add safety warning about read-only replica lag."
        )
        changes_req = WorkaroundService.review_workaround(self.db, draft.id, review_req, self.problem_manager)
        self.assertEqual(changes_req.status, "Changes Requested")
        self.assertEqual(changes_req.changes_requested_comments, "Please add safety warning about read-only replica lag.")

        # 4. Incident Agent CANNOT apply an unapproved workaround
        apply_req = ProblemWorkaroundApplyRequest(
            incident_id=self.incident.id,
            execution_notes="Attempting early workaround application",
            outcome="Successful"
        )
        with self.assertRaises(HTTPException) as cm:
            WorkaroundService.apply_workaround_to_incident(self.db, draft.id, apply_req, self.incident_agent)
        self.assertEqual(cm.exception.status_code, 400)

        # 5. Problem Agent updates instructions and resubmits
        update_req2 = ProblemWorkaroundUpdateRequest(
            instructions="1. Check replica lag\n2. SSH to pgpooler-01\n3. Restart pgpool\n4. Verify pool",
            submit_for_review=True
        )
        resubmitted = WorkaroundService.update_workaround(self.db, draft.id, update_req2, self.problem_agent)
        self.assertEqual(resubmitted.status, "Pending Review")

        # 6. Problem Manager approves & publishes with KEDB integration
        # Create an existing KnownError to verify no duplicate entry is created
        ke = KnownError(
            id=uuid.uuid4(),
            msp_id=self.msp.id,
            customer_id=self.customer.id,
            kedb_number="KEDB000001",
            title="Database Connection Pool Exhaustion",
            root_cause="Connection leak in session handler",
            problem_id=self.problem.id,
            workaround_status="Draft",
            is_deleted=False
        )
        self.db.add(ke)
        self.db.commit()

        publish_req = ProblemWorkaroundReviewRequest(
            action="publish",
            review_comments="Approved and verified across test cluster.",
            publish_to_kedb=True
        )
        published = WorkaroundService.review_workaround(self.db, draft.id, publish_req, self.problem_manager)
        self.assertEqual(published.status, "Published")
        self.assertEqual(published.approved_by_id, self.problem_manager.id)
        self.assertEqual(published.published_by_id, self.problem_manager.id)
        self.assertEqual(published.kedb_number, "KEDB000001")

        # Verify no duplicate KEDB record was created
        kedb_count = self.db.query(KnownError).filter(
            KnownError.problem_id == self.problem.id,
            KnownError.is_deleted == False
        ).count()
        self.assertEqual(kedb_count, 1)

        # 7. Incident Agent applies published workaround
        exec_res = WorkaroundService.apply_workaround_to_incident(self.db, draft.id, apply_req, self.incident_agent)
        self.assertEqual(exec_res.incident_number, "INC000001")
        self.assertEqual(exec_res.outcome, "Successful")

        # Verify usage count incremented
        refreshed_wrk = WorkaroundService.get_workaround(self.db, draft.id, self.problem_manager)
        self.assertEqual(refreshed_wrk.usage_count, 1)

        # Verify usage history
        execs = WorkaroundService.get_workaround_executions(self.db, draft.id, self.problem_manager)
        self.assertEqual(len(execs), 1)
        self.assertEqual(execs[0].incident_number, "INC000001")

        # 8. List workarounds by tab and verify counts
        list_res = WorkaroundService.list_workarounds(self.db, self.problem_manager, tab="published")
        self.assertEqual(list_res.total, 1)
        self.assertEqual(list_res.counts["published"], 1)
        self.assertEqual(list_res.counts["pending"], 0)

        # 9. Problem Manager retires workaround
        retire_req = ProblemWorkaroundRetireRequest(
            retirement_reason="Permanent fix deployed in v2.4.0, workaround no longer applicable."
        )
        retired = WorkaroundService.retire_workaround(self.db, draft.id, retire_req, self.problem_manager)
        self.assertEqual(retired.status, "Retired")
        self.assertEqual(retired.retirement_reason, "Permanent fix deployed in v2.4.0, workaround no longer applicable.")

        # Once retired, Incident Agent CANNOT apply it
        with self.assertRaises(HTTPException) as cm2:
            WorkaroundService.apply_workaround_to_incident(self.db, draft.id, apply_req, self.incident_agent)
        self.assertEqual(cm2.exception.status_code, 400)

if __name__ == "__main__":
    unittest.main()
