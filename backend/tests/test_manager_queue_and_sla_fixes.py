import unittest
import uuid
from datetime import datetime, timedelta
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

import app.db.base
from app.db.base_class import Base
from app.models.user import User
from app.models.assignment_group import AssignmentGroup, GroupMember, GroupManager
from app.models.ticket import Ticket
from app.models.sla import SLA
from app.models.notification import SLAWarningLog
from app.modules.assignment_group.hierarchy_service import hierarchy_service
from app.modules.incident.service import incident_service
from app.modules.incident.schemas import TicketReopenRequest, TicketResolveRequest
from app.services.escalation_engine import (
    _calculate_sla_consumed,
    evaluate_sla_warnings_and_breaches
)


class TestManagerQueueAndSlaFixes(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine("sqlite:///:memory:", echo=False)
        Base.metadata.create_all(bind=self.engine)
        SessionLocal = sessionmaker(bind=self.engine)
        self.db = SessionLocal()

        self.msp_id = uuid.uuid4()
        self.customer_id = uuid.uuid4()

        # 1. Admin
        self.admin = User(
            id=uuid.uuid4(),
            email="admin@test.com",
            full_name="Admin",
            role="msp_admin",
            msp_id=self.msp_id,
            is_active=True,
            is_deleted=False,
            is_superuser=True
        )

        # 2. Manager 1
        self.manager1 = User(
            id=uuid.uuid4(),
            email="manager1@test.com",
            full_name="Manager 1",
            role="manager",
            msp_id=self.msp_id,
            is_active=True,
            is_deleted=False
        )

        # 3. Agent 1 (Direct report of Manager 1)
        self.agent1 = User(
            id=uuid.uuid4(),
            email="agent1@test.com",
            full_name="Agent 1",
            role="agent",
            msp_id=self.msp_id,
            reports_to_user_id=self.manager1.id,
            is_active=True,
            is_deleted=False
        )

        # Group A: Explicitly managed by Manager 1
        self.group_a = AssignmentGroup(
            id=uuid.uuid4(),
            name="Managed Group A",
            owner_type="MSP",
            msp_id=self.msp_id,
            is_active=True,
            is_deleted=False
        )
        self.db.add(self.group_a)
        self.db.flush()

        # Group B: Has NO assigned manager (Unassigned Manager Group)
        self.group_b = AssignmentGroup(
            id=uuid.uuid4(),
            name="Unmanaged Group B",
            owner_type="MSP",
            msp_id=self.msp_id,
            is_active=True,
            is_deleted=False
        )
        self.db.add(self.group_b)
        self.db.flush()

        # Group C: Manager 1 is merely an agent member (GroupMember), NOT GroupManager
        self.group_c = AssignmentGroup(
            id=uuid.uuid4(),
            name="Agent Member Group C",
            owner_type="MSP",
            msp_id=self.msp_id,
            is_active=True,
            is_deleted=False
        )
        self.db.add(self.group_c)
        self.db.flush()

        # Assign Manager 1 to Group A explicitly via GroupManager
        self.db.add(GroupManager(
            group_id=self.group_a.id,
            manager_id=self.manager1.id,
            msp_id=self.msp_id
        ))

        # Agent 1 (direct report) is a member of Group B (which has no manager)
        self.db.add(GroupMember(
            group_id=self.group_b.id,
            user_id=self.agent1.id,
            member_role="Engineer",
            msp_id=self.msp_id
        ))

        # Manager 1 is a member of Group C as an agent
        self.db.add(GroupMember(
            group_id=self.group_c.id,
            user_id=self.manager1.id,
            member_role="Engineer",
            msp_id=self.msp_id
        ))

        self.db.add_all([self.admin, self.manager1, self.agent1])
        self.db.commit()

    def tearDown(self):
        self.db.close()
        Base.metadata.drop_all(bind=self.engine)

    # ──────────────────────────────────────────────────────────────────────────
    # Bug 1 Tests: Manager Team Queue Visibility
    # ──────────────────────────────────────────────────────────────────────────
    def test_manager_sees_only_explicitly_assigned_groups(self):
        """Verify Manager 1 ONLY sees Group A, and NOT Group B (unmanaged) or Group C (member only)."""
        managed_groups = hierarchy_service.get_managed_assignment_groups(self.db, self.manager1.id)
        managed_ids = [g.id for g in managed_groups]

        self.assertIn(self.group_a.id, managed_ids, "Group A must be visible as it has GroupManager assignment.")
        self.assertNotIn(self.group_b.id, managed_ids, "Group B has no manager and direct reports must not grant manager visibility.")
        self.assertNotIn(self.group_c.id, managed_ids, "Group C must not be visible because agent membership (GroupMember) is not manager assignment.")
        self.assertEqual(len(managed_ids), 1)

    def test_admin_sees_all_groups_in_tenant(self):
        """Admin must see all active groups in their tenant."""
        admin_groups = hierarchy_service.get_managed_assignment_groups(self.db, self.admin.id)
        admin_group_ids = [g.id for g in admin_groups]

        self.assertIn(self.group_a.id, admin_group_ids)
        self.assertIn(self.group_b.id, admin_group_ids)
        self.assertIn(self.group_c.id, admin_group_ids)

    def test_tenant_isolation_on_managed_groups(self):
        """Customer manager cannot see MSP groups."""
        cust_manager = User(
            id=uuid.uuid4(),
            email="cust_mgr@customer.com",
            full_name="Cust Manager",
            role="manager",
            customer_id=self.customer_id,
            is_active=True,
            is_deleted=False
        )
        self.db.add(cust_manager)
        self.db.flush()

        # Accidentally assign cust_manager to MSP Group A
        self.db.add(GroupManager(
            group_id=self.group_a.id,
            manager_id=cust_manager.id
        ))
        self.db.commit()

        # Customer manager should NOT get MSP Group A due to strict tenant isolation
        cust_managed = hierarchy_service.get_managed_assignment_groups(self.db, cust_manager.id)
        self.assertEqual(len(cust_managed), 0, "Customer manager must not see MSP groups.")

    # ──────────────────────────────────────────────────────────────────────────
    # Bug 2 Tests: Internal SLA Resume on Reopen
    # ──────────────────────────────────────────────────────────────────────────
    def test_reopen_incident_resumes_accumulated_duration(self):
        """
        When reopened under 'resume' mode:
        Preserves previously elapsed time and calculates remaining duration correctly.
        """
        now = datetime.utcnow()
        # Create an Internal SLA policy with 60 minutes resolution target
        from app.models.admin_config import AdminSystemConfig
        self.db.add(AdminSystemConfig(
            id=uuid.uuid4(),
            msp_id=self.msp_id,
            internal_sla_tier="Test-Internal-SLA",
            reopen_sla_policy="continue"
        ))
        sla = SLA(
            id=uuid.uuid4(),
            name="Test-Internal-SLA-P2",
            tier_name="Test-Internal-SLA",
            priority="P2 - High",
            response_time_minutes=15,
            resolution_time_minutes=60,
            reopen_timer_behavior="resume",
            msp_id=self.msp_id
        )
        self.db.add(sla)
        self.db.flush()

        # Ticket created 20 minutes ago
        ticket = Ticket(
            id=uuid.uuid4(),
            ticket_number="INC-SLA-001",
            title="Internal SLA Test",
            description="Test ticket description",
            status="In Progress",
            priority="P2 - High",
            sla_id=sla.id,
            msp_id=self.msp_id,
            customer_id=None,
            created_at=now - timedelta(minutes=20),
            response_sla_start=now - timedelta(minutes=20),
            response_sla_due=now - timedelta(minutes=5),
            acknowledged_at=now - timedelta(minutes=18),
            resolution_sla_start=now - timedelta(minutes=20),
            resolution_sla_due=now + timedelta(minutes=40),
            time_spent=20,
            is_deleted=False
        )
        self.db.add(ticket)
        self.db.commit()

        # Step 1: Resolve the ticket
        resolve_in = TicketResolveRequest(
            resolution_summary="Resolved after 20 mins",
            resolution_code="Solved Permanently",
            time_spent=20
        )
        resolved_ticket = incident_service.resolve_ticket(
            self.db, ticket.id, resolve_in, current_user=self.admin
        )
        self.assertEqual(resolved_ticket.status, "Resolved")
        self.assertFalse(resolved_ticket.resolution_breached)
        # Should have approximately 40 minutes remaining (2400 seconds)
        self.assertGreaterEqual(resolved_ticket.resolution_remaining, 2300)
        self.assertLessEqual(resolved_ticket.resolution_remaining, 2500)

        # Step 2: Reopen the ticket after it was resolved
        reopen_in = TicketReopenRequest(
            reopen_reason="User issue not completely resolved",
            comment="Please resume investigation"
        )
        reopened_ticket = incident_service.reopen_ticket(
            self.db, ticket.id, reopen_in, current_user=self.admin
        )

        self.assertEqual(reopened_ticket.status, "Reopened")
        self.assertFalse(reopened_ticket.resolution_breached, "Reopened ticket must not be marked breached.")
        self.assertFalse(reopened_ticket.response_breached, "Response SLA must not breach on reopen.")

        # Elapsed time preserved: resolution_sla_start should be ~20 mins before now
        res_start = reopened_ticket.resolution_sla_start
        elapsed_delta = (datetime.utcnow() - res_start).total_seconds() / 60.0
        self.assertGreater(elapsed_delta, 18.0, "Previously accumulated duration (20 mins) must be preserved.")
        self.assertLess(elapsed_delta, 25.0, "Elapsed duration must be preserved around 20 minutes.")

        # Remaining duration correctly calculated: resolution_sla_due should be ~39-40 mins in the future (NOT 60)
        res_due = reopened_ticket.resolution_sla_due
        rem_delta = (res_due - datetime.utcnow()).total_seconds() / 60.0
        self.assertGreater(rem_delta, 35.0, "Remaining duration must resume around ~40 minutes.")
        self.assertLess(rem_delta, 45.0, "Remaining duration must NOT reset to full 60 minutes.")

    # ──────────────────────────────────────────────────────────────────────────
    # Bug 2 Tests: False SLA Breach Notifications Prevention
    # ──────────────────────────────────────────────────────────────────────────
    def test_no_false_breach_for_assigned_or_in_progress_ticket(self):
        """
        An active ticket in 'In Progress' status with an assigned agent
        must NOT trigger Response SLA breach even if acknowledged_at is None.
        """
        now = datetime.utcnow()
        ticket = Ticket(
            id=uuid.uuid4(),
            ticket_number="INC-NOBREACH-001",
            title="Assigned in progress ticket",
            description="Assigned ticket description",
            status="In Progress",
            priority="P1 - Critical",
            assigned_to_id=self.agent1.id,
            acknowledged_at=None,
            accepted_at=None,
            created_at=now - timedelta(minutes=45),
            response_sla_start=now - timedelta(minutes=45),
            response_sla_due=now - timedelta(minutes=15),  # Due date in the past
            resolution_sla_start=now - timedelta(minutes=45),
            resolution_sla_due=now + timedelta(hours=3),
            total_paused_seconds=0,
            sla_paused=False,
            is_deleted=False
        )
        self.db.add(ticket)
        self.db.commit()

        metrics = _calculate_sla_consumed(ticket, now)
        self.assertTrue(metrics["is_response_fulfilled"], "Response must be considered fulfilled when In Progress/Assigned.")

        # Run evaluate_sla_warnings_and_breaches
        eval_result = evaluate_sla_warnings_and_breaches(self.db)
        self.assertFalse(ticket.response_breached, "Response must not be marked breached.")
        self.assertFalse(ticket.resolution_breached, "Resolution is on track, must not breach.")

        # Ensure no breach warning logs exist for this ticket
        logs = self.db.query(SLAWarningLog).filter(
            SLAWarningLog.ticket_id == ticket.id,
            SLAWarningLog.is_breach == True
        ).all()
        self.assertEqual(len(logs), 0, "No breach notification logs should be created.")

    def test_no_false_breach_for_paused_ticket_on_hold(self):
        """
        A ticket on hold (paused) must NOT trigger breach notifications
        even if calendar time passes the original unpaused due date.
        """
        now = datetime.utcnow()
        ticket = Ticket(
            id=uuid.uuid4(),
            ticket_number="INC-ONHOLD-001",
            title="Ticket on hold",
            description="On hold ticket description",
            status="On Hold",
            priority="P2 - High",
            acknowledged_at=now - timedelta(hours=2),
            created_at=now - timedelta(hours=2),
            resolution_sla_start=now - timedelta(hours=2),
            resolution_sla_due=now - timedelta(minutes=10),  # Original due date passed 10 mins ago
            total_paused_seconds=3600,  # Paused for 60 minutes
            sla_paused=True,
            sla_paused_at=now - timedelta(minutes=30),
            is_deleted=False
        )
        self.db.add(ticket)
        self.db.commit()

        evaluate_sla_warnings_and_breaches(self.db)
        self.assertFalse(ticket.resolution_breached, "Paused ticket must not trigger breach.")

        logs = self.db.query(SLAWarningLog).filter(
            SLAWarningLog.ticket_id == ticket.id,
            SLAWarningLog.is_breach == True
        ).all()
        self.assertEqual(len(logs), 0, "No breach logs should be created for paused ticket.")

    def test_internal_support_disabled_customer_role_restrictions(self):
        """When a customer has internal support team disabled, technical roles (Agent, Manager) cannot be created."""
        from app.models.customer import Customer
        from app.modules.user_management.api import create_user
        from app.modules.user_management.schemas import UserAdminCreate
        from fastapi import HTTPException, BackgroundTasks

        cust = Customer(
            id=uuid.uuid4(),
            name="No Support Cust",
            code="NOSUPP",
            slug="no-support-cust",
            domain="nosupport.com",
            msp_id=self.msp_id,
            support_team_available=False,
            is_deleted=False
        )
        self.db.add(cust)
        self.db.commit()

        # Admin user creating an agent under this customer
        admin_caller = User(
            id=uuid.uuid4(),
            email="admin@nosupport.com",
            full_name="Cust Admin",
            role="customer_admin",
            customer_id=cust.id,
            msp_id=self.msp_id,
            is_active=True,
            is_deleted=False
        )
        self.db.add(admin_caller)
        self.db.commit()

        agent_in = UserAdminCreate(
            email="agent@nosupport.com",
            full_name="Agent Tester",
            employee_id="AGT1001",
            role="agent",
            customer_id=cust.id
        )

        with self.assertRaises(HTTPException) as cm:
            create_user(agent_in, background_tasks=BackgroundTasks(), current_user=admin_caller, db=self.db)
        self.assertEqual(cm.exception.status_code, 400)
        self.assertIn("Internal support team is disabled", cm.exception.detail)


if __name__ == "__main__":
    unittest.main()
