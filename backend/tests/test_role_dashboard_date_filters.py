import os
import sys
import unittest
from datetime import datetime, timedelta
from uuid import uuid4

from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

import app.db.base  # noqa: F401 - register all SQLAlchemy models
from app.api.deps import get_db
from app.core.security import create_access_token, get_password_hash
from app.db.base_class import Base
from app.main import app
from app.models.assignment_group import AssignmentGroup, GroupManager, GroupMember
from app.models.customer import Customer
from app.models.msp import MSP
from app.models.problem import Problem
from app.models.ticket import Ticket
from app.models.user import User


class TestRoleDashboardDateFilters(unittest.TestCase):
    """Verify backend date range filters for Agent, Manager, Problem Agent, and Platform dashboards."""

    @classmethod
    def setUpClass(cls):
        cls.engine = create_engine(
            "sqlite://",
            connect_args={"check_same_thread": False},
            poolclass=StaticPool,
        )
        cls.TestingSessionLocal = sessionmaker(
            autocommit=False, autoflush=False, bind=cls.engine
        )

    def setUp(self):
        Base.metadata.create_all(bind=self.engine)
        self.db = self.TestingSessionLocal()

        def override_get_db():
            try:
                yield self.db
            finally:
                pass

        app.dependency_overrides[get_db] = override_get_db
        self.client = TestClient(app)

        now = datetime.utcnow()
        old_dt = now - timedelta(days=45)
        recent_dt = now - timedelta(days=1)

        self.msp = MSP(
            id=uuid4(),
            name="Filter MSP",
            code=f"FMSP{uuid4().hex[:4].upper()}",
            domain=f"fmsp-{uuid4().hex[:4]}.local",
            is_active=True,
            status="active",
            created_at=recent_dt,
        )
        self.db.add(self.msp)

        self.cust = Customer(
            id=uuid4(),
            name="Filter Corp",
            code=f"FCORP{uuid4().hex[:4].upper()}",
            msp_id=self.msp.id,
            is_active=True,
            is_deleted=False,
            status="active",
            created_at=old_dt,
        )
        self.db.add(self.cust)

        self.group = AssignmentGroup(
            id=uuid4(),
            name="MSP L1 Support",
            owner_type="MSP",
            msp_id=self.msp.id,
            is_active=True,
            is_deleted=False,
        )
        self.db.add(self.group)

        pw_hash = get_password_hash("TestPass123!")
        self.super_admin = User(
            id=uuid4(),
            email="super@platform.local",
            full_name="Super Admin",
            hashed_password=pw_hash,
            role="admin",
            is_superuser=True,
            is_active=True,
            activation_status="Active",
        )
        self.manager = User(
            id=uuid4(),
            email="mgr@fmsp.local",
            full_name="Support Manager",
            hashed_password=pw_hash,
            role="manager",
            msp_id=self.msp.id,
            assignment_group_id=self.group.id,
            is_active=True,
            activation_status="Active",
        )
        self.agent = User(
            id=uuid4(),
            email="agent@fmsp.local",
            full_name="Support Agent",
            hashed_password=pw_hash,
            role="agent",
            msp_id=self.msp.id,
            assignment_group_id=self.group.id,
            is_active=True,
            activation_status="Active",
        )
        self.db.add_all([self.super_admin, self.manager, self.agent])
        self.db.flush()

        self.db.add(GroupManager(group_id=self.group.id, manager_id=self.manager.id, is_deleted=False))
        self.db.add(GroupMember(group_id=self.group.id, user_id=self.agent.id, is_deleted=False))

        # Recent vs old assigned tickets
        self.recent_assigned = Ticket(
            id=uuid4(),
            ticket_number="INC-REC-1",
            title="Recent assigned incident",
            description="Recent",
            priority="P2 - High",
            status="In Progress",
            msp_id=self.msp.id,
            assignment_group_id=self.group.id,
            assigned_group=self.group.name,
            assigned_to_id=self.agent.id,
            requester_id=self.agent.id,
            created_at=recent_dt,
        )
        self.old_assigned = Ticket(
            id=uuid4(),
            ticket_number="INC-OLD-1",
            title="Old assigned incident",
            description="Old",
            priority="P3 - Moderate",
            status="In Progress",
            msp_id=self.msp.id,
            assignment_group_id=self.group.id,
            assigned_group=self.group.name,
            assigned_to_id=self.agent.id,
            requester_id=self.agent.id,
            created_at=old_dt,
        )
        # Recent vs old unassigned tickets
        self.recent_unassigned = Ticket(
            id=uuid4(),
            ticket_number="INC-UNASG-1",
            title="Recent unassigned",
            description="Recent",
            priority="P2 - High",
            status="New",
            msp_id=self.msp.id,
            assignment_group_id=self.group.id,
            assigned_group=self.group.name,
            requester_id=self.agent.id,
            created_at=recent_dt,
        )
        self.old_unassigned = Ticket(
            id=uuid4(),
            ticket_number="INC-UNASG-OLD",
            title="Old unassigned",
            description="Old",
            priority="P3 - Moderate",
            status="New",
            msp_id=self.msp.id,
            assignment_group_id=self.group.id,
            assigned_group=self.group.name,
            requester_id=self.agent.id,
            created_at=old_dt,
        )
        self.db.add_all([
            self.recent_assigned,
            self.old_assigned,
            self.recent_unassigned,
            self.old_unassigned,
        ])

        # Recent vs old Problems for Problem Agent
        self.recent_problem = Problem(
            id=uuid4(),
            problem_number="PRB-REC-1",
            title="Recent problem",
            description="Recent",
            priority="P2 - High",
            status="Assess",
            msp_id=self.msp.id,
            assignment_group_id=self.group.id,
            assigned_to_id=self.agent.id,
            primary_technical_owner_id=self.agent.id,
            created_at=recent_dt,
        )
        self.old_problem = Problem(
            id=uuid4(),
            problem_number="PRB-OLD-1",
            title="Old problem",
            description="Old",
            priority="P3 - Moderate",
            status="Assess",
            msp_id=self.msp.id,
            assignment_group_id=self.group.id,
            assigned_to_id=self.agent.id,
            primary_technical_owner_id=self.agent.id,
            created_at=old_dt,
        )
        self.db.add_all([self.recent_problem, self.old_problem])
        self.db.commit()

        self.start_7d = (now - timedelta(days=6)).strftime("%Y-%m-%d")
        self.end_today = now.strftime("%Y-%m-%d")
        self.start_60d = (now - timedelta(days=60)).strftime("%Y-%m-%d")

    def tearDown(self):
        app.dependency_overrides.clear()
        self.db.close()
        Base.metadata.drop_all(bind=self.engine)

    def _headers(self, user: User) -> dict:
        token = create_access_token(
            subject=str(user.id),
            extra_claims={
                "role": user.role,
                "msp_id": str(user.msp_id) if user.msp_id else None,
            },
        )
        return {"Authorization": f"Bearer {token}"}

    def test_queue_endpoints_filter_by_created_date_range(self):
        h = self._headers(self.agent)
        # Last 7 days: only recent tickets returned
        my_7d = self.client.get(
            "/api/v1/queues/my",
            params={"page_size": 50, "created_from": self.start_7d, "created_to": self.end_today},
            headers=h,
        )
        self.assertEqual(my_7d.status_code, 200, my_7d.text)
        self.assertEqual(my_7d.json()["total_count"], 1)

        # Wide range: both recent & old returned
        my_60d = self.client.get(
            "/api/v1/queues/my",
            params={"page_size": 50, "created_from": self.start_60d, "created_to": self.end_today},
            headers=h,
        )
        self.assertEqual(my_60d.status_code, 200, my_60d.text)
        self.assertEqual(my_60d.json()["total_count"], 2)

        team_7d = self.client.get(
            "/api/v1/queues/team",
            params={"page_size": 50, "created_from": self.start_7d, "created_to": self.end_today},
            headers=h,
        )
        self.assertEqual(team_7d.status_code, 200, team_7d.text)
        self.assertEqual(team_7d.json()["total_count"], 2)

        avail_7d = self.client.get(
            "/api/v1/queues/available",
            params={"page_size": 50, "created_from": self.start_7d, "created_to": self.end_today},
            headers=h,
        )
        self.assertEqual(avail_7d.status_code, 200, avail_7d.text)
        self.assertEqual(avail_7d.json()["total_count"], 1)

    def test_manager_dashboard_filters_by_date_range(self):
        h = self._headers(self.manager)
        r_7d = self.client.get(
            f"/api/v1/managers/{self.manager.id}/dashboard",
            params={"group_id": "all", "date_range": "7d", "start_date": self.start_7d, "end_date": self.end_today},
            headers=h,
        )
        self.assertEqual(r_7d.status_code, 200, r_7d.text)
        self.assertEqual(r_7d.json()["open_tickets_count"], 2)
        self.assertEqual(len(r_7d.json()["sparklines"]["active_incidents"]), 7)

        r_60d = self.client.get(
            f"/api/v1/managers/{self.manager.id}/dashboard",
            params={"group_id": "all", "date_range": "custom", "start_date": self.start_60d, "end_date": self.end_today},
            headers=h,
        )
        self.assertEqual(r_60d.status_code, 200, r_60d.text)
        self.assertEqual(r_60d.json()["open_tickets_count"], 4)

    def test_problem_agent_and_platform_dashboards_filter_by_date_range(self):
        h_agent = self._headers(self.agent)
        pa_7d = self.client.get(
            "/api/v1/problems/agent-dashboard",
            params={"date_range": "7d", "start_date": self.start_7d, "end_date": self.end_today},
            headers=h_agent,
        )
        self.assertEqual(pa_7d.status_code, 200, pa_7d.text)
        self.assertEqual(pa_7d.json()["my_active_problems"], 1)

        pa_60d = self.client.get(
            "/api/v1/problems/agent-dashboard",
            params={"date_range": "custom", "start_date": self.start_60d, "end_date": self.end_today},
            headers=h_agent,
        )
        self.assertEqual(pa_60d.status_code, 200, pa_60d.text)
        self.assertEqual(pa_60d.json()["my_active_problems"], 2)

        from app.modules.platform.api import get_platform_analytics
        plat_7d = get_platform_analytics(
            date_range="7d",
            start_date=self.start_7d,
            end_date=self.end_today,
            db=self.db,
            _=self.super_admin,
        )
        self.assertEqual(plat_7d["total_customers"], 0)
        self.assertEqual(plat_7d["total_tickets"], 2)

        plat_60d = get_platform_analytics(
            date_range="custom",
            start_date=self.start_60d,
            end_date=self.end_today,
            db=self.db,
            _=self.super_admin,
        )
        self.assertEqual(plat_60d["total_customers"], 1)
        self.assertEqual(plat_60d["total_tickets"], 4)


if __name__ == "__main__":
    unittest.main()
