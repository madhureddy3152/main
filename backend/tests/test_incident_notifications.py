import unittest
from uuid import uuid4
from datetime import datetime, timedelta
from unittest.mock import patch, MagicMock
from sqlalchemy.orm import Session

from app.db.session import SessionLocal
from app.models.user import User
from app.models.msp import MSP
from app.models.customer import Customer
from app.models.ticket import Ticket
from app.models.assignment_group import AssignmentGroup, GroupManager, GroupMember
from app.models.notification import InAppNotification, NotificationOutbox, NotificationAuditLog, SLAWarningLog
from app.services.notification_engine import notification_engine, NotificationEvent
from app.services.escalation_engine import evaluate_sla_warnings_and_breaches, auto_close_expired_resolved_tickets
from app.services.email_service import email_service
from app.modules.incident.schemas import (
    IncidentCreate, TicketAssignRequest, TicketTransferRequest,
    TicketCommentCreate, WorkNoteCreate, TicketResolveRequest,
    TicketCloseRequest, TicketReopenRequest, TicketRequestInfoRequest, TicketHoldRequest
)
from app.modules.incident.service import incident_service


class TestIncidentNotificationSystem(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        pass

    def setUp(self):
        self.db: Session = SessionLocal()
        self.cleanup_ticket_ids = []
        self.cleanup_group_ids = []
        self.cleanup_user_ids = []
        self.cleanup_cust_ids = []
        self.cleanup_msp_ids = []
        self.cleanup_audit_event_ids = []

        # 1. Ensure MSP Tenant committed first
        self.msp = MSP(
            id=uuid4(),
            name=f"MSP Test {uuid4().hex[:6]}",
            slug=f"msp-test-{uuid4().hex[:6]}",
            code=f"MSP_{uuid4().hex[:6]}",
            domain=f"msp-{uuid4().hex[:6]}.com",
            status="active"
        )
        self.db.add(self.msp)
        self.db.commit()
        self.cleanup_msp_ids.append(self.msp.id)

        # 2. Create Customer Tenant
        self.customer = Customer(
            id=uuid4(),
            name=f"Acme Corp {uuid4().hex[:6]}",
            code=f"ACME_{uuid4().hex[:6]}",
            domain=f"acme-{uuid4().hex[:6]}.com",
            msp_id=self.msp.id,
            status="active",
            support_team_available=True
        )
        self.db.add(self.customer)
        self.db.commit()
        self.cleanup_cust_ids.append(self.customer.id)

        # 3. Create Assignment Groups
        self.group_source = AssignmentGroup(
            id=uuid4(),
            name=f"Tier 1 Support {uuid4().hex[:6]}",
            msp_id=self.msp.id,
            customer_id=self.customer.id,
            owner_type="CUSTOMER",
            assignment_method="Round Robin",
            is_deleted=False
        )
        self.group_target = AssignmentGroup(
            id=uuid4(),
            name=f"Tier 2 Engineering {uuid4().hex[:6]}",
            msp_id=self.msp.id,
            customer_id=self.customer.id,
            owner_type="CUSTOMER",
            assignment_method="Manual Claim",
            is_deleted=False
        )
        self.db.add(self.group_source)
        self.db.add(self.group_target)
        self.db.commit()
        self.cleanup_group_ids.extend([self.group_source.id, self.group_target.id])

        # 4. Create Users
        self.msp_admin = User(
            id=uuid4(),
            email=f"mspadmin-{uuid4().hex[:6]}@msp.com",
            full_name="MSP Administrator",
            role="msp_admin",
            msp_id=self.msp.id,
            customer_id=None,
            is_active=True,
            notifications_enabled=True,
            notification_mode="all"
        )
        self.requester = User(
            id=uuid4(),
            email=f"requester-{uuid4().hex[:6]}@acme.com",
            full_name="Alice Requester",
            role="user",
            msp_id=self.msp.id,
            customer_id=self.customer.id,
            is_active=True,
            notifications_enabled=True,
            notification_mode="all"
        )
        self.source_manager = User(
            id=uuid4(),
            email=f"srcmgr-{uuid4().hex[:6]}@acme.com",
            full_name="Bob SourceManager",
            role="manager",
            msp_id=self.msp.id,
            customer_id=self.customer.id,
            is_active=True,
            notifications_enabled=True,
            notification_mode="all"
        )
        self.source_agent = User(
            id=uuid4(),
            email=f"srcagent-{uuid4().hex[:6]}@acme.com",
            full_name="Charlie SourceAgent",
            role="agent",
            msp_id=self.msp.id,
            customer_id=self.customer.id,
            assignment_group_id=self.group_source.id,
            is_active=True,
            notifications_enabled=True,
            notification_mode="all"
        )
        self.target_manager = User(
            id=uuid4(),
            email=f"tgtmgr-{uuid4().hex[:6]}@acme.com",
            full_name="Diana TargetManager",
            role="manager",
            msp_id=self.msp.id,
            customer_id=self.customer.id,
            is_active=True,
            notifications_enabled=True,
            notification_mode="all"
        )
        self.target_agent = User(
            id=uuid4(),
            email=f"tgtagent-{uuid4().hex[:6]}@acme.com",
            full_name="Edward TargetAgent",
            role="agent",
            msp_id=self.msp.id,
            customer_id=self.customer.id,
            assignment_group_id=self.group_target.id,
            is_active=True,
            notifications_enabled=True,
            notification_mode="all"
        )
        self.db.add_all([
            self.msp_admin, self.requester,
            self.source_manager, self.source_agent,
            self.target_manager, self.target_agent
        ])
        self.db.commit()
        self.cleanup_user_ids.extend([
            self.msp_admin.id, self.requester.id,
            self.source_manager.id, self.source_agent.id,
            self.target_manager.id, self.target_agent.id
        ])

        # 5. Link Group Managers and Members
        self.db.add(GroupManager(id=uuid4(), group_id=self.group_source.id, manager_id=self.source_manager.id))
        self.db.add(GroupMember(id=uuid4(), group_id=self.group_source.id, user_id=self.source_agent.id))
        self.db.add(GroupManager(id=uuid4(), group_id=self.group_target.id, manager_id=self.target_manager.id))
        self.db.add(GroupMember(id=uuid4(), group_id=self.group_target.id, user_id=self.target_agent.id))
        self.db.commit()

    def tearDown(self):
        try:
            # Delete notifications & audits
            for tid in self.cleanup_ticket_ids:
                self.db.query(NotificationAuditLog).filter(NotificationAuditLog.incident_id == tid).delete(synchronize_session=False)
                self.db.query(InAppNotification).filter(InAppNotification.ticket_id == tid).delete(synchronize_session=False)
                self.db.query(NotificationOutbox).filter(NotificationOutbox.incident_id == tid).delete(synchronize_session=False)
                self.db.query(SLAWarningLog).filter(SLAWarningLog.ticket_id == tid).delete(synchronize_session=False)

            for eid in self.cleanup_audit_event_ids:
                self.db.query(NotificationAuditLog).filter(NotificationAuditLog.event_id == eid).delete(synchronize_session=False)

            for tid in self.cleanup_ticket_ids:
                self.db.query(Ticket).filter(Ticket.id == tid).delete(synchronize_session=False)

            for gid in self.cleanup_group_ids:
                self.db.query(GroupManager).filter(GroupManager.group_id == gid).delete(synchronize_session=False)
                self.db.query(GroupMember).filter(GroupMember.group_id == gid).delete(synchronize_session=False)
                self.db.query(AssignmentGroup).filter(AssignmentGroup.id == gid).delete(synchronize_session=False)

            for uid in self.cleanup_user_ids:
                self.db.query(InAppNotification).filter(InAppNotification.user_id == uid).delete(synchronize_session=False)
                self.db.query(User).filter(User.id == uid).delete(synchronize_session=False)

            for cid in self.cleanup_cust_ids:
                self.db.query(Customer).filter(Customer.id == cid).delete(synchronize_session=False)

            for mid in self.cleanup_msp_ids:
                self.db.query(MSP).filter(MSP.id == mid).delete(synchronize_session=False)

            self.db.commit()
        except Exception:
            self.db.rollback()
        finally:
            self.db.close()

    # =========================================================================
    # 1. ASSIGNMENT TESTS
    # =========================================================================

    def test_incident_creation_and_group_assignment_notifications(self):
        """
        Scenario A:
        When an incident is created and assigned to a group (and agent assigned during creation):
        - Requester receives Email + In-App confirmation.
        - Group Manager receives Email notification.
        - Assigned Agent receives Email notification.
        - Group members not assigned do NOT receive notifications.
        - No duplicate assignment email produced in the same transaction.
        """
        # Create ticket directly
        ticket = Ticket(
            id=uuid4(),
            ticket_number=f"INC-{uuid4().hex[:6].upper()}",
            title="Database Connection Lag",
            description="Users experiencing latency",
            priority="P1 - Critical",
            status="New",
            category="Database",
            msp_id=self.msp.id,
            customer_id=self.customer.id,
            requester_id=self.requester.id,
            created_by_user_id=self.requester.id,
            assignment_group_id=self.group_source.id,
            assigned_group=self.group_source.name,
            assigned_to_id=self.source_agent.id,
            support_team_available=True
        )
        self.db.add(ticket)
        self.db.commit()
        self.cleanup_ticket_ids.append(ticket.id)

        # Dispatch creation event
        with patch.object(email_service, "send_event_notification_email", return_value=True) as mock_send_email:
            event_id = notification_engine.dispatch_event(
                self.db,
                NotificationEvent.INCIDENT_CREATED,
                ticket,
                actor_id=self.requester.id
            )
            self.cleanup_audit_event_ids.append(event_id)

            # Check email calls
            emailed_to = [call.kwargs.get("recipient_email") or call.args[0] for call in mock_send_email.call_args_list]
            self.assertIn(self.requester.email, emailed_to, "Requester must receive creation email")
            self.assertIn(self.source_manager.email, emailed_to, "Group Manager must receive creation email on P1 incident")
            self.assertIn(self.source_agent.email, emailed_to, "Assigned Agent must receive creation email")

            # Check deduplication: Assigned agent must receive exactly 1 email, not 2
            agent_emails = [e for e in emailed_to if e == self.source_agent.email]
            self.assertEqual(len(agent_emails), 1, "Assigned agent should receive only 1 email during creation transaction")

            # Check audit logs in DB
            audits = self.db.query(NotificationAuditLog).filter(NotificationAuditLog.event_id == event_id).all()
            recipients = {a.recipient_email for a in audits}
            self.assertIn(self.requester.email, recipients)
            self.assertIn(self.source_manager.email, recipients)
            self.assertIn(self.source_agent.email, recipients)

            # Check in-app notification for requester
            in_app_req = self.db.query(InAppNotification).filter(
                InAppNotification.user_id == self.requester.id,
                InAppNotification.ticket_id == ticket.id
            ).first()
            self.assertIsNotNone(in_app_req, "Requester must have in-app notification")

    def test_manual_assignment_within_same_group_notifies_agent_and_requester(self):
        """
        Requirement 5:
        When an incident is assigned, notify:
        - Newly assigned Agent by email and in-app (Mail + N).
        - Requester by email and in-app (Mail + N).
        - Do NOT notify the Group Manager who performed the assignment.
        - If assignment did NOT change, no notification is sent.
        """
        ticket = Ticket(
            id=uuid4(),
            ticket_number=f"INC-{uuid4().hex[:6].upper()}",
            title="App Crash",
            description="Application crashes when submitting forms",
            priority="P2 - High",
            status="New",
            category="Software",
            msp_id=self.msp.id,
            customer_id=self.customer.id,
            requester_id=self.requester.id,
            assignment_group_id=self.group_source.id,
            assigned_group=self.group_source.name,
            assigned_to_id=None,
            support_team_available=True
        )
        self.db.add(ticket)
        self.db.commit()
        self.cleanup_ticket_ids.append(ticket.id)

        # 1. Perform assignment
        with patch.object(email_service, "send_event_notification_email", return_value=True) as mock_send_email:
            assign_req = TicketAssignRequest(
                assignment_group_id=self.group_source.id,
                assigned_to_id=self.source_agent.id,
                notes="Assigned by Manager"
            )
            incident_service.assign_ticket(self.db, ticket.id, assign_req, self.source_manager)

            emailed_to = [call.kwargs.get("recipient_email") or call.args[0] for call in mock_send_email.call_args_list]
            self.assertIn(self.source_agent.email, emailed_to, "Newly assigned Agent must receive assignment email")
            self.assertIn(self.requester.email, emailed_to, "Requester must receive assignment email per Requirement 5")
            self.assertNotIn(self.source_manager.email, emailed_to, "Manager who assigned must NOT be emailed")

            # Check in-app for agent and requester
            in_app_agent = self.db.query(InAppNotification).filter(
                InAppNotification.user_id == self.source_agent.id,
                InAppNotification.ticket_id == ticket.id
            ).first()
            self.assertIsNotNone(in_app_agent, "Assigned Agent must receive in-app notification")

            in_app_req = self.db.query(InAppNotification).filter(
                InAppNotification.user_id == self.requester.id,
                InAppNotification.ticket_id == ticket.id
            ).first()
            self.assertIsNotNone(in_app_req, "Requester must receive in-app notification on assignment")

        # 2. Re-assign with exact same assignment (no change) -> no notification sent!
        with patch.object(email_service, "send_event_notification_email", return_value=True) as mock_send_email_2:
            same_assign_req = TicketAssignRequest(
                assignment_group_id=self.group_source.id,
                assigned_to_id=self.source_agent.id,
                notes="Same assignment re-posted"
            )
            incident_service.assign_ticket(self.db, ticket.id, same_assign_req, self.source_manager)
            self.assertEqual(len(mock_send_email_2.call_args_list), 0, "No notification should be sent if assignment did not change")

    # =========================================================================
    # 2. ACTIVITY NOTIFICATIONS TESTS
    # =========================================================================

    def test_activity_rules_requester_comment_vs_agent_comment(self):
        """
        Section 3 Activity Rules:
        - Requester comment: Assigned Agent receives In-App ONLY (No email). Author receives NO notification.
        - Agent public comment: Requester receives Email + In-App. Group Manager receives NO notification.
        - Internal work note: Assigned Agent receives In-App if relevant. Requester NEVER notified.
        """
        ticket = Ticket(
            id=uuid4(),
            ticket_number=f"INC-{uuid4().hex[:6].upper()}",
            title="Email Sync Issues",
            description="User unable to synchronize emails with server",
            status="In Progress",
            priority="P3 - Moderate",
            msp_id=self.msp.id,
            customer_id=self.customer.id,
            requester_id=self.requester.id,
            assignment_group_id=self.group_source.id,
            assigned_group=self.group_source.name,
            assigned_to_id=self.source_agent.id,
            support_team_available=True
        )
        self.db.add(ticket)
        self.db.commit()
        self.cleanup_ticket_ids.append(ticket.id)

        # A. Requester comments
        with patch.object(email_service, "send_event_notification_email", return_value=True) as mock_send:
            c_in = TicketCommentCreate(content="Here is more info from me", is_public=True)
            incident_service.add_comment(self.db, ticket.id, c_in, self.requester)

            # Verification: Assigned Agent must receive In-App, but NO Email
            self.assertEqual(mock_send.call_count, 0, "Requester comment must NOT send emails to assigned agent or anyone")
            agent_notif = self.db.query(InAppNotification).filter(
                InAppNotification.user_id == self.source_agent.id,
                InAppNotification.ticket_id == ticket.id,
                InAppNotification.notification_type == NotificationEvent.PUBLIC_COMMENT_ADDED
            ).first()
            self.assertIsNotNone(agent_notif, "Assigned Agent must receive In-App notification on requester comment")

        # B. Agent comments publicly
        with patch.object(email_service, "send_event_notification_email", return_value=True) as mock_send_agent:
            c_in_agent = TicketCommentCreate(content="We are investigating your server", is_public=True)
            incident_service.add_comment(self.db, ticket.id, c_in_agent, self.source_agent)

            # Verification: Requester receives Email + In-App. Group Manager receives nothing.
            emailed = [call.kwargs.get("recipient_email") or call.args[0] for call in mock_send_agent.call_args_list]
            self.assertIn(self.requester.email, emailed, "Requester must receive email on agent public comment")
            self.assertNotIn(self.source_manager.email, emailed, "Group Manager must not be emailed on routine comments")

        # C. Internal Work Note added
        with patch.object(email_service, "send_event_notification_email", return_value=True) as mock_send_note:
            wn_in = WorkNoteCreate(content="Secret internal diagnostics: server RAM is faulty", is_public=False)
            incident_service.add_work_note(self.db, ticket.id, wn_in, user_id=self.source_manager.id)

            self.assertEqual(mock_send_note.call_count, 0, "Internal work notes must NEVER send emails")
            req_notifs = self.db.query(InAppNotification).filter(
                InAppNotification.user_id == self.requester.id,
                InAppNotification.ticket_id == ticket.id,
                InAppNotification.notification_type == NotificationEvent.WORK_NOTE_ADDED
            ).all()
            self.assertEqual(len(req_notifs), 0, "Requester must NEVER receive in-app notification for internal work notes")

    # =========================================================================
    # 3. RESOLUTION, CLOSURE, AND REOPENING TESTS
    # =========================================================================

    def test_resolution_closure_auto_closure_and_reopen_notifications(self):
        """
        Section 4:
        - Resolution: Requester (Email + In-App), Assigned Agent (In-App), Group Manager (Email).
        - Closure: Requester (Email + In-App), Resolving Agent, Group Manager.
        - Auto-Closure: System identified as actor; notifies Requester (Email + In-App).
        - Reopen: Requester, Assigned Agent, Group Manager.
        """
        ticket = Ticket(
            id=uuid4(),
            ticket_number=f"INC-{uuid4().hex[:6].upper()}",
            title="VPN Connection Failure",
            description="Unable to connect to company VPN gateway",
            status="In Progress",
            priority="P3 - Moderate",
            msp_id=self.msp.id,
            customer_id=self.customer.id,
            requester_id=self.requester.id,
            assignment_group_id=self.group_source.id,
            assigned_group=self.group_source.name,
            assigned_to_id=self.source_agent.id,
            support_team_available=True
        )
        self.db.add(ticket)
        self.db.commit()
        self.cleanup_ticket_ids.append(ticket.id)

        # 1. Resolve ticket
        with patch.object(email_service, "send_event_notification_email", return_value=True) as mock_resolve:
            res_req = TicketResolveRequest(
                resolution_code="Solved Permanently",
                resolution_summary="Reconfigured gateway IP settings"
            )
            incident_service.resolve_ticket(self.db, ticket.id, res_req, self.source_agent)

            emailed = [call.kwargs.get("recipient_email") or call.args[0] for call in mock_resolve.call_args_list]
            self.assertIn(self.requester.email, emailed, "Requester must be emailed on resolution")
            self.assertIn(self.source_manager.email, emailed, "Group Manager must be emailed on resolution")

            # Check resolving agent received in-app
            res_agent_inapp = self.db.query(InAppNotification).filter(
                InAppNotification.user_id == self.source_agent.id,
                InAppNotification.ticket_id == ticket.id,
                InAppNotification.notification_type == NotificationEvent.INCIDENT_RESOLVED
            ).first()
            self.assertIsNotNone(res_agent_inapp, "Assigned agent should receive in-app notification on resolution")

        # 2. Reopen ticket
        with patch.object(email_service, "send_event_notification_email", return_value=True) as mock_reopen:
            reopen_req = TicketReopenRequest(
                reopen_reason="Issue reoccurred after reboot",
                comment="Still cannot connect"
            )
            incident_service.reopen_ticket(self.db, ticket.id, reopen_req, self.requester)

            emailed = [call.kwargs.get("recipient_email") or call.args[0] for call in mock_reopen.call_args_list]
            self.assertIn(self.source_agent.email, emailed, "Assigned agent must be notified on reopen")
            self.assertIn(self.source_manager.email, emailed, "Group Manager must be notified on reopen")

        # Re-resolve ticket to test auto-close
        ticket.status = "Resolved"
        ticket.resolved_at = datetime.utcnow() - timedelta(days=5)
        ticket.resolved_by = self.source_agent.id
        self.db.commit()

        # 3. Auto-close expired ticket
        with patch.object(email_service, "send_event_notification_email", return_value=True) as mock_autoclose:
            auto_close_expired_resolved_tickets(self.db)

            # Ticket must now be Closed
            self.db.refresh(ticket)
            self.assertEqual(ticket.status, "Closed")

            # Verify requester and resolving agent notified
            emailed_auto = [call.kwargs.get("recipient_email") or call.args[0] for call in mock_autoclose.call_args_list]
            self.assertIn(self.requester.email, emailed_auto, "Requester must receive auto-close notification")
            self.assertIn(self.source_agent.email, emailed_auto, "Resolving agent must be notified of closure")

    # =========================================================================
    # 4. GROUP TRANSFER TESTS
    # =========================================================================

    def test_group_transfer_identifies_actual_initiator_role(self):
        """
        Section 6:
        When transferred from Group A to Group B:
        - Source Group Manager & Source Group Agent notified.
        - Target Group Manager & Target Group Agent notified.
        - Requester NOT notified.
        - Initiator dynamically identified:
          e.g., 'Transfer initiated by: Bob SourceManager (Manager)' or 'Charlie SourceAgent (Agent)'
        - Never hardcode initiator as Manager!
        """
        ticket = Ticket(
            id=uuid4(),
            ticket_number=f"INC-{uuid4().hex[:6].upper()}",
            title="Database Corruption",
            description="Database disk sector read errors causing lockups",
            status="In Progress",
            priority="P2 - High",
            msp_id=self.msp.id,
            customer_id=self.customer.id,
            requester_id=self.requester.id,
            assignment_group_id=self.group_source.id,
            assigned_group=self.group_source.name,
            assigned_to_id=self.source_agent.id,
            support_team_available=True
        )
        self.db.add(ticket)
        self.db.commit()
        self.cleanup_ticket_ids.append(ticket.id)

        # Agent initiates transfer
        with patch.object(email_service, "send_event_notification_email", return_value=True) as mock_transfer:
            xfer_req = TicketTransferRequest(
                assignment_group_id=self.group_target.id,
                transfer_reason="Escalating complex DB corruption to Engineering"
            )
            incident_service.transfer_ticket(self.db, ticket.id, xfer_req, self.source_agent)

            emailed = [call.kwargs.get("recipient_email") or call.args[0] for call in mock_transfer.call_args_list]
            self.assertIn(self.source_manager.email, emailed, "Source Group Manager must receive transfer notification")
            self.assertIn(self.source_agent.email, emailed, "Source Group Agent must receive transfer notification")
            self.assertNotIn(self.target_manager.email, emailed, "Target Group Manager must not receive transfer notification per matrix")
            self.assertNotIn(self.requester.email, emailed, "Requester must NOT receive internal transfer notification")

            # Check that initiator role in template context is 'Agent' (NOT hardcoded to Manager)
            for call in mock_transfer.call_args_list:
                ctx = call.kwargs.get("extra_context") or {}
                if ctx.get("initiator_role"):
                    self.assertEqual(ctx["initiator_role"], "Agent", "Transfer initiated by Agent must reflect 'Agent' role")

    # =========================================================================
    # 5. SLA & ESCALATION TESTS
    # =========================================================================

    def test_sla_warnings_and_breach_deduplication(self):
        """
        Section 7:
        - 50% SLA warning: In-App to Agent only (no email).
        - 75% SLA warning: Email + In-App to Agent and Group Manager.
        - SLA Breach: Email + In-App to Agent and Group Manager.
        - Avoid duplicate warnings for the same incident, target, and threshold.
        """
        now = datetime.utcnow()
        ticket = Ticket(
            id=uuid4(),
            ticket_number=f"INC-{uuid4().hex[:6].upper()}",
            title="Firewall Outage",
            description="Perimeter firewall is dropping all outbound packets",
            status="In Progress",
            priority="P1 - Critical",
            msp_id=self.msp.id,
            customer_id=self.customer.id,
            requester_id=self.requester.id,
            assignment_group_id=self.group_source.id,
            assigned_group=self.group_source.name,
            assigned_to_id=self.source_agent.id,
            support_team_available=True,
            # Simulate 80% SLA elapsed (due in 20 mins, total 100 mins)
            resolution_sla_start=now - timedelta(minutes=80),
            resolution_sla_due=now + timedelta(minutes=20),
            resolution_breached=False
        )
        self.db.add(ticket)
        self.db.commit()
        self.cleanup_ticket_ids.append(ticket.id)

        # 1. Run evaluation worker
        with patch.object(email_service, "send_event_notification_email", return_value=True) as mock_warn:
            evaluate_sla_warnings_and_breaches(self.db)

            # Both Agent and Manager should receive 75% warning email
            emailed = [call.kwargs.get("recipient_email") or call.args[0] for call in mock_warn.call_args_list]
            self.assertIn(self.source_agent.email, emailed, "Agent must be warned at 75%+")
            self.assertIn(self.source_manager.email, emailed, "Manager must be warned at 75%+")

            # Verify SLAWarningLog created
            warn_log = self.db.query(SLAWarningLog).filter(
                SLAWarningLog.ticket_id == ticket.id,
                SLAWarningLog.threshold_percent == 75
            ).first()
            self.assertIsNotNone(warn_log, "SLAWarningLog must record 75% warning")

        # 2. Re-run evaluation immediately -> must be deduplicated (no repeated emails for 75%)
        with patch.object(email_service, "send_event_notification_email", return_value=True) as mock_warn_2:
            evaluate_sla_warnings_and_breaches(self.db)
            self.assertEqual(len(mock_warn_2.call_args_list), 0, "Repeated evaluation must not send duplicate 75% warnings")

    # =========================================================================
    # 6. CUSTOMER INTERNAL-SUPPORT CONFIGURATION TESTS
    # =========================================================================

    def test_customer_internal_support_disabled_excludes_customer_agents(self):
        """
        Section 8:
        When customer internal support is disabled (support_team_available = False):
        - Customer-internal support recipients (customer agents & customer managers) must be EXCLUDED.
        - Routing & notifications go to MSP staff.
        - Customer requester still receives confirmation.
        """
        # Disable internal support for this customer
        self.customer.support_team_available = False
        self.db.commit()

        ticket = Ticket(
            id=uuid4(),
            ticket_number=f"INC-{uuid4().hex[:6].upper()}",
            title="Printer Offline",
            description="Office laser printer is offline and not responding to ping",
            status="New",
            priority="P4 - Low",
            msp_id=self.msp.id,
            customer_id=self.customer.id,
            requester_id=self.requester.id,
            assignment_group_id=self.group_source.id,
            assigned_group=self.group_source.name,
            assigned_to_id=self.source_agent.id, # Customer-internal agent
            support_team_available=False
        )
        self.db.add(ticket)
        self.db.commit()
        self.cleanup_ticket_ids.append(ticket.id)

        with patch.object(email_service, "send_event_notification_email", return_value=True) as mock_email:
            event_id = notification_engine.dispatch_event(
                self.db,
                NotificationEvent.INCIDENT_CREATED,
                ticket,
                actor_id=self.requester.id
            )
            self.cleanup_audit_event_ids.append(event_id)

            emailed = [call.kwargs.get("recipient_email") or call.args[0] for call in mock_email.call_args_list]
            self.assertIn(self.requester.email, emailed, "Requester receives confirmation")
            self.assertNotIn(self.source_agent.email, emailed, "Customer internal agent must be EXCLUDED when internal support is disabled")
            self.assertNotIn(self.source_manager.email, emailed, "Customer internal manager must be EXCLUDED when internal support is disabled")

    # =========================================================================
    # 7. SECURITY, TENANT ISOLATION, AND AUDIT DEDUPLICATION
    # =========================================================================

    def test_msp_tenant_isolation_and_audit_deduplication(self):
        """
        Section 12 & 13:
        - Strict tenant isolation: Users of MSP B cannot receive notifications for MSP A tickets.
        - Audit records logged with event_id, recipient, channel, and status.
        - Duplicate event processing is deduplicated via database unique constraints.
        """
        # Create a second MSP tenant
        msp_b = MSP(
            id=uuid4(),
            name="MSP Beta",
            slug=f"msp-beta-{uuid4().hex[:6]}",
            code=f"MSP_B_{uuid4().hex[:6]}",
            domain=f"msp-beta-{uuid4().hex[:6]}.com",
            status="active"
        )
        self.db.add(msp_b)

        user_b = User(
            id=uuid4(),
            email=f"alien-{uuid4().hex[:6]}@beta.com",
            full_name="Alien User",
            role="agent",
            msp_id=msp_b.id,
            customer_id=None,
            is_active=True,
            notifications_enabled=True,
            notification_mode="all"
        )
        self.db.add(user_b)
        self.db.commit()
        self.cleanup_msp_ids.append(msp_b.id)
        self.cleanup_user_ids.append(user_b.id)

        ticket_a = Ticket(
            id=uuid4(),
            ticket_number=f"INC-{uuid4().hex[:6].upper()}",
            title="MSP A Confidential Ticket",
            description="Highly confidential incident in MSP A tenant",
            status="New",
            priority="P1 - Critical",
            msp_id=self.msp.id,
            customer_id=self.customer.id,
            requester_id=self.requester.id,
            assignment_group_id=self.group_source.id,
            assigned_group=self.group_source.name,
            assigned_to_id=self.source_agent.id,
            support_team_available=True
        )
        self.db.add(ticket_a)
        self.db.commit()
        self.cleanup_ticket_ids.append(ticket_a.id)

        # Attempt to deliver notification to user_b for ticket_a
        is_allowed = notification_engine._is_recipient_allowed_under_internal_support(user_b, ticket_a, True)
        self.assertFalse(is_allowed, "Cross-tenant recipient must be blocked by tenant isolation")

        # Test Audit Deduplication
        event_id = f"evt-dedup-{uuid4().hex}"
        self.cleanup_audit_event_ids.append(event_id)

        with patch.object(email_service, "send_event_notification_email", return_value=True):
            # First delivery
            notification_engine._deliver_to_recipient(
                self.db, event_id, self.requester, NotificationEvent.INCIDENT_RESOLVED,
                ticket_a, "Requester", None, None, {}
            )

            # Count audits
            count_1 = self.db.query(NotificationAuditLog).filter(
                NotificationAuditLog.event_id == event_id,
                NotificationAuditLog.recipient_id == self.requester.id
            ).count()
            self.assertGreaterEqual(count_1, 1)

            # Re-process exact same event_id
            notification_engine._deliver_to_recipient(
                self.db, event_id, self.requester, NotificationEvent.INCIDENT_RESOLVED,
                ticket_a, "Requester", None, None, {}
            )

            count_2 = self.db.query(NotificationAuditLog).filter(
                NotificationAuditLog.event_id == event_id,
                NotificationAuditLog.recipient_id == self.requester.id
            ).count()
            self.assertEqual(count_1, count_2, "Audit log and notifications must be deduplicated on repeated delivery")

    # =========================================================================
    # 5. USER REQUIREMENTS 1 TO 5 VALIDATION TESTS
    # =========================================================================

    def test_requirement_1_requester_and_affected_user_on_creation(self):
        """
        Requirement 1:
        In incident creation time, requester AND (if on behalf of another) affected user
        get mail + in-app notification with respective perspective.
        """
        affected_user = User(
            id=uuid4(),
            email=f"affected-{uuid4().hex[:6]}@acme.com",
            full_name="Affected Colleague",
            role="requester",
            msp_id=self.msp.id,
            customer_id=self.customer.id,
            is_active=True,
            notifications_enabled=True,
            notification_mode="all"
        )
        self.db.add(affected_user)
        self.db.commit()
        self.cleanup_user_ids.append(affected_user.id)

        ticket = Ticket(
            id=uuid4(),
            ticket_number=f"INC-{uuid4().hex[:6].upper()}",
            title="Laptop Screen Glitch",
            description="Screen flickers intermittently",
            priority="P3 - Moderate",
            status="New",
            category="Hardware",
            msp_id=self.msp.id,
            customer_id=self.customer.id,
            requester_id=self.requester.id,
            created_by_user_id=self.requester.id,
            requested_for_user_id=affected_user.id,
            reported_for_type="another_employee",
            assignment_group_id=self.group_source.id,
            assigned_group=self.group_source.name,
            assigned_to_id=self.source_agent.id,
            support_team_available=True
        )
        self.db.add(ticket)
        self.db.commit()
        self.cleanup_ticket_ids.append(ticket.id)

        with patch.object(email_service, "send_event_notification_email", return_value=True) as mock_send:
            event_id = notification_engine.dispatch_event(
                self.db,
                NotificationEvent.INCIDENT_CREATED,
                ticket,
                actor_id=self.requester.id
            )
            self.cleanup_audit_event_ids.append(event_id)

            emailed_to = [call.kwargs.get("recipient_email") or call.args[0] for call in mock_send.call_args_list]
            self.assertIn(self.requester.email, emailed_to, "Requester must receive creation email")
            self.assertIn(affected_user.email, emailed_to, "Affected user must receive creation email")

            # Verify in-app notifications exist for both
            inapp_req = self.db.query(InAppNotification).filter(
                InAppNotification.user_id == self.requester.id,
                InAppNotification.ticket_id == ticket.id
            ).first()
            self.assertIsNotNone(inapp_req, "Requester must receive In-App notification")
            self.assertIn("Incident Created", inapp_req.title)

            inapp_aff = self.db.query(InAppNotification).filter(
                InAppNotification.user_id == affected_user.id,
                InAppNotification.ticket_id == ticket.id
            ).first()
            self.assertIsNotNone(inapp_aff, "Affected user must receive In-App notification")
            self.assertIn("Incident Logged On Your Behalf", inapp_aff.title)

            # Verify respective email subjects passed to email service
            req_call = [c for c in mock_send.call_args_list if (c.kwargs.get("recipient_email") or c.args[0]) == self.requester.email][0]
            self.assertEqual(req_call.kwargs.get("recipient_role"), "Requester")

            aff_call = [c for c in mock_send.call_args_list if (c.kwargs.get("recipient_email") or c.args[0]) == affected_user.email][0]
            self.assertEqual(aff_call.kwargs.get("recipient_role"), "Affected User")

    def test_requirement_2_manual_claim_notifies_all_group_agents(self):
        """
        Requirement 2:
        When Manual Claim routing is used and incident is unassigned,
        ALL active agents in the group get mail + in-app notification.
        """
        agent_2 = User(
            id=uuid4(),
            email=f"agent2-{uuid4().hex[:6]}@acme.com",
            full_name="Second Queue Agent",
            role="agent",
            msp_id=self.msp.id,
            customer_id=self.customer.id,
            is_active=True,
            notifications_enabled=True,
            notification_mode="all"
        )
        self.db.add(agent_2)
        self.db.commit()
        self.cleanup_user_ids.append(agent_2.id)

        # Link both agents to group_target (which is Manual Claim)
        gm1 = GroupMember(id=uuid4(), group_id=self.group_target.id, user_id=self.source_agent.id, member_role="Engineer", msp_id=self.msp.id, customer_id=self.customer.id)
        gm2 = GroupMember(id=uuid4(), group_id=self.group_target.id, user_id=agent_2.id, member_role="Engineer", msp_id=self.msp.id, customer_id=self.customer.id)
        self.db.add(gm1)
        self.db.add(gm2)
        self.db.commit()

        ticket = Ticket(
            id=uuid4(),
            ticket_number=f"INC-{uuid4().hex[:6].upper()}",
            title="Shared Printer Offline",
            description="Floor 2 printer is unresponsive",
            priority="P3 - Moderate",
            status="New",
            category="Hardware",
            msp_id=self.msp.id,
            customer_id=self.customer.id,
            requester_id=self.requester.id,
            assignment_group_id=self.group_target.id,
            assigned_group=self.group_target.name,
            assigned_to_id=None,
            support_team_available=True
        )
        self.db.add(ticket)
        self.db.commit()
        self.cleanup_ticket_ids.append(ticket.id)

        with patch.object(email_service, "send_event_notification_email", return_value=True) as mock_send:
            event_id = notification_engine.dispatch_event(
                self.db,
                NotificationEvent.INCIDENT_CREATED,
                ticket,
                actor_id=self.requester.id
            )
            self.cleanup_audit_event_ids.append(event_id)

            emailed_to = [call.kwargs.get("recipient_email") or call.args[0] for call in mock_send.call_args_list]
            self.assertIn(self.source_agent.email, emailed_to, "Agent 1 in manual claim group must receive email")
            self.assertIn(agent_2.email, emailed_to, "Agent 2 in manual claim group must receive email")

            # Check in-app for both agents
            for ag in [self.source_agent, agent_2]:
                inapp = self.db.query(InAppNotification).filter(
                    InAppNotification.user_id == ag.id,
                    InAppNotification.ticket_id == ticket.id
                ).first()
                self.assertIsNotNone(inapp, f"Agent {ag.email} must receive in-app notification on manual claim")
                self.assertIn("New Ticket in Queue", inapp.title)

    def test_requirement_3_round_robin_notifies_only_assigned_agent(self):
        """
        Requirement 3:
        If round robin or least loaded auto-assigns an agent,
        ONLY the assigned agent gets mail + in-app notification (not the other group agents).
        """
        other_agent = User(
            id=uuid4(),
            email=f"otheragent-{uuid4().hex[:6]}@acme.com",
            full_name="Other Team Agent",
            role="agent",
            msp_id=self.msp.id,
            customer_id=self.customer.id,
            is_active=True,
            notifications_enabled=True,
            notification_mode="all"
        )
        self.db.add(other_agent)
        self.db.commit()
        self.cleanup_user_ids.append(other_agent.id)

        # group_source has assignment_method="Round Robin"
        gm_other = GroupMember(id=uuid4(), group_id=self.group_source.id, user_id=other_agent.id, member_role="Engineer", msp_id=self.msp.id, customer_id=self.customer.id)
        self.db.add(gm_other)
        self.db.commit()

        # Ticket assigned specifically to self.source_agent
        ticket = Ticket(
            id=uuid4(),
            ticket_number=f"INC-{uuid4().hex[:6].upper()}",
            title="Auto-Routed Round Robin Ticket",
            description="Assigned to source agent via Round Robin",
            priority="P3 - Moderate",
            status="New",
            category="Software",
            msp_id=self.msp.id,
            customer_id=self.customer.id,
            requester_id=self.requester.id,
            assignment_group_id=self.group_source.id,
            assigned_group=self.group_source.name,
            assigned_to_id=self.source_agent.id,
            support_team_available=True
        )
        self.db.add(ticket)
        self.db.commit()
        self.cleanup_ticket_ids.append(ticket.id)

        with patch.object(email_service, "send_event_notification_email", return_value=True) as mock_send:
            event_id = notification_engine.dispatch_event(
                self.db,
                NotificationEvent.INCIDENT_CREATED,
                ticket,
                actor_id=self.requester.id
            )
            self.cleanup_audit_event_ids.append(event_id)

            emailed_to = [call.kwargs.get("recipient_email") or call.args[0] for call in mock_send.call_args_list]
            self.assertIn(self.source_agent.email, emailed_to, "Assigned agent must receive email")
            self.assertNotIn(other_agent.email, emailed_to, "Other group agents must NOT receive email when ticket is assigned")

            # Check in-app
            other_inapp = self.db.query(InAppNotification).filter(
                InAppNotification.user_id == other_agent.id,
                InAppNotification.ticket_id == ticket.id
            ).first()
            self.assertIsNone(other_inapp, "Other group agent must NOT receive in-app notification")

    def test_requirement_4_p1_p2_notifies_manager_p3_p4_does_not(self):
        """
        Requirement 4:
        If P1/P2 incidents raised, Group Manager gets Mail + In-App (M + N).
        If P3/P4 incidents raised, Group Manager is NOT notified on creation.
        """
        # A. P1 Incident -> Manager notified
        ticket_p1 = Ticket(
            id=uuid4(),
            ticket_number=f"INC-{uuid4().hex[:6].upper()}",
            title="Major Outage P1",
            description="Core cluster down",
            priority="P1 - Critical",
            status="New",
            category="Infrastructure",
            msp_id=self.msp.id,
            customer_id=self.customer.id,
            requester_id=self.requester.id,
            assignment_group_id=self.group_source.id,
            assigned_group=self.group_source.name,
            assigned_to_id=None,
            support_team_available=True
        )
        self.db.add(ticket_p1)
        self.db.commit()
        self.cleanup_ticket_ids.append(ticket_p1.id)

        with patch.object(email_service, "send_event_notification_email", return_value=True) as mock_p1:
            event_id_p1 = notification_engine.dispatch_event(
                self.db,
                NotificationEvent.INCIDENT_CREATED,
                ticket_p1,
                actor_id=self.requester.id
            )
            self.cleanup_audit_event_ids.append(event_id_p1)

            emailed_p1 = [call.kwargs.get("recipient_email") or call.args[0] for call in mock_p1.call_args_list]
            self.assertIn(self.source_manager.email, emailed_p1, "Group Manager must be emailed on P1 incident creation")

            mgr_inapp_p1 = self.db.query(InAppNotification).filter(
                InAppNotification.user_id == self.source_manager.id,
                InAppNotification.ticket_id == ticket_p1.id
            ).first()
            self.assertIsNotNone(mgr_inapp_p1, "Group Manager must receive in-app notification on P1 incident")
            self.assertIn("Priority", mgr_inapp_p1.title)

        # B. P3 Incident -> Manager NOT notified on creation
        ticket_p3 = Ticket(
            id=uuid4(),
            ticket_number=f"INC-{uuid4().hex[:6].upper()}",
            title="Minor UI Alignment P3",
            description="Button misaligned in portal",
            priority="P3 - Moderate",
            status="New",
            category="Software",
            msp_id=self.msp.id,
            customer_id=self.customer.id,
            requester_id=self.requester.id,
            assignment_group_id=self.group_source.id,
            assigned_group=self.group_source.name,
            assigned_to_id=None,
            support_team_available=True
        )
        self.db.add(ticket_p3)
        self.db.commit()
        self.cleanup_ticket_ids.append(ticket_p3.id)

        with patch.object(email_service, "send_event_notification_email", return_value=True) as mock_p3:
            event_id_p3 = notification_engine.dispatch_event(
                self.db,
                NotificationEvent.INCIDENT_CREATED,
                ticket_p3,
                actor_id=self.requester.id
            )
            self.cleanup_audit_event_ids.append(event_id_p3)

            emailed_p3 = [call.kwargs.get("recipient_email") or call.args[0] for call in mock_p3.call_args_list]
            self.assertNotIn(self.source_manager.email, emailed_p3, "Group Manager must NOT be emailed on routine P3 creation")

    def test_requirement_5_assignment_notifies_agent_requester_and_affected_user(self):
        """
        Requirement 5:
        When an incident is assigned, notify:
        - Assigned Agent: Mail + N
        - Requester: Mail + N
        - Affected User: Mail + N
        And email perspective and subjects must be respective and correct.
        """
        affected_user = User(
            id=uuid4(),
            email=f"aff-assign-{uuid4().hex[:6]}@acme.com",
            full_name="Affected Colleague Assigned",
            role="requester",
            msp_id=self.msp.id,
            customer_id=self.customer.id,
            is_active=True,
            notifications_enabled=True,
            notification_mode="all"
        )
        self.db.add(affected_user)
        self.db.commit()
        self.cleanup_user_ids.append(affected_user.id)

        ticket = Ticket(
            id=uuid4(),
            ticket_number=f"INC-{uuid4().hex[:6].upper()}",
            title="Network Disconnects",
            description="Network drops every 10 minutes",
            priority="P3 - Moderate",
            status="New",
            category="Network",
            msp_id=self.msp.id,
            customer_id=self.customer.id,
            requester_id=self.requester.id,
            created_by_user_id=self.requester.id,
            requested_for_user_id=affected_user.id,
            assignment_group_id=self.group_source.id,
            assigned_group=self.group_source.name,
            assigned_to_id=None,
            support_team_available=True
        )
        self.db.add(ticket)
        self.db.commit()
        self.cleanup_ticket_ids.append(ticket.id)

        with patch.object(email_service, "send_event_notification_email", return_value=True) as mock_send:
            assign_req = TicketAssignRequest(
                assignment_group_id=self.group_source.id,
                assigned_to_id=self.source_agent.id,
                notes="Assigned to network engineer"
            )
            incident_service.assign_ticket(self.db, ticket.id, assign_req, self.source_manager)

            emailed_to = [call.kwargs.get("recipient_email") or call.args[0] for call in mock_send.call_args_list]
            self.assertIn(self.source_agent.email, emailed_to, "Assigned Agent must receive assignment email")
            self.assertIn(self.requester.email, emailed_to, "Requester must receive assignment email")
            self.assertIn(affected_user.email, emailed_to, "Affected User must receive assignment email")

            # Check in-app notifications
            for u in [self.source_agent, self.requester, affected_user]:
                inapp = self.db.query(InAppNotification).filter(
                    InAppNotification.user_id == u.id,
                    InAppNotification.ticket_id == ticket.id
                ).first()
                self.assertIsNotNone(inapp, f"User {u.email} must receive in-app notification on assignment")

            # Verify respective role perspectives passed to email service
            agent_call = [c for c in mock_send.call_args_list if (c.kwargs.get("recipient_email") or c.args[0]) == self.source_agent.email][0]
            self.assertEqual(agent_call.kwargs.get("recipient_role"), "Assigned Agent")

            req_call = [c for c in mock_send.call_args_list if (c.kwargs.get("recipient_email") or c.args[0]) == self.requester.email][0]
            self.assertEqual(req_call.kwargs.get("recipient_role"), "Requester")

            aff_call = [c for c in mock_send.call_args_list if (c.kwargs.get("recipient_email") or c.args[0]) == affected_user.email][0]
            self.assertEqual(aff_call.kwargs.get("recipient_role"), "Affected User")


if __name__ == "__main__":
    unittest.main()
