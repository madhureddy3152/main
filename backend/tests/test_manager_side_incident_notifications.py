import unittest
from uuid import uuid4
from datetime import datetime
from unittest.mock import patch
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker, Session

from app.db.base_class import Base
from app.models.user import User
from app.models.msp import MSP
from app.models.customer import Customer
from app.models.ticket import Ticket, WorkNote
from app.models.attachment import TicketAttachment
from app.models.assignment_group import AssignmentGroup, GroupManager, GroupMember
from app.models.notification import InAppNotification, NotificationAuditLog
from app.services.notification_engine import notification_engine, NotificationEvent
from app.services.email_service import email_service
from app.modules.incident.service import incident_service
from app.modules.incident.schemas import TicketCommentCreate


class TestManagerSideIncidentNotifications(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.engine = create_engine("sqlite:///:memory:")
        Base.metadata.create_all(cls.engine)
        cls.SessionLocal = sessionmaker(bind=cls.engine)

    def setUp(self):
        self.db: Session = self.SessionLocal()

        # MSP Tenant
        self.msp = MSP(
            id=uuid4(),
            name=f"MSP Test {uuid4().hex[:6]}",
            slug=f"msp-test-{uuid4().hex[:6]}",
            code=f"MSP_{uuid4().hex[:6]}",
            domain=f"msp-{uuid4().hex[:6]}.com",
            status="active"
        )
        self.db.add(self.msp)

        # Customer Tenant with internal support enabled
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

        # 1. Creator Manager (Manager who raises the incident)
        self.creator_manager = User(
            id=uuid4(),
            email=f"creatormgr-{uuid4().hex[:6]}@cust.com",
            full_name="Alice CreatorManager",
            role="manager",
            msp_id=self.msp.id,
            customer_id=self.customer.id,
            is_active=True,
            notifications_enabled=True,
            notification_mode="all"
        )
        self.db.add(self.creator_manager)

        # 2. Requester (End user for whom incident might be raised)
        self.requester = User(
            id=uuid4(),
            email=f"requester-{uuid4().hex[:6]}@cust.com",
            full_name="Bob Requester",
            role="end_user",
            msp_id=self.msp.id,
            customer_id=self.customer.id,
            is_active=True,
            notifications_enabled=True,
            notification_mode="all"
        )
        self.db.add(self.requester)

        # 3. Source Group & Manager & Members
        self.source_group = AssignmentGroup(
            id=uuid4(),
            name=f"Source Group {uuid4().hex[:6]}",
            customer_id=self.customer.id,
            msp_id=self.msp.id
        )
        self.db.add(self.source_group)

        self.source_manager = User(
            id=uuid4(),
            email=f"srcmgr-{uuid4().hex[:6]}@cust.com",
            full_name="Sam SourceManager",
            role="manager",
            msp_id=self.msp.id,
            customer_id=self.customer.id,
            is_active=True,
            notifications_enabled=True,
            notification_mode="all"
        )
        self.db.add(self.source_manager)
        self.db.add(GroupManager(id=uuid4(), group_id=self.source_group.id, manager_id=self.source_manager.id))

        self.source_agent = User(
            id=uuid4(),
            email=f"srcagent-{uuid4().hex[:6]}@cust.com",
            full_name="Sally SourceAgent",
            role="agent",
            msp_id=self.msp.id,
            customer_id=self.customer.id,
            assignment_group_id=self.source_group.id,
            is_active=True,
            notifications_enabled=True,
            notification_mode="all"
        )
        self.db.add(self.source_agent)
        self.db.add(GroupMember(id=uuid4(), group_id=self.source_group.id, user_id=self.source_agent.id))

        # 4. Target Group & Manager & Members
        self.target_group = AssignmentGroup(
            id=uuid4(),
            name=f"Target Group {uuid4().hex[:6]}",
            customer_id=self.customer.id,
            msp_id=self.msp.id
        )
        self.db.add(self.target_group)

        self.target_manager = User(
            id=uuid4(),
            email=f"tgtmgr-{uuid4().hex[:6]}@cust.com",
            full_name="Tom TargetManager",
            role="manager",
            msp_id=self.msp.id,
            customer_id=self.customer.id,
            is_active=True,
            notifications_enabled=True,
            notification_mode="all"
        )
        self.db.add(self.target_manager)
        self.db.add(GroupManager(id=uuid4(), group_id=self.target_group.id, manager_id=self.target_manager.id))

        self.target_agent = User(
            id=uuid4(),
            email=f"tgtagent-{uuid4().hex[:6]}@cust.com",
            full_name="Tina TargetAgent",
            role="agent",
            msp_id=self.msp.id,
            customer_id=self.customer.id,
            assignment_group_id=self.target_group.id,
            is_active=True,
            notifications_enabled=True,
            notification_mode="all"
        )
        self.db.add(self.target_agent)
        self.db.add(GroupMember(id=uuid4(), group_id=self.target_group.id, user_id=self.target_agent.id))

        # 5. Customer Admin
        self.customer_admin = User(
            id=uuid4(),
            email=f"admin-{uuid4().hex[:6]}@cust.com",
            full_name="Adam Admin",
            role="customer_admin",
            msp_id=self.msp.id,
            customer_id=self.customer.id,
            is_active=True,
            notifications_enabled=True,
            notification_mode="all"
        )
        self.db.add(self.customer_admin)

        self.db.commit()

    def tearDown(self):
        self.db.rollback()
        self.db.close()

    def _create_base_ticket(self, **kwargs) -> Ticket:
        defaults = {
            "id": uuid4(),
            "ticket_number": f"INC{uuid4().hex[:6].upper()}",
            "title": "Critical Manager Incident Test",
            "description": "Production database latency spike",
            "category": "Database Issues",
            "priority": "P2",
            "status": "New",
            "customer_id": self.customer.id,
            "msp_id": self.msp.id,
            "created_by": self.creator_manager.id,
            "created_by_user_id": self.creator_manager.id,
            "requester_id": self.requester.id,
            "support_team_available": True,
            "is_escalated": False,
            "waiting_for_msp": False,
            "created_at": datetime.utcnow()
        }
        defaults.update(kwargs)
        ticket = Ticket(**defaults)
        self.db.add(ticket)
        self.db.commit()
        return ticket

    # --------------------------------------------------------------------------
    # 1. Incident Created by Manager – Unassigned / General Queue
    # --------------------------------------------------------------------------
    def test_01_incident_created_by_manager_unassigned_general_queue(self):
        ticket = self._create_base_ticket(
            assignment_group_id=None,
            assigned_group="General",
            assigned_to_id=None
        )

        with patch.object(email_service, "send_event_notification_email", return_value=True) as mock_send:
            notification_engine.dispatch_event(
                self.db,
                NotificationEvent.INCIDENT_CREATED,
                ticket,
                actor_id=self.creator_manager.id,
                extra_context={
                    "requester_name": self.requester.full_name,
                    "reported_by": self.creator_manager.full_name,
                    "category": ticket.category,
                    "priority": ticket.priority
                }
            )

        in_apps = self.db.query(InAppNotification).filter(InAppNotification.ticket_id == ticket.id).all()
        notified_ids = {n.user_id for n in in_apps}

        # Recipients: All Managers, All Agents, Manager who raised incident
        self.assertIn(self.source_manager.id, notified_ids, "All group managers must be notified")
        self.assertIn(self.target_manager.id, notified_ids, "All group managers must be notified")
        self.assertIn(self.source_agent.id, notified_ids, "All agents must be notified")
        self.assertIn(self.target_agent.id, notified_ids, "All agents must be notified")
        self.assertIn(self.creator_manager.id, notified_ids, "Creator manager MUST be notified")

        # Verify no duplicate notifications for any user
        user_counts = {}
        for n in in_apps:
            user_counts[n.user_id] = user_counts.get(n.user_id, 0) + 1
        for uid, count in user_counts.items():
            self.assertEqual(count, 1, f"User {uid} received {count} duplicate in-app notifications")

    # --------------------------------------------------------------------------
    # 2. Incident Assigned to a Group
    # --------------------------------------------------------------------------
    def test_02_incident_assigned_to_group(self):
        ticket = self._create_base_ticket(
            assignment_group_id=self.source_group.id,
            assigned_group=self.source_group.name,
            assigned_to_id=self.source_agent.id,
            status="Assigned"
        )

        with patch.object(email_service, "send_event_notification_email", return_value=True) as mock_send:
            notification_engine.dispatch_event(
                self.db,
                NotificationEvent.INCIDENT_ASSIGNED,
                ticket,
                actor_id=self.creator_manager.id,
                extra_context={
                    "assignment_group_name": self.source_group.name,
                    "assigned_agent_name": self.source_agent.full_name
                }
            )

        in_apps = self.db.query(InAppNotification).filter(InAppNotification.ticket_id == ticket.id).all()
        notified_ids = {n.user_id for n in in_apps}

        # Recipients: Agents belonging to assigned group, Manager of assigned group, Manager who raised incident
        self.assertIn(self.source_agent.id, notified_ids, "Assigned group agent must be notified")
        self.assertIn(self.source_manager.id, notified_ids, "Assigned group manager must be notified")
        self.assertIn(self.creator_manager.id, notified_ids, "Creator manager MUST be notified")
        # Target group users should NOT be notified
        self.assertNotIn(self.target_agent.id, notified_ids, "Unrelated group agent should NOT be notified")

    # --------------------------------------------------------------------------
    # 3. Incident Escalation
    # --------------------------------------------------------------------------
    def test_03_incident_escalation(self):
        ticket = self._create_base_ticket(
            assignment_group_id=self.target_group.id,
            assigned_group=self.target_group.name,
            assigned_to_id=self.target_agent.id,
            previous_assignment_group_id=self.source_group.id,
            is_escalated=True,
            status="Escalated"
        )

        with patch.object(email_service, "send_event_notification_email", return_value=True) as mock_send:
            notification_engine.dispatch_event(
                self.db,
                NotificationEvent.INCIDENT_ESCALATED,
                ticket,
                actor_id=self.creator_manager.id,
                extra_context={
                    "source_group_id": str(self.source_group.id),
                    "source_group_name": self.source_group.name,
                    "target_group_id": str(self.target_group.id),
                    "target_group_name": self.target_group.name,
                    "previous_agent_id": str(self.source_agent.id),
                    "previous_agent_name": self.source_agent.full_name,
                    "new_agent_name": self.target_agent.full_name,
                    "escalation_reason": "L3 expertise required for kernel debugging",
                    "escalation_level": "Tier 2 -> Tier 3"
                }
            )

        in_apps = self.db.query(InAppNotification).filter(InAppNotification.ticket_id == ticket.id).all()
        notified_ids = {n.user_id for n in in_apps}

        # Recipients: Source group manager, Target group manager, Working/Previous agent, New target agent (actor creator_manager excluded from Step 6H self-dupe)
        self.assertIn(self.source_manager.id, notified_ids, "Source group manager must be notified")
        self.assertIn(self.target_manager.id, notified_ids, "Target group manager must be notified")
        self.assertIn(self.source_agent.id, notified_ids, "Previous working agent must be notified")
        self.assertIn(self.target_agent.id, notified_ids, "New target agent must be notified")
        self.assertNotIn(self.creator_manager.id, notified_ids, "Actor is not notified under Step 6H self-suppression")

    # --------------------------------------------------------------------------
    # 4. Incident Group Transfer
    # --------------------------------------------------------------------------
    def test_04_incident_group_transfer(self):
        ticket = self._create_base_ticket(
            assignment_group_id=self.target_group.id,
            assigned_group=self.target_group.name,
            assigned_to_id=self.target_agent.id,
            previous_assignment_group_id=self.source_group.id
        )

        with patch.object(email_service, "send_event_notification_email", return_value=True) as mock_send:
            notification_engine.dispatch_event(
                self.db,
                NotificationEvent.INCIDENT_GROUP_TRANSFERRED,
                ticket,
                actor_id=self.source_manager.id,
                extra_context={
                    "source_group_id": str(self.source_group.id),
                    "source_group_name": self.source_group.name,
                    "target_group_id": str(self.target_group.id),
                    "target_group_name": self.target_group.name,
                    "source_agent_id": str(self.source_agent.id),
                    "transfer_reason": "Routing to specialized infrastructure team"
                }
            )

        in_apps = self.db.query(InAppNotification).filter(InAppNotification.ticket_id == ticket.id).all()
        notified_ids = {n.user_id for n in in_apps}

        # Recipients: Source group manager, Transfer initiator, Creator manager (Target group manager excluded)
        self.assertIn(self.source_manager.id, notified_ids, "Source group manager must be notified")
        self.assertNotIn(self.target_manager.id, notified_ids, "Target group manager must not be notified on group transfer")
        self.assertIn(self.creator_manager.id, notified_ids, "Creator manager MUST be notified")

    # --------------------------------------------------------------------------
    # 5. Request for Information
    # --------------------------------------------------------------------------
    def test_05_request_for_information(self):
        ticket = self._create_base_ticket(
            assignment_group_id=self.source_group.id,
            assigned_group=self.source_group.name,
            assigned_to_id=self.source_agent.id,
            status="Pending Customer"
        )

        with patch.object(email_service, "send_event_notification_email", return_value=True) as mock_send:
            notification_engine.dispatch_event(
                self.db,
                NotificationEvent.PENDING_CUSTOMER,
                ticket,
                actor_id=self.source_agent.id,
                extra_context={"information_requested": "Please provide server hostnames and timestamps"}
            )

        in_apps = self.db.query(InAppNotification).filter(InAppNotification.ticket_id == ticket.id).all()
        notified_ids = {n.user_id for n in in_apps}

        # Recipients per Matrix: Working agent and Creator manager notified; Group manager NOT notified on Request Info
        self.assertIn(self.source_agent.id, notified_ids, "Working agent should be notified")
        self.assertNotIn(self.source_manager.id, notified_ids, "Group manager should NOT be notified on Request Info")
        self.assertIn(self.creator_manager.id, notified_ids, "Creator manager MUST be notified")

    # --------------------------------------------------------------------------
    # 6. Incident Comment and Attachment
    # --------------------------------------------------------------------------
    def test_06_incident_comment_and_attachment(self):
        ticket = self._create_base_ticket(
            assignment_group_id=self.source_group.id,
            assigned_group=self.source_group.name,
            assigned_to_id=self.source_agent.id
        )

        # 6a. Comment added
        with patch.object(email_service, "send_event_notification_email", return_value=True) as mock_send:
            notification_engine.dispatch_event(
                self.db,
                NotificationEvent.PUBLIC_COMMENT_ADDED,
                ticket,
                actor_id=self.source_agent.id,
                extra_context={"author_name": self.source_agent.full_name, "comment": "Patch applied, rebooting node 1"}
            )

        in_apps = self.db.query(InAppNotification).filter(InAppNotification.ticket_id == ticket.id).all()
        notified_ids = {n.user_id for n in in_apps}

        self.assertNotIn(self.source_agent.id, notified_ids, "Comment author should not receive self-notification")
        self.assertIn(self.creator_manager.id, notified_ids, "Creator manager MUST be notified of comment")

        # 6b. Attachment uploaded directly via service
        att = TicketAttachment(
            id=uuid4(),
            ticket_id=ticket.id,
            filename="error_trace.log",
            file_path="uploads/error_trace.log",
            file_size=2048,
            content_type="text/plain",
            uploaded_by_id=self.source_agent.id
        )
        self.db.add(att)
        self.db.commit()

        comment_in = TicketCommentCreate(
            content="Attached node 1 crash log",
            attachment_ids=[att.id]
        )

        with patch.object(email_service, "send_event_notification_email", return_value=True):
            comment = incident_service.add_comment(
                self.db,
                ticket_id=ticket.id,
                comment_in=comment_in,
                current_user=self.source_agent
            )

        self.assertIsNotNone(comment)
        self.db.refresh(att)
        self.assertEqual(att.comment_id, comment.id)

    # --------------------------------------------------------------------------
    # 7. Incident Resolved
    # --------------------------------------------------------------------------
    def test_07_incident_resolved(self):
        ticket = self._create_base_ticket(
            assignment_group_id=self.source_group.id,
            assigned_group=self.source_group.name,
            assigned_to_id=self.source_agent.id,
            status="Resolved",
            resolution_summary="Database cluster re-indexed and replication caught up",
            resolution_code="Solved"
        )

        with patch.object(email_service, "send_event_notification_email", return_value=True) as mock_send:
            notification_engine.dispatch_event(
                self.db,
                NotificationEvent.INCIDENT_RESOLVED,
                ticket,
                actor_id=self.source_agent.id,
                extra_context={
                    "resolution_summary": ticket.resolution_summary,
                    "resolution_code": ticket.resolution_code
                }
            )

        in_apps = self.db.query(InAppNotification).filter(InAppNotification.ticket_id == ticket.id).all()
        notified_ids = {n.user_id for n in in_apps}

        # Recipients: Manager of assignment group, Working agent, Creator manager
        self.assertIn(self.source_manager.id, notified_ids, "Group manager should be notified of resolution")
        self.assertIn(self.source_agent.id, notified_ids, "Working agent should be notified of resolution")
        self.assertIn(self.creator_manager.id, notified_ids, "Creator manager MUST be notified of resolution")

    # --------------------------------------------------------------------------
    # 8. Incident Closed
    # --------------------------------------------------------------------------
    def test_08_incident_closed(self):
        ticket = self._create_base_ticket(
            assignment_group_id=self.source_group.id,
            assigned_group=self.source_group.name,
            assigned_to_id=self.source_agent.id,
            resolved_by=self.source_agent.id,
            closed_by=self.creator_manager.id,
            status="Closed"
        )

        with patch.object(email_service, "send_event_notification_email", return_value=True) as mock_send:
            notification_engine.dispatch_event(
                self.db,
                NotificationEvent.INCIDENT_CLOSED,
                ticket,
                actor_id=self.creator_manager.id,
                extra_context={
                    "closed_by_name": self.creator_manager.full_name,
                    "resolved_by_name": self.source_agent.full_name,
                    "final_status": "Closed"
                }
            )

        in_apps = self.db.query(InAppNotification).filter(InAppNotification.ticket_id == ticket.id).all()
        notified_ids = {n.user_id for n in in_apps}

        # Recipients: Manager who closed, Agent who resolved, Managers of relevant assignment group
        self.assertIn(self.creator_manager.id, notified_ids, "Manager who closed must be notified")
        self.assertIn(self.source_agent.id, notified_ids, "Agent who resolved must be notified")
        self.assertIn(self.source_manager.id, notified_ids, "Group manager must be notified")


if __name__ == "__main__":
    unittest.main()

