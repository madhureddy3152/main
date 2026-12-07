import unittest
from uuid import uuid4
from datetime import datetime, timedelta
from unittest.mock import patch
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker, Session

from app.db.base_class import Base
from app.models.user import User
from app.models.msp import MSP
from app.models.customer import Customer
from app.models.ticket import Ticket
from app.models.assignment_group import AssignmentGroup, GroupManager, GroupMember
from app.models.notification import InAppNotification, NotificationOutbox, NotificationAuditLog
from app.services.notification_engine import notification_engine, NotificationEvent
from app.services.email_service import email_service


class TestLifecycleNotificationsComplete(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.engine = create_engine("sqlite:///:memory:")
        Base.metadata.create_all(cls.engine)
        cls.SessionLocal = sessionmaker(bind=cls.engine)

    def setUp(self):
        self.db: Session = self.SessionLocal()

        # 1. MSP Tenant
        self.msp = MSP(
            id=uuid4(),
            name=f"MSP Test {uuid4().hex[:6]}",
            slug=f"msp-test-{uuid4().hex[:6]}",
            code=f"MSP_{uuid4().hex[:6]}",
            domain=f"msp-{uuid4().hex[:6]}.com",
            status="active"
        )
        self.db.add(self.msp)

        # 2. Customer Tenant
        self.customer = Customer(
            id=uuid4(),
            name=f"Customer Test {uuid4().hex[:6]}",
            code=f"CUST_{uuid4().hex[:6]}",
            domain=f"cust-{uuid4().hex[:6]}.com",
            msp_id=self.msp.id,
            status="active",
            support_team_available=True
        )
        self.db.add(self.customer)

        # 3. Users: End User (Requester), Customer Admin, Agent 1, Agent 2, Group Manager 1, Group Manager 2, MSP Admin
        self.end_user = User(
            id=uuid4(),
            email=f"enduser-{uuid4().hex[:6]}@cust.com",
            full_name="Alice EndUser",
            role="end_user",
            msp_id=self.msp.id,
            customer_id=self.customer.id,
            is_active=True,
            notifications_enabled=True,
            notification_mode="all"
        )
        self.customer_admin = User(
            id=uuid4(),
            email=f"custadmin-{uuid4().hex[:6]}@cust.com",
            full_name="Carol CustomerAdmin",
            role="customer_admin",
            msp_id=self.msp.id,
            customer_id=self.customer.id,
            is_active=True,
            notifications_enabled=True,
            notification_mode="all"
        )
        self.msp_admin = User(
            id=uuid4(),
            email=f"mspadmin-{uuid4().hex[:6]}@msp.com",
            full_name="Dave MspAdmin",
            role="msp_admin",
            msp_id=self.msp.id,
            customer_id=None,
            is_active=True,
            notifications_enabled=True,
            notification_mode="all"
        )
        self.group_manager_1 = User(
            id=uuid4(),
            email=f"manager1-{uuid4().hex[:6]}@cust.com",
            full_name="Bob Manager1",
            role="manager",
            msp_id=self.msp.id,
            customer_id=self.customer.id,
            is_active=True,
            notifications_enabled=True,
            notification_mode="all"
        )
        self.group_manager_2 = User(
            id=uuid4(),
            email=f"manager2-{uuid4().hex[:6]}@cust.com",
            full_name="Eve Manager2",
            role="manager",
            msp_id=self.msp.id,
            customer_id=self.customer.id,
            is_active=True,
            notifications_enabled=True,
            notification_mode="all"
        )
        self.agent_1 = User(
            id=uuid4(),
            email=f"agent1-{uuid4().hex[:6]}@cust.com",
            full_name="Charlie Agent1",
            role="agent",
            msp_id=self.msp.id,
            customer_id=self.customer.id,
            is_active=True,
            notifications_enabled=True,
            notification_mode="all"
        )
        self.agent_2 = User(
            id=uuid4(),
            email=f"agent2-{uuid4().hex[:6]}@cust.com",
            full_name="Fiona Agent2",
            role="agent",
            msp_id=self.msp.id,
            customer_id=self.customer.id,
            is_active=True,
            notifications_enabled=True,
            notification_mode="all"
        )
        self.agent_3 = User(
            id=uuid4(),
            email=f"agent3-{uuid4().hex[:6]}@cust.com",
            full_name="George Agent3",
            role="agent",
            msp_id=self.msp.id,
            customer_id=self.customer.id,
            is_active=True,
            notifications_enabled=True,
            notification_mode="all"
        )

        for u in [self.end_user, self.customer_admin, self.msp_admin, self.group_manager_1, self.group_manager_2, self.agent_1, self.agent_2, self.agent_3]:
            self.db.add(u)

        # 4. Assignment Groups
        self.group_1 = AssignmentGroup(
            id=uuid4(),
            name=f"Tier 1 Support {uuid4().hex[:6]}",
            msp_id=self.msp.id,
            customer_id=self.customer.id,
            owner_type="CUSTOMER",
            assignment_method="Manual Claim",
            is_deleted=False
        )
        self.group_2 = AssignmentGroup(
            id=uuid4(),
            name=f"Tier 2 Engineering {uuid4().hex[:6]}",
            msp_id=self.msp.id,
            customer_id=self.customer.id,
            owner_type="CUSTOMER",
            assignment_method="Round Robin",
            is_deleted=False
        )
        self.db.add(self.group_1)
        self.db.add(self.group_2)
        self.db.commit()

        # Link Managers
        gm1 = GroupManager(id=uuid4(), group_id=self.group_1.id, manager_id=self.group_manager_1.id)
        gm2 = GroupManager(id=uuid4(), group_id=self.group_2.id, manager_id=self.group_manager_2.id)
        self.db.add(gm1)
        self.db.add(gm2)

        # Link Members: agent_1, agent_2 -> group_1; agent_3 -> group_2
        mem1 = GroupMember(id=uuid4(), group_id=self.group_1.id, user_id=self.agent_1.id, member_role="Engineer")
        mem2 = GroupMember(id=uuid4(), group_id=self.group_1.id, user_id=self.agent_2.id, member_role="Engineer")
        mem3 = GroupMember(id=uuid4(), group_id=self.group_2.id, user_id=self.agent_3.id, member_role="Engineer")
        self.db.add(mem1)
        self.db.add(mem2)
        self.db.add(mem3)
        self.db.commit()

    def tearDown(self):
        self.db.close()

    # 1. Incident Created – Unassigned / General
    def test_1_incident_created_unassigned(self):
        ticket = Ticket(
            id=uuid4(),
            ticket_number="INC-1001",
            title="General Network Glitch",
            description="Network is behaving intermittently",
            status="New",
            priority="P3 - Moderate",
            customer_id=self.customer.id,
            msp_id=self.msp.id,
            requester_id=self.end_user.id,
            assignment_group_id=None,
            assigned_group=None,
            assigned_to_id=None,
            support_team_available=True
        )
        self.db.add(ticket)
        self.db.commit()

        with patch.object(email_service, "send_event_notification_email", return_value=True) as mock_send:
            notification_engine.dispatch_event(
                self.db, NotificationEvent.INCIDENT_CREATED, ticket,
                actor_id=self.end_user.id, sync_delivery=True
            )
            emailed = [call.kwargs.get("recipient_email") or call.args[0] for call in mock_send.call_args_list]

            # 1. All Group Managers
            self.assertIn(self.group_manager_1.email, emailed)
            self.assertIn(self.group_manager_2.email, emailed)
            # 2. All Agents
            self.assertIn(self.agent_1.email, emailed)
            self.assertIn(self.agent_2.email, emailed)
            self.assertIn(self.agent_3.email, emailed)
            # 3. The End User who raised incident
            self.assertIn(self.end_user.email, emailed)

            # Check In-App notifications
            for user in [self.end_user, self.group_manager_1, self.group_manager_2, self.agent_1, self.agent_2, self.agent_3]:
                notif = self.db.query(InAppNotification).filter(
                    InAppNotification.user_id == user.id,
                    InAppNotification.ticket_id == ticket.id
                ).first()
                self.assertIsNotNone(notif, f"User {user.email} must receive in-app notification")

    # 1B. Incident Created – Explicit 'General' / Unassigned Group
    def test_1b_incident_created_general_group(self):
        ticket = Ticket(
            id=uuid4(),
            ticket_number="INC-1001B",
            title="General Helpdesk Issue",
            description="Created under General queue",
            status="New",
            priority="P4 - Low",
            customer_id=self.customer.id,
            msp_id=self.msp.id,
            requester_id=self.end_user.id,
            assignment_group_id=None,
            assigned_group="General",
            assigned_to_id=None,
            support_team_available=True
        )
        self.db.add(ticket)
        self.db.commit()

        with patch.object(email_service, "send_event_notification_email", return_value=True) as mock_send:
            notification_engine.dispatch_event(
                self.db, NotificationEvent.INCIDENT_CREATED, ticket,
                actor_id=self.end_user.id, sync_delivery=True
            )
            emailed = [call.kwargs.get("recipient_email") or call.args[0] for call in mock_send.call_args_list]

            # 1. All Managers (Group Managers and direct tenant managers)
            self.assertIn(self.group_manager_1.email, emailed)
            self.assertIn(self.group_manager_2.email, emailed)
            # 2. All Agents
            self.assertIn(self.agent_1.email, emailed)
            self.assertIn(self.agent_2.email, emailed)
            self.assertIn(self.agent_3.email, emailed)
            # 3. The End User who raised incident
            self.assertIn(self.end_user.email, emailed)

            # In-App check
            for user in [self.end_user, self.group_manager_1, self.group_manager_2, self.agent_1, self.agent_2, self.agent_3]:
                notif = self.db.query(InAppNotification).filter(
                    InAppNotification.user_id == user.id,
                    InAppNotification.ticket_id == ticket.id
                ).first()
                self.assertIsNotNone(notif, f"User {user.email} must receive in-app notification for General incident")

    # 2. Incident Created – Category-Based Assignment (Manual Claim & Round Robin)
    def test_2_incident_created_manual_claim_and_round_robin(self):
        # A. Manual Claim: Group 1
        ticket_mc = Ticket(
            id=uuid4(),
            ticket_number="INC-1002",
            title="Printer Offline",
            description="Printer needs toner",
            status="New",
            priority="P3 - Moderate",
            customer_id=self.customer.id,
            msp_id=self.msp.id,
            requester_id=self.end_user.id,
            assignment_group_id=self.group_1.id,
            assigned_group=self.group_1.name,
            assigned_to_id=None,
            support_team_available=True
        )
        self.db.add(ticket_mc)
        self.db.commit()

        with patch.object(email_service, "send_event_notification_email", return_value=True) as mock_send:
            notification_engine.dispatch_event(
                self.db, NotificationEvent.INCIDENT_CREATED, ticket_mc,
                actor_id=self.end_user.id, sync_delivery=True
            )
            emailed = [call.kwargs.get("recipient_email") or call.args[0] for call in mock_send.call_args_list]

            # End User notified
            self.assertIn(self.end_user.email, emailed)
            # Eligible Agents in group 1 notified (agent_1, agent_2)
            self.assertIn(self.agent_1.email, emailed)
            self.assertIn(self.agent_2.email, emailed)
            # Agent from unrelated group 2 NOT notified
            self.assertNotIn(self.agent_3.email, emailed)

        # B. Round Robin / Assigned: Group 2 assigned to Agent 3
        ticket_rr = Ticket(
            id=uuid4(),
            ticket_number="INC-1003",
            title="App Crashes on Launch",
            description="Bug in module",
            status="New",
            priority="P3 - Moderate",
            customer_id=self.customer.id,
            msp_id=self.msp.id,
            requester_id=self.end_user.id,
            assignment_group_id=self.group_2.id,
            assigned_group=self.group_2.name,
            assigned_to_id=self.agent_3.id,
            support_team_available=True
        )
        self.db.add(ticket_rr)
        self.db.commit()

        with patch.object(email_service, "send_event_notification_email", return_value=True) as mock_send:
            notification_engine.dispatch_event(
                self.db, NotificationEvent.INCIDENT_CREATED, ticket_rr,
                actor_id=self.end_user.id, sync_delivery=True
            )
            emailed = [call.kwargs.get("recipient_email") or call.args[0] for call in mock_send.call_args_list]

            # Assigned Agent notified
            self.assertIn(self.agent_3.email, emailed)
            # End user notified
            self.assertIn(self.end_user.email, emailed)
            # Unassigned agents NOT notified
            self.assertNotIn(self.agent_1.email, emailed)
            self.assertNotIn(self.agent_2.email, emailed)

    # 3. Incident On Hold
    def test_3_incident_on_hold(self):
        ticket = Ticket(
            id=uuid4(),
            ticket_number="INC-1004",
            title="Server Migration",
            description="Hardware migration",
            status="On Hold",
            hold_reason="Awaiting Vendor Hardware",
            priority="P2 - High",
            customer_id=self.customer.id,
            msp_id=self.msp.id,
            requester_id=self.end_user.id,
            assignment_group_id=self.group_1.id,
            assigned_group=self.group_1.name,
            assigned_to_id=self.agent_1.id,
            support_team_available=True
        )
        self.db.add(ticket)
        self.db.commit()

        with patch.object(email_service, "send_event_notification_email", return_value=True) as mock_send:
            notification_engine.dispatch_event(
                self.db, NotificationEvent.ON_HOLD, ticket,
                actor_id=self.agent_1.id, sync_delivery=True,
                extra_context={"hold_reason": "Awaiting Vendor Hardware"}
            )
            emailed = [call.kwargs.get("recipient_email") or call.args[0] for call in mock_send.call_args_list]

            # 1. Agent who placed incident on hold (actor)
            self.assertIn(self.agent_1.email, emailed)
            # 2. Group Manager of assigned group
            self.assertIn(self.group_manager_1.email, emailed)
            # 3. End User who raised incident
            self.assertIn(self.end_user.email, emailed)

            # In-App check
            for u in [self.agent_1, self.group_manager_1, self.end_user]:
                notif = self.db.query(InAppNotification).filter(
                    InAppNotification.user_id == u.id,
                    InAppNotification.ticket_id == ticket.id,
                    InAppNotification.notification_type == NotificationEvent.ON_HOLD
                ).first()
                self.assertIsNotNone(notif, f"User {u.email} must receive in-app notification on Hold")

    # 4. Request Information
    def test_4_request_information(self):
        ticket = Ticket(
            id=uuid4(),
            ticket_number="INC-1005",
            title="Software License Renewal",
            description="License renewal request",
            status="Waiting for Customer",
            priority="P3 - Moderate",
            customer_id=self.customer.id,
            msp_id=self.msp.id,
            requester_id=self.end_user.id,
            assignment_group_id=self.group_1.id,
            assigned_group=self.group_1.name,
            assigned_to_id=self.agent_1.id,
            support_team_available=True
        )
        self.db.add(ticket)
        self.db.commit()

        with patch.object(email_service, "send_event_notification_email", return_value=True) as mock_send:
            notification_engine.dispatch_event(
                self.db, NotificationEvent.PENDING_CUSTOMER, ticket,
                actor_id=self.agent_1.id, sync_delivery=True,
                extra_context={"requested_info": "Please provide MAC address"}
            )
            emailed = [call.kwargs.get("recipient_email") or call.args[0] for call in mock_send.call_args_list]

            # 1. Agent who requested info
            self.assertIn(self.agent_1.email, emailed)
            # 2. End User who raised incident
            self.assertIn(self.end_user.email, emailed)

    # 5. Incident Resolved
    def test_5_incident_resolved_scenarios(self):
        ticket = Ticket(
            id=uuid4(),
            ticket_number="INC-1006",
            title="VPN Gateway Disconnect",
            description="Gateway disconnected",
            status="Resolved",
            resolution_summary="Restarted gateway IP service",
            priority="P3 - Moderate",
            customer_id=self.customer.id,
            msp_id=self.msp.id,
            requester_id=self.end_user.id,
            assignment_group_id=self.group_1.id,
            assigned_group=self.group_1.name,
            assigned_to_id=self.agent_1.id,
            support_team_available=True
        )
        self.db.add(ticket)
        self.db.commit()

        # Scenario A: Agent resolves
        with patch.object(email_service, "send_event_notification_email", return_value=True) as mock_send:
            notification_engine.dispatch_event(
                self.db, NotificationEvent.INCIDENT_RESOLVED, ticket,
                actor_id=self.agent_1.id, sync_delivery=True
            )
            emailed = [call.kwargs.get("recipient_email") or call.args[0] for call in mock_send.call_args_list]

            # 1. Agent who resolved
            self.assertIn(self.agent_1.email, emailed)
            # 2. Group Manager of assigned group
            self.assertIn(self.group_manager_1.email, emailed)
            # 3. End User
            self.assertIn(self.end_user.email, emailed)

        # Scenario B: MSP Admin resolves
        ticket_b = Ticket(
            id=uuid4(),
            ticket_number="INC-1007",
            title="Critical DB Deadlock",
            description="Deadlock detected in DB",
            status="Resolved",
            resolution_summary="Killed locked session",
            priority="P1 - Critical",
            customer_id=self.customer.id,
            msp_id=self.msp.id,
            requester_id=self.end_user.id,
            assignment_group_id=self.group_1.id,
            assigned_group=self.group_1.name,
            assigned_to_id=self.agent_1.id,
            support_team_available=True
        )
        self.db.add(ticket_b)
        self.db.commit()

        with patch.object(email_service, "send_event_notification_email", return_value=True) as mock_send_b:
            notification_engine.dispatch_event(
                self.db, NotificationEvent.INCIDENT_RESOLVED, ticket_b,
                actor_id=self.msp_admin.id, sync_delivery=True
            )
            emailed_b = [call.kwargs.get("recipient_email") or call.args[0] for call in mock_send_b.call_args_list]

            # 1. MSP Admin who resolved
            self.assertIn(self.msp_admin.email, emailed_b)
            # 2. Group Manager of assigned group
            self.assertIn(self.group_manager_1.email, emailed_b)
            # 3. Agent currently working on incident
            self.assertIn(self.agent_1.email, emailed_b)
            # 4. End User
            self.assertIn(self.end_user.email, emailed_b)

    # 6. Incident Transfer
    def test_6_incident_transfer_scenarios(self):
        ticket = Ticket(
            id=uuid4(),
            ticket_number="INC-1008",
            title="Network Card Hardware Issue",
            description="NIC broken",
            status="In Progress",
            priority="P2 - High",
            customer_id=self.customer.id,
            msp_id=self.msp.id,
            requester_id=self.end_user.id,
            assignment_group_id=self.group_2.id,
            assigned_group=self.group_2.name,
            assigned_to_id=None,
            previous_assignment_group_id=self.group_1.id,
            support_team_available=True
        )
        self.db.add(ticket)
        self.db.commit()

        # Scenario A: Agent transfers to another group
        with patch.object(email_service, "send_event_notification_email", return_value=True) as mock_send:
            notification_engine.dispatch_event(
                self.db, NotificationEvent.INCIDENT_GROUP_TRANSFERRED, ticket,
                actor_id=self.agent_1.id, sync_delivery=True,
                extra_context={
                    "source_group_id": str(self.group_1.id),
                    "source_group_name": self.group_1.name,
                    "target_group_id": str(self.group_2.id),
                    "target_group_name": self.group_2.name,
                    "source_agent_id": str(self.agent_1.id),
                    "previous_agent_name": self.agent_1.full_name,
                    "transfer_reason": "Escalating hardware replacement to Tier 2",
                    "initiator_name": self.agent_1.full_name,
                    "initiator_role": "Agent"
                }
            )
            emailed = [call.kwargs.get("recipient_email") or call.args[0] for call in mock_send.call_args_list]

            # 1. Agent who transferred
            self.assertIn(self.agent_1.email, emailed)
            # 2. Previous Group Manager
            self.assertIn(self.group_manager_1.email, emailed)
            # 3. Target Group Manager NOT notified on group transfer per matrix
            self.assertNotIn(self.group_manager_2.email, emailed)
            # 4. Agents belonging to newly assigned group (agent_3)
            self.assertIn(self.agent_3.email, emailed)

        # Scenario B: MSP Admin transfers to another group
        with patch.object(email_service, "send_event_notification_email", return_value=True) as mock_send_b:
            notification_engine.dispatch_event(
                self.db, NotificationEvent.INCIDENT_GROUP_TRANSFERRED, ticket,
                actor_id=self.msp_admin.id, sync_delivery=True,
                extra_context={
                    "source_group_id": str(self.group_1.id),
                    "source_group_name": self.group_1.name,
                    "target_group_id": str(self.group_2.id),
                    "target_group_name": self.group_2.name,
                    "source_agent_id": str(self.agent_1.id),
                    "previous_agent_name": self.agent_1.full_name,
                    "transfer_reason": "MSP Admin cross-tier assignment",
                    "initiator_name": self.msp_admin.full_name,
                    "initiator_role": "MSP Admin"
                }
            )
            emailed_b = [call.kwargs.get("recipient_email") or call.args[0] for call in mock_send_b.call_args_list]

            # 1. MSP Admin who transferred
            self.assertIn(self.msp_admin.email, emailed_b)
            # 2. Previous Group Manager
            self.assertIn(self.group_manager_1.email, emailed_b)
            # 3. Previous Agent working on incident
            self.assertIn(self.agent_1.email, emailed_b)
            # 4. Target Group Manager NOT notified on group transfer per matrix
            self.assertNotIn(self.group_manager_2.email, emailed_b)
            # 5. Agents belonging to newly assigned group (agent_3)
            self.assertIn(self.agent_3.email, emailed_b)

    # 7. Incident Closed
    def test_7_incident_closed(self):
        ticket = Ticket(
            id=uuid4(),
            ticket_number="INC-1009",
            title="Password Reset",
            description="User forgot password",
            status="Closed",
            priority="P4 - Low",
            customer_id=self.customer.id,
            msp_id=self.msp.id,
            requester_id=self.end_user.id,
            assignment_group_id=self.group_1.id,
            assigned_group=self.group_1.name,
            assigned_to_id=self.agent_1.id,
            resolved_by=self.agent_1.id,
            closed_by=self.end_user.id,
            closed_at=datetime.utcnow(),
            support_team_available=True
        )
        self.db.add(ticket)
        self.db.commit()

        with patch.object(email_service, "send_event_notification_email", return_value=True) as mock_send:
            notification_engine.dispatch_event(
                self.db, NotificationEvent.INCIDENT_CLOSED, ticket,
                actor_id=self.end_user.id, sync_delivery=True
            )
            emailed = [call.kwargs.get("recipient_email") or call.args[0] for call in mock_send.call_args_list]

            # 1. End User who raised incident
            self.assertIn(self.end_user.email, emailed)
            # 2. Agent who was working on incident
            self.assertIn(self.agent_1.email, emailed)
            # 3. Group Manager of assigned group
            self.assertIn(self.group_manager_1.email, emailed)

            # In-App check
            for u in [self.end_user, self.agent_1, self.group_manager_1]:
                notif = self.db.query(InAppNotification).filter(
                    InAppNotification.user_id == u.id,
                    InAppNotification.ticket_id == ticket.id,
                    InAppNotification.notification_type == NotificationEvent.INCIDENT_CLOSED
                ).first()
                self.assertIsNotNone(notif, f"User {u.email} must receive in-app notification on Closed")

    # 8. Incident Assigned – Agent, Manager, and End User
    def test_8_incident_assigned_agent_manager_enduser(self):
        ticket = Ticket(
            id=uuid4(),
            ticket_number="INC-1010",
            title="Database Connection Timeout",
            description="DB connection pooling issue",
            status="Assigned",
            priority="P2 - High",
            customer_id=self.customer.id,
            msp_id=self.msp.id,
            requester_id=self.end_user.id,
            assignment_group_id=self.group_1.id,
            assigned_group=self.group_1.name,
            assigned_to_id=self.agent_1.id,
            support_team_available=True
        )
        self.db.add(ticket)
        self.db.commit()

        with patch.object(email_service, "send_event_notification_email", return_value=True) as mock_send:
            notification_engine.dispatch_event(
                self.db, NotificationEvent.INCIDENT_ASSIGNED, ticket,
                actor_id=self.group_manager_1.id, sync_delivery=True,
                extra_context={"new_agent_name": self.agent_1.full_name}
            )
            emailed = [call.kwargs.get("recipient_email") or call.args[0] for call in mock_send.call_args_list]

            # 1. Assigned Agent receives mail
            self.assertIn(self.agent_1.email, emailed)
            # 2. Group Manager receives mail
            self.assertIn(self.group_manager_1.email, emailed)
            # 3. End User receives mail
            self.assertIn(self.end_user.email, emailed)

            # In-App check
            for u in [self.agent_1, self.group_manager_1, self.end_user]:
                notif = self.db.query(InAppNotification).filter(
                    InAppNotification.user_id == u.id,
                    InAppNotification.ticket_id == ticket.id,
                    InAppNotification.notification_type == NotificationEvent.INCIDENT_ASSIGNED
                ).first()
                self.assertIsNotNone(notif, f"User {u.email} must receive in-app notification on Assignment")

    # 9. End User Comment and Attachment – Agent, Manager, and End User
    def test_9_end_user_comment_and_attachment(self):
        ticket = Ticket(
            id=uuid4(),
            ticket_number="INC-1011",
            title="Email Sync Glitch",
            description="Outlook not syncing",
            status="In Progress",
            priority="P3 - Moderate",
            customer_id=self.customer.id,
            msp_id=self.msp.id,
            requester_id=self.end_user.id,
            assignment_group_id=self.group_1.id,
            assigned_group=self.group_1.name,
            assigned_to_id=self.agent_1.id,
            support_team_available=True
        )
        self.db.add(ticket)
        self.db.commit()

        # Part A: Comment added by End User
        with patch.object(email_service, "send_event_notification_email", return_value=True) as mock_send_c:
            notification_engine.dispatch_event(
                self.db, NotificationEvent.PUBLIC_COMMENT_ADDED, ticket,
                actor_id=self.end_user.id, sync_delivery=True,
                extra_context={"author_name": self.end_user.full_name, "is_by_requester": True}
            )
            emailed_c = [call.kwargs.get("recipient_email") or call.args[0] for call in mock_send_c.call_args_list]

            # 1. Assigned Agent working on incident
            self.assertIn(self.agent_1.email, emailed_c)
            # 2. Group Manager NOT notified when Assigned Agent is set (per Matrix)
            self.assertNotIn(self.group_manager_1.email, emailed_c)
            # 3. End User is comment author so excluded from self-notification
            self.assertNotIn(self.end_user.email, emailed_c)

            notif = self.db.query(InAppNotification).filter(
                InAppNotification.user_id == self.agent_1.id,
                InAppNotification.ticket_id == ticket.id,
                InAppNotification.notification_type == NotificationEvent.PUBLIC_COMMENT_ADDED
            ).first()
            self.assertIsNotNone(notif, "Assigned agent must receive in-app notification on Comment")

        # Part B: Attachment uploaded by End User
        with patch.object(email_service, "send_event_notification_email", return_value=True) as mock_send_a:
            notification_engine.dispatch_event(
                self.db, NotificationEvent.COMMENT_WITH_ATTACHMENTS, ticket,
                actor_id=self.end_user.id, sync_delivery=True,
                extra_context={"author_name": self.end_user.full_name, "is_by_requester": True}
            )
            emailed_a = [call.kwargs.get("recipient_email") or call.args[0] for call in mock_send_a.call_args_list]

            # 1. Assigned Agent
            self.assertIn(self.agent_1.email, emailed_a)
            # 2. Group Manager NOT notified when Assigned Agent is set
            self.assertNotIn(self.group_manager_1.email, emailed_a)
            # 3. Author excluded
            self.assertNotIn(self.end_user.email, emailed_a)

    # 10. Agent Resolves Incident – End User, Manager, Agent
    def test_10_agent_resolves_incident(self):
        ticket = Ticket(
            id=uuid4(),
            ticket_number="INC-1012",
            title="Firewall rule blocked port 443",
            description="Port 443 blocked",
            status="Resolved",
            priority="P2 - High",
            customer_id=self.customer.id,
            msp_id=self.msp.id,
            requester_id=self.end_user.id,
            assignment_group_id=self.group_1.id,
            assigned_group=self.group_1.name,
            assigned_to_id=self.agent_1.id,
            resolved_by=self.agent_1.id,
            resolution_summary="Opened port 443 on edge router",
            support_team_available=True
        )
        self.db.add(ticket)
        self.db.commit()

        with patch.object(email_service, "send_event_notification_email", return_value=True) as mock_send:
            notification_engine.dispatch_event(
                self.db, NotificationEvent.INCIDENT_RESOLVED, ticket,
                actor_id=self.agent_1.id, sync_delivery=True
            )
            emailed = [call.kwargs.get("recipient_email") or call.args[0] for call in mock_send.call_args_list]

            # 1. End User
            self.assertIn(self.end_user.email, emailed)
            # 2. Group Manager
            self.assertIn(self.group_manager_1.email, emailed)
            # 3. Agent who resolved it
            self.assertIn(self.agent_1.email, emailed)

            for u in [self.end_user, self.group_manager_1, self.agent_1]:
                notif = self.db.query(InAppNotification).filter(
                    InAppNotification.user_id == u.id,
                    InAppNotification.ticket_id == ticket.id,
                    InAppNotification.notification_type == NotificationEvent.INCIDENT_RESOLVED
                ).first()
                self.assertIsNotNone(notif, f"User {u.email} must receive in-app notification on Resolution")

    # 11. Agent Closes Incident – Agent, Manager, End User
    def test_11_agent_closes_incident(self):
        ticket = Ticket(
            id=uuid4(),
            ticket_number="INC-1013",
            title="Antivirus signature update issue",
            description="Antivirus failed definition update",
            status="Closed",
            priority="P3 - Moderate",
            customer_id=self.customer.id,
            msp_id=self.msp.id,
            requester_id=self.end_user.id,
            assignment_group_id=self.group_1.id,
            assigned_group=self.group_1.name,
            assigned_to_id=self.agent_1.id,
            resolved_by=self.agent_1.id,
            closed_by=self.agent_1.id,
            closed_at=datetime.utcnow(),
            support_team_available=True
        )
        self.db.add(ticket)
        self.db.commit()

        with patch.object(email_service, "send_event_notification_email", return_value=True) as mock_send:
            notification_engine.dispatch_event(
                self.db, NotificationEvent.INCIDENT_CLOSED, ticket,
                actor_id=self.agent_1.id, sync_delivery=True
            )
            emailed = [call.kwargs.get("recipient_email") or call.args[0] for call in mock_send.call_args_list]

            # 1. Assigned Agent
            self.assertIn(self.agent_1.email, emailed)
            # 2. Group Manager
            self.assertIn(self.group_manager_1.email, emailed)
            # 3. End User
            self.assertIn(self.end_user.email, emailed)

            for u in [self.agent_1, self.group_manager_1, self.end_user]:
                notif = self.db.query(InAppNotification).filter(
                    InAppNotification.user_id == u.id,
                    InAppNotification.ticket_id == ticket.id,
                    InAppNotification.notification_type == NotificationEvent.INCIDENT_CLOSED
                ).first()
                self.assertIsNotNone(notif, f"User {u.email} must receive in-app notification on Close")

    # 12. Customer Escalated to MSP – Customer Admin, MSP Admin, Group Manager, Agent
    def test_12_customer_escalation_to_msp(self):
        ticket = Ticket(
            id=uuid4(),
            ticket_number="INC-1014",
            title="Core Router Hardware Failure",
            description="Core router hardware crashed, escalating to MSP",
            status="In Progress",
            priority="P1 - Critical",
            customer_id=self.customer.id,
            msp_id=self.msp.id,
            requester_id=self.end_user.id,
            assignment_group_id=self.group_2.id,
            assigned_group=self.group_2.name,
            assigned_to_id=self.agent_3.id,
            previous_assignment_group_id=self.group_1.id,
            previous_assigned_group_name=self.group_1.name,
            waiting_for_msp=True,
            is_escalated=True,
            support_team_available=True
        )
        self.db.add(ticket)
        self.db.commit()

        with patch.object(email_service, "send_event_notification_email", return_value=True) as mock_send:
            notification_engine.dispatch_event(
                self.db, NotificationEvent.INCIDENT_ESCALATED, ticket,
                actor_id=self.agent_1.id, sync_delivery=True,
                extra_context={
                    "escalation_level": "MSP",
                    "escalation_reason": "Router hardware requires vendor replacement",
                    "is_msp_escalation": True,
                    "source_group_id": str(self.group_1.id),
                    "source_agent_id": str(self.agent_1.id),
                    "target_group_id": str(self.group_2.id),
                    "target_group_name": self.group_2.name
                }
            )
            emailed = [call.kwargs.get("recipient_email") or call.args[0] for call in mock_send.call_args_list]

            # 1. Customer Admin
            self.assertIn(self.customer_admin.email, emailed)
            # 2. MSP Admin
            self.assertIn(self.msp_admin.email, emailed)
            # 3. Incident Manager Group (previous & target group managers)
            self.assertIn(self.group_manager_1.email, emailed)
            self.assertIn(self.group_manager_2.email, emailed)
            # 4. Assigned Agent (working on incident)
            self.assertIn(self.agent_1.email, emailed)

            # In-App check for all 4 roles
            for u in [self.customer_admin, self.msp_admin, self.group_manager_1, self.agent_1]:
                notif = self.db.query(InAppNotification).filter(
                    InAppNotification.user_id == u.id,
                    InAppNotification.ticket_id == ticket.id,
                    InAppNotification.notification_type == NotificationEvent.INCIDENT_ESCALATED
                ).first()
                self.assertIsNotNone(notif, f"User {u.email} must receive in-app notification on Escalation to MSP")

    # 13. PDF Document Attachment Email
    def test_13_pdf_document_attachment_email(self):
        ticket = Ticket(
            id=uuid4(),
            ticket_number="INC-1015",
            title="Firewall Logs Review",
            description="Attached firewall dump",
            status="In Progress",
            priority="P3 - Moderate",
            customer_id=self.customer.id,
            msp_id=self.msp.id,
            requester_id=self.end_user.id,
            assignment_group_id=self.group_1.id,
            assigned_group=self.group_1.name,
            assigned_to_id=self.agent_1.id,
            support_team_available=True
        )
        self.db.add(ticket)
        self.db.commit()

        with patch.object(email_service, "_dispatch_email", return_value=True) as mock_dispatch:
            notification_engine.dispatch_event(
                self.db, NotificationEvent.COMMENT_WITH_ATTACHMENTS, ticket,
                actor_id=self.end_user.id, sync_delivery=True,
                extra_context={
                    "author_name": self.end_user.full_name,
                    "comment": "Here is the PDF diagnostics report."
                }
            )
            # Verify dispatch was called with information only (no attachment card, download link, or physical file)
            self.assertTrue(mock_dispatch.called)
            dispatch_attachments = mock_dispatch.call_args[1].get("attachments")
            self.assertIsNone(dispatch_attachments)
            called_html = mock_dispatch.call_args[1].get("html_content") or mock_dispatch.call_args[0][3]
            self.assertIn("Here is the PDF diagnostics report.", called_html)
            self.assertIn("INC-1015", called_html)
            self.assertNotIn("Open / Download Document", called_html)
            self.assertNotIn("attachment-card", called_html)


if __name__ == "__main__":
    unittest.main()
