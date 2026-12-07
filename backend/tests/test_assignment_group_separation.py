import unittest
import uuid
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
import app.db.base
from app.db.base_class import Base
from app.models.user import User
from app.models.assignment_group import AssignmentGroup, GroupMember, GroupManager
from app.models.ticket import Ticket
from app.models.problem import Problem
from app.modules.assignment_group.service import validate_group_managers_and_members, assignment_group_service
from app.modules.assignment_group.schemas import AssignmentGroupUpdate
from fastapi import HTTPException


class TestAssignmentGroupSeparation(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine("sqlite:///:memory:", echo=False)
        Base.metadata.create_all(bind=self.engine)
        SessionLocal = sessionmaker(bind=self.engine)
        self.db = SessionLocal()

        self.admin_user = User(
            id=uuid.uuid4(),
            email="admin@example.com",
            full_name="Admin User",
            role="msp_admin",
            module_roles=["msp_admin"],
            hashed_password="fake",
            is_active=True,
            is_deleted=False,
            is_superuser=True
        )

        # Create Incident Manager
        self.inc_mgr = User(
            id=uuid.uuid4(),
            email="inc_mgr@example.com",
            full_name="Incident Manager",
            role="incident_manager",
            module_roles=["incident_manager"],
            hashed_password="fake",
            is_active=True,
            is_deleted=False
        )
        # Create Incident Agent
        self.inc_agent = User(
            id=uuid.uuid4(),
            email="inc_agent@example.com",
            full_name="Incident Agent",
            role="incident_agent_l2",
            module_roles=["incident_agent_l2"],
            hashed_password="fake",
            is_active=True,
            is_deleted=False
        )
        # Create Problem Manager
        self.prob_mgr = User(
            id=uuid.uuid4(),
            email="prob_mgr@example.com",
            full_name="Problem Manager",
            role="problem_manager",
            module_roles=["problem_manager"],
            hashed_password="fake",
            is_active=True,
            is_deleted=False
        )
        # Create Problem Agent
        self.prob_agent = User(
            id=uuid.uuid4(),
            email="prob_agent@example.com",
            full_name="Problem Agent",
            role="problem_agent_l1",
            module_roles=["problem_agent_l1"],
            hashed_password="fake",
            is_active=True,
            is_deleted=False
        )
        # Create Cross-Module User (both Incident Agent and Problem Agent)
        self.dual_agent = User(
            id=uuid.uuid4(),
            email="dual_agent@example.com",
            full_name="Dual Agent",
            role="incident_agent_l1",
            module_roles=["incident_agent_l1", "problem_agent_l2"],
            hashed_password="fake",
            is_active=True,
            is_deleted=False
        )

        self.db.add_all([self.admin_user, self.inc_mgr, self.inc_agent, self.prob_mgr, self.prob_agent, self.dual_agent])
        self.db.commit()

    def tearDown(self):
        self.db.close()
        Base.metadata.drop_all(bind=self.engine)

    def test_incident_group_validation_success(self):
        # Incident group with Incident Manager and Incident Agent
        try:
            validate_group_managers_and_members(
                self.db,
                module_type="incident",
                manager_ids=[self.inc_mgr.id],
                member_assignments=[{"user_id": self.inc_agent.id}]
            )
        except HTTPException:
            self.fail("validate_group_managers_and_members raised HTTPException unexpectedly for valid incident group")

    def test_incident_group_rejects_problem_manager(self):
        # Incident group must reject a manager who only holds problem_manager role
        with self.assertRaises(HTTPException) as ctx:
            validate_group_managers_and_members(
                self.db,
                module_type="incident",
                manager_ids=[self.prob_mgr.id],
                member_assignments=[]
            )
        self.assertEqual(ctx.exception.status_code, 400)
        self.assertIn("Incident Manager role", ctx.exception.detail)

    def test_incident_group_rejects_problem_only_agent(self):
        # Incident group must reject an agent who only holds problem_agent role
        with self.assertRaises(HTTPException) as ctx:
            validate_group_managers_and_members(
                self.db,
                module_type="incident",
                manager_ids=[self.inc_mgr.id],
                member_assignments=[{"user_id": self.prob_agent.id}]
            )
        self.assertEqual(ctx.exception.status_code, 400)
        self.assertIn("Incident Agent role", ctx.exception.detail)

    def test_problem_group_validation_success(self):
        # Problem group with Problem Manager and Problem Agent
        try:
            validate_group_managers_and_members(
                self.db,
                module_type="problem",
                manager_ids=[self.prob_mgr.id],
                member_assignments=[{"user_id": self.prob_agent.id}]
            )
        except HTTPException:
            self.fail("validate_group_managers_and_members raised HTTPException unexpectedly for valid problem group")

    def test_problem_group_rejects_incident_manager(self):
        # Problem group must reject a manager who only holds incident_manager role
        with self.assertRaises(HTTPException) as ctx:
            validate_group_managers_and_members(
                self.db,
                module_type="problem",
                manager_ids=[self.inc_mgr.id],
                member_assignments=[]
            )
        self.assertEqual(ctx.exception.status_code, 400)
        self.assertIn("Problem Manager role", ctx.exception.detail)

    def test_problem_group_rejects_incident_only_agent(self):
        # Problem group must reject an agent who only holds incident roles
        with self.assertRaises(HTTPException) as ctx:
            validate_group_managers_and_members(
                self.db,
                module_type="problem",
                manager_ids=[self.prob_mgr.id],
                member_assignments=[{"user_id": self.inc_agent.id}]
            )
        self.assertEqual(ctx.exception.status_code, 400)
        self.assertIn("Problem Agent role", ctx.exception.detail)

    def test_dual_agent_accepted_in_both_groups(self):
        # Dual agent has incident_agent_l1 AND problem_agent_l2 in module_roles
        # Should be accepted in incident group
        try:
            validate_group_managers_and_members(
                self.db,
                module_type="incident",
                manager_ids=[self.inc_mgr.id],
                member_assignments=[{"user_id": self.dual_agent.id}]
            )
        except HTTPException:
            self.fail("Dual agent should be accepted in incident group")

        # Should also be accepted in problem group
        try:
            validate_group_managers_and_members(
                self.db,
                module_type="problem",
                manager_ids=[self.prob_mgr.id],
                member_assignments=[{"user_id": self.dual_agent.id}]
            )
        except HTTPException:
            self.fail("Dual agent should be accepted in problem group")

    def test_eligible_managers_and_members_endpoints(self):
        from app.modules.assignment_group.api import get_eligible_managers, get_eligible_members

        # 1. Eligible managers for Incident: inc_mgr and admin
        inc_mgrs = get_eligible_managers(module_type="incident", customer_id=None, db=self.db, current_user=self.admin_user)
        inc_mgr_ids = {m.id for m in inc_mgrs}
        self.assertIn(self.inc_mgr.id, inc_mgr_ids)
        self.assertNotIn(self.prob_mgr.id, inc_mgr_ids)

        # 2. Eligible managers for Problem: prob_mgr and admin
        prob_mgrs = get_eligible_managers(module_type="problem", customer_id=None, db=self.db, current_user=self.admin_user)
        prob_mgr_ids = {m.id for m in prob_mgrs}
        self.assertIn(self.prob_mgr.id, prob_mgr_ids)
        self.assertNotIn(self.inc_mgr.id, prob_mgr_ids)

        # 3. Eligible members for Incident: inc_agent and dual_agent
        inc_members = get_eligible_members(module_type="incident", customer_id=None, db=self.db, current_user=self.admin_user)
        inc_member_ids = {m.id for m in inc_members}
        self.assertIn(self.inc_agent.id, inc_member_ids)
        self.assertIn(self.dual_agent.id, inc_member_ids)
        self.assertNotIn(self.prob_agent.id, inc_member_ids)

        # 4. Eligible members for Problem: prob_agent and dual_agent (problem_mgr and admin excluded)
        prob_members = get_eligible_members(module_type="problem", customer_id=None, db=self.db, current_user=self.admin_user)
        prob_member_ids = {m.id for m in prob_members}
        self.assertIn(self.prob_agent.id, prob_member_ids)
        self.assertIn(self.dual_agent.id, prob_member_ids)
        self.assertNotIn(self.inc_agent.id, prob_member_ids)
        self.assertNotIn(self.prob_mgr.id, prob_member_ids)
        self.assertNotIn(self.admin_user.id, prob_member_ids)

    def test_problem_group_without_manager_success(self):
        # Problem groups do not require a manager; validation must succeed with empty manager_ids
        try:
            validate_group_managers_and_members(
                self.db,
                module_type="problem",
                manager_ids=[],
                member_assignments=[{"user_id": self.prob_agent.id}]
            )
        except HTTPException:
            self.fail("validate_group_managers_and_members failed for problem group without manager")

    def test_dynamic_support_level_agent_validation(self):
        # An agent with a custom support level code e.g. "incident_agent_l23" or "incident_agent_l71bc"
        custom_agent = User(
            id=uuid.uuid4(),
            email="custom_agent@example.com",
            full_name="Custom L23 Agent",
            role="incident_agent_l23",
            module_roles=["incident_agent_l23"],
            hashed_password="fake",
            is_active=True,
            is_deleted=False
        )
        self.db.add(custom_agent)
        self.db.commit()

        # Must pass incident group validation
        try:
            validate_group_managers_and_members(
                self.db,
                module_type="incident",
                manager_ids=[self.inc_mgr.id],
                member_assignments=[{"user_id": custom_agent.id}]
            )
        except HTTPException as e:
            self.fail(f"validate_group_managers_and_members failed for custom support level agent: {e.detail}")

    def test_eligible_managers_for_problem_excludes_admins(self):
        from app.modules.assignment_group.api import get_eligible_managers
        managers = get_eligible_managers(module_type="problem", customer_id=None, db=self.db, current_user=self.admin_user)
        manager_ids = {m.id for m in managers}
        # Only prob_mgr must be in problem managers list, admin MUST NOT be in it
        self.assertIn(self.prob_mgr.id, manager_ids)
        self.assertNotIn(self.admin_user.id, manager_ids)
        self.assertNotIn(self.inc_mgr.id, manager_ids)

    def test_switch_group_type_with_active_incidents_fails(self):
        # Create an incident group
        grp = AssignmentGroup(
            id=uuid.uuid4(),
            name="Inc Group Test",
            module_type="incident",
            owner_type="MSP",
            is_active=True,
            is_deleted=False
        )
        self.db.add(grp)
        self.db.commit()

        # Create an active incident assigned to this group
        t = Ticket(
            id=uuid.uuid4(),
            ticket_number="INC-1001",
            title="Test Incident",
            description="Test Incident Description",
            status="In Progress",
            priority="P2",
            assignment_group_id=grp.id,
            is_deleted=False
        )
        self.db.add(t)
        self.db.commit()

        # Attempt to change group type to problem
        with self.assertRaises(HTTPException) as ctx:
            assignment_group_service.update_group(
                self.db,
                group_id=grp.id,
                group_in=AssignmentGroupUpdate(module_type="problem")
            )
        self.assertEqual(ctx.exception.status_code, 400)
        self.assertIn("active incident(s)", ctx.exception.detail)

    def test_switch_group_type_with_active_problems_fails(self):
        # Create a problem group
        grp = AssignmentGroup(
            id=uuid.uuid4(),
            name="Prob Group Test",
            module_type="problem",
            owner_type="MSP",
            is_active=True,
            is_deleted=False
        )
        self.db.add(grp)
        self.db.commit()

        # Create an active problem assigned to this group
        p = Problem(
            id=uuid.uuid4(),
            problem_number="PRB-1001",
            title="Test Problem",
            description="Test Description",
            status="Investigating",
            priority="P2 - High",
            assignment_group_id=grp.id,
            is_deleted=False
        )
        self.db.add(p)
        self.db.commit()

        # Attempt to change group type to incident
        with self.assertRaises(HTTPException) as ctx:
            assignment_group_service.update_group(
                self.db,
                group_id=grp.id,
                group_in=AssignmentGroupUpdate(module_type="incident")
            )
        self.assertEqual(ctx.exception.status_code, 400)
        self.assertIn("active problem(s)", ctx.exception.detail)

    def test_switch_group_type_without_active_work_succeeds(self):
        # Create an incident group with a Resolved incident
        grp = AssignmentGroup(
            id=uuid.uuid4(),
            name="Resolved Inc Group",
            module_type="incident",
            owner_type="MSP",
            is_active=True,
            is_deleted=False
        )
        self.db.add(grp)
        self.db.commit()

        t = Ticket(
            id=uuid.uuid4(),
            ticket_number="INC-1002",
            title="Resolved Incident",
            description="Resolved Incident Description",
            status="Resolved",
            priority="P3",
            assignment_group_id=grp.id,
            is_deleted=False
        )
        self.db.add(t)
        self.db.commit()

        # Switching to problem should succeed because incident is resolved
        updated = assignment_group_service.update_group(
            self.db,
            group_id=grp.id,
            group_in=AssignmentGroupUpdate(module_type="problem")
        )
        self.assertEqual(updated.module_type, "problem")



if __name__ == "__main__":
    unittest.main()
