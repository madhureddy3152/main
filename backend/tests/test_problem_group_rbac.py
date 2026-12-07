import unittest
import uuid
from datetime import datetime
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from fastapi import HTTPException

from app.db.base import Base
from app.models.user import User
from app.models.msp import MSP
from app.models.customer import Customer
from app.models.assignment_group import AssignmentGroup, GroupManager, GroupMember
from app.models.problem import Problem, ProblemTask, ProblemTimeline, ProblemWorkNote
from app.modules.problem.repository import ProblemRepository
from app.modules.problem.service import ProblemService
from app.modules.problem.schemas import (
    ProblemTransferRequest,
    ProblemInvestigationReviewRequest,
    ProblemRCAReviewRequest,
)


class TestProblemGroupRBAC(unittest.TestCase):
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
            name=f"MSP {uid}",
            code=f"MSP_{uid}",
            slug=f"msp-{uid}",
            domain=f"msp{uid}.com",
            status="active"
        )
        self.db.add(self.msp)

        self.customer_id = uuid.uuid4()
        self.customer = Customer(
            id=self.customer_id,
            msp_id=self.msp_id,
            name=f"Customer {uid}",
            code=f"CUST_{uid}",
            is_active=True
        )
        self.db.add(self.customer)

        # 4 Problem Management Assignment Groups
        self.group1 = AssignmentGroup(
            id=uuid.uuid4(),
            name="p1",
            msp_id=self.msp_id,
            module_type="problem",
            is_active=True
        )
        self.group2 = AssignmentGroup(
            id=uuid.uuid4(),
            name="p2",
            msp_id=self.msp_id,
            module_type="problem",
            is_active=True
        )
        self.group3 = AssignmentGroup(
            id=uuid.uuid4(),
            name="p3",
            msp_id=self.msp_id,
            module_type="problem",
            is_active=True
        )
        self.group4 = AssignmentGroup(
            id=uuid.uuid4(),
            name="p4",
            msp_id=self.msp_id,
            module_type="problem",
            is_active=True
        )
        self.db.add_all([self.group1, self.group2, self.group3, self.group4])
        self.db.commit()

        # MSP Admin (Requirement 4)
        self.msp_admin = User(
            id=uuid.uuid4(),
            email=f"admin_{uid}@test.com",
            full_name="MSP Admin",
            role="msp_admin",
            module_roles=["msp_admin", "admin"],
            is_superuser=True,
            is_active=True,
            msp_id=self.msp_id
        )

        # Problem Managers
        self.pm1 = User(
            id=uuid.uuid4(),
            email=f"pm1_{uid}@test.com",
            full_name="Problem Manager 1",
            role="problem_manager",
            module_roles=["problem_manager"],
            is_active=True,
            msp_id=self.msp_id,
            problem_assignment_group_id=self.group1.id
        )
        self.pm2 = User(
            id=uuid.uuid4(),
            email=f"pm2_{uid}@test.com",
            full_name="Problem Manager 2",
            role="problem_manager",
            module_roles=["problem_manager"],
            is_active=True,
            msp_id=self.msp_id,
            problem_assignment_group_id=self.group2.id
        )

        # Problem Agents
        self.agent1 = User(
            id=uuid.uuid4(),
            email=f"agent1_{uid}@test.com",
            full_name="Problem Agent 1",
            role="problem_agent",
            module_roles=["problem_agent"],
            is_active=True,
            msp_id=self.msp_id,
            problem_assignment_group_id=self.group1.id
        )
        self.agent2 = User(
            id=uuid.uuid4(),
            email=f"agent2_{uid}@test.com",
            full_name="Problem Agent 2",
            role="problem_agent",
            module_roles=["problem_agent"],
            is_active=True,
            msp_id=self.msp_id,
            problem_assignment_group_id=self.group2.id
        )
        self.agent3 = User(
            id=uuid.uuid4(),
            email=f"agent3_{uid}@test.com",
            full_name="Problem Agent 3",
            role="problem_agent",
            module_roles=["problem_agent"],
            is_active=True,
            msp_id=self.msp_id,
            problem_assignment_group_id=self.group3.id
        )

        self.db.add_all([self.msp_admin, self.pm1, self.pm2, self.agent1, self.agent2, self.agent3])
        self.db.commit()

        # Link Managers via GroupManager
        self.gm1 = GroupManager(id=uuid.uuid4(), msp_id=self.msp_id, group_id=self.group1.id, manager_id=self.pm1.id)
        self.gm2 = GroupManager(id=uuid.uuid4(), msp_id=self.msp_id, group_id=self.group2.id, manager_id=self.pm2.id)

        # Link Members via GroupMember
        self.gmem1 = GroupMember(id=uuid.uuid4(), msp_id=self.msp_id, group_id=self.group1.id, user_id=self.agent1.id, member_role="Engineer")
        self.gmem2 = GroupMember(id=uuid.uuid4(), msp_id=self.msp_id, group_id=self.group2.id, user_id=self.agent2.id, member_role="Engineer")
        self.gmem3 = GroupMember(id=uuid.uuid4(), msp_id=self.msp_id, group_id=self.group3.id, user_id=self.agent3.id, member_role="Engineer")

        self.db.add_all([self.gm1, self.gm2, self.gmem1, self.gmem2, self.gmem3])
        self.db.commit()

    def tearDown(self):
        self.db.close()

    def _create_problem(self, number, group_id, pm_id, agent_id=None, status="Investigation"):
        p = Problem(
            id=uuid.uuid4(),
            msp_id=self.msp_id,
            customer_id=self.customer_id,
            problem_number=number,
            title=f"Problem {number}",
            description=f"Description for {number}",
            priority="P2 - High",
            status=status,
            assignment_group_id=group_id,
            problem_manager_id=pm_id,
            assigned_to_id=agent_id,
            primary_technical_owner_id=agent_id,
            is_known_error=False,
            transfer_history=[]
        )
        self.db.add(p)
        self.db.commit()
        self.db.refresh(p)
        return p

    def test_requirement_1_problem_manager_group_scoping(self):
        """Requirement 1: Each Problem Manager can view and manage problems belonging only to their assigned groups."""
        p_grp1 = self._create_problem("PRB001", self.group1.id, self.pm1.id, self.agent1.id)
        p_grp2 = self._create_problem("PRB002", self.group2.id, self.pm2.id, self.agent2.id)

        # PM1 lists problems
        items_pm1, _ = ProblemRepository.list_problems(self.db, msp_id=self.msp_id, user=self.pm1)
        pm1_numbers = [item.problem_number for item in items_pm1]
        self.assertIn("PRB001", pm1_numbers)
        self.assertNotIn("PRB002", pm1_numbers)

        # PM2 lists problems
        items_pm2, _ = ProblemRepository.list_problems(self.db, msp_id=self.msp_id, user=self.pm2)
        pm2_numbers = [item.problem_number for item in items_pm2]
        self.assertIn("PRB002", pm2_numbers)
        self.assertNotIn("PRB001", pm2_numbers)

        # PM1 detail view for Group 1 succeeds
        detail1 = ProblemService.get_problem_detail(self.db, p_grp1.id, self.msp_id, current_user=self.pm1)
        self.assertEqual(detail1.problem_number, "PRB001")

        # PM1 detail view for Group 2 is blocked (403 Forbidden)
        with self.assertRaises(HTTPException) as ctx:
            ProblemService.get_problem_detail(self.db, p_grp2.id, self.msp_id, current_user=self.pm1)
        self.assertEqual(ctx.exception.status_code, 403)

    def test_requirement_2_problem_agent_scoping(self):
        """Requirement 2: Problem Agents can view problems assigned to them and tasks assigned to them."""
        # Problem 1 assigned to Agent 1
        p1 = self._create_problem("PRB101", self.group1.id, self.pm1.id, self.agent1.id)
        # Problem 2 assigned to Agent 2
        p2 = self._create_problem("PRB102", self.group1.id, self.pm1.id, self.agent2.id)
        # Problem 3 assigned to Agent 2, but Agent 1 has a ProblemTask on it
        p3 = self._create_problem("PRB103", self.group1.id, self.pm1.id, self.agent2.id)
        task = ProblemTask(
            id=uuid.uuid4(),
            msp_id=self.msp_id,
            problem_id=p3.id,
            task_number="TASK001",
            title="Investigate server logs",
            description="Investigate server logs for anomalies",
            task_type="Investigation",
            status="In Progress",
            assigned_to_id=self.agent1.id,
            is_deleted=False
        )
        self.db.add(task)
        self.db.commit()

        # Agent 1 list view
        items_agent1, _ = ProblemRepository.list_problems(self.db, msp_id=self.msp_id, user=self.agent1)
        agent1_numbers = [item.problem_number for item in items_agent1]
        # Must see p1 (assigned to them) and p3 (task assigned to them)
        self.assertIn("PRB101", agent1_numbers)
        self.assertIn("PRB103", agent1_numbers)
        # Must not see p2 (neither assigned nor task assigned)
        self.assertNotIn("PRB102", agent1_numbers)

        # Agent 1 detail view on task problem p3 succeeds
        detail3 = ProblemService.get_problem_detail(self.db, p3.id, self.msp_id, current_user=self.agent1)
        self.assertEqual(detail3.problem_number, "PRB103")

        # Agent 1 detail view on unassigned p2 fails with 403
        with self.assertRaises(HTTPException) as ctx:
            ProblemService.get_problem_detail(self.db, p2.id, self.msp_id, current_user=self.agent1)
        self.assertEqual(ctx.exception.status_code, 403)

    def test_requirement_3_problem_manager_multiple_groups(self):
        """Requirement 3: Allow a Problem Manager to manage multiple groups if explicitly configured."""
        # Configure PM1 to also manage group3
        extra_gm = GroupManager(id=uuid.uuid4(), msp_id=self.msp_id, group_id=self.group3.id, manager_id=self.pm1.id)
        self.db.add(extra_gm)
        self.db.commit()

        p_grp1 = self._create_problem("PRB301", self.group1.id, self.pm1.id, self.agent1.id)
        p_grp3 = self._create_problem("PRB303", self.group3.id, self.pm1.id, self.agent3.id)
        p_grp2 = self._create_problem("PRB302", self.group2.id, self.pm2.id, self.agent2.id)

        items_pm1, _ = ProblemRepository.list_problems(self.db, msp_id=self.msp_id, user=self.pm1)
        pm1_numbers = [item.problem_number for item in items_pm1]
        self.assertIn("PRB301", pm1_numbers)
        self.assertIn("PRB303", pm1_numbers)
        self.assertNotIn("PRB302", pm1_numbers)

    def test_requirement_4_msp_admin_full_visibility(self):
        """Requirement 4: MSP Admin can view all problems across authorized customers within their MSP tenant."""
        self._create_problem("PRB401", self.group1.id, self.pm1.id, self.agent1.id)
        self._create_problem("PRB402", self.group2.id, self.pm2.id, self.agent2.id)
        self._create_problem("PRB403", self.group3.id, None, self.agent3.id)

        items_admin, _ = ProblemRepository.list_problems(self.db, msp_id=self.msp_id, user=self.msp_admin)
        all_numbers = [item.problem_number for item in items_admin]
        self.assertIn("PRB401", all_numbers)
        self.assertIn("PRB402", all_numbers)
        self.assertIn("PRB403", all_numbers)

    def test_requirements_5_6_7_cross_group_transfer(self):
        """
        Requirement 5: When transferred, update ownership and visibility to the new group.
        Requirement 6: Cross-group transfers require authorization from the Problem Manager or authorized manager.
        Requirement 7: Preserve previous ownership, transfer history, notes, RCA.
        """
        prob = self._create_problem("PRB501", self.group1.id, self.pm1.id, self.agent1.id)
        prob.suspected_cause = "Memory leak in query cache"
        prob.root_cause = "Unclosed cursors in pool"
        self.db.commit()

        # Requirement 6: Problem Agent cannot transfer (403 Forbidden)
        with self.assertRaises(HTTPException) as ctx:
            ProblemService.transfer_problem(
                self.db,
                prob.id,
                ProblemTransferRequest(
                    new_assignment_group_id=self.group2.id,
                    new_assigned_to_id=self.agent2.id,
                    transfer_reason="Transferring to team 2"
                ),
                current_user=self.agent1
            )
        self.assertEqual(ctx.exception.status_code, 403)

        # Requirement 6: Unrelated manager cannot transfer
        with self.assertRaises(HTTPException) as ctx:
            ProblemService.transfer_problem(
                self.db,
                prob.id,
                ProblemTransferRequest(
                    new_assignment_group_id=self.group2.id,
                    new_assigned_to_id=self.agent2.id,
                    transfer_reason="Unauthorized transfer"
                ),
                current_user=self.pm2
            )
        self.assertEqual(ctx.exception.status_code, 403)

        # Authorized PM1 performs cross-group transfer to group2
        updated = ProblemService.transfer_problem(
            self.db,
            prob.id,
            ProblemTransferRequest(
                new_assignment_group_id=self.group2.id,
                new_assigned_to_id=self.agent2.id,
                new_problem_manager_id=self.pm2.id,
                transfer_reason="Specialized performance tuning required by Team 2",
                comments="Database logs attached"
            ),
            current_user=self.pm1
        )

        # Requirement 5: Ownership updated
        self.assertEqual(updated.assignment_group_id, self.group2.id)
        self.assertEqual(updated.assigned_to_id, self.agent2.id)
        self.assertEqual(updated.problem_manager_id, self.pm2.id)

        # Requirement 7: History, notes, RCA preserved
        self.assertEqual(len(updated.transfer_history), 1)
        th = updated.transfer_history[0]
        self.assertEqual(th["previous_group_name"], "p1")
        self.assertEqual(th["new_group_name"], "p2")
        self.assertEqual(th["transfer_reason"], "Specialized performance tuning required by Team 2")
        self.assertEqual(updated.suspected_cause, "Memory leak in query cache")
        self.assertEqual(updated.root_cause, "Unclosed cursors in pool")

        # Requirement 5: Visibility is now switched to Team 2!
        # PM2 can now view it
        detail_pm2 = ProblemService.get_problem_detail(self.db, prob.id, self.msp_id, current_user=self.pm2)
        self.assertEqual(detail_pm2.problem_number, "PRB501")

        # PM1 can no longer view it
        with self.assertRaises(HTTPException) as ctx:
            ProblemService.get_problem_detail(self.db, prob.id, self.msp_id, current_user=self.pm1)
        self.assertEqual(ctx.exception.status_code, 403)


if __name__ == "__main__":
    unittest.main()
