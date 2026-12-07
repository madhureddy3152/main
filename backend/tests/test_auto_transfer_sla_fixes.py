import unittest
from datetime import datetime, timedelta
from uuid import uuid4

from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.db.base import Base
from app.models.assignment_group import AssignmentGroup
from app.models.customer import Customer
from app.models.escalation_rule import EscalationRule
from app.models.msp import MSP
from app.models.notification import SLAWarningLog
from app.models.sla import SLA
from app.models.ticket import Ticket
from app.models.user import User
from app.services.escalation_engine import (
    evaluate_escalation_rules,
    evaluate_sla_warnings_and_breaches,
)


class TestAutoTransferSLAFixes(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine("sqlite:///:memory:", connect_args={"check_same_thread": False})
        Base.metadata.create_all(bind=self.engine)
        SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=self.engine)
        self.db = SessionLocal()
        self.now = datetime.utcnow()

        self.msp = MSP(
            id=uuid4(),
            name="Primary MSP",
            code="PMSP",
            domain="pmsp.local",
            is_active=True,
        )
        self.db.add(self.msp)

        self.customer = Customer(
            id=uuid4(),
            msp_id=self.msp.id,
            name="Acme Corp",
            code="ACME",
            sla_contract="Enterprise Gold",
            is_active=True,
        )
        self.db.add(self.customer)

        self.msp_sla = SLA(
            id=uuid4(),
            msp_id=self.msp.id,
            customer_id=None,
            name="Enterprise Gold - P2",
            tier_name="Enterprise Gold",
            priority="P2 - High",
            response_time_minutes=15,
            resolution_time_minutes=120,
            business_hours_mode="24x7",
        )
        self.db.add(self.msp_sla)

        self.cust_l1 = AssignmentGroup(
            id=uuid4(),
            msp_id=self.msp.id,
            customer_id=self.customer.id,
            owner_type="CUSTOMER",
            name="Customer L1",
            is_active=True,
            is_deleted=False,
        )
        self.msp_l1 = AssignmentGroup(
            id=uuid4(),
            msp_id=self.msp.id,
            customer_id=None,
            owner_type="MSP",
            name="MSP L1",
            is_active=True,
            is_deleted=False,
        )
        self.msp_l2 = AssignmentGroup(
            id=uuid4(),
            msp_id=self.msp.id,
            customer_id=None,
            owner_type="MSP",
            name="MSP L2",
            is_active=True,
            is_deleted=False,
        )
        self.db.add_all([self.cust_l1, self.msp_l1, self.msp_l2])

        self.agent = User(
            id=uuid4(),
            email="agent@pmsp.local",
            full_name="Agent One",
            hashed_password="x",
            role="agent",
            user_type="msp_staff",
            msp_id=self.msp.id,
            assignment_group_id=self.msp_l1.id,
            is_active=True,
        )
        self.requester = User(
            id=uuid4(),
            email="req@acme.local",
            full_name="Requester",
            hashed_password="x",
            role="user",
            user_type="customer",
            msp_id=self.msp.id,
            customer_id=self.customer.id,
            is_active=True,
        )
        self.db.add_all([self.agent, self.requester])
        self.db.commit()

    def tearDown(self):
        self.db.close()
        Base.metadata.drop_all(bind=self.engine)

    def test_sla_breached_rule_does_not_trigger_before_due_date(self):
        """Naive UTC due dates in the future must NEVER fire sla_breached rules prematurely."""
        ticket_not_breached = Ticket(
            id=uuid4(),
            ticket_number="INC-FUT-1",
            title="Future SLA ticket",
            description="Not breached yet",
            priority="P2 - High",
            status="New",
            msp_id=self.msp.id,
            customer_id=None,
            requester_id=self.requester.id,
            created_by=self.requester.id,
            assignment_group_id=self.msp_l1.id,
            assigned_group=self.msp_l1.name,
            response_sla_start=self.now - timedelta(minutes=1),
            resolution_sla_start=self.now - timedelta(minutes=1),
            response_sla_due=self.now + timedelta(minutes=30),
            resolution_sla_due=self.now + timedelta(hours=2),
            created_at=self.now - timedelta(minutes=1),
            updated_at=self.now - timedelta(minutes=1),
        )
        ticket_breached = Ticket(
            id=uuid4(),
            ticket_number="INC-PAST-1",
            title="Past SLA ticket",
            description="Already breached",
            priority="P2 - High",
            status="New",
            msp_id=self.msp.id,
            customer_id=None,
            requester_id=self.requester.id,
            created_by=self.requester.id,
            assignment_group_id=self.msp_l1.id,
            assigned_group=self.msp_l1.name,
            response_sla_start=self.now - timedelta(hours=3),
            resolution_sla_start=self.now - timedelta(hours=3),
            response_sla_due=self.now - timedelta(hours=2),
            resolution_sla_due=self.now - timedelta(minutes=10),
            created_at=self.now - timedelta(hours=3),
            updated_at=self.now - timedelta(hours=3),
        )
        rule = EscalationRule(
            id=uuid4(),
            name="Breach Auto Transfer",
            msp_id=self.msp.id,
            source_group_id=self.msp_l1.id,
            target_group_id=self.msp_l2.id,
            trigger_type="sla_breached",
            trigger_value=1,
            sla_scope="resolution",
            priority="All",
            category="*",
            is_active=True,
            created_at=self.now - timedelta(days=1),
        )
        self.db.add_all([ticket_not_breached, ticket_breached, rule])
        self.db.commit()

        evaluate_escalation_rules(self.db)
        self.db.refresh(ticket_not_breached)
        self.db.refresh(ticket_breached)

        self.assertEqual(ticket_not_breached.assignment_group_id, self.msp_l1.id)
        self.assertEqual(ticket_breached.assignment_group_id, self.msp_l2.id)

    def test_unassigned_time_rule_ignores_assigned_inactive_ticket(self):
        """unassigned_time must only trigger for unassigned tickets, not assigned tickets."""
        assigned_ticket = Ticket(
            id=uuid4(),
            ticket_number="INC-ASG-1",
            title="Assigned inactive ticket",
            description="Has owner",
            priority="P2 - High",
            status="In Progress",
            msp_id=self.msp.id,
            requester_id=self.requester.id,
            created_by=self.requester.id,
            assignment_group_id=self.msp_l1.id,
            assigned_group=self.msp_l1.name,
            assigned_to_id=self.agent.id,
            created_at=self.now - timedelta(hours=2),
            updated_at=self.now - timedelta(hours=2),
            group_assigned_at=self.now - timedelta(hours=2),
        )
        unassigned_ticket = Ticket(
            id=uuid4(),
            ticket_number="INC-UNASG-1",
            title="Unassigned ticket",
            description="No owner",
            priority="P2 - High",
            status="New",
            msp_id=self.msp.id,
            requester_id=self.requester.id,
            created_by=self.requester.id,
            assignment_group_id=self.msp_l1.id,
            assigned_group=self.msp_l1.name,
            assigned_to_id=None,
            created_at=self.now - timedelta(hours=2),
            updated_at=self.now - timedelta(hours=2),
            group_assigned_at=self.now - timedelta(hours=2),
        )
        rule = EscalationRule(
            id=uuid4(),
            name="Unassigned 30m Rule",
            msp_id=self.msp.id,
            source_group_id=self.msp_l1.id,
            target_group_id=self.msp_l2.id,
            trigger_type="unassigned_time",
            trigger_value=30,
            priority="All",
            category="*",
            is_active=True,
            created_at=self.now - timedelta(days=1),
        )
        self.db.add_all([assigned_ticket, unassigned_ticket, rule])
        self.db.commit()

        evaluate_escalation_rules(self.db)
        self.db.refresh(assigned_ticket)
        self.db.refresh(unassigned_ticket)

        self.assertEqual(assigned_ticket.assignment_group_id, self.msp_l1.id)
        self.assertEqual(assigned_ticket.assigned_to_id, self.agent.id)
        self.assertEqual(unassigned_ticket.assignment_group_id, self.msp_l2.id)

    def test_msp_internal_transfer_preserves_sla_and_escalated_at(self):
        """MSP-to-MSP auto-transfer without reset must preserve original SLA timestamps and escalated_at."""
        orig_escalated_at = self.now - timedelta(minutes=50)
        orig_due = self.now + timedelta(minutes=70)

        escalated_ticket = Ticket(
            id=uuid4(),
            ticket_number="INC-MSP-KEEP",
            title="Already escalated MSP ticket",
            description="Transferring L1 -> L2",
            priority="P2 - High",
            status="New",
            msp_id=self.msp.id,
            customer_id=self.customer.id,
            waiting_for_msp=True,
            is_escalated=True,
            escalated_at=orig_escalated_at,
            current_owner="MSP (MSP L1)",
            requester_id=self.requester.id,
            created_by=self.requester.id,
            assignment_group_id=self.msp_l1.id,
            assigned_group=self.msp_l1.name,
            response_sla_start=orig_escalated_at,
            resolution_sla_start=orig_escalated_at,
            response_sla_due=orig_escalated_at + timedelta(minutes=15),
            resolution_sla_due=orig_due,
            sla_due_at=orig_due,
            created_at=self.now - timedelta(hours=2),
            group_assigned_at=self.now - timedelta(minutes=50),
        )
        internal_ticket = Ticket(
            id=uuid4(),
            ticket_number="INC-MSP-INT",
            title="MSP Internal Ticket",
            description="No customer escalation",
            priority="P2 - High",
            status="New",
            msp_id=self.msp.id,
            customer_id=None,
            waiting_for_msp=True,
            is_escalated=False,
            escalated_at=None,
            current_owner="MSP (MSP L1)",
            requester_id=self.agent.id,
            created_by=self.agent.id,
            assignment_group_id=self.msp_l1.id,
            assigned_group=self.msp_l1.name,
            created_at=self.now - timedelta(hours=2),
            group_assigned_at=self.now - timedelta(minutes=50),
        )
        rule = EscalationRule(
            id=uuid4(),
            name="MSP L1 to MSP L2",
            msp_id=self.msp.id,
            source_group_id=self.msp_l1.id,
            target_group_id=self.msp_l2.id,
            trigger_type="unassigned_time",
            trigger_value=30,
            priority="All",
            category="*",
            is_active=True,
            created_at=self.now - timedelta(days=1),
        )
        self.db.add_all([escalated_ticket, internal_ticket, rule])
        self.db.commit()

        evaluate_escalation_rules(self.db)
        self.db.refresh(escalated_ticket)
        self.db.refresh(internal_ticket)

        self.assertEqual(escalated_ticket.assignment_group_id, self.msp_l2.id)
        self.assertEqual(escalated_ticket.escalated_at, orig_escalated_at)
        self.assertEqual(escalated_ticket.resolution_sla_due, orig_due)

        self.assertEqual(internal_ticket.assignment_group_id, self.msp_l2.id)
        self.assertFalse(internal_ticket.is_escalated)
        self.assertIsNone(internal_ticket.escalated_at)

    def test_customer_to_msp_auto_transfer_clears_pause_breach_and_warning_logs(self):
        """Customer -> MSP auto-transfer resets sla_due_at, pause/breach state, and old warning logs."""
        ticket = Ticket(
            id=uuid4(),
            ticket_number="INC-C2M-1",
            title="Customer L1 Escalation",
            description="Auto-escalates to MSP",
            priority="P2 - High",
            status="On Hold",
            msp_id=self.msp.id,
            customer_id=self.customer.id,
            support_team_available=True,
            waiting_for_msp=False,
            is_escalated=False,
            current_owner="Customer (Customer L1)",
            requester_id=self.requester.id,
            created_by=self.requester.id,
            assignment_group_id=self.cust_l1.id,
            assigned_group=self.cust_l1.name,
            sla_paused=True,
            sla_paused_at=self.now - timedelta(minutes=10),
            total_paused_seconds=600,
            response_breached=True,
            resolution_breached=True,
            sla_breached_at=self.now - timedelta(minutes=5),
            response_sla_start=self.now - timedelta(hours=2),
            resolution_sla_start=self.now - timedelta(hours=2),
            response_sla_due=self.now - timedelta(hours=1),
            resolution_sla_due=self.now - timedelta(minutes=5),
            sla_due_at=self.now - timedelta(minutes=5),
            created_at=self.now - timedelta(hours=2),
            group_assigned_at=self.now - timedelta(hours=2),
        )
        self.db.add(ticket)
        self.db.flush()

        old_log = SLAWarningLog(
            ticket_id=ticket.id,
            sla_target="resolution",
            threshold_percent=100,
            is_breach=True,
            msp_id=self.msp.id,
            customer_id=self.customer.id,
        )
        rule = EscalationRule(
            id=uuid4(),
            name="Escalate to MSP L1",
            msp_id=self.msp.id,
            customer_id=None,
            source_group_id=self.cust_l1.id,
            target_group_id=self.msp_l1.id,
            trigger_type="unassigned_time",
            trigger_value=30,
            priority="All",
            category="*",
            is_active=True,
            created_at=self.now - timedelta(days=1),
        )
        # Note: ticket is customer_internal so customer_id-less MSP rule only applies if support_team_available=False;
        # customer escalation rule owned by MSP target has customer_id=customer.id, owner_type="MSP".
        rule.customer_id = self.customer.id
        rule.owner_type = "MSP"
        self.db.add_all([old_log, rule])
        self.db.commit()

        # Simulate ticket flagged for customer -> MSP rule check (internal support disabled or rule owned by customer)
        ticket.support_team_available = False
        self.db.commit()

        evaluate_escalation_rules(self.db)
        self.db.refresh(ticket)

        self.assertEqual(ticket.assignment_group_id, self.msp_l1.id)
        self.assertTrue(ticket.waiting_for_msp)
        self.assertIsNotNone(ticket.escalated_at)
        self.assertFalse(ticket.sla_paused)
        self.assertIsNone(ticket.sla_paused_at)
        self.assertIsNone(ticket.sla_breached_at)
        self.assertEqual(ticket.total_paused_seconds, 0)
        self.assertFalse(ticket.response_breached)
        self.assertFalse(ticket.resolution_breached)
        self.assertEqual(ticket.sla_due_at, ticket.resolution_sla_due)
        self.assertEqual(self.db.query(SLAWarningLog).filter(SLAWarningLog.ticket_id == ticket.id).count(), 0)

    def test_evaluate_sla_warnings_and_breaches_batch_dedup(self):
        """Batch warning/breach checker logs breach once and does not duplicate on subsequent runs."""
        breached_ticket = Ticket(
            id=uuid4(),
            ticket_number="INC-WARN-1",
            title="Breached SLA check",
            description="Overdue resolution",
            priority="P2 - High",
            status="In Progress",
            msp_id=self.msp.id,
            requester_id=self.requester.id,
            created_by=self.requester.id,
            assigned_to_id=self.agent.id,
            assignment_group_id=self.msp_l1.id,
            assigned_group=self.msp_l1.name,
            response_sla_start=self.now - timedelta(hours=3),
            resolution_sla_start=self.now - timedelta(hours=3),
            response_sla_due=self.now - timedelta(hours=2),
            resolution_sla_due=self.now - timedelta(minutes=10),
            sla_paused=False,
            created_at=self.now - timedelta(hours=3),
        )
        self.db.add(breached_ticket)
        self.db.commit()

        res1 = evaluate_sla_warnings_and_breaches(self.db)
        res2 = evaluate_sla_warnings_and_breaches(self.db)
        self.db.refresh(breached_ticket)

        self.assertEqual(res1["breaches_sent"], 1)
        self.assertEqual(res2["breaches_sent"], 0)
        self.assertTrue(breached_ticket.resolution_breached)
        self.assertIsNotNone(breached_ticket.sla_breached_at)

    def test_round_robin_to_manual_claim_keeps_assigned_incident_status_on_escalation(self):
        """Switching a group from Round Robin to Manual Claim must not unassign or reset old incidents to New."""
        self.msp_l1.assignment_method = "Round Robin"
        self.db.commit()

        ticket = Ticket(
            id=uuid4(),
            ticket_number="INC-RR-MC-1",
            title="Already auto-assigned under Round Robin",
            description="Should stay assigned and In Progress when group switches to Manual Claim",
            priority="P2 - High",
            status="In Progress",
            msp_id=self.msp.id,
            requester_id=self.requester.id,
            created_by=self.requester.id,
            assigned_to_id=self.agent.id,
            assignment_group_id=self.msp_l1.id,
            assigned_group=self.msp_l1.name,
            response_sla_start=self.now - timedelta(hours=3),
            resolution_sla_start=self.now - timedelta(hours=3),
            response_sla_due=self.now - timedelta(hours=2),
            resolution_sla_due=self.now - timedelta(minutes=10),
            sla_due_at=self.now - timedelta(minutes=10),
            sla_paused=False,
            created_at=self.now - timedelta(hours=3),
            group_assigned_at=self.now - timedelta(hours=3),
        )
        # Switch group to Manual Claim after the incident was already auto-assigned
        self.msp_l1.assignment_method = "Manual Claim"
        self.msp_l1.routing_method_updated_at = self.now

        # Same-group SLA breached rule (no group transfer)
        rule = EscalationRule(
            id=uuid4(),
            name="Same-group SLA Breached Notification",
            msp_id=self.msp.id,
            customer_id=None,
            source_group_id=self.msp_l1.id,
            target_group_id=self.msp_l1.id,
            trigger_type="sla_breached",
            trigger_value=0,
            priority="All",
            category="*",
            assignment_strategy="Manual Claim",
            is_active=True,
            created_at=self.now - timedelta(days=1),
        )
        self.db.add_all([ticket, rule])
        self.db.commit()

        evaluate_escalation_rules(self.db)
        self.db.refresh(ticket)

        self.assertEqual(ticket.assigned_to_id, self.agent.id)
        self.assertEqual(ticket.status, "In Progress")

    def test_manual_claim_same_group_assign_ticket_preserves_existing_assignee_and_status(self):
        """Re-saving assignment_group_id to the same Manual Claim group without assigned_to_id keeps existing assignee/status."""
        from app.modules.incident.service import incident_service
        from app.modules.incident.schemas import TicketAssignRequest

        self.msp_l1.assignment_method = "Manual Claim"
        admin_user = User(
            id=uuid4(),
            email="admin@pmsp.local",
            full_name="MSP Admin",
            hashed_password="x",
            role="msp_admin",
            user_type="msp_staff",
            msp_id=self.msp.id,
            is_superuser=True,
        )
        ticket = Ticket(
            id=uuid4(),
            ticket_number="INC-RR-MC-2",
            title="Existing assigned ticket in same Manual Claim group",
            description="Should remain In Progress with existing engineer",
            priority="P2 - High",
            status="In Progress",
            msp_id=self.msp.id,
            requester_id=self.requester.id,
            created_by=self.requester.id,
            assigned_to_id=self.agent.id,
            assignment_group_id=self.msp_l1.id,
            assigned_group=self.msp_l1.name,
            created_at=self.now - timedelta(hours=1),
        )
        self.db.add_all([admin_user, ticket])
        self.db.commit()

        updated = incident_service.assign_ticket(
            self.db,
            ticket.id,
            TicketAssignRequest(assignment_group_id=self.msp_l1.id, assigned_to_id=None),
            admin_user,
        )

        self.assertEqual(updated.assigned_to_id, self.agent.id)
        self.assertEqual(updated.status, "In Progress")

    def test_group_update_does_not_retroactively_assign_existing_queued_incidents(self):
        """Updating group config (e.g. max_active_tickets / assignment_method) only affects new upcoming incidents."""
        from app.models.assignment_group import GroupMember
        from app.modules.assignment_group.service import assignment_group_service
        from app.modules.assignment_group.schemas import AssignmentGroupUpdate
        from app.modules.incident.service import incident_service

        self.msp_l1.assignment_method = "Round Robin"
        self.msp_l1.max_active_tickets = 1
        self.msp_l1.routing_method_updated_at = self.now - timedelta(hours=2)
        self.db.add(GroupMember(group_id=self.msp_l1.id, user_id=self.agent.id, member_role="Engineer"))

        old_ticket = Ticket(
            id=uuid4(),
            ticket_number="INC-OLD-QUEUE-1",
            title="Existing queued ticket before group update",
            description="Must stay unassigned after group update",
            priority="P3 - Moderate",
            status="New",
            msp_id=self.msp.id,
            requester_id=self.requester.id,
            created_by=self.requester.id,
            assigned_to_id=None,
            assignment_group_id=self.msp_l1.id,
            assigned_group=self.msp_l1.name,
            created_at=self.now - timedelta(minutes=30),
        )
        self.db.add(old_ticket)
        self.db.commit()

        assignment_group_service.update_group(
            self.db,
            self.msp_l1.id,
            AssignmentGroupUpdate(max_active_tickets=10),
            msp_id=self.msp.id,
        )
        self.db.refresh(old_ticket)
        self.assertIsNone(old_ticket.assigned_to_id)
        self.assertEqual(old_ticket.status, "New")

        # Even if queue assignment later runs, the prior incident remains unassigned,
        # while a new upcoming incident created after the update is auto-assigned.
        new_ticket = Ticket(
            id=uuid4(),
            ticket_number="INC-NEW-QUEUE-2",
            title="New upcoming ticket after group update",
            description="Eligible for updated Round Robin capacity",
            priority="P3 - Moderate",
            status="New",
            msp_id=self.msp.id,
            requester_id=self.requester.id,
            created_by=self.requester.id,
            assigned_to_id=None,
            assignment_group_id=self.msp_l1.id,
            assigned_group=self.msp_l1.name,
            created_at=datetime.utcnow() + timedelta(seconds=2),
        )
        self.db.add(new_ticket)
        self.db.commit()

        incident_service.auto_assign_available_queue_tickets(self.db, group_id=self.msp_l1.id)
        self.db.refresh(old_ticket)
        self.db.refresh(new_ticket)

        self.assertIsNone(old_ticket.assigned_to_id)
        self.assertEqual(old_ticket.status, "New")
        self.assertEqual(new_ticket.assigned_to_id, self.agent.id)
        self.assertEqual(new_ticket.status, "In Progress")

    def test_updated_escalation_rule_only_applies_to_new_upcoming_incidents(self):
        """Updating an escalation rule (updated_at > created_at) must skip prior incidents and apply only to newer ones."""
        rule_updated_at = self.now - timedelta(minutes=10)

        old_ticket = Ticket(
            id=uuid4(),
            ticket_number="INC-ESC-OLD-1",
            title="Prior ticket before rule update",
            description="Created before escalation rule was updated",
            priority="P2 - High",
            status="New",
            msp_id=self.msp.id,
            requester_id=self.requester.id,
            created_by=self.requester.id,
            assignment_group_id=self.msp_l1.id,
            assigned_group=self.msp_l1.name,
            response_sla_start=self.now - timedelta(hours=2),
            resolution_sla_start=self.now - timedelta(hours=2),
            response_sla_due=self.now - timedelta(hours=1),
            resolution_sla_due=self.now - timedelta(minutes=1),
            created_at=self.now - timedelta(hours=2),
        )
        new_ticket = Ticket(
            id=uuid4(),
            ticket_number="INC-ESC-NEW-2",
            title="Upcoming ticket after rule update",
            description="Created after escalation rule was updated",
            priority="P2 - High",
            status="New",
            msp_id=self.msp.id,
            requester_id=self.requester.id,
            created_by=self.requester.id,
            assignment_group_id=self.msp_l1.id,
            assigned_group=self.msp_l1.name,
            response_sla_start=self.now - timedelta(minutes=5),
            resolution_sla_start=self.now - timedelta(minutes=5),
            response_sla_due=self.now - timedelta(minutes=3),
            resolution_sla_due=self.now - timedelta(minutes=1),
            created_at=self.now - timedelta(minutes=5),
        )
        rule = EscalationRule(
            id=uuid4(),
            name="Updated Breach Transfer Rule",
            msp_id=self.msp.id,
            source_group_id=self.msp_l1.id,
            target_group_id=self.msp_l2.id,
            trigger_type="sla_breached",
            trigger_value=1,
            sla_scope="resolution",
            priority="All",
            category="*",
            is_active=True,
            created_at=self.now - timedelta(days=5),
            updated_at=rule_updated_at,
        )
        self.db.add_all([old_ticket, new_ticket, rule])
        self.db.commit()

        evaluate_escalation_rules(self.db)
        self.db.refresh(old_ticket)
        self.db.refresh(new_ticket)

        self.assertEqual(old_ticket.assignment_group_id, self.msp_l1.id)
        self.assertEqual(new_ticket.assignment_group_id, self.msp_l2.id)

    def test_manual_claim_to_round_robin_switch_does_not_assign_old_ticket_on_non_transfer_escalation(self):
        """A non-transfer escalation check must not auto-assign an old unassigned ticket after switching group to Round Robin."""
        from app.models.assignment_group import GroupMember

        self.msp_l1.assignment_method = "Round Robin"
        self.msp_l1.routing_method_updated_at = self.now - timedelta(minutes=10)
        self.db.add(GroupMember(group_id=self.msp_l1.id, user_id=self.agent.id, member_role="Engineer"))

        old_unassigned = Ticket(
            id=uuid4(),
            ticket_number="INC-MC-OLD-1",
            title="Old unassigned ticket created while Manual Claim",
            description="Should stay unassigned on non-transfer escalation",
            priority="P2 - High",
            status="New",
            msp_id=self.msp.id,
            requester_id=self.requester.id,
            created_by=self.requester.id,
            assigned_to_id=None,
            assignment_group_id=self.msp_l1.id,
            assigned_group=self.msp_l1.name,
            response_sla_start=self.now - timedelta(hours=2),
            resolution_sla_start=self.now - timedelta(hours=2),
            response_sla_due=self.now - timedelta(hours=1),
            resolution_sla_due=self.now - timedelta(minutes=5),
            created_at=self.now - timedelta(hours=2),
        )
        rule = EscalationRule(
            id=uuid4(),
            name="Same-group Priority Escalation",
            msp_id=self.msp.id,
            source_group_id=self.msp_l1.id,
            target_group_id=None,
            trigger_type="sla_breached",
            trigger_value=1,
            priority="All",
            category="*",
            increase_priority=True,
            action_type="raise_priority",
            is_active=True,
            created_at=self.now - timedelta(days=1),
        )
        self.db.add_all([old_unassigned, rule])
        self.db.commit()

        evaluate_escalation_rules(self.db)
        self.db.refresh(old_unassigned)

        self.assertIsNone(old_unassigned.assigned_to_id)
        self.assertEqual(old_unassigned.status, "New")


if __name__ == "__main__":
    unittest.main()
