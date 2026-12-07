import unittest
import uuid
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
import app.db.base
from app.db.base_class import Base
from app.models.user import User
from app.models.assignment_group import AssignmentGroup
from app.models.routing_rule import AssignmentRoutingRule
from app.modules.routing_engine.service import routing_engine_service


class TestProblemRoutingRules(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine("sqlite:///:memory:", echo=False)
        Base.metadata.create_all(bind=self.engine)
        SessionLocal = sessionmaker(bind=self.engine)
        self.db = SessionLocal()

        self.msp_id = uuid.uuid4()
        self.customer_id = uuid.uuid4()

        # Incident Assignment Group
        self.inc_group = AssignmentGroup(
            id=uuid.uuid4(),
            name="Network Incident Group",
            module_type="incident",
            is_active=True,
            msp_id=self.msp_id
        )
        self.db.add(self.inc_group)

        # Problem Assignment Group
        self.prob_group = AssignmentGroup(
            id=uuid.uuid4(),
            name="Database Problem Group",
            module_type="problem",
            is_active=True,
            msp_id=self.msp_id
        )
        self.db.add(self.prob_group)
        self.db.commit()

    def tearDown(self):
        self.db.close()
        Base.metadata.drop_all(bind=self.engine)

    def test_routing_rules_module_type_separation(self):
        # 1. Create Incident Routing Rule
        inc_rule = AssignmentRoutingRule(
            id=uuid.uuid4(),
            rule_name="Incident Rule - Database",
            module_type="incident",
            priority_order=1,
            category_name="Database",
            problem_type="*",
            incident_source="*",
            target_assignment_group_id=self.inc_group.id,
            target_assignment_group_name=self.inc_group.name,
            is_active=True,
            enable_auto_assignment=True,
            msp_id=self.msp_id
        )
        self.db.add(inc_rule)

        # 2. Create Problem Routing Rule
        prob_rule = AssignmentRoutingRule(
            id=uuid.uuid4(),
            rule_name="Problem Rule - Database Reactive",
            module_type="problem",
            priority_order=2,
            category_name="Database",
            problem_type="Reactive",
            incident_source="*",
            target_assignment_group_id=self.prob_group.id,
            target_assignment_group_name=self.prob_group.name,
            is_active=True,
            enable_auto_assignment=True,
            msp_id=self.msp_id
        )
        self.db.add(prob_rule)
        self.db.commit()

        # Test Problem Routing:
        matched_prob_rule, logs = routing_engine_service.evaluate_problem_routing(
            db=self.db,
            problem_data={
                "category_name": "Database",
                "problem_type": "Reactive",
                "priority": "P2 - High",
            },
            msp_id=self.msp_id,
            customer_id=self.customer_id
        )
        self.assertIsNotNone(matched_prob_rule)
        self.assertEqual(matched_prob_rule.target_assignment_group_id, self.prob_group.id)
        self.assertEqual(matched_prob_rule.target_assignment_group_name, "Database Problem Group")

        # Test Incident Routing does NOT match Problem Rule:
        matched_inc_rule, inc_logs = routing_engine_service.evaluate_routing_rules(
            db=self.db,
            ticket_data={
                "category": "Database",
                "source": "ITSM",
                "priority": "P2 - High",
            },
            msp_id=self.msp_id,
            customer_id=self.customer_id
        )
        self.assertIsNotNone(matched_inc_rule)
        self.assertEqual(matched_inc_rule.target_assignment_group_id, self.inc_group.id)
        self.assertEqual(matched_inc_rule.target_assignment_group_name, "Network Incident Group")

    def test_problem_type_mismatch_falls_through(self):
        # Create Proactive problem rule
        prob_rule = AssignmentRoutingRule(
            id=uuid.uuid4(),
            rule_name="Problem Rule - Proactive Only",
            module_type="problem",
            priority_order=1,
            category_name="Database",
            problem_type="Proactive",
            target_assignment_group_id=self.prob_group.id,
            target_assignment_group_name=self.prob_group.name,
            is_active=True,
            enable_auto_assignment=True,
            msp_id=self.msp_id
        )
        self.db.add(prob_rule)
        self.db.commit()

        # A Reactive problem should not match this rule
        matched_rule, logs = routing_engine_service.evaluate_problem_routing(
            db=self.db,
            problem_data={
                "category_name": "Database",
                "problem_type": "Reactive",
                "priority": "P2 - High",
            },
            msp_id=self.msp_id,
            customer_id=self.customer_id
        )
        self.assertIsNone(matched_rule)

    def test_pir_creation_routes_via_problem_routing_rule_and_scopes_by_manager(self):
        from app.models.assignment_group import GroupManager
        from app.models.problem import ProblemInvestigationRequest
        from app.modules.problem.service import ProblemService
        from app.modules.problem.schemas import ProblemInvestigationRequestCreate

        # Create two Problem Managers: PM1 for prob_group, PM2 for another group
        pm1 = User(
            id=uuid.uuid4(),
            email="pm1@test.com",
            role="problem_manager",
            problem_assignment_group_id=self.prob_group.id,
            msp_id=self.msp_id,
            is_active=True
        )
        self.db.add(pm1)

        other_group = AssignmentGroup(
            id=uuid.uuid4(),
            name="Hardware Problem Group",
            module_type="problem",
            is_active=True,
            msp_id=self.msp_id
        )
        self.db.add(other_group)

        pm2 = User(
            id=uuid.uuid4(),
            email="pm2@test.com",
            role="problem_manager",
            problem_assignment_group_id=other_group.id,
            msp_id=self.msp_id,
            is_active=True
        )
        self.db.add(pm2)

        # Link pm1 as group manager of prob_group
        gm1 = GroupManager(
            id=uuid.uuid4(),
            group_id=self.prob_group.id,
            manager_id=pm1.id
        )
        self.db.add(gm1)

        # Problem Routing Rule for Database category -> targets prob_group
        prob_rule = AssignmentRoutingRule(
            id=uuid.uuid4(),
            rule_name="Route Database PIR to DB Problem Group",
            module_type="problem",
            priority_order=1,
            category_name="Database",
            problem_type="*",
            target_assignment_group_id=self.prob_group.id,
            target_assignment_group_name=self.prob_group.name,
            is_active=True,
            msp_id=self.msp_id
        )
        self.db.add(prob_rule)
        self.db.commit()

        # Submit PIR with category Database
        agent = User(id=uuid.uuid4(), email="agent@test.com", role="agent", msp_id=self.msp_id, is_active=True)
        self.db.add(agent)
        self.db.commit()

        req_in = ProblemInvestigationRequestCreate(
            title="Database performance degradation",
            description="Queries timing out frequently",
            category="Database",
            priority="P1 - Critical"
        )
        pir_res = ProblemService.create_investigation_request(self.db, req_in, agent)

        # 1. Verify PIR was routed to prob_group and assigned to pm1!
        self.assertEqual(pir_res.target_assignment_group_id, self.prob_group.id)
        self.assertEqual(pir_res.target_assignment_group_name, "Database Problem Group")
        self.assertEqual(pir_res.assigned_reviewer_id, pm1.id)
        self.assertEqual(pir_res.status, "Pending Review")

        # 2. Verify Scoping:
        # pm1 (Manager of Database Problem Group) sees this PIR!
        pm1_list = ProblemService.list_investigation_requests(self.db, self.msp_id, user=pm1)
        self.assertEqual(len(pm1_list), 1)
        self.assertEqual(pm1_list[0].id, pir_res.id)

        # pm2 (Manager of Hardware Problem Group) should NOT see this PIR!
        pm2_list = ProblemService.list_investigation_requests(self.db, self.msp_id, user=pm2)
        self.assertEqual(len(pm2_list), 0)
