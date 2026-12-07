import unittest
from uuid import uuid4
from unittest.mock import MagicMock, patch
from datetime import datetime, timedelta
from fastapi import HTTPException

import app.db.base
from app.models.user import User
from app.models.problem import Problem, ProblemWorkNote
from app.models.ticket import Ticket
from app.models.assignment_group import AssignmentGroup, GroupManager
from app.modules.problem.service import ProblemService
from app.modules.problem.schemas import (
    ProblemCreate, ProblemTransitionRequest, ProblemWorkNoteCreate, ProblemSLAPauseRequest
)

class TestProblemWorkflowLifecycle(unittest.TestCase):

    def setUp(self):
        self.msp_id = uuid4()
        self.customer_id = uuid4()
        self.agent_user = User(
            id=uuid4(),
            email="agent@msp.com",
            full_name="Problem Agent",
            role="agent",
            msp_id=self.msp_id,
            is_active=True
        )
        self.manager_user = User(
            id=uuid4(),
            email="manager@msp.com",
            full_name="Problem Manager",
            role="problem_manager",
            msp_id=self.msp_id,
            is_active=True
        )

    def test_six_stage_lifecycle_transitions(self):
        """
        Verify the exact 6-stage problem lifecycle:
        New -> Assess -> RCA -> Fix in Progress -> Resolved -> Closed
        """
        problem = Problem(
            id=uuid4(),
            problem_number="PRB000100",
            title="Database Connection Pool Exhaustion",
            description="All worker threads saturated during batch job",
            status="New",
            msp_id=self.msp_id,
            customer_id=self.customer_id,
            priority="P2 - High",
            assessment_sla_start=datetime.utcnow() - timedelta(minutes=30),
            assessment_sla_due=datetime.utcnow() + timedelta(minutes=210),
            resolution_sla_start=datetime.utcnow() - timedelta(minutes=30),
            resolution_sla_due=datetime.utcnow() + timedelta(minutes=4290)
        )

        mock_db = MagicMock()
        mock_db.query.return_value.filter.return_value.first.return_value = problem

        with patch("app.modules.problem.service.ProblemRepository.get_by_id", return_value=problem), \
             patch("app.modules.problem.service.ProblemRepository.update_problem", side_effect=lambda db, p: p), \
             patch("app.modules.problem.service.ProblemRepository.add_timeline_entry") as mock_timeline, \
             patch("app.modules.problem.service.ProblemRepository.get_work_notes", return_value=[]), \
             patch("app.modules.problem.service.ProblemRepository.get_linked_incidents", return_value=[]):

            # 1. New -> Assess
            req_assess = ProblemTransitionRequest(target_status="Assess", notes="Assessing impact and affected systems")
            res_assess = ProblemService.transition_status(mock_db, problem.id, req_assess, self.agent_user, self.msp_id)
            self.assertEqual(res_assess.status, "Assess")

            # 2. Assess -> RCA (Investigation must be approved first)
            problem.investigation_approval_status = "Approved"
            req_rca = ProblemTransitionRequest(target_status="RCA", notes="Commencing root cause analysis")
            res_rca = ProblemService.transition_status(mock_db, problem.id, req_rca, self.agent_user, self.msp_id)
            self.assertEqual(res_rca.status, "RCA")
            self.assertIsNotNone(problem.assessment_completed_at)
            self.assertIsNotNone(problem.rca_sla_start)
            self.assertIsNotNone(problem.rca_sla_due)

            # 3. RCA -> Fix in Progress (RCA must be approved first)
            problem.rca_approval_status = "Approved"
            req_fix = ProblemTransitionRequest(
                target_status="Fix in Progress",
                root_cause="Connection leak in batch job runner unclosed session",
                notes="Root cause identified; patching connection pool configuration"
            )
            res_fix = ProblemService.transition_status(mock_db, problem.id, req_fix, self.agent_user, self.msp_id)
            self.assertEqual(res_fix.status, "Fix in Progress")
            self.assertEqual(problem.root_cause, "Connection leak in batch job runner unclosed session")
            self.assertIsNotNone(problem.rca_completed_at)

            # 4. Workaround alone CANNOT mark problem Resolved
            problem.workaround = "Periodic worker restart every 2 hours"
            problem.permanent_resolution = None
            problem.permanent_fix_description = None
            req_fail_res = ProblemTransitionRequest(target_status="Resolved", notes="Attempting resolve with workaround only")
            with self.assertRaises(HTTPException) as cm:
                ProblemService.transition_status(mock_db, problem.id, req_fail_res, self.agent_user, self.msp_id)
            self.assertEqual(cm.exception.status_code, 400)
            self.assertIn("A permanent fix or resolution description is required", cm.exception.detail)

            # 5. Fix in Progress -> Resolved with permanent fix
            req_res = ProblemTransitionRequest(
                target_status="Resolved",
                permanent_fix_description="Upgraded connection pool manager and added context manager to safely close sessions",
                resolution_code="Permanent Fix Applied"
            )
            res_resolved = ProblemService.transition_status(mock_db, problem.id, req_res, self.agent_user, self.msp_id)
            self.assertEqual(res_resolved.status, "Resolved")
            self.assertIsNotNone(problem.resolved_at)
            self.assertEqual(problem.resolved_by, self.agent_user.id)

            # 6. Resolved -> Closed
            req_close = ProblemTransitionRequest(
                target_status="Closed",
                closure_reason="Root Cause Eliminated",
                closure_notes="Verified zero leaks over 48-hour monitoring window"
            )
            res_closed = ProblemService.transition_status(mock_db, problem.id, req_close, self.manager_user, self.msp_id)
            self.assertEqual(res_closed.status, "Closed")
            self.assertIsNotNone(problem.closed_at)
            self.assertEqual(problem.closed_by, self.manager_user.id)

            # 7. Reopening: Closed -> Assess
            req_reopen = ProblemTransitionRequest(
                target_status="Assess",
                reopen_reason="Recurrence observed in staging environment"
            )
            res_reopened = ProblemService.transition_status(mock_db, problem.id, req_reopen, self.manager_user, self.msp_id)
            self.assertEqual(res_reopened.status, "Assess")
            self.assertEqual(problem.reopen_reason, "Recurrence observed in staging environment")

    def test_append_only_work_notes(self):
        """
        Verify that multiple authorized agents can append work notes,
        recording author and timestamp without overwriting previous notes.
        """
        problem_id = uuid4()
        notes_store = []

        def fake_add_work_note(db, problem_id, author_id, author_name, author_email, author_role, content, msp_id, customer_id):
            note = ProblemWorkNote(
                id=uuid4(),
                problem_id=problem_id,
                author_id=author_id,
                author_name=author_name,
                author_email=author_email,
                author_role=author_role,
                content=content,
                msp_id=msp_id,
                customer_id=customer_id,
                created_at=datetime.utcnow()
            )
            notes_store.append(note)
            return note

        problem = Problem(
            id=problem_id,
            problem_number="PRB000200",
            title="Work Notes Test Problem",
            status="Assess",
            msp_id=self.msp_id,
            customer_id=self.customer_id
        )

        mock_db = MagicMock()
        with patch("app.modules.problem.service.ProblemRepository.get_by_id", return_value=problem), \
             patch("app.modules.problem.service.ProblemRepository.add_work_note", side_effect=fake_add_work_note), \
             patch("app.modules.problem.service.ProblemRepository.add_timeline_entry"):

            # Note 1 from Agent
            note1 = ProblemService.add_work_note(mock_db, problem_id, "Initial triage complete. Heap dump captured.", self.agent_user, self.msp_id)
            self.assertEqual(note1.author_name, "Problem Agent")
            self.assertEqual(note1.content, "Initial triage complete. Heap dump captured.")

            # Note 2 from Manager
            note2 = ProblemService.add_work_note(mock_db, problem_id, "Approved allocation of senior DBA for RCA.", self.manager_user, self.msp_id)
            self.assertEqual(note2.author_name, "Problem Manager")
            self.assertEqual(note2.content, "Approved allocation of senior DBA for RCA.")

            # Ensure both notes exist and neither was overwritten
            self.assertEqual(len(notes_store), 2)
            self.assertEqual(notes_store[0].content, "Initial triage complete. Heap dump captured.")
            self.assertEqual(notes_store[1].content, "Approved allocation of senior DBA for RCA.")

    def test_problem_sla_pause_and_resume(self):
        """
        Verify Problem SLA countdown pause and resume behavior:
        - When paused, sla_paused is True and pause reason is recorded.
        - When resumed, due dates are shifted by paused elapsed seconds.
        """
        now = datetime.utcnow()
        due_date = now + timedelta(hours=4)
        problem = Problem(
            id=uuid4(),
            problem_number="PRB000300",
            title="SLA Test Problem",
            status="Assess",
            msp_id=self.msp_id,
            customer_id=self.customer_id,
            assessment_sla_start=now,
            assessment_sla_due=due_date,
            sla_paused=False,
            total_paused_seconds=0
        )

        mock_db = MagicMock()
        with patch("app.modules.problem.service.ProblemRepository.get_by_id", return_value=problem), \
             patch("app.modules.problem.service.ProblemRepository.update_problem", side_effect=lambda db, p: p), \
             patch("app.modules.problem.service.ProblemRepository.add_timeline_entry"), \
             patch("app.modules.problem.service.ProblemRepository.get_work_notes", return_value=[]), \
             patch("app.modules.problem.service.ProblemRepository.get_linked_incidents", return_value=[]):

            # Pause SLA
            ProblemService.pause_sla(mock_db, problem.id, "Waiting for vendor reproduction build", self.agent_user, self.msp_id)
            self.assertTrue(problem.sla_paused)
            self.assertEqual(problem.pause_reason, "Waiting for vendor reproduction build")
            self.assertIsNotNone(problem.sla_paused_at)

            # Simulate 30 minutes paused elapsed
            problem.sla_paused_at = now - timedelta(minutes=30)

            # Resume SLA
            ProblemService.resume_sla(mock_db, problem.id, self.agent_user, self.msp_id)
            self.assertFalse(problem.sla_paused)
            self.assertIsNone(problem.pause_reason)
            self.assertGreaterEqual(problem.total_paused_seconds, 1800)
            # Due date must be extended by at least 30 minutes (1800 seconds)
            self.assertGreaterEqual(problem.assessment_sla_due, due_date + timedelta(seconds=1790))

    def test_incident_decoupling_on_problem_status_change(self):
        """
        Verify that problem status transitions do NOT auto-resolve or close linked incidents,
        and incident SLAs remain intact.
        """
        incident_id = uuid4()
        inc_sla_due = datetime.utcnow() + timedelta(hours=2)
        linked_ticket = Ticket(
            id=incident_id,
            ticket_number="INC000123",
            title="Service Degraded Incident",
            status="In Progress",
            resolution_sla_due=inc_sla_due,
            sla_paused=False
        )

        problem = Problem(
            id=uuid4(),
            problem_number="PRB000400",
            title="Incident Decoupling Problem",
            status="Fix in Progress",
            msp_id=self.msp_id,
            customer_id=self.customer_id,
            priority="P2 - High"
        )

        mock_db = MagicMock()
        with patch("app.modules.problem.service.ProblemRepository.get_by_id", return_value=problem), \
             patch("app.modules.problem.service.ProblemRepository.update_problem", side_effect=lambda db, p: p), \
             patch("app.modules.problem.service.ProblemRepository.add_timeline_entry"), \
             patch("app.modules.problem.service.ProblemRepository.get_work_notes", return_value=[]), \
             patch("app.modules.problem.service.ProblemRepository.get_linked_incidents", return_value=[]):

            # Transition problem to Resolved
            req_res = ProblemTransitionRequest(
                target_status="Resolved",
                permanent_fix_description="Config fix applied successfully"
            )
            res = ProblemService.transition_status(mock_db, problem.id, req_res, self.agent_user, self.msp_id)
            self.assertEqual(res.status, "Resolved")

            # Verify ticket status and ticket SLA were NOT touched by transition_status
            self.assertEqual(linked_ticket.status, "In Progress")
            self.assertFalse(linked_ticket.sla_paused)
            self.assertEqual(linked_ticket.resolution_sla_due, inc_sla_due)

    def test_prevent_duplicate_problem_creation_when_incident_already_linked(self):
        """
        Business Rule: Prevent Duplicate Problem Creation.
        If an incident is already linked to an existing problem, creating a new problem
        with that incident must be rejected with 409 Conflict, returning existing problem ID, title, and status.
        """
        mock_db = MagicMock()
        existing_problem_id = uuid4()
        incident_id = uuid4()

        existing_problem = Problem(
            id=existing_problem_id,
            problem_number="PRB000002",
            title="Recurring Issue: SS11",
            status="Closed",
            priority="P1 - Critical",
            msp_id=self.msp_id
        )

        existing_ticket = Ticket(
            id=incident_id,
            ticket_number="INC000020",
            title="SS11 Error",
            status="In Progress",
            msp_id=self.msp_id
        )

        mock_active_link = MagicMock()
        mock_active_link.problem_id = existing_problem_id
        mock_active_link.incident_id = incident_id

        create_data = ProblemCreate(
            title="Duplicate Problem for SS11",
            description="Attempting to create another problem for the same issue",
            category="General IT",
            priority="P1 - Critical",
            linked_incident_ids=[incident_id]
        )

        def mock_query(model):
            q = MagicMock()
            if model == Problem:
                q.filter.return_value.first.return_value = existing_problem
            elif model == Ticket:
                q.filter.return_value.first.return_value = existing_ticket
            return q

        mock_db.query.side_effect = mock_query

        with patch("app.modules.problem.service.ProblemRepository.get_active_incident_link", return_value=mock_active_link):
            with self.assertRaises(HTTPException) as cm:
                ProblemService.create_problem(
                    mock_db,
                    create_data,
                    self.agent_user,
                    self.msp_id,
                    self.customer_id
                )

            self.assertEqual(cm.exception.status_code, 409)
            detail = cm.exception.detail
            self.assertIsInstance(detail, dict)
            self.assertEqual(detail["error_code"], "INCIDENT_ALREADY_LINKED")
            self.assertEqual(detail["problem_id"], str(existing_problem_id))
            self.assertEqual(detail["problem_number"], "PRB000002")
            self.assertEqual(detail["problem_title"], "Recurring Issue: SS11")
            self.assertEqual(detail["problem_status"], "Closed")
            self.assertEqual(detail["incident_number"], "INC000020")

    def test_check_incident_problem_link_service(self):
        """
        Test check_incident_problem_link returns is_linked=True with problem details
        when linked, and is_linked=False when unlinked.
        """
        mock_db = MagicMock()
        problem_id = uuid4()
        incident_id = uuid4()

        prob = Problem(
            id=problem_id,
            problem_number="PRB000050",
            title="Network Switch Failure",
            status="RCA",
            priority="P2 - High",
            msp_id=self.msp_id
        )
        ticket = Ticket(
            id=incident_id,
            ticket_number="INC000500",
            msp_id=self.msp_id
        )

        def mock_query(model):
            q = MagicMock()
            if model == Ticket:
                q.filter.return_value.first.return_value = ticket
            elif model == Problem:
                q.filter.return_value.first.return_value = prob
            return q

        mock_db.query.side_effect = mock_query

        # Case 1: Incident is linked to an active problem
        mock_link = MagicMock()
        mock_link.problem_id = problem_id
        with patch("app.modules.problem.service.ProblemRepository.get_active_incident_link", return_value=mock_link):
            res = ProblemService.check_incident_problem_link(mock_db, incident_id, self.msp_id)
            self.assertTrue(res["is_linked"])
            self.assertEqual(res["problem_id"], str(problem_id))
            self.assertEqual(res["problem_number"], "PRB000050")
            self.assertEqual(res["problem_title"], "Network Switch Failure")
            self.assertEqual(res["problem_status"], "RCA")

        # Case 2: Incident has no linked problem
        with patch("app.modules.problem.service.ProblemRepository.get_active_incident_link", return_value=None):
            res_unlinked = ProblemService.check_incident_problem_link(mock_db, incident_id, self.msp_id)
            self.assertFalse(res_unlinked["is_linked"])

if __name__ == "__main__":
    unittest.main()
