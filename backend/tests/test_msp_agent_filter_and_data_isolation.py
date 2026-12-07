import unittest
from uuid import uuid4
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from app.db.base_class import Base
from app.models.msp import MSP
from app.models.customer import Customer
from app.models.user import User
from app.models.ticket import Ticket
from app.models.assignment_group import AssignmentGroup
from app.modules.reports.api import get_reports_metadata
from app.modules.incident.repository import incident_repo

class TestMspAgentFilterAndDataIsolation(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine("sqlite:///:memory:")
        Base.metadata.create_all(bind=self.engine)
        Session = sessionmaker(bind=self.engine)
        self.db = Session()

        # Create MSP
        self.msp = MSP(id=uuid4(), name="Test MSP", code="TMSP", domain="testmsp.com", is_active=True)
        self.db.add(self.msp)

        # MSP Admin & Agent
        self.msp_admin = User(
            id=uuid4(),
            email="mspadmin@test.com",
            full_name="MSP Admin",
            role="admin",
            user_type="msp",
            msp_id=self.msp.id,
            customer_id=None,
            is_active=True,
            is_deleted=False
        )
        self.msp_agent = User(
            id=uuid4(),
            email="mspagent@test.com",
            full_name="MSP Agent",
            role="agent",
            user_type="msp",
            msp_id=self.msp.id,
            customer_id=None,
            is_active=True,
            is_deleted=False
        )
        self.db.add_all([self.msp_admin, self.msp_agent])

        # Customer with internal support team
        self.customer = Customer(
            id=uuid4(),
            name="Acme Corp",
            code="ACME",
            slug="acme",
            msp_id=self.msp.id,
            is_active=True,
            support_team_available=True
        )
        self.db.add(self.customer)

        # Customer Agent
        self.cust_agent = User(
            id=uuid4(),
            email="custagent@acme.com",
            full_name="Customer Agent 1",
            role="agent",
            user_type="customer",
            msp_id=self.msp.id,
            customer_id=self.customer.id,
            is_active=True,
            is_deleted=False
        )
        self.db.add(self.cust_agent)
        self.db.commit()

    def tearDown(self):
        self.db.close()

    def test_reports_meta_excludes_customer_agents_for_msp(self):
        meta = get_reports_metadata(db=self.db, current_user=self.msp_admin)
        agent_names = [a["name"] for a in meta.get("agents", [])]
        self.assertIn("MSP Agent", agent_names)
        self.assertNotIn("Customer Agent 1", agent_names)

    def test_reports_meta_only_shows_customer_agents_for_customer(self):
        meta = get_reports_metadata(db=self.db, current_user=self.cust_agent)
        agent_names = [a["name"] for a in meta.get("agents", [])]
        self.assertIn("Customer Agent 1", agent_names)
        self.assertNotIn("MSP Agent", agent_names)

    def test_incident_organization_isolation_in_get_paginated(self):
        # 1. MSP Internal ticket
        t_msp = Ticket(
            id=uuid4(),
            ticket_number="INC100",
            title="MSP Internal Issue",
            description="desc",
            status="New",
            priority="P2 - High",
            msp_id=self.msp.id,
            customer_id=None,
            support_team_available=False,
            waiting_for_msp=False,
            is_escalated=False,
            is_deleted=False
        )

        # 2. Customer Internal ticket (NOT escalated, support_team_available=True, waiting_for_msp=False)
        t_cust_internal = Ticket(
            id=uuid4(),
            ticket_number="INC101",
            title="Customer Internal Unescalated",
            description="desc",
            status="New",
            priority="P2 - High",
            msp_id=self.msp.id,
            customer_id=self.customer.id,
            support_team_available=True,
            waiting_for_msp=False,
            is_escalated=False,
            is_deleted=False
        )

        # 3. Customer Internal ticket with NULL waiting_for_msp and NULL is_escalated
        t_cust_nulls = Ticket(
            id=uuid4(),
            ticket_number="INC102",
            title="Customer Internal With Nulls",
            description="desc",
            status="New",
            priority="P2 - High",
            msp_id=self.msp.id,
            customer_id=self.customer.id,
            support_team_available=True,
            waiting_for_msp=None,
            is_escalated=None,
            is_deleted=False
        )

        # 4. Customer ticket escalated to MSP manually
        t_cust_escalated = Ticket(
            id=uuid4(),
            ticket_number="INC103",
            title="Customer Escalated to MSP",
            description="desc",
            status="New",
            priority="P1 - Critical",
            msp_id=self.msp.id,
            customer_id=self.customer.id,
            support_team_available=True,
            waiting_for_msp=True,
            is_escalated=True,
            is_deleted=False
        )

        self.db.add_all([t_msp, t_cust_internal, t_cust_nulls, t_cust_escalated])
        self.db.commit()

        # Query as MSP staff (waiting_for_msp=True)
        items, total, _ = incident_repo.get_paginated(
            db=self.db,
            msp_id=self.msp.id,
            waiting_for_msp=True
        )
        returned_numbers = [t.ticket_number for t in items]

        # Must include MSP internal ticket
        self.assertIn("INC100", returned_numbers)
        # Must include manually escalated customer ticket
        self.assertIn("INC103", returned_numbers)
        # Must strictly EXCLUDE customer unescalated tickets
        self.assertNotIn("INC101", returned_numbers)
        self.assertNotIn("INC102", returned_numbers)
        self.assertEqual(total, 2)
