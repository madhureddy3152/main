import unittest
from uuid import uuid4
from unittest.mock import MagicMock, patch
from datetime import datetime, timedelta
from fastapi import HTTPException

import app.db.base
from app.models.user import User
from app.models.problem import Problem, ProblemTask, ProblemWorkNote
from app.models.ticket import Ticket
from app.models.assignment_group import AssignmentGroup, GroupMember
from app.modules.problem.service import ProblemService
from app.modules.problem.schemas import (
    ProblemCreate, ProblemUpdate, ProblemTaskCreate, ProblemTaskUpdate,
    ProblemTaskSubmitReviewRequest, ProblemTaskReviewActionRequest
)

class TestProblemOwnershipWorkflow(unittest.TestCase):

    def setUp(self):
        self.msp_id = uuid4()
        self.customer_id = uuid4()
        self.group_id = uuid4()

        self.problem_manager = User(
            id=uuid4(),
            email="pm@msp.com",
            full_name="Problem Manager PM",
            role="problem_manager",
            msp_id=self.msp_id,
            is_active=True,
            is_deleted=False
        )

        self.primary_owner = User(
            id=uuid4(),
            email="tech.owner@msp.com",
            full_name="Primary Tech Owner",
            role="l2_agent",
            msp_id=self.msp_id,
            is_active=True,
            is_deleted=False
        )

        self.delegated_agent = User(
            id=uuid4(),
            email="db.agent@msp.com",
            full_name="DB Specialist Agent",
            role="l3_agent",
            msp_id=self.msp_id,
            is_active=True,
            is_deleted=False
        )

        self.incident_agent = User(
            id=uuid4(),
            email="l1.desk@msp.com",
            full_name="L1 Service Desk Agent",
            role="l1_agent",
            msp_id=self.msp_id,
            is_active=True,
            is_deleted=False
        )

        self.assignment_group = AssignmentGroup(
            id=self.group_id,
            name="Tier 2 Infrastructure",
            module_type="problem",
            msp_id=self.msp_id,
            is_active=True
        )

        self.notif_patcher = patch("app.modules.problem.service.ProblemService._notify_assignment")
        self.notif_patcher.start()
        self.notif_patcher2 = patch("app.modules.problem.service.ProblemService._dispatch_notification")
        self.notif_patcher2.start()

    def tearDown(self):
        self.notif_patcher.stop()
        self.notif_patcher2.stop()

    def test_mode_1_individual_resolution_workflow(self):
        """
        Mode 1: Individual Problem Resolution
        One Agent is assigned to the entire Problem.
        No delegated tasks are required.
        """
        mock_db = MagicMock()

        def mock_query(model):
            q = MagicMock()
            if model == AssignmentGroup:
                q.filter.return_value.first.return_value = self.assignment_group
            elif model == User:
                def user_first():
                    return self.primary_owner
                q.filter.return_value.first.side_effect = user_first
            elif model == GroupMember:
                # User belongs to group
                q.filter.return_value.first.return_value = MagicMock()
            else:
                q.filter.return_value.first.return_value = None
            return q

        mock_db.query.side_effect = mock_query

        create_data = ProblemCreate(
            title="Memory leak in Payment Gateway Service",
            description="High JVM heap usage causing 502 Bad Gateway under load",
            category="Application",
            priority="P1 - Critical",
            work_mode="Individual Resolution",
            assignment_group_id=self.group_id,
            primary_technical_owner_id=self.primary_owner.id,
            target_resolution_date=datetime.utcnow() + timedelta(days=2)
        )

        with patch.object(ProblemService, "generate_problem_number", return_value="PRB000101"), \
             patch("app.modules.problem.service.ProblemRepository.get_active_incident_link", return_value=None), \
             patch.object(ProblemService, "_build_response") as mock_build_resp:
            mock_build_resp.return_value = MagicMock(problem_number="PRB000101", work_mode="Individual Resolution")

            result = ProblemService.create_problem(
                mock_db,
                create_data,
                self.problem_manager,
                self.msp_id,
                self.customer_id
            )

            self.assertEqual(result.work_mode, "Individual Resolution")
            # Problem was created and added to db
            mock_db.add.assert_called()
            added_problem = [call[0][0] for call in mock_db.add.call_args_list if isinstance(call[0][0], Problem)][0]
            self.assertEqual(added_problem.primary_technical_owner_id, self.primary_owner.id)
            self.assertEqual(added_problem.work_mode, "Individual Resolution")
            self.assertEqual(added_problem.assignment_group_id, self.group_id)

    def test_mode_2_delegated_resolution_workflow(self):
        """
        Mode 2: Delegated Problem Resolution
        One Primary Technical Owner coordinates while specialized tasks are created
        and assigned to other agents/groups.
        """
        mock_db = MagicMock()

        def mock_query(model):
            q = MagicMock()
            if model == AssignmentGroup:
                q.filter.return_value.first.return_value = self.assignment_group
            elif model == User:
                q.filter.return_value.first.return_value = self.primary_owner
            elif model == GroupMember:
                q.filter.return_value.first.return_value = MagicMock()
            return q

        mock_db.query.side_effect = mock_query

        create_data = ProblemCreate(
            title="Cross-Region Database Replication Lag",
            description="Replication delay spiking above 15 minutes during peak hours",
            category="Database",
            priority="P2 - High",
            work_mode="Delegated Resolution",
            assignment_group_id=self.group_id,
            primary_technical_owner_id=self.primary_owner.id
        )

        with patch.object(ProblemService, "generate_problem_number", return_value="PRB000201"), \
             patch("app.modules.problem.service.ProblemRepository.get_active_incident_link", return_value=None), \
             patch.object(ProblemService, "_build_response") as mock_build_resp:
            mock_build_resp.return_value = MagicMock(problem_number="PRB000201", work_mode="Delegated Resolution")

            result = ProblemService.create_problem(
                mock_db,
                create_data,
                self.problem_manager,
                self.msp_id,
                self.customer_id
            )

            self.assertEqual(result.work_mode, "Delegated Resolution")
            added_problem = [call[0][0] for call in mock_db.add.call_args_list if isinstance(call[0][0], Problem)][0]
            self.assertEqual(added_problem.work_mode, "Delegated Resolution")
            self.assertEqual(added_problem.primary_technical_owner_id, self.primary_owner.id)

    def test_independent_assignment_architecture(self):
        """
        Verify the architectural requirement:
        Incident assignment, Problem Primary Technical Owner, and Problem Task assigned agent
        remain completely independent.
        """
        incident = Ticket(
            id=uuid4(),
            ticket_number="INC000101",
            title="App slow for finance users",
            assigned_to_id=self.incident_agent.id,
            assignment_group_id=uuid4(),
            msp_id=self.msp_id
        )

        problem = Problem(
            id=uuid4(),
            problem_number="PRB000005",
            title="Root cause investigation for app slowness",
            primary_technical_owner_id=self.primary_owner.id,
            assignment_group_id=self.group_id,
            msp_id=self.msp_id,
            work_mode="Delegated Resolution"
        )

        task = ProblemTask(
            id=uuid4(),
            task_number="TASK000020",
            problem_id=problem.id,
            task_type="database_investigation",
            assigned_to_id=self.delegated_agent.id,
            assignment_group_id=uuid4(),
            status="New",
            msp_id=self.msp_id
        )

        # Changing incident assigned_to must NOT affect problem or task
        incident.assigned_to_id = uuid4()
        self.assertEqual(problem.primary_technical_owner_id, self.primary_owner.id)
        self.assertEqual(task.assigned_to_id, self.delegated_agent.id)

        # Changing task assignee must NOT affect problem technical owner
        task.assigned_to_id = uuid4()
        self.assertEqual(problem.primary_technical_owner_id, self.primary_owner.id)
        self.assertNotEqual(task.assigned_to_id, problem.primary_technical_owner_id)

    def test_problem_task_lifecycle_transitions(self):
        """
        Verify the task lifecycle transitions:
        New -> Accepted -> In Progress -> Pending Review -> Completed / Rework Required
        """
        problem_id = uuid4()
        task_id = uuid4()

        problem = Problem(
            id=problem_id,
            problem_number="PRB000300",
            title="Parent Problem for Tasks",
            primary_technical_owner_id=self.primary_owner.id,
            status="Under Investigation",
            msp_id=self.msp_id
        )

        task = ProblemTask(
            id=task_id,
            task_number="TASK000055",
            problem_id=problem_id,
            title="Analyze slow queries in postgres RDS",
            task_type="database_investigation",
            assigned_to_id=self.delegated_agent.id,
            assignment_group_id=self.group_id,
            status="New",
            msp_id=self.msp_id
        )

        mock_db = MagicMock()

        def mock_query(model):
            q = MagicMock()
            if model == ProblemTask:
                q.filter.return_value.first.return_value = task
            elif model == Problem:
                q.filter.return_value.first.return_value = problem
            elif model == User:
                q.filter.return_value.first.return_value = self.delegated_agent
            elif model == AssignmentGroup:
                q.filter.return_value.first.return_value = self.assignment_group
            return q

        mock_db.query.side_effect = mock_query

        with patch("app.modules.problem.service.ProblemRepository.get_task_by_id", return_value=task), \
             patch("app.modules.problem.service.ProblemRepository.update_task", return_value=task), \
             patch("app.modules.problem.service.ProblemRepository.get_by_id", return_value=problem), \
             patch("app.modules.problem.service.ProblemRepository.add_timeline_entry"), \
             patch("app.modules.problem.service.ProblemRepository.add_work_note"):

            with patch.object(ProblemService, "_build_task_response", return_value=MagicMock(status="Accepted")):
                # 1. Accept Task
                res1 = ProblemService.accept_problem_task(mock_db, task_id, self.delegated_agent, self.msp_id)
                self.assertEqual(task.status, "Accepted")

            with patch.object(ProblemService, "_build_task_response", return_value=MagicMock(status="In Progress")):
                # 2. Start Task
                res2 = ProblemService.start_problem_task(mock_db, task_id, self.delegated_agent, self.msp_id)
                self.assertEqual(task.status, "In Progress")

            with patch.object(ProblemService, "_build_task_response", return_value=MagicMock(status="Pending Review")):
                # 3. Submit for Review
                submit_req = ProblemTaskSubmitReviewRequest(
                    findings_summary="Identified missing index on user_id in orders table",
                    task_data={"database_name": "orders_db", "query_analysis": "Full table scan on 20M rows"},
                    work_note="Completed query profiling. Submitted for review."
                )
                res3 = ProblemService.submit_problem_task_for_review(mock_db, task_id, submit_req, self.delegated_agent, self.msp_id)
                self.assertEqual(task.status, "Pending Review")

            with patch.object(ProblemService, "_build_task_response", return_value=MagicMock(status="Completed")):
                # 4. Review & Approve (Completed)
                review_req = ProblemTaskReviewActionRequest(
                    action="approve",
                    review_notes="Excellent analysis, index recommendation verified."
                )
                res4 = ProblemService.review_problem_task(mock_db, task_id, review_req, self.primary_owner, self.msp_id)
                self.assertEqual(task.status, "Completed")
                self.assertEqual(task.reviewed_by_id, self.primary_owner.id)

    def test_eligible_agent_validation_rejects_invalid_roles(self):
        """
        Verify eligible agent validation rejects inactive users and end-users.
        """
        mock_db = MagicMock()
        end_user = User(
            id=uuid4(),
            email="enduser@client.com",
            full_name="End User Client",
            role="end_user",
            msp_id=self.msp_id,
            is_active=True
        )

        mock_db.query.return_value.filter.return_value.first.return_value = end_user

        with self.assertRaises(HTTPException) as cm:
            ProblemService.validate_eligible_agent(
                mock_db,
                end_user.id,
                assignment_group_id=self.group_id,
                msp_id=self.msp_id
            )
        self.assertEqual(cm.exception.status_code, 400)
        self.assertIn("End users cannot be assigned", cm.exception.detail)

if __name__ == "__main__":
    unittest.main()
