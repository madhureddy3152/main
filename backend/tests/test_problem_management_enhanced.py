import unittest
from unittest.mock import MagicMock, patch
import uuid
from datetime import datetime

import app.db.base
from app.modules.problem.schemas import (
    ProblemInvestigationRequestCreate,
    ProblemInvestigationRequestReview,
    ProblemInvestigationRequestProvideInfo,
    IncidentWorkaroundExecutionCreate,
    RCAUpdateRequest,
    PermanentFixUpdateRequest
)
from app.modules.problem.service import ProblemService
from app.models.problem import Problem, ProblemInvestigationRequest, IncidentWorkaroundExecution
from app.models.user import User


class TestProblemManagementEnhanced(unittest.TestCase):

    def setUp(self):
        self.msp_id = uuid.uuid4()
        self.customer_id = uuid.uuid4()
        self.user_id = uuid.uuid4()

        self.mock_user = MagicMock()
        self.mock_user.id = self.user_id
        self.mock_user.msp_id = self.msp_id
        self.mock_user.customer_id = None
        self.mock_user.role = "problem_manager"
        self.mock_user.full_name = "Problem Manager Admin"
        self.mock_user.email = "pm@scaloz.com"
        self.mock_user.is_superuser = False

    def test_create_investigation_request(self):
        db = MagicMock()
        with patch.object(ProblemService, "generate_pir_number", return_value="PIR000001"), \
             patch.object(ProblemService, "_resolve_pir_routing", return_value=(None, None, [])):
            req_data = ProblemInvestigationRequestCreate(
                title="Intermittent Payment Gateway Failures",
                description="Transactions intermittently fail with 504 timeout during peak hours.",
                category="Application",
                impact="P2 - High",
                urgency="P2 - High",
                priority="P2 - High"
            )
            response = ProblemService.create_investigation_request(db, req_data, self.mock_user)
            self.assertEqual(response.request_number, "PIR000001")
            self.assertEqual(response.title, "Intermittent Payment Gateway Failures")
            self.assertEqual(response.status, "Pending Review")
            self.assertTrue(db.add.called)
            self.assertTrue(db.commit.called)

    def test_review_investigation_request_approve(self):
        db = MagicMock()
        pir_id = uuid.uuid4()
        mock_pir = ProblemInvestigationRequest(
            id=pir_id,
            msp_id=self.msp_id,
            request_number="PIR000001",
            title="Gateway Issue",
            description="Details",
            category="Application",
            impact="P2 - High",
            urgency="P2 - High",
            priority="P2 - High",
            status="Submitted",
            is_deleted=False
        )
        db.query.return_value.filter.return_value.first.return_value = mock_pir

        with patch.object(ProblemService, "generate_problem_number", return_value="PRB000001"), \
             patch.object(ProblemService, "_get_problem_sla_targets", return_value={
                 "sla_id": None, "assess": 120, "rca": 480, "resolution": 1440,
                 "mode": "24x7", "days": "Mon-Sun", "start_time": "00:00", "end_time": "23:59", "tz": "UTC"
             }):
            review = ProblemInvestigationRequestReview(
                action="approve",
                problem_type="Reactive"
            )
            res = ProblemService.review_investigation_request(db, pir_id, review, self.mock_user)
            self.assertEqual(mock_pir.status, "Approved")
            self.assertTrue(db.add.called)
            self.assertTrue(db.commit.called)

    def test_review_investigation_request_reject(self):
        db = MagicMock()
        pir_id = uuid.uuid4()
        mock_pir = ProblemInvestigationRequest(
            id=pir_id,
            msp_id=self.msp_id,
            request_number="PIR000002",
            title="Non-reproducible issue",
            description="Details",
            status="Submitted",
            is_deleted=False
        )
        db.query.return_value.filter.return_value.first.return_value = mock_pir

        review = ProblemInvestigationRequestReview(
            action="reject",
            rejection_reason="Duplicate investigation; already addressed in PRB000045."
        )
        res = ProblemService.review_investigation_request(db, pir_id, review, self.mock_user)
        self.assertEqual(mock_pir.status, "Rejected")
        self.assertEqual(mock_pir.rejection_reason, "Duplicate investigation; already addressed in PRB000045.")

    def test_apply_workaround_to_incident(self):
        db = MagicMock()
        inc_id = uuid.uuid4()
        prob_id = uuid.uuid4()

        mock_inc = MagicMock()
        mock_inc.id = inc_id
        mock_inc.msp_id = self.msp_id
        mock_inc.ticket_number = "INC000100"
        mock_inc.is_deleted = False

        mock_prob = MagicMock()
        mock_prob.id = prob_id
        mock_prob.problem_number = "PRB000010"
        mock_prob.is_deleted = False

        def mock_query(model):
            m = MagicMock()
            if model.__name__ == "Ticket":
                m.filter.return_value.first.return_value = mock_inc
            elif model.__name__ == "Problem":
                m.filter.return_value.first.return_value = mock_prob
            return m

        db.query.side_effect = mock_query

        exec_data = IncidentWorkaroundExecutionCreate(
            incident_id=inc_id,
            problem_id=prob_id,
            workaround_summary="Restart payment worker and flush Redis cache.",
            execution_notes="Service restored in 3 minutes.",
            outcome="Successful"
        )

        res = ProblemService.apply_workaround_to_incident(db, exec_data, self.mock_user)
        self.assertEqual(res.incident_number, "INC000100")
        self.assertEqual(res.problem_number, "PRB000010")
        self.assertEqual(res.outcome, "Successful")
        self.assertTrue(db.add.called)
        self.assertTrue(db.commit.called)

    def test_rca_review_approve(self):
        db = MagicMock()
        prob_id = uuid.uuid4()
        mock_prob = MagicMock(spec=Problem)
        mock_prob.id = prob_id
        mock_prob.msp_id = self.msp_id
        mock_prob.is_deleted = False
        mock_prob.root_cause = "Connection pool exhaustion"
        mock_prob.rca_status = "Submitted for Review"

        db.query.return_value.filter.return_value.first.return_value = mock_prob

        with patch.object(ProblemService, "_build_response", return_value=MagicMock()):
            ProblemService.review_rca(db, prob_id, "approve", None, self.mock_user)
            self.assertEqual(mock_prob.rca_status, "Approved")
            self.assertEqual(mock_prob.rca_approved_by, self.mock_user.id)
            self.assertIsNotNone(mock_prob.rca_approved_at)

    def test_known_error_review_approve(self):
        db = MagicMock()
        prob_id = uuid.uuid4()
        mock_prob = MagicMock(spec=Problem)
        mock_prob.id = prob_id
        mock_prob.msp_id = self.msp_id
        mock_prob.is_deleted = False
        mock_prob.root_cause = "Upstream memory leak in third-party library"
        mock_prob.rca_status = "Approved"

        db.query.return_value.filter.return_value.first.return_value = mock_prob

        with patch.object(ProblemService, "_build_response", return_value=MagicMock()):
            ProblemService.review_known_error(
                db, prob_id, "approve", "Known memory leak pending vendor patch v2.4", None, self.mock_user
            )
            self.assertTrue(mock_prob.is_known_error)
            self.assertEqual(mock_prob.status, "Known Error")
            self.assertEqual(mock_prob.known_error_approved_by, self.mock_user.id)

    def test_cannot_raise_multiple_pirs_for_same_incident(self):
        """Test that an incident cannot have multiple active/pending PIRs raised."""
        from app.models.ticket import Ticket
        db = MagicMock()
        incident_id = uuid.uuid4()
        mock_incident = MagicMock(spec=Ticket)
        mock_incident.id = incident_id
        mock_incident.ticket_number = "INC000028"
        mock_incident.is_deleted = False

        existing_pir = MagicMock(spec=ProblemInvestigationRequest)
        existing_pir.request_number = "PIR000003"
        existing_pir.status = "Submitted"

        # Mock DB queries: first for Ticket, second for active PIR check
        def mock_query(model):
            q = MagicMock()
            if model == Ticket:
                q.filter.return_value.first.return_value = mock_incident
            elif model == ProblemInvestigationRequest:
                q.filter.return_value.first.return_value = existing_pir
            return q

        db.query.side_effect = mock_query

        with patch("app.modules.problem.repository.ProblemRepository.get_active_incident_link", return_value=None):
            req_data = ProblemInvestigationRequestCreate(
                title="Investigation for INC000028",
                description="Duplicate attempt",
                source_incident_id=incident_id
            )
            from fastapi import HTTPException
            with self.assertRaises(HTTPException) as cm:
                ProblemService.create_investigation_request(db, req_data, self.mock_user)
            self.assertEqual(cm.exception.status_code, 400)
            self.assertIn("already pending review", cm.exception.detail)

    def test_cannot_raise_pir_if_incident_linked_to_problem(self):
        """Test that an incident already linked to an active problem cannot raise a PIR."""
        from app.models.ticket import Ticket
        db = MagicMock()
        incident_id = uuid.uuid4()
        mock_incident = MagicMock(spec=Ticket)
        mock_incident.id = incident_id
        mock_incident.ticket_number = "INC000028"
        mock_incident.is_deleted = False

        db.query.return_value.filter.return_value.first.return_value = mock_incident

        mock_link = MagicMock()
        with patch("app.modules.problem.repository.ProblemRepository.get_active_incident_link", return_value=mock_link):
            req_data = ProblemInvestigationRequestCreate(
                title="Investigation for INC000028",
                description="Attempt with linked problem",
                source_incident_id=incident_id
            )
            from fastapi import HTTPException
            with self.assertRaises(HTTPException) as cm:
                ProblemService.create_investigation_request(db, req_data, self.mock_user)
            self.assertEqual(cm.exception.status_code, 400)
            self.assertIn("already linked to an active Problem record", cm.exception.detail)

    def test_incident_assignment_group_rejected_for_problem(self):
        """Test that an Incident-only assignment group cannot be assigned to a Problem."""
        from app.models.assignment_group import AssignmentGroup
        from app.modules.problem.schemas import ProblemCreate
        from fastapi import HTTPException
        db = MagicMock()
        group_id = uuid.uuid4()
        inc_group = MagicMock(spec=AssignmentGroup)
        inc_group.id = group_id
        inc_group.name = "L1 Service Desk"
        inc_group.module_type = "incident"

        db.query.return_value.filter.return_value.first.return_value = inc_group

        data = ProblemCreate(
            title="Database Connection Leak",
            description="Recurring timeout on connection pool",
            assignment_group_id=group_id
        )

        with self.assertRaises(HTTPException) as cm:
            ProblemService.create_problem(db, data, self.mock_user, self.msp_id)
        self.assertEqual(cm.exception.status_code, 400)
        self.assertIn("Incident Assignment Group", cm.exception.detail)

    def test_role_separation_permissions(self):
        """Test module role separation: problem managers, problem agents, and incident agents."""
        from app.models.user import User
        from app.modules.problem.api import (
            _check_problem_governance_permission,
            _check_problem_manage_permission,
            _check_can_raise_pir
        )
        from fastapi import HTTPException

        # Problem Manager
        pm = MagicMock(spec=User)
        pm.role = "problem_manager"
        pm.is_superuser = False
        pm.module_roles = []
        _check_problem_governance_permission(pm)
        _check_problem_manage_permission(pm)

        # Problem Agent
        pa = MagicMock(spec=User)
        pa.role = "problem_agent_l2"
        pa.is_superuser = False
        pa.module_roles = []
        _check_problem_manage_permission(pa)
        with self.assertRaises(HTTPException):
            _check_problem_governance_permission(pa)

        # Incident Agent (pure incident role, no problem role)
        ia = MagicMock(spec=User)
        ia.role = "incident_agent_l2"
        ia.is_superuser = False
        ia.module_roles = []
        # Incident Agent cannot manage problems!
        with self.assertRaises(HTTPException):
            _check_problem_manage_permission(ia)
        with self.assertRaises(HTTPException):
            _check_problem_governance_permission(ia)
        # But Incident Agent CAN raise a PIR
        _check_can_raise_pir(ia)

        # Dual-role user (Incident agent + Problem agent via module_roles)
        dual_user = MagicMock(spec=User)
        dual_user.role = "incident_agent_l2"
        dual_user.module_roles = ["problem_agent_l2"]
        dual_user.is_superuser = False
        _check_problem_manage_permission(dual_user)

    def test_agent_dashboard_metrics(self):
        db = MagicMock()
        agent = MagicMock()
        agent.id = self.user_id
        agent.role = "problem_agent_l1"
        agent.module_roles = ["problem_agent_l1"]
        agent.assignment_group_id = None
        agent.problem_assignment_group_id = None

        # Mock DB queries
        db.query.return_value.filter.return_value.all.return_value = []
        db.query.return_value.filter.return_value.count.return_value = 3
        db.query.return_value.filter.return_value.filter.return_value.count.return_value = 1

        metrics = ProblemService.get_agent_dashboard_metrics(db, agent, self.msp_id)
        self.assertIsNotNone(metrics)
        self.assertTrue(hasattr(metrics, "my_active_problems"))
        self.assertTrue(hasattr(metrics, "new_assignments"))
        self.assertTrue(hasattr(metrics, "in_investigation"))
        self.assertTrue(hasattr(metrics, "rca_rework_required"))

    def test_problem_agent_cannot_reassign_groups_or_primary_owners(self):
        from app.modules.problem.schemas import ProblemUpdate
        from fastapi import HTTPException
        db = MagicMock()
        agent = MagicMock()
        agent.id = self.user_id
        agent.role = "problem_agent_l1"
        agent.module_roles = ["problem_agent_l1"]
        agent.is_superuser = False

        existing_problem = MagicMock(spec=Problem)
        existing_problem.msp_id = self.msp_id
        existing_problem.assignment_group_id = uuid.uuid4()
        existing_problem.primary_technical_owner_id = self.user_id

        with patch("app.modules.problem.repository.ProblemRepository.get_by_id", return_value=existing_problem):
            # Attempt to change assignment_group_id as an agent must fail with 403
            update_data = ProblemUpdate(assignment_group_id=uuid.uuid4())
            with self.assertRaises(HTTPException) as ctx:
                ProblemService.update_problem(db, uuid.uuid4(), update_data, agent, self.msp_id)
            self.assertEqual(ctx.exception.status_code, 403)
            self.assertIn("Problem Managers or Administrators", ctx.exception.detail)

    def test_problem_agent_can_claim_unassigned_problem(self):
        from fastapi import HTTPException
        db = MagicMock()
        group_id = uuid.uuid4()
        agent = MagicMock()
        agent.id = self.user_id
        agent.email = "agent@example.com"
        agent.full_name = "Problem Agent 1"
        agent.role = "problem_agent_l1"
        agent.module_roles = ["problem_agent_l1"]
        agent.is_superuser = False
        agent.customer_id = None
        agent.problem_assignment_group_id = group_id
        agent.assignment_group_id = None

        problem = MagicMock(spec=Problem)
        problem.id = uuid.uuid4()
        problem.msp_id = self.msp_id
        problem.customer_id = None
        problem.is_deleted = False
        problem.assignment_group_id = group_id
        problem.assigned_to_id = None
        problem.primary_technical_owner_id = None
        problem.status = "New"

        with patch("app.modules.problem.repository.ProblemRepository.get_by_id", return_value=problem):
            with patch("app.modules.problem.repository.ProblemRepository.add_timeline_entry"):
                with patch.object(ProblemService, "_build_response", return_value=MagicMock()):
                    res = ProblemService.claim_problem(db, problem.id, agent, self.msp_id)
                    self.assertEqual(problem.assigned_to_id, agent.id)
                    self.assertEqual(problem.primary_technical_owner_id, agent.id)
                    self.assertEqual(problem.status, "Assess")

    def test_problem_agent_cannot_claim_already_assigned_problem(self):
        from fastapi import HTTPException
        db = MagicMock()
        group_id = uuid.uuid4()
        agent = MagicMock()
        agent.id = self.user_id
        agent.role = "problem_agent_l1"
        agent.module_roles = ["problem_agent_l1"]
        agent.is_superuser = False
        agent.customer_id = None
        agent.problem_assignment_group_id = group_id
        agent.assignment_group_id = None

        problem = MagicMock(spec=Problem)
        problem.id = uuid.uuid4()
        problem.msp_id = self.msp_id
        problem.customer_id = None
        problem.is_deleted = False
        problem.assignment_group_id = group_id
        problem.assigned_to_id = uuid.uuid4()  # Already assigned to someone else
        problem.primary_technical_owner_id = uuid.uuid4()

        with patch("app.modules.problem.repository.ProblemRepository.get_by_id", return_value=problem):
            with self.assertRaises(HTTPException) as ctx:
                ProblemService.claim_problem(db, problem.id, agent, self.msp_id)
            self.assertEqual(ctx.exception.status_code, 400)
            self.assertIn("already been assigned", ctx.exception.detail)

    def test_pir_save_5_factor_assessment(self):
        db = MagicMock()
        pir_id = uuid.uuid4()
        mock_pir = ProblemInvestigationRequest(
            id=pir_id,
            msp_id=self.msp_id,
            request_number="PIR000001",
            title="Database Connection Timeouts",
            description="Recurring connection pool exhaustion",
            status="Pending Review",
            review_history=[]
        )
        db.query.return_value.filter.return_value.first.return_value = mock_pir

        assessment_data = {
            "recurring_pattern": {"status": "Yes", "notes": "3 incidents in 2 days"},
            "business_impact": {"status": "Yes", "notes": "High SLA risk"},
            "troubleshooting_evidence": {"status": "Yes", "notes": "Pool exhaustion logs attached"},
            "root_cause_unknown": {"status": "Yes", "notes": "Pool leak not identified"},
            "recurrence_risk": {"status": "Yes", "notes": "High under traffic"}
        }

        review_data = ProblemInvestigationRequestReview(
            action="save_assessment",
            assessment=assessment_data,
            additional_comments="Assessment verified with DBA team"
        )

        with patch.object(ProblemService, "_build_pir_response", return_value=MagicMock()):
            ProblemService.review_investigation_request(db, pir_id, review_data, self.mock_user)
            self.assertEqual(mock_pir.assessment["recurring_pattern"]["status"], "Yes")
            self.assertEqual(mock_pir.assessment["manager_comments"], "Assessment verified with DBA team")
            self.assertTrue(db.commit.called)

    def test_pir_resubmit_transitions_to_resubmitted(self):
        db = MagicMock()
        pir_id = uuid.uuid4()
        mock_pir = ProblemInvestigationRequest(
            id=pir_id,
            msp_id=self.msp_id,
            request_number="PIR000002",
            title="VPN Gateway Disconnects",
            description="Users dropping off VPN",
            status="More Information Required",
            review_history=[],
            assigned_reviewer_id=self.user_id
        )
        db.query.return_value.filter.return_value.first.return_value = mock_pir

        info_data = ProblemInvestigationRequestProvideInfo(
            additional_info="Attached firewall logs from 10:00 to 11:30 AM",
            supporting_evidence="Firewall syslog extract"
        )

        with patch.object(ProblemService, "_dispatch_notification"):
            with patch.object(ProblemService, "_build_pir_response", return_value=MagicMock()):
                ProblemService.provide_investigation_request_info(db, pir_id, info_data, self.mock_user)
                self.assertEqual(mock_pir.status, "Resubmitted")
                self.assertIn("Firewall syslog extract", mock_pir.investigation_notes)
                self.assertTrue(db.commit.called)

    def test_pir_get_potential_duplicates(self):
        db = MagicMock()
        pir_id = uuid.uuid4()
        mock_pir = ProblemInvestigationRequest(
            id=pir_id,
            msp_id=self.msp_id,
            request_number="PIR000003",
            title="Active Directory Authentication Failures",
            description="LDAP authentication times out for remote users",
            category="Directory Services",
            affected_service="Active Directory",
            status="Pending Review"
        )

        matching_prob = Problem(
            id=uuid.uuid4(),
            problem_number="PRB000099",
            msp_id=self.msp_id,
            title="AD Domain Controller Outage",
            description="LDAP authentication timeouts and replication delay",
            category="Directory Services",
            affected_service="Active Directory",
            status="Investigation",
            priority="P1 - Critical",
            is_deleted=False
        )

        # First query finds PIR, second query finds candidate problems
        db.query.return_value.filter.return_value.first.return_value = mock_pir
        db.query.return_value.filter.return_value.order_by.return_value.limit.return_value.all.return_value = [matching_prob]

        duplicates = ProblemService.get_potential_duplicates(db, pir_id, self.mock_user)
        self.assertEqual(len(duplicates), 1)
        self.assertEqual(duplicates[0]["problem_number"], "PRB000099")
        self.assertIn("Matching Category (Directory Services)", duplicates[0]["match_reasons"])
        self.assertIn("Matching Affected Service (Active Directory)", duplicates[0]["match_reasons"])


if __name__ == "__main__":
    unittest.main()
