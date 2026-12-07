import unittest
from datetime import datetime
import uuid
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from fastapi import HTTPException

from app.db.base import Base
from app.models.user import User
from app.models.msp import MSP
from app.models.customer import Customer
from app.models.problem import Problem, ProblemApprovalHistory
from app.modules.problem.service import ProblemService
from app.modules.problem.schemas import (
    ProblemInvestigationSubmitRequest,
    ProblemInvestigationReviewRequest,
    ProblemRCASubmitRequest,
    ProblemRCAReviewRequest,
    ProblemWorkaroundSubmitRequest,
    ProblemWorkaroundReviewRequest,
)


class TestProblemMandatoryApprovals(unittest.TestCase):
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
            name=f"Approvals MSP {uid}",
            code=f"AM_{uid}",
            slug=f"approvals-msp-{uid}",
            domain=f"approvals{uid}.com",
            status="active"
        )
        self.db.add(self.msp)

        self.customer_id = uuid.uuid4()
        self.customer = Customer(
            id=self.customer_id,
            msp_id=self.msp_id,
            name="Apex Dynamics",
            code=f"AD_{uid}",
            slug=f"apex-dynamics-{uid}"
        )
        self.db.add(self.customer)

        # Problem Manager
        self.pm = User(
            id=uuid.uuid4(),
            email=f"pm_{uid}@test.com",
            full_name="Patricia Manager",
            role="problem_manager",
            is_active=True,
            is_superuser=False,
            msp_id=self.msp_id,
            customer_id=self.customer_id,
        )
        self.db.add(self.pm)

        # Another Problem Manager (for multi-manager or transfer tests)
        self.pm2 = User(
            id=uuid.uuid4(),
            email=f"pm2_{uid}@test.com",
            full_name="Paul SecondManager",
            role="problem_manager",
            is_active=True,
            is_superuser=False,
            msp_id=self.msp_id,
            customer_id=self.customer_id,
        )
        self.db.add(self.pm2)

        # Problem Agent
        self.agent = User(
            id=uuid.uuid4(),
            email=f"agent_{uid}@test.com",
            full_name="Arthur Agent",
            role="problem_agent",
            is_active=True,
            is_superuser=False,
            msp_id=self.msp_id,
            customer_id=self.customer_id,
        )
        self.db.add(self.agent)

        self.db.commit()

        # Create a test Problem record
        self.problem = Problem(
            id=uuid.uuid4(),
            problem_number=f"PRB-{uid.upper()}",
            title="High Latency in Payment Gateway",
            description="Intermittent 504 timeouts observed on checkout endpoint",
            status="Investigation",
            priority="P2 - High",
            urgency="High",
            impact="High",
            category="Infrastructure",
            msp_id=self.msp_id,
            customer_id=self.customer_id,
            assigned_to_id=self.agent.id,
            problem_manager_id=self.pm.id,
            investigation_approval_status="Draft",
            rca_approval_status="Draft",
            workaround_status="Draft",
        )
        self.db.add(self.problem)
        self.db.commit()

    def tearDown(self):
        self.db.close()

    def test_01_save_investigation_draft(self):
        """Problem Agent can save investigation findings as draft without submitting for approval."""
        req = ProblemInvestigationSubmitRequest(
            investigation_summary="Draft summary of gateway latency",
            technical_findings="Network tcp dump ongoing",
            investigation_checklist={"logs_inspected": True},
            save_as_draft=True
        )
        updated = ProblemService.submit_investigation(
            db=self.db,
            problem_id=self.problem.id,
            data=req,
            current_user=self.agent
        )
        self.assertEqual(updated.investigation_approval_status, "Draft")
        self.assertEqual(updated.investigation_summary, "Draft summary of gateway latency")

    def test_02_submit_investigation_for_approval_validation(self):
        """Submitting investigation requires non-empty summary and technical findings."""
        req = ProblemInvestigationSubmitRequest(
            investigation_summary="",
            technical_findings="",
            save_as_draft=False
        )
        with self.assertRaises(HTTPException) as ctx:
            ProblemService.submit_investigation(
                db=self.db,
                problem_id=self.problem.id,
                data=req,
                current_user=self.agent
            )
        self.assertEqual(ctx.exception.status_code, 400)
        self.assertIn("required", ctx.exception.detail.lower())

    def test_03_submit_investigation_success(self):
        """Problem Agent successfully documents investigation findings without requiring manager approval."""
        req = ProblemInvestigationSubmitRequest(
            investigation_summary="Analyzed Nginx gateway reverse proxy logs and upstream timeouts",
            technical_findings="Connection pool starvation at DB proxy during burst traffic",
            investigation_evidence="grafana_dashboard_link: /d/db-pool-latency",
            investigation_checklist={"logs_inspected": True, "affected_ci_verified": True},
            investigation_agent_comments="Findings verified and logged",
            save_as_draft=False
        )
        updated = ProblemService.submit_investigation(
            db=self.db,
            problem_id=self.problem.id,
            data=req,
            current_user=self.agent
        )
        self.assertEqual(updated.investigation_approval_status, "Approved")
        self.assertEqual(updated.status, "Investigation")
        self.assertEqual(updated.investigation_submitted_by, self.agent.id)
        self.assertIsNotNone(updated.investigation_submitted_at)

        # Verify approval history record was created
        history = ProblemService.get_approval_history(self.db, self.problem.id, self.agent)
        self.assertTrue(len(history) >= 1)
        self.assertEqual(history[0].stage, "Investigation")
        self.assertEqual(history[0].action, "Completed")

    def test_04_self_approval_prohibited(self):
        """Problem Agent cannot approve their own investigation."""
        # Submit investigation first
        req = ProblemInvestigationSubmitRequest(
            investigation_summary="Investigated logs",
            technical_findings="Socket exhaustion",
            save_as_draft=False
        )
        ProblemService.submit_investigation(self.db, self.problem.id, req, self.agent)

        # Agent attempts to approve their own submission
        rev_req = ProblemInvestigationReviewRequest(
            action="approve",
            review_comments="Self-approval attempt"
        )
        with self.assertRaises(HTTPException) as ctx:
            ProblemService.review_investigation(
                db=self.db,
                problem_id=self.problem.id,
                data=rev_req,
                current_user=self.agent
            )
        self.assertEqual(ctx.exception.status_code, 403)

    def test_05_rework_requires_mandatory_rejection_reason(self):
        """Returning an investigation for rework requires a non-empty rejection reason."""
        req = ProblemInvestigationSubmitRequest(
            investigation_summary="Investigated logs",
            technical_findings="Socket exhaustion",
            save_as_draft=False
        )
        ProblemService.submit_investigation(self.db, self.problem.id, req, self.agent)

        rev_req = ProblemInvestigationReviewRequest(
            action="rework",
            review_comments="Need more info",
            rejection_reason=""  # Empty
        )
        with self.assertRaises(HTTPException) as ctx:
            ProblemService.review_investigation(
                db=self.db,
                problem_id=self.problem.id,
                data=rev_req,
                current_user=self.pm
            )
        self.assertEqual(ctx.exception.status_code, 400)
        self.assertIn("rejection reason", ctx.exception.detail.lower())

    def test_06_investigation_rework_flow(self):
        """Problem Manager returns investigation for rework; Problem status updates to Rework Required."""
        req = ProblemInvestigationSubmitRequest(
            investigation_summary="Investigated logs",
            technical_findings="Socket exhaustion",
            save_as_draft=False
        )
        ProblemService.submit_investigation(self.db, self.problem.id, req, self.agent)

        rev_req = ProblemInvestigationReviewRequest(
            action="rework",
            rejection_reason="Missing TCP dump attachments from edge router",
            review_comments="Please attach edge router packet capture and resubmit"
        )
        updated = ProblemService.review_investigation(
            db=self.db,
            problem_id=self.problem.id,
            data=rev_req,
            current_user=self.pm
        )
        self.assertEqual(updated.investigation_approval_status, "Rework Required")
        self.assertEqual(updated.status, "Investigation Rework Required")
        self.assertEqual(updated.investigation_rejection_reason, "Missing TCP dump attachments from edge router")

    def test_07_investigation_approval_and_rca_gate(self):
        """RCA can be confirmed directly with technical diagnosis, moving status to Fix in Progress."""
        inv_req = ProblemInvestigationSubmitRequest(
            investigation_summary="Deep dive completed",
            technical_findings="Root hypothesis verified through load testing",
            save_as_draft=False
        )
        ProblemService.submit_investigation(self.db, self.problem.id, inv_req, self.agent)

        rca_req = ProblemRCASubmitRequest(
            rca_title="Unchecked Connection Pool Growth",
            rca_description="Default pool max_connections exceeded",
            technical_explanation="Driver keeps dead connections in pool",
            why_occurred="Keepalive ping was disabled in configuration",
            permanent_fix_recommendation="Implement connection pool reaper thread",
            save_as_draft=False
        )
        rca_res = ProblemService.submit_rca(
            db=self.db,
            problem_id=self.problem.id,
            data=rca_req,
            current_user=self.agent
        )
        self.assertEqual(rca_res.rca_approval_status, "Approved")
        self.assertEqual(rca_res.status, "Fix in Progress")
        self.assertEqual(rca_res.rca_submitted_by, self.agent.id)

    def test_08_rca_self_approval_prohibited(self):
        """Problem Agent cannot review RCA via manager review endpoint."""
        self.problem.investigation_approval_status = "Approved"
        self.problem.status = "RCA"
        self.db.commit()

        rca_req = ProblemRCASubmitRequest(
            rca_title="Unchecked Connection Pool Growth",
            rca_description="Default pool max_connections exceeded",
            technical_explanation="Driver keeps dead connections in pool",
            why_occurred="Keepalive ping was disabled in configuration",
            permanent_fix_recommendation="Implement connection pool reaper thread",
            save_as_draft=False
        )
        ProblemService.submit_rca(self.db, self.problem.id, rca_req, self.agent)

        rev_req = ProblemRCAReviewRequest(
            action="approve",
            review_comments="Self approving RCA"
        )
        with self.assertRaises(HTTPException) as ctx:
            ProblemService.review_rca_stage(
                db=self.db,
                problem_id=self.problem.id,
                data=rev_req,
                current_user=self.agent
            )
        self.assertEqual(ctx.exception.status_code, 403)

    def test_09_fix_in_progress_allowed_directly(self):
        """Moving Problem lifecycle status to 'Fix in Progress' does not require manager approval."""
        self.problem.investigation_approval_status = "Approved"
        self.problem.status = "Investigation"
        self.db.commit()

        # Progression to Fix in Progress is allowed directly without manager gate
        ProblemService._validate_status_transition(self.problem, "Fix in Progress")

    def test_10_rca_approval_allows_fix_in_progress(self):
        """Problem Manager approves RCA; Status moves to Fix in Progress successfully."""
        self.problem.investigation_approval_status = "Approved"
        self.problem.status = "RCA"
        self.db.commit()

        rca_req = ProblemRCASubmitRequest(
            rca_title="Memory Leak in Cache Layer",
            rca_description="LRU eviction thread terminated unexpectedly",
            technical_explanation="Null pointer dereference during eviction caused worker thread exit",
            why_occurred="Missing guard condition on null keys in cache map",
            permanent_fix_recommendation="Patch cache layer with defensive null check and watchdog thread",
            save_as_draft=False
        )
        ProblemService.submit_rca(self.db, self.problem.id, rca_req, self.agent)

        rev_req = ProblemRCAReviewRequest(
            action="approve",
            review_comments="RCA confirmed. Permanent fix authorized."
        )
        updated = ProblemService.review_rca_stage(
            db=self.db,
            problem_id=self.problem.id,
            data=rev_req,
            current_user=self.pm
        )
        self.assertEqual(updated.rca_approval_status, "Approved")
        self.assertEqual(updated.rca_status, "Approved")
        self.assertEqual(updated.status, "Fix in Progress")
        self.assertEqual(updated.rca_approved_by, self.pm.id)

    def test_11_workaround_independent_governance(self):
        """Workaround can be identified and governed independently of RCA approval."""
        # 1. Agent submits workaround
        wa_req = ProblemWorkaroundSubmitRequest(
            workaround_title="Restart Cache Daemon",
            workaround_instructions="systemctl restart lru-cache-service",
            workaround_prerequisites="Root access on cache node",
            workaround_risks="Brief 2-second cache miss storm during restart",
            save_as_draft=False
        )
        wa_sub = ProblemService.submit_workaround(
            db=self.db,
            problem_id=self.problem.id,
            data=wa_req,
            current_user=self.agent
        )
        self.assertEqual(wa_sub.workaround_status, "Pending Approval")

        # 2. Problem Manager approves workaround
        rev_req = ProblemWorkaroundReviewRequest(
            action="approve",
            review_comments="Approved for incident mitigation"
        )
        approved_wa = ProblemService.review_workaround(
            db=self.db,
            problem_id=self.problem.id,
            data=rev_req,
            current_user=self.pm
        )
        self.assertEqual(approved_wa.workaround_status, "Approved")

        # 3. Problem Manager publishes workaround
        pub_req = ProblemWorkaroundReviewRequest(
            action="publish",
            review_comments="Publishing to Service Desk teams"
        )
        published_wa = ProblemService.review_workaround(
            db=self.db,
            problem_id=self.problem.id,
            data=pub_req,
            current_user=self.pm
        )
        self.assertEqual(published_wa.workaround_status, "Published")
        self.assertIsNotNone(published_wa.workaround_published_at)

    def test_12_approval_history_audit_trail(self):
        """All approval actions are recorded with actor, action, timestamps, and comments."""
        # Investigation submit
        inv_req = ProblemInvestigationSubmitRequest(
            investigation_summary="Log audit",
            technical_findings="Found race condition",
            save_as_draft=False
        )
        ProblemService.submit_investigation(self.db, self.problem.id, inv_req, self.agent)

        inv_rev = ProblemInvestigationReviewRequest(
            action="approve",
            review_comments="Investigation verified"
        )
        ProblemService.review_investigation(self.db, self.problem.id, inv_rev, self.pm)

        history = ProblemService.get_approval_history(self.db, self.problem.id, self.agent)
        self.assertEqual(len(history), 2)
        actions = [h.action for h in history]
        self.assertIn("Completed", actions)
        self.assertIn("Approved", actions)

    def test_13_problem_manager_can_publish_workaround(self):
        """Problem Manager can propose, review, and publish a workaround without being blocked as an agent."""
        # PM submits workaround
        wa_req = ProblemWorkaroundSubmitRequest(
            workaround_instructions="Restart connection pool service",
            save_as_draft=False
        )
        ProblemService.submit_workaround(self.db, self.problem.id, wa_req, self.pm)

        # PM reviews and publishes workaround
        pub_req = ProblemWorkaroundReviewRequest(
            action="publish",
            review_comments="Verified fix - published to incident desk"
        )
        published = ProblemService.review_workaround(self.db, self.problem.id, pub_req, self.pm)
        self.assertEqual(published.workaround_status, "Published")
        self.assertIsNotNone(published.workaround_published_at)

        # But a Problem Agent cannot approve/publish workarounds
        with self.assertRaises(HTTPException) as ctx:
            ProblemService.review_workaround(self.db, self.problem.id, pub_req, self.agent)
        self.assertEqual(ctx.exception.status_code, 403)


if __name__ == "__main__":
    unittest.main()
