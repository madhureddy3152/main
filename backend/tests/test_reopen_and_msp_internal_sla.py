import unittest
import uuid
import math
from datetime import datetime, timedelta
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

import app.db.base
from app.db.base_class import Base
from app.models.user import User
from app.models.msp import MSP
from app.models.customer import Customer
from app.models.admin_config import AdminSystemConfig
from app.models.assignment_group import AssignmentGroup
from app.models.ticket import Ticket
from app.models.sla import SLA
from app.modules.incident.service import incident_service, _get_sla_policy
from app.modules.incident.api import _calculate_ticket_slas
from app.modules.incident.schemas import TicketReopenRequest, TicketResolveRequest, TicketTransferRequest


class TestReopenAndMspInternalSLA(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine("sqlite:///:memory:", echo=False)
        Base.metadata.create_all(bind=self.engine)
        SessionLocal = sessionmaker(bind=self.engine)
        self.db = SessionLocal()

        self.msp_id = uuid.uuid4()
        self.customer_id = uuid.uuid4()

        # MSP Tenant
        self.msp = MSP(
            id=self.msp_id,
            name="Primary MSP",
            code="MSP001",
            domain="msp.test.com",
            internal_sla_tier="None",  # Explicitly No SLA for internal incidents
            is_active=True
        )
        self.db.add(self.msp)

        # Admin Config for MSP
        self.admin_cfg = AdminSystemConfig(
            id=uuid.uuid4(),
            msp_id=self.msp_id,
            customer_id=None,
            internal_sla_tier="None",
            reopen_sla_policy="continue",
            auto_close_enabled=True,
            auto_close_days=7
        )
        self.db.add(self.admin_cfg)

        # Customer Tenant
        self.customer = Customer(
            id=self.customer_id,
            name="Acme Corp",
            code="ACME",
            msp_id=self.msp_id,
            contract_tier="Gold",
            is_active=True
        )
        self.db.add(self.customer)

        # MSP Admin User
        self.admin = User(
            id=uuid.uuid4(),
            email="admin@msp.com",
            full_name="MSP Admin",
            role="msp_admin",
            msp_id=self.msp_id,
            is_active=True,
            is_deleted=False,
            is_superuser=True
        )
        self.db.add(self.admin)

        # Customer User
        self.cust_user = User(
            id=uuid.uuid4(),
            email="user@acme.com",
            full_name="Customer User",
            role="user",
            customer_id=self.customer_id,
            msp_id=self.msp_id,
            is_active=True,
            is_deleted=False
        )
        self.db.add(self.cust_user)

        # MSP Assignment Group
        self.msp_group = AssignmentGroup(
            id=uuid.uuid4(),
            name="MSP L2 Support",
            msp_id=self.msp_id,
            customer_id=None,
            owner_type="MSP",
            is_deleted=False
        )
        self.db.add(self.msp_group)

        # Customer Assignment Group
        self.cust_group = AssignmentGroup(
            id=uuid.uuid4(),
            name="Customer IT",
            msp_id=self.msp_id,
            customer_id=self.customer_id,
            owner_type="Customer",
            is_deleted=False
        )
        self.db.add(self.cust_group)

        # General MSP SLA (available in DB, but internal tier is None)
        self.msp_sla = SLA(
            id=uuid.uuid4(),
            name="MSP Standard P1",
            msp_id=self.msp_id,
            customer_id=None,
            priority="P1 - Critical",
            response_time_minutes=15,
            resolution_time_minutes=60,
            business_hours_mode="24x7"
        )
        self.db.add(self.msp_sla)

        # Customer Gold SLA
        self.cust_sla = SLA(
            id=uuid.uuid4(),
            name="Customer Gold P1",
            msp_id=self.msp_id,
            customer_id=self.customer_id,
            priority="P1 - Critical",
            response_time_minutes=15,
            resolution_time_minutes=60,
            business_hours_mode="24x7"
        )
        self.db.add(self.cust_sla)

        self.db.commit()

    def tearDown(self):
        self.db.close()
        Base.metadata.drop_all(bind=self.engine)

    def test_case_1_msp_internal_no_sla(self):
        """Case 1: When MSP Internal has No SLA, no SLA is assigned or retained."""
        # 1. Verify _get_sla_policy returns None for MSP Internal
        policy = _get_sla_policy(self.db, "P1 - Critical", customer_id=None, msp_id=self.msp_id)
        self.assertIsNone(policy, "Expected None SLA policy when internal_sla_tier is 'None'")

        # 2. Create MSP internal ticket
        now = datetime.utcnow()
        ticket = Ticket(
            id=uuid.uuid4(),
            ticket_number="INC-INT-001",
            title="MSP Internal Server Issue",
            description="Internal server check",
            priority="P1 - Critical",
            status="New",
            customer_id=None,
            msp_id=self.msp_id,
            created_by_user_id=self.admin.id,
            created_at=now
        )
        self.db.add(ticket)
        self.db.commit()

        # Compute SLA metrics on this internal ticket
        resp_sla, res_sla, sla_policy, sla_start, paused = _calculate_ticket_slas(ticket, db=self.db)
        self.assertIsNone(resp_sla, "Response SLA should be None for MSP internal ticket without SLA")
        self.assertIsNone(res_sla, "Resolution SLA should be None for MSP internal ticket without SLA")

        # 3. Transfer ticket to MSP internal group when customer ticket had SLA
        ticket.customer_id = self.customer_id
        ticket.sla_id = self.cust_sla.id
        ticket.response_sla_start = now
        ticket.resolution_sla_start = now
        ticket.response_sla_due = now + timedelta(minutes=15)
        ticket.resolution_sla_due = now + timedelta(minutes=60)
        self.db.commit()

        # Simulate setting internal ticket with No SLA during transfer
        ticket.customer_id = None
        transfer_req = TicketTransferRequest(
            assignment_group_id=self.msp_group.id,
            reason="Transferred to MSP Internal without SLA"
        )
        incident_service.transfer_ticket(self.db, ticket.id, transfer_req, self.admin)
        self.db.refresh(ticket)

        self.assertIsNone(ticket.response_sla_due, "response_sla_due must be None after transfer to MSP internal without SLA")
        self.assertIsNone(ticket.resolution_sla_due, "resolution_sla_due must be None after transfer to MSP internal without SLA")
        self.assertIsNone(ticket.sla_id, "sla_id must be None")

    def test_case_2a_reopen_resume_previous_sla_timing(self):
        """Case 2A: Reopening with 'resume' preserves elapsed time and calculates exact remaining duration."""
        now = datetime.utcnow()
        # Incident created 20 minutes ago with 60m resolution target
        created_time = now - timedelta(minutes=20)
        due_time = created_time + timedelta(minutes=60)

        ticket = Ticket(
            id=uuid.uuid4(),
            ticket_number="INC-CUST-002",
            title="Customer Outage",
            description="Outage reported",
            priority="P1 - Critical",
            status="In Progress",
            customer_id=self.customer_id,
            msp_id=self.msp_id,
            created_by_user_id=self.cust_user.id,
            created_at=created_time,
            sla_id=self.cust_sla.id,
            response_sla_start=created_time,
            resolution_sla_start=created_time,
            response_sla_due=created_time + timedelta(minutes=15),
            resolution_sla_due=due_time,
            time_spent=20,
            resolution_remaining=40 * 60  # 40 minutes remaining
        )
        self.db.add(ticket)
        self.db.commit()

        # Resolve ticket at 20 min mark
        resolve_req = TicketResolveRequest(
            resolution_summary="Resolved in 20 minutes",
            resolution_code="Solved Permanently",
            root_cause="Configuration error"
        )
        incident_service.resolve_ticket(self.db, ticket.id, resolve_req, self.admin)
        self.db.refresh(ticket)
        self.assertEqual(ticket.status, "Resolved")
        self.assertEqual(ticket.time_spent, 20)

        # Now reopen ticket with 'resume' mode
        reopen_req = TicketReopenRequest(
            reopen_reason="Issue recurring",
            reopen_sla_mode="resume"
        )
        reopened = incident_service.reopen_ticket(self.db, ticket.id, reopen_req, self.cust_user)
        self.db.refresh(reopened)

        self.assertEqual(reopened.status, "Reopened")
        # Remaining duration should be 40 minutes (2400 seconds)
        self.assertEqual(reopened.resolution_remaining, 2400)
        # Time spent preserved as 20 mins
        self.assertEqual(reopened.time_spent, 20)

        # resolution_sla_due should be approx now + 40 minutes
        expected_due = datetime.utcnow() + timedelta(minutes=40)
        diff_due = abs((reopened.resolution_sla_due - expected_due).total_seconds())
        self.assertLess(diff_due, 5, "resolution_sla_due should be ~40 minutes from now")

        # resolution_sla_start should be set to now - 20 minutes so (now - start) = 20m elapsed
        expected_start = datetime.utcnow() - timedelta(minutes=20)
        diff_start = abs((reopened.resolution_sla_start - expected_start).total_seconds())
        self.assertLess(diff_start, 5, "resolution_sla_start should be ~20 minutes in the past")

        # Check _calculate_ticket_slas
        resp_sla, res_sla, _, _, _ = _calculate_ticket_slas(reopened, db=self.db)
        self.assertIsNotNone(res_sla)
        # Remaining seconds should be approximately 2400 (40 mins)
        self.assertAlmostEqual(res_sla.remaining_seconds, 2400, delta=10)

    def test_case_2b_reopen_reset_fresh_sla_clock(self):
        """Case 2B: Reopening with 'reset' starts a fresh SLA clock strictly for configured priority."""
        now = datetime.utcnow()
        created_time = now - timedelta(hours=3)

        ticket = Ticket(
            id=uuid.uuid4(),
            ticket_number="INC-CUST-003",
            title="Customer Software Bug",
            description="Bug reported",
            priority="P1 - Critical",
            status="Resolved",
            customer_id=self.customer_id,
            msp_id=self.msp_id,
            created_by_user_id=self.cust_user.id,
            created_at=created_time,
            sla_id=self.cust_sla.id,
            response_sla_start=created_time,
            resolution_sla_start=created_time,
            response_sla_due=created_time + timedelta(minutes=15),
            resolution_sla_due=created_time + timedelta(minutes=60),
            resolved_at=now - timedelta(minutes=30),
            time_spent=150
        )
        self.db.add(ticket)
        self.db.commit()

        # Reopen with 'reset' mode (fresh SLA)
        reopen_req = TicketReopenRequest(
            reopen_reason="Fresh investigation needed",
            reopen_sla_mode="reset"
        )
        reopened = incident_service.reopen_ticket(self.db, ticket.id, reopen_req, self.cust_user)
        self.db.refresh(reopened)

        self.assertEqual(reopened.status, "Reopened")
        # Fresh SLA: time_spent cleared to 0
        self.assertEqual(reopened.time_spent, 0)
        # Fresh full resolution SLA (60 minutes = 3600 seconds)
        self.assertEqual(reopened.resolution_remaining, 3600)

        # Fresh SLA start times must be at reopen time (~now)
        diff_res_start = abs((reopened.resolution_sla_start - datetime.utcnow()).total_seconds())
        self.assertLess(diff_res_start, 5, "resolution_sla_start must be now_utc for fresh SLA")

        diff_resp_start = abs((reopened.response_sla_start - datetime.utcnow()).total_seconds())
        self.assertLess(diff_resp_start, 5, "response_sla_start must be now_utc for fresh SLA")

        # Due dates must be now + 15m and now + 60m
        expected_resp_due = datetime.utcnow() + timedelta(minutes=15)
        self.assertLess(abs((reopened.response_sla_due - expected_resp_due).total_seconds()), 5)

        expected_res_due = datetime.utcnow() + timedelta(minutes=60)
        self.assertLess(abs((reopened.resolution_sla_due - expected_res_due).total_seconds()), 5)

        # Check _calculate_ticket_slas gives fresh active SLA
        resp_sla, res_sla, _, _, _ = _calculate_ticket_slas(reopened, db=self.db)
        self.assertIsNotNone(res_sla)
        self.assertAlmostEqual(res_sla.remaining_seconds, 3600, delta=10)

    def test_unresponded_breached_response_sla_uses_live_elapsed_seconds(self):
        import uuid
        from app.modules.incident.api import _calculate_ticket_slas

        now = datetime.utcnow()
        created_time = now - timedelta(minutes=25)
        ticket = Ticket(
            id=uuid.uuid4(),
            ticket_number="INC-RESP-LIVE-1",
            title="Unacknowledged Breached Ticket",
            description="Test live breach duration when updated_at is stale",
            status="New",
            priority="P1 - Critical",
            msp_id=self.msp_id,
            customer_id=self.customer_id,
            created_by_user_id=self.cust_user.id,
            created_at=created_time,
            updated_at=created_time,  # Stale updated_at before breach
            sla_id=self.cust_sla.id,
            response_sla_start=created_time,
            resolution_sla_start=created_time,
            response_sla_due=created_time + timedelta(minutes=5),
            resolution_sla_due=created_time + timedelta(minutes=60),
            response_breached=True,
        )
        self.db.add(ticket)
        self.db.commit()

        resp_sla, _, _, _, _ = _calculate_ticket_slas(ticket, db=self.db)
        self.assertIsNotNone(resp_sla)
        self.assertEqual(resp_sla.status, "breached")
        # Breached ~20 minutes ago (1200s), must NOT collapse to 1s (+00:00:01)
        self.assertGreaterEqual(resp_sla.breached_by_seconds, 1180)

    def test_closed_breached_incident_reopen_preserves_and_counts_breached_duration(self):
        """Reopening a closed incident that had already breached preserves prior breached duration and continues counting."""
        now = datetime.utcnow()
        created_time = now - timedelta(minutes=100)
        original_due = created_time + timedelta(minutes=60)
        resolved_time = now - timedelta(minutes=10)
        closed_time = now - timedelta(minutes=5)

        ticket = Ticket(
            id=uuid.uuid4(),
            ticket_number="INC-BREACH-CLOSE-1",
            title="Closed Breached Incident",
            description="Was breached by 30m before resolve & close",
            status="Closed",
            priority="P1 - Critical",
            customer_id=self.customer_id,
            msp_id=self.msp_id,
            requester_id=self.cust_user.id,
            created_by_user_id=self.cust_user.id,
            created_at=created_time,
            sla_id=self.cust_sla.id,
            response_sla_start=created_time,
            resolution_sla_start=created_time,
            response_sla_due=created_time + timedelta(minutes=15),
            resolution_sla_due=original_due,
            sla_due_at=original_due,
            sla_breached_at=original_due,
            resolved_at=resolved_time,
            closed_at=closed_time,
            resolution_breached=True,
            resolution_remaining=0,
            time_spent=90,
            total_paused_seconds=300,
        )
        self.db.add(ticket)
        self.db.commit()

        reopen_req = TicketReopenRequest(reopen_reason="Issue returned")
        reopened = incident_service.reopen_ticket(self.db, ticket.id, reopen_req, self.cust_user)
        self.db.refresh(reopened)

        self.assertEqual(reopened.status, "Reopened")
        self.assertTrue(reopened.resolution_breached)
        self.assertEqual(reopened.resolution_remaining, 0)

        # Target must remain 60m and breached_by must preserve the prior ~30m (1800s) rather than resetting to 0s
        resp_sla, res_sla, _, _, _ = _calculate_ticket_slas(reopened, db=self.db)
        self.assertIsNotNone(res_sla)
        self.assertEqual(res_sla.status, "breached")
        self.assertGreaterEqual(res_sla.breached_by_seconds, 1790)
        self.assertAlmostEqual((reopened.resolution_sla_due - reopened.resolution_sla_start).total_seconds(), 3600, delta=5)

    def test_internal_sla_reopen_resumes_paused_duration_without_resetting(self):
        """Internal SLA ticket resolved with paused/consumed duration resumes from exact remaining time on reopen."""
        now = datetime.utcnow()
        internal_sla = SLA(
            id=uuid.uuid4(),
            name="Internal Tier - P1",
            tier_name="Internal Gold",
            msp_id=self.msp_id,
            customer_id=None,
            priority="P1 - Critical",
            response_time_minutes=15,
            resolution_time_minutes=60,
            business_hours_mode="24x7",
            reopen_timer_behavior="resume",
        )
        self.db.add(internal_sla)
        self.msp.internal_sla_tier = "Internal Gold"
        self.db.add(self.msp)
        self.db.commit()

        created_time = now - timedelta(minutes=25)
        ticket = Ticket(
            id=uuid.uuid4(),
            ticket_number="INC-INT-RESUME-1",
            title="Internal SLA Resume Check",
            description="Internal ticket paused & resolved before reopen",
            status="In Progress",
            priority="P1 - Critical",
            customer_id=None,
            msp_id=self.msp_id,
            requester_id=self.admin.id,
            created_by_user_id=self.admin.id,
            created_at=created_time,
            sla_id=internal_sla.id,
            response_sla_start=created_time,
            resolution_sla_start=created_time,
            response_sla_due=created_time + timedelta(minutes=15),
            resolution_sla_due=created_time + timedelta(minutes=60),
            sla_paused=True,
            sla_paused_at=now - timedelta(minutes=10),  # Active 15m, paused 10m -> 45m remaining
            total_paused_seconds=0,
        )
        self.db.add(ticket)
        self.db.commit()

        incident_service.resolve_ticket(
            self.db,
            ticket.id,
            TicketResolveRequest(resolution_summary="Fixed", resolution_code="Solved"),
            self.admin,
        )
        self.db.refresh(ticket)
        self.assertEqual(ticket.status, "Resolved")
        self.assertAlmostEqual(ticket.resolution_remaining, 45 * 60, delta=15)

        reopened = incident_service.reopen_ticket(
            self.db,
            ticket.id,
            TicketReopenRequest(reopen_reason="Still reproducing"),
            self.admin,
        )
        self.db.refresh(reopened)
        self.assertEqual(reopened.status, "Reopened")
        self.assertAlmostEqual(reopened.resolution_remaining, 45 * 60, delta=15)

        _, res_sla, _, _, _ = _calculate_ticket_slas(reopened, db=self.db)
        self.assertIsNotNone(res_sla)
        self.assertEqual(res_sla.status, "running")
        self.assertAlmostEqual(res_sla.remaining_seconds, 45 * 60, delta=20)


if __name__ == "__main__":
    unittest.main()
