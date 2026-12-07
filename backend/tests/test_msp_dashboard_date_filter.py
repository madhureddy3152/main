import unittest
from datetime import datetime, timedelta
from uuid import uuid4

from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.db.base import Base
from app.models.assignment_group import AssignmentGroup
from app.models.customer import Customer
from app.models.msp import MSP
from app.models.ticket import Ticket
from app.models.user import User
from app.modules.reports.api import get_report_tab_data, get_reports_summary


class TestMspDashboardDateFilter(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine("sqlite:///:memory:", connect_args={"check_same_thread": False})
        Base.metadata.create_all(bind=self.engine)
        SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=self.engine)
        self.db = SessionLocal()
        self.now = datetime.utcnow()
        self.ist_now = self.now + timedelta(hours=5, minutes=30)

        self.msp = MSP(
            id=uuid4(),
            name="Primary MSP",
            code="PMSP",
            domain="pmsp.local",
            is_active=True,
        )
        self.db.add(self.msp)

        self.msp_admin = User(
            id=uuid4(),
            email="admin@pmsp.local",
            full_name="MSP Admin",
            hashed_password="x",
            role="msp_admin",
            user_type="msp_staff",
            msp_id=self.msp.id,
            is_active=True,
            created_at=self.now - timedelta(days=120),
        )
        self.agent = User(
            id=uuid4(),
            email="agent@pmsp.local",
            full_name="Agent One",
            hashed_password="x",
            role="agent",
            user_type="msp_staff",
            msp_id=self.msp.id,
            is_active=True,
            created_at=self.now - timedelta(days=5),
        )
        self.db.add_all([self.msp_admin, self.agent])

        self.group = AssignmentGroup(
            id=uuid4(),
            name="Service Desk",
            owner_type="MSP",
            msp_id=self.msp.id,
            is_active=True,
            is_deleted=False,
        )
        self.db.add(self.group)

        # Customers registered across distinct windows: 2d ago, 20d ago, 70d ago
        self.cust_recent = Customer(
            id=uuid4(),
            msp_id=self.msp.id,
            name="Recent Corp",
            code="REC1",
            is_active=True,
            created_at=self.now - timedelta(days=2),
        )
        self.cust_mid = Customer(
            id=uuid4(),
            msp_id=self.msp.id,
            name="Month Corp",
            code="MON1",
            is_active=True,
            created_at=self.now - timedelta(days=20),
        )
        self.cust_old = Customer(
            id=uuid4(),
            msp_id=self.msp.id,
            name="Quarter Corp",
            code="QTR1",
            is_active=True,
            created_at=self.now - timedelta(days=70),
        )
        self.db.add_all([self.cust_recent, self.cust_mid, self.cust_old])
        self.db.flush()

        # Tickets across 7d, 30d, and 3-month windows
        self.t_2d = Ticket(
            id=uuid4(),
            ticket_number="INC-2D",
            title="Recent P1",
            description="2d ago",
            priority="P1 - Critical",
            status="New",
            msp_id=self.msp.id,
            customer_id=self.cust_recent.id,
            requester_id=self.msp_admin.id,
            created_by=self.msp_admin.id,
            assignment_group_id=self.group.id,
            assigned_group=self.group.name,
            waiting_for_msp=True,
            response_breached=True,
            resolution_sla_due=self.now + timedelta(minutes=15),
            created_at=self.now - timedelta(days=2),
            updated_at=self.now - timedelta(days=2),
        )
        self.t_20d = Ticket(
            id=uuid4(),
            ticket_number="INC-20D",
            title="Month P2",
            description="20d ago",
            priority="P2 - High",
            status="In Progress",
            msp_id=self.msp.id,
            customer_id=self.cust_mid.id,
            requester_id=self.msp_admin.id,
            created_by=self.msp_admin.id,
            assignment_group_id=self.group.id,
            assigned_group=self.group.name,
            assigned_to_id=self.agent.id,
            waiting_for_msp=True,
            resolution_breached=True,
            created_at=self.now - timedelta(days=20),
            updated_at=self.now - timedelta(days=20),
        )
        self.t_70d = Ticket(
            id=uuid4(),
            ticket_number="INC-70D",
            title="Quarter P3",
            description="70d ago",
            priority="P3 - Moderate",
            status="Resolved",
            msp_id=self.msp.id,
            customer_id=self.cust_old.id,
            requester_id=self.msp_admin.id,
            created_by=self.msp_admin.id,
            assignment_group_id=self.group.id,
            assigned_group=self.group.name,
            assigned_to_id=self.agent.id,
            waiting_for_msp=True,
            created_at=self.now - timedelta(days=70),
            resolved_at=self.now - timedelta(days=69),
            updated_at=self.now - timedelta(days=69),
        )
        self.db.add_all([self.t_2d, self.t_20d, self.t_70d])
        self.db.commit()

    def tearDown(self):
        self.db.close()
        Base.metadata.drop_all(bind=self.engine)

    def test_7d_and_30d_daily_trends_and_sparkline_consistency(self):
        s7 = get_reports_summary(group="All", date_range="7d", db=self.db, current_user=self.msp_admin)
        self.assertEqual(s7.total_customers, 1)
        self.assertEqual(s7.active_incidents, 1)
        self.assertEqual(s7.critical_p1_count, 1)
        self.assertEqual(s7.resp_breached_count, 1)
        self.assertEqual(s7.at_risk_count, 1)
        self.assertEqual(s7.active_staff_count, 2)
        self.assertEqual(len(s7.trend_7d), 7)
        self.assertEqual(sum(t.created for t in s7.trend_7d), 1)
        self.assertEqual(len(s7.sparklines["active_incidents"]), 7)
        self.assertEqual(s7.sparklines["total_customers"][-1], float(s7.total_customers))
        self.assertEqual(s7.sparklines["active_incidents"][-1], float(s7.active_incidents))
        self.assertEqual(s7.sparklines["critical_p1"][-1], float(s7.critical_p1_count))
        self.assertEqual(s7.sparklines["sla_compliant"][-1], float(s7.sla_compliance_rate))

        s30 = get_reports_summary(group="All", date_range="30d", db=self.db, current_user=self.msp_admin)
        self.assertEqual(s30.total_customers, 2)
        self.assertEqual(s30.active_incidents, 2)
        self.assertEqual(s30.res_breached_count, 1)
        self.assertEqual(len(s30.trend_7d), 30)
        self.assertEqual(sum(t.created for t in s30.trend_7d), 2)
        self.assertEqual(len(s30.sparklines["active_incidents"]), 30)
        self.assertEqual(s30.sparklines["total_customers"][-1], float(s30.total_customers))
        self.assertEqual(s30.sparklines["active_incidents"][-1], float(s30.active_incidents))

    def test_3_month_and_custom_date_range_filtering(self):
        s3m = get_reports_summary(group="All", date_range="last_3_months", db=self.db, current_user=self.msp_admin)
        self.assertEqual(s3m.total_customers, 3)
        self.assertEqual(s3m.active_incidents, 3)
        self.assertEqual(s3m.resolved_tickets, 1)
        self.assertGreaterEqual(len(s3m.trend_7d), 3)
        self.assertLessEqual(len(s3m.trend_7d), 4)
        self.assertEqual(sum(t.created for t in s3m.trend_7d), 3)
        self.assertEqual(sum(t.resolved for t in s3m.trend_7d), 1)
        self.assertEqual(s3m.sparklines["total_customers"][-1], 3.0)

        # Custom range covering only 25d ago .. 15d ago (captures only t_20d & cust_mid)
        c_start = (self.ist_now - timedelta(days=25)).strftime("%Y-%m-%d")
        c_end = (self.ist_now - timedelta(days=15)).strftime("%Y-%m-%d")
        sc = get_reports_summary(
            group="All",
            date_range="custom",
            start_date=c_start,
            end_date=c_end,
            db=self.db,
            current_user=self.msp_admin,
        )
        self.assertEqual(sc.total_customers, 1)
        self.assertEqual(sc.active_incidents, 1)
        self.assertEqual(sc.critical_p1_count, 0)
        self.assertEqual(sc.res_breached_count, 1)

        # Customer Health & Agent Workload tab queries with custom range stay strictly scoped
        cust_tab = get_report_tab_data(
            tab="customers",
            date_range="custom",
            start_date=c_start,
            end_date=c_end,
            db=self.db,
            current_user=self.msp_admin,
        )
        cust_by_name = {r["customer"]: r for r in cust_tab["table"]}
        self.assertNotIn("Recent Corp", cust_by_name)
        self.assertEqual(cust_by_name["Month Corp"]["total_incidents"], 1)

        agent_tab = get_report_tab_data(
            tab="agents",
            date_range="custom",
            start_date=c_start,
            end_date=c_end,
            db=self.db,
            current_user=self.msp_admin,
        )
        agent_by_name = {r["agent"]: r for r in agent_tab["table"]}
        self.assertEqual(agent_by_name["Agent One"]["assigned"], 1)


if __name__ == "__main__":
    unittest.main()
