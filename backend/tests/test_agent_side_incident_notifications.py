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
from app.models.assignment_group import AssignmentGroup, GroupManager, GroupMember
from app.models.notification import InAppNotification, NotificationAuditLog
from app.services.notification_engine import notification_engine, NotificationEvent
from app.services.email_service import email_service


class TestAgentSideIncidentNotifications(unittest.TestCase):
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

        # 1. Creator Agent (Agent who raises the incident)
        self.creator_agent = User(
            id=uuid4(),
            email=f"creator-{uuid4().hex[:6]}@cust.com",
            full_name="Bob CreatorAgent",
            role="agent",
            msp_id=self.msp.id,
            customer_id=self.customer.id,
            is_active=True,
            notifications_enabled=True,
            notification_mode="all"
        )
        self.db.add(self.creator_agent)

        # 2. Requester (End user for whom incident might be raised)
        self.requester = User(
            id=uuid4(),
            email=f"requester-{uuid4().hex[:6]}@cust.com",
            full_name="Alice Requester",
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
            full_name="Tina TargetManager",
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
            full_name="Tom TargetAgent",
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
            email=f"custadmin-{uuid4().hex[:6]}@cust.com",
            full_name="Carol CustomerAdmin",
            role="customer_admin",
            msp_id=self.msp.id,
            customer_id=self.customer.id,
            is_active=True,
            notifications_enabled=True,
            notification_mode="all"
        )
        self.db.add(self.customer_admin)

        # 6. Inactive Agent (Must NEVER receive notifications)
        self.inactive_agent = User(
            id=uuid4(),
            email=f"inactive-{uuid4().hex[:6]}@cust.com",
            full_name="Ian InactiveAgent",
            role="agent",
            msp_id=self.msp.id,
            customer_id=self.customer.id,
            assignment_group_id=self.source_group.id,
            is_active=False,
            notifications_enabled=True,
            notification_mode="all"
        )
        self.db.add(self.inactive_agent)

        self.db.commit()

    def tearDown(self):
        self.db.close()

    def _create_base_ticket(self, **kwargs) -> Ticket:
        defaults = {
            "id": uuid4(),
            "ticket_number": f"INC{uuid4().hex[:6].upper()}",
            "title": "Email server offline",
            "description": "Exchange service stopped",
            "priority": "P2 - High",
            "category": "Infrastructure",
            "status": "New",
            "customer_id": self.customer.id,
            "msp_id": self.msp.id,
            "requester_id": self.requester.id,
            "created_by_user_id": self.creator_agent.id,
            "support_team_available": True,
            "created_at": datetime.utcnow()
        }
        defaults.update(kwargs)
        t = Ticket(**defaults)
        self.db.add(t)
        self.db.commit()
        self.db.refresh(t)
        return t

    # --------------------------------------------------------------------------
    # 1. Incident Created by Agent - Unassigned / General Queue
    # --------------------------------------------------------------------------
    def test_01_incident_created_unassigned_general_queue(self):
        ticket = self._create_base_ticket(assignment_group_id=None, assigned_to_id=None, assigned_group=None)

        with patch.object(email_service, "send_event_notification_email", return_value=True) as mock_send:
            notification_engine.dispatch_event(
                self.db,
                NotificationEvent.INCIDENT_CREATED,
                ticket,
                actor_id=self.creator_agent.id
            )

        # Expected Recipients: All Managers, All Agents, Agent who raised incident
        in_apps = self.db.query(InAppNotification).filter(InAppNotification.ticket_id == ticket.id).all()
        notified_ids = {n.user_id for n in in_apps}

        self.assertIn(self.source_manager.id, notified_ids, "Source Manager should be notified")
        self.assertIn(self.target_manager.id, notified_ids, "Target Manager should be notified")
        self.assertIn(self.source_agent.id, notified_ids, "Source Agent should be notified")
        self.assertIn(self.target_agent.id, notified_ids, "Target Agent should be notified")
        self.assertIn(self.creator_agent.id, notified_ids, "Creator Agent MUST be notified")
        self.assertNotIn(self.inactive_agent.id, notified_ids, "Inactive Agent must NEVER be notified")

        # Verify no duplicate notifications per user
        user_counts = {}
        for n in in_apps:
            user_counts[n.user_id] = user_counts.get(n.user_id, 0) + 1
        for uid, count in user_counts.items():
            self.assertEqual(count, 1, f"User {uid} received duplicate in-app notifications ({count})")

        # Verify emails sent to creator and managers/agents
        emails_sent = self.db.query(NotificationAuditLog).filter(
            NotificationAuditLog.incident_id == ticket.id,
            NotificationAuditLog.notification_channel == "email"
        ).all()
        email_addresses = {e.recipient_email.lower() for e in emails_sent}
        self.assertIn(self.creator_agent.email.lower(), email_addresses)
        self.assertNotIn(self.inactive_agent.email.lower(), email_addresses)

    # --------------------------------------------------------------------------
    # 2. Incident Assigned to a Group
    # --------------------------------------------------------------------------
    def test_02_incident_assigned_to_group(self):
        ticket = self._create_base_ticket(
            assignment_group_id=self.source_group.id,
            assigned_group=self.source_group.name,
            assigned_to_id=self.source_agent.id
        )

        with patch.object(email_service, "send_event_notification_email", return_value=True) as mock_send:
            notification_engine.dispatch_event(
                self.db,
                NotificationEvent.INCIDENT_ASSIGNED,
                ticket,
                actor_id=self.source_manager.id,
                extra_context={"target_group_name": self.source_group.name}
            )

        in_apps = self.db.query(InAppNotification).filter(InAppNotification.ticket_id == ticket.id).all()
        notified_ids = {n.user_id for n in in_apps}

        # Recipients: Agents belonging to group, Manager of assigned group, Agent who raised incident
        self.assertIn(self.source_agent.id, notified_ids, "Group agent should be notified")
        self.assertIn(self.source_manager.id, notified_ids, "Group manager should be notified")
        self.assertIn(self.creator_agent.id, notified_ids, "Creator Agent MUST be notified")
        self.assertNotIn(self.target_agent.id, notified_ids, "Unrelated target agent should not be notified")
        self.assertNotIn(self.inactive_agent.id, notified_ids, "Inactive Agent must not be notified")

        # Deduplication
        user_counts = {}
        for n in in_apps:
            user_counts[n.user_id] = user_counts.get(n.user_id, 0) + 1
        for uid, count in user_counts.items():
            self.assertEqual(count, 1, f"User {uid} received duplicate in-app notifications ({count})")

    # --------------------------------------------------------------------------
    # 3. Incident Escalation
    # --------------------------------------------------------------------------
    def test_03_incident_escalation(self):
        ticket = self._create_base_ticket(
            assignment_group_id=self.target_group.id,
            assigned_group=self.target_group.name,
            previous_assignment_group_id=self.source_group.id,
            assigned_to_id=self.target_agent.id,
            is_escalated=True
        )

        with patch.object(email_service, "send_event_notification_email", return_value=True) as mock_send:
            notification_engine.dispatch_event(
                self.db,
                NotificationEvent.INCIDENT_ESCALATED,
                ticket,
                actor_id=self.source_agent.id,
                extra_context={
                    "source_group_id": str(self.source_group.id),
                    "source_group_name": self.source_group.name,
                    "target_group_id": str(self.target_group.id),
                    "target_group_name": self.target_group.name,
                    "previous_agent_id": str(self.source_agent.id),
                    "target_agent_id": str(self.target_agent.id),
                    "escalation_level": 2,
                    "escalation_reason": "SLA risk and complex DB issue"
                }
            )

        in_apps = self.db.query(InAppNotification).filter(InAppNotification.ticket_id == ticket.id).all()
        notified_ids = {n.user_id for n in in_apps}

        # Recipients: Source group manager, Target group manager, Previous working agent, Newly assigned agent, Creator agent
        self.assertIn(self.source_manager.id, notified_ids, "Source group manager should be notified")
        self.assertIn(self.target_manager.id, notified_ids, "Target group manager should be notified")
        self.assertIn(self.source_agent.id, notified_ids, "Previous working agent should be notified")
        self.assertIn(self.target_agent.id, notified_ids, "Newly assigned agent should be notified")
        self.assertIn(self.creator_agent.id, notified_ids, "Creator Agent MUST be notified")
        self.assertNotIn(self.inactive_agent.id, notified_ids, "Inactive Agent must not be notified")

    # --------------------------------------------------------------------------
    # 4. Incident Group Transfer
    # --------------------------------------------------------------------------
    def test_04_incident_group_transfer(self):
        ticket = self._create_base_ticket(
            assignment_group_id=self.target_group.id,
            assigned_group=self.target_group.name,
            previous_assignment_group_id=self.source_group.id,
            assigned_to_id=self.target_agent.id
        )

        with patch.object(email_service, "send_event_notification_email", return_value=True) as mock_send:
            notification_engine.dispatch_event(
                self.db,
                NotificationEvent.INCIDENT_GROUP_TRANSFERRED,
                ticket,
                actor_id=self.source_agent.id,
                extra_context={
                    "source_group_id": str(self.source_group.id),
                    "source_group_name": self.source_group.name,
                    "target_group_id": str(self.target_group.id),
                    "target_group_name": self.target_group.name,
                    "transfer_reason": "Routing to specialized application team",
                    "initiator_name": self.source_agent.full_name,
                    "initiator_role": "Agent"
                }
            )

        in_apps = self.db.query(InAppNotification).filter(InAppNotification.ticket_id == ticket.id).all()
        notified_ids = {n.user_id for n in in_apps}

        # Recipients: Manager of source group, Agent who transferred, Agent who raised incident (Target manager NOT notified on group transfer)
        self.assertIn(self.source_manager.id, notified_ids, "Source manager should be notified")
        self.assertNotIn(self.target_manager.id, notified_ids, "Target manager should not be notified on group transfer")
        self.assertIn(self.source_agent.id, notified_ids, "Transfer initiator agent should be notified")
        self.assertIn(self.creator_agent.id, notified_ids, "Creator agent MUST be notified")

    # --------------------------------------------------------------------------
    # 5. Incident Manager Transfer
    # --------------------------------------------------------------------------
    def test_05_incident_manager_transfer(self):
        ticket = self._create_base_ticket(
            assignment_group_id=self.source_group.id,
            assigned_group=self.source_group.name,
            assigned_to_id=self.source_agent.id
        )

        with patch.object(email_service, "send_event_notification_email", return_value=True) as mock_send:
            notification_engine.dispatch_event(
                self.db,
                NotificationEvent.INCIDENT_MANAGER_TRANSFERRED,
                ticket,
                actor_id=self.customer_admin.id,
                extra_context={
                    "previous_manager_id": str(self.source_manager.id),
                    "previous_manager_name": self.source_manager.full_name,
                    "new_manager_id": str(self.target_manager.id),
                    "new_manager_name": self.target_manager.full_name,
                    "transfer_reason": "Shift rotation handover"
                }
            )

        in_apps = self.db.query(InAppNotification).filter(InAppNotification.ticket_id == ticket.id).all()
        notified_ids = {n.user_id for n in in_apps}

        # Recipients: Previous manager, New manager, Relevant admin, Working agents, Agent who raised incident
        self.assertIn(self.source_manager.id, notified_ids, "Previous manager should be notified")
        self.assertIn(self.target_manager.id, notified_ids, "New manager should be notified")
        self.assertIn(self.customer_admin.id, notified_ids, "Admin should be notified")
        self.assertIn(self.source_agent.id, notified_ids, "Working agent should be notified")
        self.assertIn(self.creator_agent.id, notified_ids, "Creator agent MUST be notified")

    # --------------------------------------------------------------------------
    # 6. Request for Information
    # --------------------------------------------------------------------------
    def test_06_request_for_information(self):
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
                extra_context={"information_requested": "Please attach screenshot of VPN error"}
            )

        in_apps = self.db.query(InAppNotification).filter(InAppNotification.ticket_id == ticket.id).all()
        notified_ids = {n.user_id for n in in_apps}

        # Recipients per Matrix: Working agent and Creator agent MUST be notified; Group manager NOT notified on Request Info
        self.assertIn(self.source_agent.id, notified_ids, "Working agent should be notified")
        self.assertNotIn(self.source_manager.id, notified_ids, "Group manager should NOT be notified on Request Info")
        self.assertIn(self.creator_agent.id, notified_ids, "Creator agent MUST be notified")
        self.assertIn(self.requester.id, notified_ids, "Requester should be notified")

    # --------------------------------------------------------------------------
    # 7. Incident Comment and Attachment
    # --------------------------------------------------------------------------
    def test_07_incident_comment_and_attachment(self):
        ticket = self._create_base_ticket(
            assignment_group_id=self.source_group.id,
            assigned_group=self.source_group.name,
            assigned_to_id=self.source_agent.id
        )

        # Comment event
        with patch.object(email_service, "send_event_notification_email", return_value=True) as mock_send:
            notification_engine.dispatch_event(
                self.db,
                NotificationEvent.PUBLIC_COMMENT_ADDED,
                ticket,
                actor_id=self.source_agent.id,
                extra_context={"author_name": self.source_agent.full_name, "comment": "Server patched and restarting"}
            )

        in_apps = self.db.query(InAppNotification).filter(InAppNotification.ticket_id == ticket.id).all()
        notified_ids = {n.user_id for n in in_apps}

        # Recipients: Author (source_agent) is excluded; Creator agent MUST be notified
        self.assertNotIn(self.source_agent.id, notified_ids, "Comment author should not receive self-notification")
        self.assertIn(self.creator_agent.id, notified_ids, "Creator agent MUST be notified")

        # Attachment event on clean ticket
        ticket2 = self._create_base_ticket(
            assignment_group_id=self.source_group.id,
            assigned_group=self.source_group.name,
            assigned_to_id=self.source_agent.id
        )
        with patch.object(email_service, "send_event_notification_email", return_value=True) as mock_send:
            notification_engine.dispatch_event(
                self.db,
                NotificationEvent.COMMENT_WITH_ATTACHMENTS,
                ticket2,
                actor_id=self.source_agent.id,
                extra_context={
                    "author_name": self.source_agent.full_name,
                    "file_name": "diagnostic_log.txt",
                    "has_attachment": True
                }
            )

        in_apps2 = self.db.query(InAppNotification).filter(InAppNotification.ticket_id == ticket2.id).all()
        notified_ids2 = {n.user_id for n in in_apps2}
        self.assertNotIn(self.source_agent.id, notified_ids2, "Comment author should not receive self-notification")
        self.assertIn(self.creator_agent.id, notified_ids2, "Creator agent MUST be notified of attachment")

    # --------------------------------------------------------------------------
    # 8. Incident Resolved
    # --------------------------------------------------------------------------
    def test_08_incident_resolved(self):
        ticket = self._create_base_ticket(
            assignment_group_id=self.source_group.id,
            assigned_group=self.source_group.name,
            assigned_to_id=self.source_agent.id,
            status="Resolved",
            resolution_summary="Exchange service restarted successfully",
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

        # Recipients: Manager of relevant group, Working agents, Agent who raised incident
        self.assertIn(self.source_manager.id, notified_ids, "Group manager should be notified")
        self.assertIn(self.source_agent.id, notified_ids, "Working agent should be notified")
        self.assertIn(self.creator_agent.id, notified_ids, "Creator agent MUST be notified")

    # --------------------------------------------------------------------------
    # 9. Incident Closed
    # --------------------------------------------------------------------------
    def test_09_incident_closed(self):
        ticket = self._create_base_ticket(
            assignment_group_id=self.source_group.id,
            assigned_group=self.source_group.name,
            assigned_to_id=self.source_agent.id,
            resolved_by=self.source_agent.id,
            closed_by=self.customer_admin.id,
            status="Closed",
            closed_at=datetime.utcnow()
        )

        with patch.object(email_service, "send_event_notification_email", return_value=True) as mock_send:
            notification_engine.dispatch_event(
                self.db,
                NotificationEvent.INCIDENT_CLOSED,
                ticket,
                actor_id=self.customer_admin.id
            )

        in_apps = self.db.query(InAppNotification).filter(InAppNotification.ticket_id == ticket.id).all()
        notified_ids = {n.user_id for n in in_apps}

        # Recipients: Agent who closed incident, Agent who resolved incident, Manager of relevant group, Agent who raised incident
        self.assertIn(self.customer_admin.id, notified_ids, "Closing user should be notified")
        self.assertIn(self.source_agent.id, notified_ids, "Resolving agent should be notified")
        self.assertIn(self.source_manager.id, notified_ids, "Group manager should be notified")
        self.assertIn(self.creator_agent.id, notified_ids, "Creator agent MUST be notified")

    # --------------------------------------------------------------------------
    # 10. Rule 10.6: Deduplication Check
    # --------------------------------------------------------------------------
    def test_10_deduplication_when_creator_is_assigned_agent(self):
        # When the creator agent is ALSO the assigned agent
        ticket = self._create_base_ticket(
            assignment_group_id=self.source_group.id,
            assigned_group=self.source_group.name,
            assigned_to_id=self.creator_agent.id,
            status="Resolved",
            resolution_summary="Fixed directly by creator",
            resolution_code="Solved"
        )

        with patch.object(email_service, "send_event_notification_email", return_value=True) as mock_send:
            notification_engine.dispatch_event(
                self.db,
                NotificationEvent.INCIDENT_RESOLVED,
                ticket,
                actor_id=self.creator_agent.id
            )

        in_apps = self.db.query(InAppNotification).filter(
            InAppNotification.ticket_id == ticket.id,
            InAppNotification.user_id == self.creator_agent.id
        ).all()

        # Must have EXACTLY 1 in-app notification despite matching both "Assigned Agent" and "Incident Creator"
        self.assertEqual(len(in_apps), 1, "User who is both Creator and Assigned Agent must receive exactly 1 notification")

        emails = self.db.query(NotificationAuditLog).filter(
            NotificationAuditLog.incident_id == ticket.id,
            NotificationAuditLog.recipient_id == self.creator_agent.id,
            NotificationAuditLog.notification_channel == "email"
        ).all()
        self.assertEqual(len(emails), 1, "User who is both Creator and Assigned Agent must receive exactly 1 email")

    # --------------------------------------------------------------------------
    # 11. Incident Raised With Attached PDF or Document
    # --------------------------------------------------------------------------
    def test_11_incident_created_with_attached_pdf_or_document(self):
        import base64
        import tempfile
        from app.modules.incident.schemas import IncidentCreate
        from app.modules.incident import service as incident_service_mod
        from app.modules.incident.service import incident_service
        from app.models.attachment import TicketAttachment

        dummy_pdf_content = b"%PDF-1.4 sample test pdf document content for ITSM incident"
        dummy_b64 = base64.b64encode(dummy_pdf_content).decode("utf-8")

        incident_in = IncidentCreate(
            title="Database corruption detected",
            description="See attached diagnostics report for stack trace",
            priority="P1 - Critical",
            category="Database Issues",
            customer_id=self.customer.id,
            requester_id=self.requester.id,
            attachment_data=dummy_b64,
            attachment_name="db_diagnostics.pdf",
            attachment_type="application/pdf"
        )

        with tempfile.TemporaryDirectory() as tmp_upload_dir:
            with patch.object(incident_service_mod, "UPLOAD_DIR", tmp_upload_dir):
                with patch.object(incident_service, "_generate_ticket_number", return_value="INC000100"):
                    with patch.object(email_service, "send_event_notification_email", wraps=email_service.send_event_notification_email) as spy_email:
                        with patch.object(email_service, "_dispatch_email", return_value=True) as mock_dispatch:
                            ticket = incident_service.create_incident(self.db, incident_in, user_id=self.creator_agent.id)

                            # 1. Verify TicketAttachment record was created inside isolated temp dir
                            att = self.db.query(TicketAttachment).filter(TicketAttachment.ticket_id == ticket.id).first()
                            self.assertIsNotNone(att, "TicketAttachment must be created")
                            self.assertEqual(att.filename, "db_diagnostics.pdf")

                            # 2. Verify send_event_notification_email was called with incident info (without attachment file payload)
                            self.assertTrue(spy_email.called, "send_event_notification_email should be called")
                            last_call_ctx = spy_email.call_args[1].get("extra_context") or {}
                            self.assertNotIn("file_path", last_call_ctx, "extra_context must not include file_path")

                            # 3. Verify _dispatch_email sends incident information without physical attachments
                            self.assertTrue(mock_dispatch.called, "_dispatch_email should be called")
                            dispatch_attachments = mock_dispatch.call_args[1].get("attachments")
                            self.assertIsNone(dispatch_attachments, "Email dispatch must NOT attach physical files")
                            called_html = mock_dispatch.call_args[1].get("html_content") or ""
                            self.assertNotIn("Open / View Document", called_html)
                            self.assertNotIn("attachment-card", called_html)

    def test_12_add_comment_with_attachment_service_call(self):
        """
        Directly invoke incident_service.add_comment with attachment_ids.
        Verify no UnboundLocalError occurs for TicketAttachment and attachment is linked.
        """
        from app.modules.incident.schemas import TicketCommentCreate
        from app.models.attachment import TicketAttachment
        from app.modules.incident.service import incident_service

        ticket = self._create_base_ticket(
            assignment_group_id=self.source_group.id,
            assigned_group=self.source_group.name,
            assigned_to_id=self.source_agent.id
        )

        # Create a mock ticket attachment in DB
        att = TicketAttachment(
            id=uuid4(),
            ticket_id=ticket.id,
            filename="error_screenshot.png",
            file_path="uploads/test_error.png",
            file_size=1024,
            content_type="image/png",
            uploaded_by_id=self.source_agent.id
        )
        self.db.add(att)
        self.db.commit()

        comment_in = TicketCommentCreate(
            content="Attached is the screenshot requested.",
            attachment_ids=[att.id]
        )

        with patch.object(email_service, "send_event_notification_email", return_value=True):
            comment = incident_service.add_comment(
                self.db,
                ticket_id=ticket.id,
                comment_in=comment_in,
                current_user=self.source_agent
            )

        self.assertIsNotNone(comment, "Comment should be created successfully")
        self.assertEqual(comment.content, "Attached is the screenshot requested.")

        # Verify attachment's comment_id was linked
        self.db.refresh(att)
        self.assertEqual(att.comment_id, comment.id, "Attachment should be linked to comment")


if __name__ == "__main__":
    unittest.main()
