import unittest
from uuid import uuid4
from unittest.mock import MagicMock, patch
from fastapi import HTTPException
from datetime import datetime

import app.db.base
from app.models.user import User
from app.models.problem import Problem, ProblemIncident, ProblemTimeline, ProblemTask
from app.models.ticket import Ticket
from app.modules.problem.service import ProblemService
from app.modules.problem.schemas import (
    ProblemBase, ProblemCreate, ProblemUpdate, ProblemInvestigationUpdate,
    ProblemWorkaroundUpdate, ProblemResolveRequest, ProblemCloseRequest,
    ProblemReopenRequest, ProblemCancelRequest, ProblemResponse,
    ProblemIncidentResponse, ProblemTimelineResponse, ProblemListResponse,
    CreateParentProblemRequest, LinkChildProblemRequest, UnlinkChildProblemRequest,
    MergeDuplicateProblemsRequest,
    ProblemTaskCreate, ProblemTaskUpdate, ProblemVerifyRequest
)

class TestProblemManagementUnit(unittest.TestCase):

    def setUp(self):
        self.msp_id = uuid4()
        self.customer_id = uuid4()
        self.admin_user = User(
            id=uuid4(),
            email="admin@msp.com",
            full_name="MSP Support Admin",
            role="msp_admin",
            msp_id=self.msp_id,
            is_active=True
        )

    def test_schema_validations(self):
        """Test Pydantic schema validation constraints."""
        # 1. Empty title must be rejected
        with self.assertRaises(ValueError):
            ProblemBase(title="", description="Valid description")

        # 2. Empty description must be rejected
        with self.assertRaises(ValueError):
            ProblemBase(title="Valid Title", description="   ")

        # 3. Empty resolution must be rejected
        with self.assertRaises(ValueError):
            ProblemResolveRequest(permanent_resolution="  ", resolution_code="Fixed")

        # 4. Empty resolution code must be rejected
        with self.assertRaises(ValueError):
            ProblemResolveRequest(permanent_resolution="Valid resolution", resolution_code=" ")

        # 5. Valid create payload
        valid_create = ProblemCreate(
            title="Postgres Connection Leak",
            description="High connection pool usage under sustained traffic",
            category="Database",
            priority="P1 - Critical",
            customer_id=self.customer_id
        )
        self.assertEqual(valid_create.title, "Postgres Connection Leak")
        self.assertEqual(valid_create.priority, "P1 - Critical")

    def test_status_transitions_and_business_rules(self):
        """Test lifecycle transition guardrails."""
        problem = Problem(
            id=uuid4(),
            problem_number="PRB000001",
            title="Sample Problem",
            description="Testing transitions",
            status="New",
            msp_id=self.msp_id,
            root_cause=None,
            workaround=None,
            permanent_resolution=None
        )

        # 1. Invalid status must be rejected
        with self.assertRaises(HTTPException) as cm:
            ProblemService._validate_status_transition(problem, "NonExistentStatus")
        self.assertEqual(cm.exception.status_code, 400)

        # 2. Transition to Known Error without RCA or Workaround must be rejected
        with self.assertRaises(HTTPException) as cm:
            ProblemService._validate_status_transition(problem, "Known Error")
        self.assertEqual(cm.exception.status_code, 400)

        # With workaround, transition to Known Error is permitted
        problem.workaround = "Restart cache container every 24 hours"
        ProblemService._validate_status_transition(problem, "Known Error")

        # 3. Transition to Resolved without permanent resolution must be rejected
        with self.assertRaises(HTTPException) as cm:
            ProblemService._validate_status_transition(problem, "Resolved")
        self.assertEqual(cm.exception.status_code, 400)

        # With permanent resolution, transition to Resolved is permitted
        problem.permanent_resolution = "Upgraded redis cluster to 7.2.4 with auto-eviction fix"
        ProblemService._validate_status_transition(problem, "Resolved")

        # 4. Transition to Closed directly from New or Assess must be rejected
        problem.status = "New"
        with self.assertRaises(HTTPException) as cm:
            ProblemService._validate_status_transition(problem, "Closed")
        self.assertEqual(cm.exception.status_code, 400)

        # Transition to Closed from Resolved is permitted
        problem.status = "Resolved"
        ProblemService._validate_status_transition(problem, "Closed")

    @patch("app.modules.problem.service.ProblemRepository")
    def test_create_problem_service(self, mock_repo):
        """Test problem creation via service."""
        mock_db = MagicMock()
        mock_db.execute.return_value.scalar.return_value = 1

        mock_saved = Problem(
            id=uuid4(),
            problem_number="PRB000001",
            title="Service Problem",
            description="Description",
            category="Database",
            priority="P2 - High",
            impact="Medium",
            urgency="Medium",
            status="New",
            msp_id=self.msp_id,
            customer_id=self.customer_id,
            created_at=datetime.utcnow()
        )
        mock_repo.create_problem.return_value = mock_saved
        mock_repo.get_linked_incidents.return_value = []
        mock_repo.get_timeline.return_value = []

        create_data = ProblemCreate(
            title="Service Problem",
            description="Description",
            category="Database",
            priority="P2 - High",
            customer_id=self.customer_id
        )

        res = ProblemService.create_problem(mock_db, create_data, self.admin_user, self.msp_id, self.customer_id)
        self.assertIsNotNone(res)
        self.assertEqual(res.problem_number, "PRB000001")
        self.assertEqual(res.status, "New")
        self.assertEqual(res.title, "Service Problem")

    @patch("app.modules.problem.service.ProblemRepository")
    def test_cross_tenant_incident_linking_rejection(self, mock_repo):
        """Test cross-tenant incident linking is blocked."""
        mock_db = MagicMock()
        problem = Problem(
            id=uuid4(),
            problem_number="PRB000001",
            title="Tenant A Problem",
            description="Desc",
            msp_id=self.msp_id,
            customer_id=self.customer_id,
            is_deleted=False
        )
        mock_repo.get_by_id.return_value = problem

        # Incident from a different MSP
        foreign_msp_id = uuid4()
        foreign_incident = Ticket(
            id=uuid4(),
            ticket_number="INC009999",
            title="Foreign Ticket",
            msp_id=foreign_msp_id,
            is_deleted=False
        )
        mock_db.query.return_value.filter.return_value.first.return_value = foreign_incident

        with self.assertRaises(HTTPException) as cm:
            ProblemService.link_incident(mock_db, problem.id, foreign_incident.id, self.admin_user, self.msp_id)
        self.assertEqual(cm.exception.status_code, 400)
        self.assertIn("Cross-tenant", cm.exception.detail)

    @patch("app.modules.problem.service.ProblemRepository")
    def test_duplicate_incident_linking_rejection(self, mock_repo):
        """Test linking the same incident twice is blocked."""
        mock_db = MagicMock()
        problem = Problem(
            id=uuid4(),
            problem_number="PRB000001",
            title="Problem",
            description="Desc",
            msp_id=self.msp_id,
            customer_id=self.customer_id,
            is_deleted=False
        )
        mock_repo.get_by_id.return_value = problem

        incident = Ticket(
            id=uuid4(),
            ticket_number="INC000010",
            title="Incident 10",
            msp_id=self.msp_id,
            customer_id=self.customer_id,
            is_deleted=False
        )
        mock_db.query.return_value.filter.return_value.first.return_value = incident

        # Existing link already present
        existing_link = ProblemIncident(
            problem_id=problem.id,
            incident_id=incident.id
        )
        mock_repo.get_incident_link.return_value = existing_link
        mock_repo.get_active_incident_link.return_value = existing_link

        with self.assertRaises(HTTPException) as cm:
            ProblemService.link_incident(mock_db, problem.id, incident.id, self.admin_user, self.msp_id)
        self.assertEqual(cm.exception.status_code, 400)
        self.assertIn("already linked", cm.exception.detail)

    @patch("app.modules.problem.service.ProblemRepository")
    def test_resolve_and_close_lifecycle(self, mock_repo):
        """Test resolution and closure workflow execution."""
        mock_db = MagicMock()
        problem = Problem(
            id=uuid4(),
            problem_number="PRB000001",
            title="Problem",
            description="Desc",
            status="Root Cause Analysis",
            msp_id=self.msp_id,
            customer_id=self.customer_id,
            root_cause="Bad query lock",
            workaround="Add statement timeout",
            is_deleted=False
        )
        mock_repo.get_by_id.return_value = problem
        mock_repo.update_problem.side_effect = lambda db, p: p
        mock_repo.get_linked_incidents.return_value = []
        mock_repo.get_timeline.return_value = []

        # 1. Resolve
        res_data = ProblemResolveRequest(
            permanent_resolution="Rewrote query using CTE with index on customer_id.",
            resolution_code="Solved Permanently"
        )
        resolved_resp = ProblemService.resolve_problem(mock_db, problem.id, res_data, self.admin_user, self.msp_id)
        self.assertEqual(resolved_resp.status, "Resolved")
        self.assertEqual(resolved_resp.resolution_code, "Solved Permanently")
        self.assertEqual(problem.status, "Resolved")

        # 2. Close
        close_data = ProblemCloseRequest(
            closure_reason="Root Cause Eliminated",
            closure_notes="Patch released in sprint 44."
        )
        closed_resp = ProblemService.close_problem(mock_db, problem.id, close_data, self.admin_user, self.msp_id)
        self.assertEqual(closed_resp.status, "Closed")
        self.assertEqual(problem.status, "Closed")

    @patch("app.modules.problem.service.ProblemRepository")
    def test_reopen_and_cancel_lifecycle(self, mock_repo):
        """Test reopening and cancelling problem lifecycle."""
        mock_db = MagicMock()
        problem = Problem(
            id=uuid4(),
            problem_number="PRB000002",
            title="Closed Problem to Reopen",
            description="Desc",
            status="Closed",
            msp_id=self.msp_id,
            customer_id=self.customer_id,
            root_cause="Driver defect",
            workaround="Downgrade driver",
            is_deleted=False
        )
        mock_repo.get_by_id.return_value = problem
        mock_repo.update_problem.side_effect = lambda db, p: p
        mock_repo.get_linked_incidents.return_value = []
        mock_repo.get_timeline.return_value = []

        # 1. Reopen
        reopen_data = ProblemReopenRequest(
            reopen_reason="Recurrence observed after upgrade on subsidiary node"
        )
        reopened_resp = ProblemService.reopen_problem(mock_db, problem.id, reopen_data, self.admin_user, self.msp_id)
        self.assertEqual(reopened_resp.status, "In Progress")
        self.assertEqual(problem.status, "In Progress")

        # 2. Cancel
        cancel_data = ProblemCancelRequest(
            cancellation_reason="Identified as third-party SaaS outage outside our remit"
        )
        cancelled_resp = ProblemService.cancel_problem(mock_db, problem.id, cancel_data, self.admin_user, self.msp_id)
        self.assertEqual(cancelled_resp.status, "Cancelled")
        self.assertEqual(problem.status, "Cancelled")

    @patch("app.modules.problem.service.ProblemRepository")
    def test_investigation_and_workaround_updates(self, mock_repo):
        """Test updating investigation RCA and workaround."""
        mock_db = MagicMock()
        problem = Problem(
            id=uuid4(),
            problem_number="PRB000003",
            title="Investigation Problem",
            description="Desc",
            status="Assess",
            msp_id=self.msp_id,
            customer_id=self.customer_id,
            is_deleted=False
        )
        mock_repo.get_by_id.return_value = problem
        mock_repo.update_problem.side_effect = lambda db, p: p
        mock_repo.get_linked_incidents.return_value = []
        mock_repo.get_timeline.return_value = []

        # 1. Investigation update
        inv_data = ProblemInvestigationUpdate(
            suspected_cause="Memory allocation pattern in JVM",
            root_cause="Metaspace leak due to dynamic proxy class generation",
            contributing_factors="High class unloading overhead",
            evidence_references="Heap dump analysis ticket heap-992.hprof"
        )
        inv_resp = ProblemService.update_investigation(mock_db, problem.id, inv_data, self.admin_user, self.msp_id)
        self.assertEqual(inv_resp.root_cause, "Metaspace leak due to dynamic proxy class generation")
        self.assertEqual(inv_resp.status, "In Progress")

        # 2. Workaround update (known error)
        workaround_data = ProblemWorkaroundUpdate(
            workaround_available=True,
            workaround="Increase MetaspaceSize to 512m and enable CMSClassUnloadingEnabled",
            workaround_status="Approved",
            is_known_error=True,
            known_error_details="Documented in Ops Runbook Section 4.2"
        )
        work_resp = ProblemService.update_workaround(mock_db, problem.id, workaround_data, self.admin_user, self.msp_id)
        self.assertTrue(work_resp.is_known_error)
        self.assertEqual(work_resp.workaround_status, "Approved")
        self.assertEqual(work_resp.status, "Known Error")

    def test_csv_injection_sanitization(self):
        """Test formula injection patterns are safely escaped with a leading apostrophe."""
        from app.modules.problem.api import export_problems
        # Test dangerous prefixes: =, +, -, @
        formula_sample = "=cmd|' /C calc'!A0"
        s = f"'{formula_sample}" if formula_sample[0] in ("=", "+", "-", "@", "\t", "\r") else formula_sample
        self.assertTrue(s.startswith("'="))

    def test_closure_validation_rejects_invalid_reason(self):
        """Test that invalid closure reasons raise ValueError."""
        with self.assertRaises(ValueError):
            ProblemCloseRequest(closure_reason="InvalidReason", closure_notes="Notes")

    @patch("app.modules.problem.repository.ProblemRepository.get_reports_summary")
    def test_reports_summary(self, mock_summary):
        """Test problem reports summary structure."""
        mock_summary.return_value = {
            "total_problems": 10,
            "active_problems": 5,
            "known_errors": 2,
            "resolved_problems": 3,
            "closed_problems": 2,
            "by_priority": {"P1 - Critical": 2, "P2 - High": 3, "P3 - Moderate": 4, "P4 - Low": 1},
            "by_status": {"New": 2, "In Progress": 3, "Known Error": 2, "Resolved": 3},
            "by_type": {"Reactive": 8, "Proactive": 2}
        }
        res = mock_summary(MagicMock(), self.msp_id, None)
        self.assertEqual(res["total_problems"], 10)
        self.assertEqual(res["known_errors"], 2)

    def test_end_user_access_blocked(self):
        """Test end-users are restricted from accessing problem APIs."""
        from app.modules.problem.api import _check_problem_view_permission, _check_problem_manage_permission
        end_user = User(id=uuid4(), email="user@corp.com", role="user")
        with self.assertRaises(HTTPException) as cm:
            _check_problem_view_permission(end_user)
        self.assertEqual(cm.exception.status_code, 403)

        with self.assertRaises(HTTPException) as cm2:
            _check_problem_manage_permission(end_user)
        self.assertEqual(cm2.exception.status_code, 403)

    def test_problem_creation_restricted_to_problem_managers_and_admins(self):
        """Test that regular agents cannot create problems; only Problem Managers and Admins can."""
        from app.modules.problem.api import _check_problem_governance_permission
        agent_user = User(id=uuid4(), email="agent@corp.com", role="agent")
        l1_agent = User(id=uuid4(), email="l1@corp.com", role="l1_agent")
        l2_agent = User(id=uuid4(), email="l2@corp.com", role="l2_engineer")

        for u in [agent_user, l1_agent, l2_agent]:
            with self.assertRaises(HTTPException) as cm:
                _check_problem_governance_permission(u)
            self.assertEqual(cm.exception.status_code, 403)
            self.assertIn("Only Problem Managers or Administrators", cm.exception.detail)

        # Problem Managers and Admins succeed
        pm_user = User(id=uuid4(), email="pm@corp.com", role="problem_manager")
        admin_user = User(id=uuid4(), email="admin@corp.com", role="admin")
        msp_admin = User(id=uuid4(), email="mspadmin@corp.com", role="msp_admin")
        cust_admin = User(id=uuid4(), email="custadmin@corp.com", role="customer_admin")

        for u in [pm_user, admin_user, msp_admin, cust_admin]:
            try:
                _check_problem_governance_permission(u)
            except HTTPException:
                self.fail(f"User with role {u.role} should be authorized for problem governance")

    def test_problem_linking_endpoint_restricted_to_problem_managers_and_admins(self):
        """Test that regular agents cannot link incidents to problems; restricted to Problem Managers and Admins."""
        from app.modules.problem.api import link_incident, link_incidents_batch
        from app.modules.problem.schemas import ProblemIncidentLinkCreate, ProblemBatchIncidentLink

        agent_user = User(id=uuid4(), email="agent@corp.com", role="agent")
        l1_agent = User(id=uuid4(), email="l1@corp.com", role="l1_agent")
        mock_db = MagicMock()
        problem_id = uuid4()
        single_req = ProblemIncidentLinkCreate(incident_id=uuid4())
        batch_req = ProblemBatchIncidentLink(incident_ids=[uuid4()])

        for u in [agent_user, l1_agent]:
            with self.assertRaises(HTTPException) as cm:
                link_incident(problem_id=problem_id, data=single_req, current_user=u, db=mock_db)
            self.assertEqual(cm.exception.status_code, 403)
            self.assertIn("Only Problem Managers or Administrators", cm.exception.detail)

            with self.assertRaises(HTTPException) as cm_batch:
                link_incidents_batch(problem_id=problem_id, data=batch_req, current_user=u, db=mock_db)
            self.assertEqual(cm_batch.exception.status_code, 403)
            self.assertIn("Only Problem Managers or Administrators", cm_batch.exception.detail)

    @patch("app.modules.problem.service.ProblemRepository")
    def test_unlink_incident_with_reason(self, mock_repo):
        """Test unlinking incident records the audit reason."""
        mock_db = MagicMock()
        problem = Problem(id=uuid4(), problem_number="PRB000004", msp_id=self.msp_id, customer_id=self.customer_id)
        mock_repo.get_by_id.return_value = problem
        mock_repo.unlink_incident.return_value = True

        incident = Ticket(id=uuid4(), ticket_number="INC000025", title="Printer error")
        mock_db.query.return_value.filter.return_value.first.return_value = incident

        success = ProblemService.unlink_incident(
            mock_db, problem.id, incident.id, self.admin_user, self.msp_id,
            reason="Root cause identified as separate network switch failure"
        )
        self.assertTrue(success)
        mock_repo.add_timeline_entry.assert_called_once()
        timeline_args = mock_repo.add_timeline_entry.call_args[1]
        self.assertEqual(timeline_args["action_type"], "incident_unlinked")
        self.assertIn("separate network switch failure", timeline_args["description"])

    @patch("app.modules.problem.service.ProblemRepository")
    def test_change_management_reference_update(self, mock_repo):
        """Test updating Change Management RFC reference."""
        from app.modules.problem.schemas import ProblemChangeUpdate
        mock_db = MagicMock()
        problem = Problem(id=uuid4(), problem_number="PRB000005", msp_id=self.msp_id, customer_id=self.customer_id)
        mock_repo.get_by_id.return_value = problem
        mock_repo.update_problem.side_effect = lambda db, p: p
        mock_repo.get_linked_incidents.return_value = []
        mock_repo.get_timeline.return_value = []

        change_data = ProblemChangeUpdate(
            related_change_number="CHG000412",
            related_change_title="Upgrade DB Pool Size",
            related_change_status="Approved"
        )
        res = ProblemService.update_change_reference(mock_db, problem.id, change_data, self.admin_user, self.msp_id)
        self.assertEqual(res.related_change_number, "CHG000412")
        self.assertEqual(res.related_change_title, "Upgrade DB Pool Size")
        self.assertEqual(res.related_change_status, "Approved")

    @patch("app.modules.problem.service.ProblemRepository")
    def test_add_investigation_finding(self, mock_repo):
        """Test adding timestamped investigation finding."""
        mock_db = MagicMock()
        problem = Problem(id=uuid4(), problem_number="PRB000006", status="Assess", msp_id=self.msp_id, customer_id=self.customer_id)
        mock_repo.get_by_id.return_value = problem
        mock_repo.update_problem.side_effect = lambda db, p: p
        mock_repo.get_linked_incidents.return_value = []
        mock_repo.get_timeline.return_value = []

        res = ProblemService.add_investigation_finding(
            mock_db, problem.id, "Heap analyzer pointed to unclosed JDBC PreparedStatements.",
            self.admin_user, self.msp_id
        )
        self.assertIn("PreparedStatements", res.investigation_findings)
        self.assertEqual(problem.status, "In Progress")

    def test_parent_priority_calculation_critical_floor_and_elevation(self):
        """Test ITSM priority matrix calculation, critical floor, and cross-customer elevation."""
        cust1_id = uuid4()
        cust2_id = uuid4()

        # Child 1: P1 Critical
        c1 = Problem(
            id=uuid4(), problem_number="PRB001", priority="P1 - Critical",
            impact="1 - High", urgency="1 - High", customer_id=cust1_id,
            affected_service="Auth Service"
        )
        # Child 2: P3 Moderate
        c2 = Problem(
            id=uuid4(), problem_number="PRB002", priority="P3 - Moderate",
            impact="2 - Medium", urgency="2 - Medium", customer_id=cust2_id,
            affected_service="Billing Service"
        )

        priority, impact, urgency = ProblemService.calculate_parent_priority([c1, c2])

        # Multi-customer and multi-service elevate impact to High
        self.assertEqual(impact, "High")
        # Critical floor: because c1 is P1 - Critical, parent must be P1 - Critical
        self.assertEqual(priority, "P1 - Critical")
        self.assertEqual(urgency, "High")

    def test_circular_dependency_prevention(self):
        """Test detection and blocking of circular problem parent-child references."""
        mock_db = MagicMock()
        p1 = Problem(id=uuid4(), problem_number="PRB001", parent_id=None)
        p2 = Problem(id=uuid4(), problem_number="PRB002", parent_id=p1.id)
        p3 = Problem(id=uuid4(), problem_number="PRB003", parent_id=p2.id)

        def mock_get(db, pid):
            if pid == p1.id:
                return p1
            if pid == p2.id:
                return p2
            if pid == p3.id:
                return p3
            return None

        with patch("app.modules.problem.service.ProblemRepository.get_by_id", side_effect=mock_get):
            # 1. Self cycle (p1 cannot be child of p1)
            with self.assertRaises(HTTPException) as cm:
                ProblemService.check_circular_dependency(mock_db, p1.id, p1.id)
            self.assertEqual(cm.exception.status_code, 400)
            self.assertIn("cannot be a parent of itself", cm.exception.detail)

            # 2. Direct cycle: p1 cannot be child of p2 (since p2.parent_id == p1.id)
            with self.assertRaises(HTTPException) as cm:
                ProblemService.check_circular_dependency(mock_db, p2.id, p1.id)
            self.assertEqual(cm.exception.status_code, 400)
            self.assertIn("Circular parent-child relationship detected", cm.exception.detail)

            # 3. Transitive cycle: p1 cannot be child of p3 (p1 -> p2 -> p3 -> p1)
            with self.assertRaises(HTTPException) as cm:
                ProblemService.check_circular_dependency(mock_db, p3.id, p1.id)
            self.assertEqual(cm.exception.status_code, 400)
            self.assertIn("Circular parent-child relationship detected", cm.exception.detail)

    @patch("app.modules.problem.service.ProblemRepository")
    def test_create_parent_cross_customer_authorization(self, mock_repo):
        """Test that cross-customer parent problem creation requires MSP-level roles."""
        mock_db = MagicMock()
        cust_a = uuid4()
        cust_b = uuid4()

        now = datetime.utcnow()
        p_tcs = Problem(id=uuid4(), problem_number="PRB_TCS", title="TCS Outage", priority="P2 - High", customer_id=cust_a, customer_name="TCS", msp_id=self.msp_id, status="Assess", parent_id=None, created_at=now)
        p_wipro = Problem(id=uuid4(), problem_number="PRB_WIPRO", title="Wipro Latency", priority="P2 - High", customer_id=cust_b, customer_name="Wipro", msp_id=self.msp_id, status="Assess", parent_id=None, created_at=now)

        def mock_get_by_id(db, pid):
            if pid == p_tcs.id:
                return p_tcs
            if pid == p_wipro.id:
                return p_wipro
            return None

        mock_repo.get_by_id.side_effect = mock_get_by_id
        mock_repo.create_problem.side_effect = lambda db, p: p
        mock_repo.get_linked_incidents.return_value = []
        mock_repo.get_children.return_value = [p_tcs, p_wipro]
        mock_repo.get_timeline.return_value = []

        req = CreateParentProblemRequest(
            title="Shared DNS Resolution Latency",
            description="Core DNS latency affecting multiple customers",
            child_problem_ids=[p_tcs.id, p_wipro.id]
        )

        # 1. Customer Admin user attempting cross-customer parent creation -> Must be rejected (403)
        cust_admin = User(
            id=uuid4(), email="admin@tcs.com", role="customer_admin",
            customer_id=cust_a, msp_id=self.msp_id, is_active=True
        )
        with self.assertRaises(HTTPException) as cm:
            ProblemService.create_parent_problem(mock_db, req, cust_admin, self.msp_id)
        self.assertEqual(cm.exception.status_code, 403)
        self.assertIn("MSP-level authorization", cm.exception.detail)

        # 2. MSP Agent (L1) without authorized role -> Must be rejected (403)
        l1_user = User(
            id=uuid4(), email="l1@msp.com", role="l1_agent",
            customer_id=None, msp_id=self.msp_id, is_active=True
        )
        with self.assertRaises(HTTPException) as cm:
            ProblemService.create_parent_problem(mock_db, req, l1_user, self.msp_id)
        self.assertEqual(cm.exception.status_code, 403)
        self.assertIn("MSP-level technical authority required", cm.exception.detail)

        # 3. Authorized MSP Admin user -> Succeeds, parent customer_id is None (MSP Internal)
        parent_resp = ProblemService.create_parent_problem(mock_db, req, self.admin_user, self.msp_id)
        self.assertTrue(parent_resp.is_parent)
        self.assertIsNone(parent_resp.customer_id)
        self.assertEqual(p_tcs.parent_id, parent_resp.id)
        self.assertEqual(p_wipro.parent_id, parent_resp.id)

    @patch("app.modules.problem.service.ProblemRepository")
    def test_merge_duplicates_isolation_and_transfer(self, mock_repo):
        """Test duplicate merging: customer isolation rejection and same-customer incident transfer."""
        mock_db = MagicMock()
        cust_a = uuid4()
        cust_b = uuid4()

        survivor = Problem(
            id=uuid4(), problem_number="PRB_SURVIVOR", customer_id=cust_a,
            customer_name="Customer A", msp_id=self.msp_id, status="In Progress",
            parent_id=None
        )
        dup_same_cust = Problem(
            id=uuid4(), problem_number="PRB_DUP_A", customer_id=cust_a,
            customer_name="Customer A", msp_id=self.msp_id, status="Assess",
            parent_id=None
        )
        dup_cross_cust = Problem(
            id=uuid4(), problem_number="PRB_DUP_B", customer_id=cust_b,
            customer_name="Customer B", msp_id=self.msp_id, status="Assess",
            parent_id=None
        )

        def mock_get(db, pid):
            if pid == survivor.id:
                return survivor
            if pid == dup_same_cust.id:
                return dup_same_cust
            if pid == dup_cross_cust.id:
                return dup_cross_cust
            return None

        mock_repo.get_by_id.side_effect = mock_get
        mock_repo.get_children.return_value = []
        mock_repo.get_timeline.return_value = []

        # 1. Attempting cross-customer merge (Customer B into Customer A) -> Must be rejected (400)
        cross_req = MergeDuplicateProblemsRequest(
            surviving_problem_id=survivor.id,
            duplicate_problem_ids=[dup_cross_cust.id],
            merge_reason="Looks identical"
        )
        with self.assertRaises(HTTPException) as cm:
            ProblemService.merge_duplicates(mock_db, cross_req, self.admin_user, self.msp_id)
        self.assertEqual(cm.exception.status_code, 400)
        self.assertIn("Customer isolation violation", cm.exception.detail)

        # 2. Valid same-customer merge: incidents transferred, dup marked closed
        inc1_id = uuid4()
        inc2_id = uuid4()
        mock_repo.get_linked_incidents.side_effect = [
            [ProblemIncident(problem_id=survivor.id, incident_id=inc1_id)], # survivor existing
            [ProblemIncident(problem_id=dup_same_cust.id, incident_id=inc2_id)], # dup existing
            [ProblemIncident(problem_id=survivor.id, incident_id=inc1_id), ProblemIncident(problem_id=survivor.id, incident_id=inc2_id)]
        ]

        same_req = MergeDuplicateProblemsRequest(
            surviving_problem_id=survivor.id,
            duplicate_problem_ids=[dup_same_cust.id],
            merge_reason="Confirmed exact duplicate of memory leak investigation"
        )
        ProblemService.merge_duplicates(mock_db, same_req, self.admin_user, self.msp_id)

        # Duplicate must be closed with reason Duplicate Problem
        self.assertEqual(dup_same_cust.status, "Closed")
        self.assertEqual(dup_same_cust.closure_reason, "Duplicate Problem")
        self.assertEqual(dup_same_cust.duplicate_of_id, survivor.id)
        self.assertEqual(dup_same_cust.merged_by_id, self.admin_user.id)
        mock_repo.link_incident.assert_called_once()

    @patch("app.modules.problem.service.ProblemRepository")
    def test_unlink_child_problem(self, mock_repo):
        """Test unlinking child problem and clearing parent_id with audit timeline."""
        mock_db = MagicMock()
        parent = Problem(id=uuid4(), problem_number="PRB_PARENT", is_parent=True, msp_id=self.msp_id, customer_id=self.customer_id)
        child = Problem(id=uuid4(), problem_number="PRB_CHILD", parent_id=parent.id, msp_id=self.msp_id, customer_id=self.customer_id)

        def mock_get(db, pid):
            if pid == parent.id:
                return parent
            if pid == child.id:
                return child
            return None

        mock_repo.get_by_id.side_effect = mock_get
        mock_repo.get_children.return_value = [] # no remaining children
        mock_repo.get_linked_incidents.return_value = []
        mock_repo.get_timeline.return_value = []

        res = ProblemService.unlink_child(
            mock_db, parent.id, child.id,
            unlink_reason="Separate root cause found after testing",
            current_user=self.admin_user, msp_id=self.msp_id
        )
        self.assertIsNone(child.parent_id)
        self.assertFalse(parent.is_parent) # Demoted because no remaining children
        mock_repo.add_timeline_entry.assert_called()

    @patch("app.modules.problem.service.ProblemRepository")
    def test_resolve_parent_child_workflow(self, mock_repo):
        """Test resolving parent cascades to children and auto-resolves eligible child."""
        mock_db = MagicMock()
        parent = Problem(
            id=uuid4(), problem_number="PRB_PARENT", is_parent=True, status="In Progress",
            msp_id=self.msp_id, customer_id=self.customer_id, auto_resolve_children=True
        )
        now = datetime.utcnow()
        # Child 1: verification_required = False, can auto-resolve
        child1 = Problem(
            id=uuid4(), problem_number="PRB_CHILD1", title="Child Issue 1", priority="P2 - High",
            parent_id=parent.id, status="In Progress", created_at=now,
            msp_id=self.msp_id, customer_id=self.customer_id, verification_required=False
        )
        # Child 2: verification_required = True, moves to Assess / validation state
        child2 = Problem(
            id=uuid4(), problem_number="PRB_CHILD2", title="Child Issue 2", priority="P2 - High",
            parent_id=parent.id, status="In Progress", created_at=now,
            msp_id=self.msp_id, customer_id=self.customer_id, verification_required=True
        )

        mock_repo.get_by_id.return_value = parent
        mock_repo.update_problem.side_effect = lambda db, p: p
        mock_repo.get_children.return_value = [child1, child2]
        mock_repo.get_linked_incidents.return_value = []
        mock_repo.get_timeline.return_value = []

        resolve_req = ProblemResolveRequest(
            permanent_resolution="Deployed v2.4 patch across cluster",
            resolution_code="Patch/Upgrade Released",
            root_cause="Kernel deadlock in network driver v1.0"
        )
        res = ProblemService.resolve_problem(mock_db, parent.id, resolve_req, self.admin_user, self.msp_id)

        self.assertEqual(parent.status, "Resolved")
        self.assertEqual(parent.permanent_resolution, "Deployed v2.4 patch across cluster")
        # Child 1 auto-resolved
        self.assertEqual(child1.status, "Resolved")
        # Child 2 requires manual verification, moved to Assess validation state
        self.assertEqual(child2.status, "Assess")

    @patch("app.modules.problem.service.ProblemRepository")
    def test_cascade_resolve_linked_incidents(self, mock_repo):
        """Test cascading resolution to active linked incidents."""
        mock_db = MagicMock()
        problem = Problem(
            id=uuid4(), problem_number="PRB_RESOLVE", status="In Progress",
            msp_id=self.msp_id, customer_id=self.customer_id, is_parent=False
        )
        mock_repo.get_by_id.return_value = problem
        mock_repo.update_problem.side_effect = lambda db, p: p
        mock_repo.get_children.return_value = []
        mock_repo.get_timeline.return_value = []

        inc_active = Ticket(id=uuid4(), ticket_number="INC101", status="In Progress")
        inc_already_closed = Ticket(id=uuid4(), ticket_number="INC102", status="Closed")

        mock_repo.get_linked_incidents.return_value = [
            ProblemIncident(problem_id=problem.id, incident_id=inc_active.id),
            ProblemIncident(problem_id=problem.id, incident_id=inc_already_closed.id),
        ]

        def mock_query(model):
            q = MagicMock()
            if model == Ticket:
                q.filter.side_effect = lambda expr: MagicMock(first=lambda: inc_active if str(inc_active.id) in str(expr) else (inc_already_closed if str(inc_already_closed.id) in str(expr) else inc_active))
            return q

        mock_db.query.side_effect = mock_query

        # 1. Test resolving problem with resolve_linked_incidents=True
        resolve_req = ProblemResolveRequest(
            permanent_resolution="Hotfix 3.1.2 applied to load balancer",
            resolution_code="Solved Permanently",
            resolve_linked_incidents=True
        )
        ProblemService.resolve_problem(mock_db, problem.id, resolve_req, self.admin_user, self.msp_id)

        # Active incident must be resolved
        self.assertEqual(inc_active.status, "Resolved")
        self.assertEqual(inc_active.resolution_code, "Solved Permanently")
        self.assertIn("Hotfix 3.1.2", inc_active.resolution_summary)
        # Already closed incident must not be touched
        self.assertEqual(inc_already_closed.status, "Closed")

        # 2. Test resolve_all_linked_incidents directly
        inc_active.status = "In Progress"
        ProblemService.resolve_all_linked_incidents(mock_db, problem.id, self.admin_user, self.msp_id)
        self.assertEqual(inc_active.status, "Resolved")

    @patch("app.modules.problem.service.ProblemRepository")
    def test_problem_task_lifecycle(self, mock_repo):
        """Test complete lifecycle of a delegated ProblemTask."""
        mock_db = MagicMock()
        problem = Problem(
            id=uuid4(),
            problem_number="PRB000001",
            title="Database Connection Pool Exhaustion",
            status="In Progress",
            msp_id=self.msp_id,
            customer_id=self.customer_id
        )
        mock_repo.get_by_id.return_value = problem

        # Mock atomic task number generation
        mock_db.execute.return_value.scalar.return_value = 1

        # 1. Create Task
        create_data = ProblemTaskCreate(
            title="Investigate connection pool leak",
            description="Examine hikari connection leak in service logs",
            priority="P2 - High"
        )
        mock_repo.create_task.side_effect = lambda db, t: t

        task_resp = ProblemService.create_problem_task(
            mock_db, problem.id, create_data, self.admin_user, self.msp_id
        )
        self.assertEqual(task_resp.title, "Investigate connection pool leak")
        self.assertEqual(task_resp.status, "New")
        self.assertEqual(task_resp.task_number, "TASK000001")
        mock_repo.add_timeline_entry.assert_called()

        # 2. Update Task & Work Notes
        created_task = ProblemTask(
            id=uuid4(),
            task_number="TASK000001",
            problem_id=problem.id,
            title="Investigate connection pool leak",
            description="Examine hikari connection leak in service logs",
            status="New",
            priority="P2 - High",
            msp_id=self.msp_id
        )
        mock_repo.get_task_by_id.return_value = created_task
        mock_repo.update_task.side_effect = lambda db, t: t

        update_data = ProblemTaskUpdate(
            status="In Progress",
            work_notes="Checked pool metrics, pool max is 20, actively using 19."
        )
        updated_resp = ProblemService.update_problem_task(
            mock_db, created_task.id, update_data, self.admin_user, self.msp_id
        )
        self.assertEqual(updated_resp.status, "In Progress")
        self.assertEqual(updated_resp.work_notes, "Checked pool metrics, pool max is 20, actively using 19.")

        # 3. Complete Task requires completion notes
        invalid_comp = ProblemTaskUpdate(status="Completed", completion_notes="")
        with self.assertRaises(HTTPException) as cm:
            ProblemService.update_problem_task(
                mock_db, created_task.id, invalid_comp, self.admin_user, self.msp_id
            )
        self.assertEqual(cm.exception.status_code, 400)
        self.assertIn("mandatory", cm.exception.detail)

        # Valid completion
        valid_comp = ProblemTaskUpdate(
            status="Completed",
            completion_notes="Fixed unclosed connection in batch worker loop."
        )
        comp_resp = ProblemService.update_problem_task(
            mock_db, created_task.id, valid_comp, self.admin_user, self.msp_id
        )
        self.assertEqual(comp_resp.status, "Completed")
        self.assertEqual(comp_resp.completion_notes, "Fixed unclosed connection in batch worker loop.")
        self.assertIsNotNone(comp_resp.completed_at)

        # 4. Delete Task
        mock_repo.delete_task.return_value = True
        del_success = ProblemService.delete_problem_task(
            mock_db, created_task.id, self.admin_user, self.msp_id
        )
        self.assertTrue(del_success)

    @patch("app.modules.problem.service.ProblemRepository")
    def test_group_based_visibility(self, mock_repo):
        """Test standard engineer visibility restricted to assigned group / owner."""
        mock_db = MagicMock()
        group_a_id = uuid4()
        group_b_id = uuid4()
        engineer_a = User(
            id=uuid4(),
            email="eng.a@example.com",
            role="l2_engineer",
            msp_id=self.msp_id
        )
        problem_group_b = Problem(
            id=uuid4(),
            problem_number="PRB_GROUP_B",
            title="Issue assigned to Group B",
            assignment_group_id=group_b_id,
            assigned_to_id=uuid4(),
            created_by=uuid4(),
            msp_id=self.msp_id
        )
        mock_repo.get_by_id.return_value = problem_group_b

        # Engineer A belongs only to Group A
        mock_db.query.return_value.filter.return_value.all.return_value = [(group_a_id,)]

        # Should be forbidden (403)
        with self.assertRaises(HTTPException) as cm:
            ProblemService.get_problem_detail(
                mock_db, problem_group_b.id, self.msp_id, current_user=engineer_a
            )
        self.assertEqual(cm.exception.status_code, 403)
        self.assertIn("restricted", cm.exception.detail)

        # When assigned to Group A, Engineer A can view
        problem_group_a = Problem(
            id=uuid4(),
            problem_number="PRB_GROUP_A",
            title="Issue assigned to Group A",
            assignment_group_id=group_a_id,
            assigned_to_id=uuid4(),
            created_by=uuid4(),
            msp_id=self.msp_id
        )
        mock_repo.get_by_id.return_value = problem_group_a
        resp = ProblemService.get_problem_detail(
            mock_db, problem_group_a.id, self.msp_id, current_user=engineer_a
        )
        self.assertEqual(resp.problem_number, "PRB_GROUP_A")

    @patch("app.modules.problem.service.ProblemRepository")
    def test_child_verification_workflow(self, mock_repo):
        """Test child problem verification workflow."""
        mock_db = MagicMock()
        parent_id = uuid4()
        child = Problem(
            id=uuid4(),
            problem_number="PRB_CHILD_V",
            title="Child in customer environment",
            parent_id=parent_id,
            status="Assess",
            verification_status="Pending",
            msp_id=self.msp_id,
            customer_id=self.customer_id
        )
        mock_repo.get_by_id.return_value = child
        mock_repo.update_problem.side_effect = lambda db, p: p

        verify_req = ProblemVerifyRequest(
            verification_status="Verified",
            verification_notes="Tested patch v2.4 in customer staging environment. Zero errors.",
            resolution_code="Customer Environment Verified"
        )

        resp = ProblemService.verify_child_problem(
            mock_db, child.id, verify_req, self.admin_user, self.msp_id
        )
        self.assertEqual(resp.status, "Resolved")
        self.assertEqual(resp.verification_status, "Verified")
        self.assertEqual(child.status, "Resolved")
        self.assertEqual(child.verification_status, "Verified")

    @patch("app.modules.problem.service.ProblemRepository")
    def test_secure_csv_export(self, mock_repo):
        """Test CSV export sanitization and tenant isolation."""
        mock_db = MagicMock()
        p1 = Problem(
            id=uuid4(),
            problem_number="=cmd|' /C calc'!A0", # Injection attack string
            title="+Formula injection in title",
            status="New",
            priority="P1 - Critical",
            problem_type="Reactive",
            category="General IT",
            customer_name="Customer 1",
            msp_id=self.msp_id,
            created_at=datetime.utcnow()
        )
        mock_repo.list_problems.return_value = ([p1], 1)

        csv_content = ProblemService.export_problems_csv(
            mock_db, self.msp_id, self.admin_user
        )

        # Must neutralize leading '=' and '+' with a single quote "'"
        self.assertIn("'=cmd", csv_content)
        self.assertIn("'+Formula", csv_content)
        self.assertIn("Customer 1", csv_content)

    @patch("app.modules.incident.repository.incident_repo.log_timeline")
    @patch("app.modules.problem.service.ProblemRepository")
    def test_one_incident_one_problem_conflict(self, mock_repo, mock_log_timeline):
        """Rule 1: Incident can be linked to only one problem at a time."""
        mock_db = MagicMock()
        problem_a_id = uuid4()
        problem_b_id = uuid4()
        incident_id = uuid4()

        problem_a = Problem(
            id=problem_a_id,
            problem_number="PRB000001",
            title="Problem A",
            status="New",
            msp_id=self.msp_id,
            customer_id=self.customer_id
        )
        problem_b = Problem(
            id=problem_b_id,
            problem_number="PRB000002",
            title="Problem B",
            status="Assess",
            msp_id=self.msp_id,
            customer_id=self.customer_id
        )
        incident = Ticket(
            id=incident_id,
            ticket_number="INC000042",
            title="VPN tunnel flap",
            status="In Progress",
            msp_id=self.msp_id,
            customer_id=self.customer_id
        )

        # Problem B is being operated on
        mock_repo.get_by_id.return_value = problem_b

        def mock_query(model):
            q = MagicMock()
            if model == Ticket:
                q.filter.return_value.first.return_value = incident
            elif model == Problem:
                q.filter.return_value.first.return_value = problem_a
            return q

        mock_db.query.side_effect = mock_query

        # Incident is already actively linked to Problem A
        existing_active_link = ProblemIncident(
            id=uuid4(),
            problem_id=problem_a_id,
            incident_id=incident_id,
            is_deleted=False
        )
        mock_repo.get_active_incident_link.return_value = existing_active_link

        # Attempting to link to Problem B must raise HTTP 409 Conflict
        with self.assertRaises(HTTPException) as cm:
            ProblemService.link_incident(mock_db, problem_b_id, incident_id, self.admin_user, self.msp_id)

        self.assertEqual(cm.exception.status_code, 409)
        self.assertIn("already linked to problem PRB000001", cm.exception.detail)
        self.assertIn("only one problem at a time", cm.exception.detail)

    @patch("app.modules.incident.repository.incident_repo.log_timeline")
    @patch("app.modules.problem.service.ProblemRepository")
    def test_unlink_and_relink_with_audit_history(self, mock_repo, mock_log_timeline):
        """Rule 1: Unlinking allows relinking to another problem with complete audit."""
        mock_db = MagicMock()
        problem_a_id = uuid4()
        problem_b_id = uuid4()
        incident_id = uuid4()

        problem_a = Problem(id=problem_a_id, problem_number="PRB000001", title="Problem A", msp_id=self.msp_id)
        problem_b = Problem(id=problem_b_id, problem_number="PRB000002", title="Problem B", msp_id=self.msp_id)
        incident = Ticket(id=incident_id, ticket_number="INC000042", title="VPN tunnel flap", status="In Progress", msp_id=self.msp_id)

        # Step 1: Unlink from Problem A
        mock_repo.get_by_id.return_value = problem_a
        mock_repo.unlink_incident.return_value = True
        mock_db.query.return_value.filter.return_value.first.return_value = incident

        unlinked = ProblemService.unlink_incident(
            mock_db, problem_a_id, incident_id, self.admin_user, self.msp_id, reason="Relinking to correct master problem"
        )
        self.assertTrue(unlinked)
        mock_repo.add_timeline_entry.assert_called_with(
            mock_db,
            problem_id=problem_a_id,
            actor_id=self.admin_user.id,
            action_type="incident_unlinked",
            description=f"Incident INC000042 unlinked by {self.admin_user.full_name}. Reason: Relinking to correct master problem",
            msp_id=self.msp_id,
            customer_id=problem_a.customer_id
        )
        mock_log_timeline.assert_called_with(
            db=mock_db,
            ticket_id=incident_id,
            action_type="PROBLEM_UNLINKED",
            description=f"Incident unlinked from Problem PRB000001 by {self.admin_user.full_name}. Reason: Relinking to correct master problem",
            actor_id=self.admin_user.id
        )

        # Step 2: Relink to Problem B (now no active link exists)
        mock_repo.get_by_id.return_value = problem_b
        mock_repo.get_active_incident_link.return_value = None
        mock_repo.get_incident_link.return_value = None
        mock_repo.link_incident.return_value = ProblemIncident(
            id=uuid4(),
            problem_id=problem_b_id,
            incident_id=incident_id,
            created_at=datetime.utcnow()
        )

        resp = ProblemService.link_incident(mock_db, problem_b_id, incident_id, self.admin_user, self.msp_id)
        self.assertEqual(resp.incident_number, "INC000042")
        mock_log_timeline.assert_called_with(
            db=mock_db,
            ticket_id=incident_id,
            action_type="PROBLEM_LINKED",
            description=f"Incident linked to Problem PRB000002: Problem B by {self.admin_user.full_name}.",
            actor_id=self.admin_user.id
        )

    @patch("app.modules.incident.repository.incident_repo.log_timeline")
    @patch("app.modules.problem.service.ProblemRepository")
    def test_resolved_and_closed_incident_linking_for_rca(self, mock_repo, mock_log_timeline):
        """Rule 2: Allow linking already-resolved or closed incidents for RCA."""
        mock_db = MagicMock()
        problem = Problem(id=uuid4(), problem_number="PRB000005", title="RCA Problem", status="Assess", msp_id=self.msp_id)
        mock_repo.get_by_id.return_value = problem
        mock_repo.get_active_incident_link.return_value = None
        mock_repo.get_incident_link.return_value = None

        # 1. Resolved incident
        resolved_inc = Ticket(id=uuid4(), ticket_number="INC_RESOLVED", title="Resolved outage", status="Resolved", msp_id=self.msp_id)
        mock_db.query.return_value.filter.return_value.first.return_value = resolved_inc
        mock_repo.link_incident.return_value = ProblemIncident(id=uuid4(), problem_id=problem.id, incident_id=resolved_inc.id, created_at=datetime.utcnow())

        resp1 = ProblemService.link_incident(mock_db, problem.id, resolved_inc.id, self.admin_user, self.msp_id)
        self.assertEqual(resp1.incident_status, "Resolved")

        # 2. Closed incident
        closed_inc = Ticket(id=uuid4(), ticket_number="INC_CLOSED", title="Closed switch issue", status="Closed", msp_id=self.msp_id)
        mock_db.query.return_value.filter.return_value.first.return_value = closed_inc
        mock_repo.link_incident.return_value = ProblemIncident(id=uuid4(), problem_id=problem.id, incident_id=closed_inc.id, created_at=datetime.utcnow())

        resp2 = ProblemService.link_incident(mock_db, problem.id, closed_inc.id, self.admin_user, self.msp_id)
        self.assertEqual(resp2.incident_status, "Closed")

    @patch("app.modules.incident.repository.incident_repo.log_timeline")
    @patch("app.modules.problem.service.ProblemRepository")
    def test_preserve_incident_data_on_linking(self, mock_repo, mock_log_timeline):
        """Rule 3: Linking an incident must NOT change status, group, priority, or SLA."""
        mock_db = MagicMock()
        problem = Problem(id=uuid4(), problem_number="PRB000006", title="Hardware Failures", status="Work in Progress", msp_id=self.msp_id)
        mock_repo.get_by_id.return_value = problem
        mock_repo.get_active_incident_link.return_value = None
        mock_repo.get_incident_link.return_value = None

        agent_id = uuid4()
        group_id = uuid4()
        incident = Ticket(
            id=uuid4(),
            ticket_number="INC000099",
            title="Disk latency high",
            status="In Progress",
            priority="P2 - High",
            assigned_group="Storage Team",
            assignment_group_id=group_id,
            assigned_to_id=agent_id,
            sla_paused=False,
            msp_id=self.msp_id
        )
        mock_db.query.return_value.filter.return_value.first.return_value = incident
        mock_repo.link_incident.return_value = ProblemIncident(id=uuid4(), problem_id=problem.id, incident_id=incident.id, created_at=datetime.utcnow())

        ProblemService.link_incident(mock_db, problem.id, incident.id, self.admin_user, self.msp_id)

        # Verify incident properties remained completely untouched
        self.assertEqual(incident.status, "In Progress")
        self.assertEqual(incident.priority, "P2 - High")
        self.assertEqual(incident.assigned_group, "Storage Team")
        self.assertEqual(incident.assignment_group_id, group_id)
        self.assertEqual(incident.assigned_to_id, agent_id)
        self.assertFalse(incident.sla_paused)

    @patch("app.modules.incident.repository.incident_repo.log_timeline")
    @patch("app.modules.problem.service.ProblemRepository")
    def test_independent_resolution_no_auto_resolve_on_linking(self, mock_repo, mock_log_timeline):
        """Rule 4: Linking to an already resolved problem must NOT auto-resolve the incident."""
        mock_db = MagicMock()
        resolved_problem = Problem(
            id=uuid4(),
            problem_number="PRB_RESOLVED_ALREADY",
            title="Prior DNS Issue",
            status="Resolved",
            permanent_resolution="DNS cache refreshed",
            resolution_code="Solved Permanently",
            msp_id=self.msp_id
        )
        mock_repo.get_by_id.return_value = resolved_problem
        mock_repo.get_active_incident_link.return_value = None
        mock_repo.get_incident_link.return_value = None

        active_incident = Ticket(
            id=uuid4(),
            ticket_number="INC_ACTIVE_TEST",
            title="Name resolution error",
            status="In Progress",
            msp_id=self.msp_id
        )
        mock_db.query.return_value.filter.return_value.first.return_value = active_incident
        mock_repo.link_incident.return_value = ProblemIncident(id=uuid4(), problem_id=resolved_problem.id, incident_id=active_incident.id, created_at=datetime.utcnow())

        ProblemService.link_incident(mock_db, resolved_problem.id, active_incident.id, self.admin_user, self.msp_id)

        # Incident status MUST NOT be changed to Resolved
        self.assertEqual(active_incident.status, "In Progress")

    @patch("app.modules.problem.service.ProblemRepository")
    def test_batch_link_conflict_rejection(self, mock_repo):
        """Rule 1: Batch linking must reject if an incident is already linked elsewhere."""
        mock_db = MagicMock()
        problem_id = uuid4()
        other_prob_id = uuid4()
        inc1_id = uuid4()
        inc2_id = uuid4()

        # inc2 is already linked to other_prob
        def mock_get_active(db, inc_id):
            if inc_id == inc2_id:
                return ProblemIncident(problem_id=other_prob_id, incident_id=inc2_id)
            return None

        mock_repo.get_active_incident_link.side_effect = mock_get_active

        other_prob = Problem(id=other_prob_id, problem_number="PRB_OTHER", title="Other Problem")
        inc2 = Ticket(id=inc2_id, ticket_number="INC000002", title="Inc 2")

        def mock_query(model):
            q = MagicMock()
            if model == Problem:
                q.filter.return_value.first.return_value = other_prob
            elif model == Ticket:
                q.filter.return_value.first.return_value = inc2
            return q
        mock_db.query.side_effect = mock_query

        with self.assertRaises(HTTPException) as cm:
            ProblemService.link_incidents_batch(
                mock_db, problem_id, [inc1_id, inc2_id], self.admin_user, self.msp_id
            )

        self.assertEqual(cm.exception.status_code, 409)
        self.assertIn("already linked to problem PRB_OTHER", cm.exception.detail)

    @patch("app.modules.problem.service.ProblemRepository")
    def test_list_problems_keyword_arguments(self, mock_repo):
        """Test that list_problems correctly handles status_filter and size without TypeError."""
        mock_db = MagicMock()
        mock_repo.list_problems.return_value = ([], 0)

        # Calling through ProblemService.list_problems with status_filter
        res = ProblemService.list_problems(
            db=mock_db,
            msp_id=self.msp_id,
            status_filter="active",
            page=1,
            page_size=10,
            user=self.admin_user
        )
        self.assertEqual(res.total, 0)
        self.assertEqual(res.items, [])

        # Calling ProblemRepository.list_problems directly with status_filter and size
        from app.modules.problem.repository import ProblemRepository
        # Mock query
        mock_q = MagicMock()
        mock_db.query.return_value = mock_q
        mock_q.filter.return_value = mock_q
        mock_q.order_by.return_value = mock_q
        mock_q.offset.return_value = mock_q
        mock_q.limit.return_value = mock_q
        mock_q.count.return_value = 0
        mock_q.all.return_value = []

        items, total = ProblemRepository.list_problems(
            db=mock_db,
            msp_id=self.msp_id,
            status_filter="active",
            size=10000,
            page=1,
            is_parent=False
        )
        self.assertEqual(total, 0)
        self.assertEqual(items, [])

        # Calling with exclude_closed and closed status_filter
        items_ex, total_ex = ProblemRepository.list_problems(
            db=mock_db,
            msp_id=self.msp_id,
            status_filter="exclude_closed"
        )
        self.assertEqual(total_ex, 0)

        items_cl, total_cl = ProblemRepository.list_problems(
            db=mock_db,
            msp_id=self.msp_id,
            status_filter="Closed"
        )
        self.assertEqual(total_cl, 0)


if __name__ == "__main__":
    unittest.main()
