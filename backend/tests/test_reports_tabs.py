import unittest
from unittest.mock import MagicMock
from uuid import uuid4
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.db.base import Base
from app.models.user import User
from app.models.ticket import Ticket
from app.models.assignment_group import AssignmentGroup, GroupMember
from app.models.customer import Customer
from app.modules.reports.api import get_report_tab_data

class TestReportsTabs(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine("sqlite:///:memory:", echo=False)
        Base.metadata.create_all(bind=self.engine)
        self.SessionLocal = sessionmaker(bind=self.engine)
        self.db = self.SessionLocal()

        self.msp_id = uuid4()
        self.msp_admin = User(
            id=uuid4(),
            email="admin@msp.com",
            role="admin",
            msp_id=self.msp_id,
            is_active=True,
            is_deleted=False,
            full_name="MSP Admin"
        )
        self.agent = User(
            id=uuid4(),
            email="agent1@msp.com",
            role="agent",
            msp_id=self.msp_id,
            is_active=True,
            is_deleted=False,
            full_name="Agent One"
        )
        self.grp = AssignmentGroup(
            id=uuid4(),
            name="L1 Support",
            owner_type="MSP",
            msp_id=self.msp_id,
            is_active=True,
            is_deleted=False
        )
        self.gm = GroupMember(
            id=uuid4(),
            group_id=self.grp.id,
            user_id=self.agent.id,
            is_deleted=False
        )
        self.db.add_all([self.msp_admin, self.agent, self.grp, self.gm])
        self.db.commit()

    def tearDown(self):
        self.db.close()
        Base.metadata.drop_all(bind=self.engine)

    def test_agents_tab_with_zero_tickets(self):
        # Even with zero tickets, agents tab should load cleanly without KeyError or 500
        res = get_report_tab_data(
            tab="agents",
            date_range="30d",
            db=self.db,
            current_user=self.msp_admin
        )
        self.assertIn("table", res)
        self.assertIn("agent_workload", res)
        self.assertIn("agent_resolution", res)
        self.assertIn("agent_sla", res)
        self.assertEqual(len(res["table"]), 1)
        self.assertEqual(res["agent_workload"][0]["count"], 0)
        self.assertEqual(res["agent_resolution"][0]["count"], 0)

    def test_agents_tab_with_tickets(self):
        from datetime import datetime
        t1 = Ticket(
            id=uuid4(),
            ticket_number="INC-101",
            title="Ticket 1",
            description="Test ticket description",
            status="In Progress",
            priority="P1",
            msp_id=self.msp_id,
            assigned_to_id=self.agent.id,
            assigned_group="L1 Support",
            created_at=datetime.utcnow(),
            is_deleted=False
        )
        self.db.add(t1)
        self.db.commit()

        res = get_report_tab_data(
            tab="agents",
            date_range="30d",
            db=self.db,
            current_user=self.msp_admin
        )
        self.assertIn("table", res)
        self.assertEqual(len(res["agent_workload"]), 1)
        self.assertEqual(res["agent_workload"][0]["count"], 1)

    def test_incidents_tab_unassigned_excludes_closed_and_resolved(self):
        from datetime import datetime
        # Active unassigned ticket
        t_active_unassigned = Ticket(
            id=uuid4(),
            ticket_number="INC-201",
            title="Active Unassigned",
            description="Active unassigned description",
            status="New",
            priority="P2",
            msp_id=self.msp_id,
            assigned_to_id=None,
            assigned_group="L1 Support",
            created_at=datetime.utcnow(),
            is_deleted=False
        )
        # Active assigned ticket
        t_active_assigned = Ticket(
            id=uuid4(),
            ticket_number="INC-202",
            title="Active Assigned",
            description="Active assigned description",
            status="In Progress",
            priority="P2",
            msp_id=self.msp_id,
            assigned_to_id=self.agent.id,
            assigned_group="L1 Support",
            created_at=datetime.utcnow(),
            is_deleted=False
        )
        # Closed ticket with no agent (should NOT be counted as unassigned in triage)
        t_closed_no_agent = Ticket(
            id=uuid4(),
            ticket_number="INC-203",
            title="Closed No Agent",
            description="Closed no agent description",
            status="Closed",
            priority="P2",
            msp_id=self.msp_id,
            assigned_to_id=None,
            assigned_group="L1 Support",
            created_at=datetime.utcnow(),
            is_deleted=False
        )
        # Closed ticket with General group (should NOT be counted as unassigned in triage)
        t_closed_general = Ticket(
            id=uuid4(),
            ticket_number="INC-204",
            title="Closed General",
            description="Closed general description",
            status="Closed",
            priority="P2",
            msp_id=self.msp_id,
            assigned_to_id=self.agent.id,
            assigned_group="General",
            created_at=datetime.utcnow(),
            is_deleted=False
        )
        self.db.add_all([t_active_unassigned, t_active_assigned, t_closed_no_agent, t_closed_general])
        self.db.commit()

        res = get_report_tab_data(
            tab="incidents",
            date_range="30d",
            db=self.db,
            current_user=self.msp_admin
        )
        self.assertEqual(res["total_incidents"], 4)
        self.assertEqual(res["closed"], 2)
        self.assertEqual(res["open"], 2)
        # Unassigned triage card MUST only count active tickets pending assignment
        self.assertEqual(res["unassigned"], 1)

    def test_all_tabs_smoke(self):
        tabs = [
            "overview",
            "incidents",
            "sla",
            "assignment_groups",
            "agents",
            "customers",
            "categories",
            "resolution",
            "reopened"
        ]
        for t in tabs:
            with self.subTest(tab=t):
                res = get_report_tab_data(
                    tab=t,
                    date_range="30d",
                    db=self.db,
                    current_user=self.msp_admin
                )
                self.assertIsNotNone(res)

if __name__ == "__main__":
    unittest.main()
