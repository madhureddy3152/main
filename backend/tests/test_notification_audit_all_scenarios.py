"""
Comprehensive Audit Verification Suite for ITSM Email & In-App Notification System.
Covers all 8 reported issues and all 15 scenarios across End Users, Agents,
Group Managers, Customer Admins, MSP Admins, hidden Problem roles, and multi-tenant URLs.
"""
import os
import sys
import unittest
from datetime import datetime, timedelta
from unittest.mock import patch
from uuid import uuid4

os.environ["TESTING"] = "1"
sys.path.append(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.db.base_class import Base
from app.models.msp import MSP
from app.models.customer import Customer
from app.models.user import User
from app.models.assignment_group import AssignmentGroup, GroupMember, GroupManager
from app.models.ticket import Ticket, WorkNote
from app.models.notification import InAppNotification, NotificationAuditLog
from app.models.sla import SLA
from app.services.notification_engine import notification_engine, normalize_event_type, NotificationEvent
from app.services.email_service import email_service
from app.services.url_service import UrlService
from app.modules.incident.service import incident_service
from app.modules.incident.schemas import IncidentCreate, TicketAssignRequest, TicketTransferRequest


class TestNotificationAuditAllScenarios(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine(
            "sqlite:///:memory:",
            connect_args={"check_same_thread": False},
            poolclass=StaticPool,
        )
        Base.metadata.create_all(bind=self.engine)
        self.SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=self.engine)
        self.db = self.SessionLocal()

        self.uid = uuid4().hex[:6]
        self.msp = MSP(
            id=uuid4(), name="Scaloz MSP", slug=f"scaloz-{self.uid}",
            code=f"MSP_{self.uid}", domain=f"scaloz-{self.uid}.com", status="active",
        )
        self.customer = Customer(
            id=uuid4(),
            msp_id=self.msp.id,
            name="Acme Corp",
            slug=f"acme-{self.uid}",
            code=f"ACME{self.uid[:3]}".upper(),
            domain=f"acme-{self.uid}.com",
            status="active",
            support_team_available=True,
        )
        self.other_customer = Customer(
            id=uuid4(),
            msp_id=self.msp.id,
            name="Beta Corp",
            slug=f"beta-{self.uid}",
            code=f"BETA{self.uid[:3]}".upper(),
            domain=f"beta-{self.uid}.com",
            status="active",
            support_team_available=True,
        )
        self.db.add_all([self.msp, self.customer, self.other_customer])
        self.db.flush()

        # Users
        self.end_user = User(
            id=uuid4(), email=f"eu-{self.uid}@acme.com", full_name="Alice EndUser",
            role="user", customer_id=self.customer.id, msp_id=self.msp.id,
            is_active=True, notifications_enabled=True,
        )
        self.affected_user = User(
            id=uuid4(), email=f"aff-{self.uid}@acme.com", full_name="Bob Affected",
            role="end_user", customer_id=self.customer.id, msp_id=self.msp.id,
            is_active=True, notifications_enabled=True,
        )
        self.problem_user = User(
            id=uuid4(), email=f"pm-{self.uid}@acme.com", full_name="Pete ProblemRole",
            role="problem_manager", customer_id=self.customer.id, msp_id=self.msp.id,
            is_active=True, notifications_enabled=True,
        )
        self.agent_1 = User(
            id=uuid4(), email=f"ag1-{self.uid}@acme.com", full_name="Charlie Agent1",
            role="incident_agent_l1", customer_id=self.customer.id, msp_id=self.msp.id,
            is_active=True, notifications_enabled=True,
        )
        self.agent_2 = User(
            id=uuid4(), email=f"ag2-{self.uid}@acme.com", full_name="Diana Agent2",
            role="customer_agent", customer_id=self.customer.id, msp_id=self.msp.id,
            is_active=True, notifications_enabled=True,
        )
        self.target_agent = User(
            id=uuid4(), email=f"tag-{self.uid}@acme.com", full_name="Evan TargetAgent",
            role="l2_engineer", customer_id=self.customer.id, msp_id=self.msp.id,
            is_active=True, notifications_enabled=True,
        )
        self.group_manager_1 = User(
            id=uuid4(), email=f"mgr1-{self.uid}@acme.com", full_name="Fiona GroupMgr",
            role="manager", customer_id=self.customer.id, msp_id=self.msp.id,
            is_active=True, notifications_enabled=True,
        )
        self.group_manager_2 = User(
            id=uuid4(), email=f"mgr2-{self.uid}@acme.com", full_name="George TargetMgr",
            role="incident_manager", customer_id=self.customer.id, msp_id=self.msp.id,
            is_active=True, notifications_enabled=True,
        )
        self.cust_admin = User(
            id=uuid4(), email=f"cadmin-{self.uid}@acme.com", full_name="Hannah CustAdmin",
            role="customer_admin", customer_id=self.customer.id, msp_id=self.msp.id,
            is_active=True, notifications_enabled=True,
        )
        self.msp_admin = User(
            id=uuid4(), email=f"madmin-{self.uid}@scaloz.com", full_name="Ian MspAdmin",
            role="msp_admin", customer_id=None, msp_id=self.msp.id,
            is_active=True, notifications_enabled=True,
        )
        self.db.add_all([
            self.end_user, self.affected_user, self.problem_user,
            self.agent_1, self.agent_2, self.target_agent,
            self.group_manager_1, self.group_manager_2,
            self.cust_admin, self.msp_admin,
        ])
        self.db.flush()

        self.group_1 = AssignmentGroup(
            id=uuid4(), name="Support Desk", msp_id=self.msp.id,
            customer_id=self.customer.id, owner_type="CUSTOMER", assignment_method="Manual Claim", is_deleted=False,
        )
        self.group_2 = AssignmentGroup(
            id=uuid4(), name="Network Ops", msp_id=self.msp.id,
            customer_id=self.customer.id, owner_type="CUSTOMER", assignment_method="Round Robin", is_deleted=False,
        )
        self.general_group = AssignmentGroup(
            id=uuid4(), name="General", msp_id=self.msp.id,
            customer_id=self.customer.id, owner_type="CUSTOMER", assignment_method="Round Robin", is_deleted=False,
        )
        self.db.add_all([self.group_1, self.group_2, self.general_group])
        self.db.flush()

        self.db.add_all([
            GroupMember(id=uuid4(), group_id=self.group_1.id, user_id=self.agent_1.id),
            GroupMember(id=uuid4(), group_id=self.group_1.id, user_id=self.agent_2.id),
            GroupMember(id=uuid4(), group_id=self.group_2.id, user_id=self.target_agent.id),
            GroupMember(id=uuid4(), group_id=self.general_group.id, user_id=self.agent_1.id),
            GroupManager(id=uuid4(), group_id=self.group_1.id, manager_id=self.group_manager_1.id),
            GroupManager(id=uuid4(), group_id=self.group_2.id, manager_id=self.group_manager_2.id),
        ])

        self.sla_p1 = SLA(
            id=uuid4(), name="P1 SLA", priority="P1 - Critical",
            response_time_minutes=15, resolution_time_minutes=120,
            msp_id=self.msp.id, customer_id=self.customer.id,
        )
        self.db.add(self.sla_p1)
        self.db.commit()

    def tearDown(self):
        self.db.close()
        self.engine.dispose()

    def _make_ticket(self, **kwargs):
        defaults = dict(
            id=uuid4(),
            ticket_number=f"INC-{uuid4().hex[:5].upper()}",
            title="VPN Disconnecting",
            description="VPN drops every 5 mins",
            status="New",
            priority="P1 - Critical",
            customer_id=self.customer.id,
            msp_id=self.msp.id,
            requester_id=self.end_user.id,
            created_by_user_id=self.end_user.id,
            created_by=self.end_user.id,
            support_team_available=True,
            waiting_for_msp=False,
            is_escalated=False,
            response_sla_due=datetime.utcnow() + timedelta(minutes=15),
            resolution_sla_due=datetime.utcnow() + timedelta(minutes=120),
        )
        defaults.update(kwargs)
        t = Ticket(**defaults)
        self.db.add(t)
        self.db.commit()
        self.db.refresh(t)
        return t

    # ------------------------------------------------------------------
    # Issue 1 & Scenario 1: Internal Work Note Filtering & Privacy
    # ------------------------------------------------------------------
    def test_01_internal_work_note_strict_privacy_and_filtering(self):
        self.assertEqual(normalize_event_type("work_note.added"), NotificationEvent.WORK_NOTE_ADDED)

        ticket = self._make_ticket(
            assignment_group_id=self.group_1.id,
            assigned_group=self.group_1.name,
            assigned_to_id=self.agent_1.id,
            status="In Progress",
        )
        # System work notes created earlier by MSP Admin, Customer Admin, Group Manager, and End User
        self.db.add_all([
            WorkNote(id=uuid4(), ticket_id=ticket.id, created_by=self.msp_admin.id, content="[System] Admin touched"),
            WorkNote(id=uuid4(), ticket_id=ticket.id, created_by=self.cust_admin.id, content="[System] CustAdmin touched"),
            WorkNote(id=uuid4(), ticket_id=ticket.id, created_by=self.group_manager_1.id, content="[System] Mgr assigned"),
            WorkNote(id=uuid4(), ticket_id=ticket.id, created_by=self.end_user.id, content="[System] EU note"),
            WorkNote(id=uuid4(), ticket_id=ticket.id, created_by=self.agent_2.id, content="Agent2 work note"),
        ])
        self.db.commit()

        # Agent 2 adds an internal work note -> ONLY Agent 1 (working agent, excl author) gets In-App; NO emails
        with patch.object(email_service, "send_event_notification_email", return_value=True) as mock_email:
            notification_engine.dispatch_event(
                self.db,
                "work_note.added",
                ticket,
                actor_id=self.agent_2.id,
                extra_context={"note": "Checking firewall logs internally"},
            )
            self.assertEqual(mock_email.call_count, 0, "Internal work notes must NEVER send emails")

        notifs = self.db.query(InAppNotification).filter(InAppNotification.ticket_id == ticket.id).all()
        notified_ids = {n.user_id for n in notifs}
        self.assertEqual(notified_ids, {self.agent_1.id}, "Only non-author Working Agent receives In-App notification")
        self.assertNotIn(self.msp_admin.id, notified_ids)
        self.assertNotIn(self.cust_admin.id, notified_ids)
        self.assertNotIn(self.group_manager_1.id, notified_ids, "Group manager must NOT get work note when assigned_to exists")
        self.assertNotIn(self.end_user.id, notified_ids)
        self.assertNotIn(self.agent_2.id, notified_ids)

        # Even if an incident was created by an End User or Admin -> creator never receives work_note.added
        ticket_admin_created = self._make_ticket(
            assignment_group_id=self.group_1.id,
            assigned_group=self.group_1.name,
            assigned_to_id=self.agent_1.id,
            created_by_user_id=self.msp_admin.id,
            created_by=self.msp_admin.id,
            requester_id=self.end_user.id,
        )
        notification_engine.dispatch_event(
            self.db, NotificationEvent.WORK_NOTE_ADDED, ticket_admin_created, actor_id=self.agent_2.id
        )
        ids_admin_created = {
            n.user_id for n in self.db.query(InAppNotification).filter(InAppNotification.ticket_id == ticket_admin_created.id).all()
        }
        self.assertNotIn(self.msp_admin.id, ids_admin_created)
        self.assertNotIn(self.end_user.id, ids_admin_created)

    # ------------------------------------------------------------------
    # Issue 1 + Scenario 2: Unassigned Work Note -> Group Manager Only
    # ------------------------------------------------------------------
    def test_02_internal_work_note_unassigned_notifies_group_manager_in_app_only(self):
        ticket = self._make_ticket(
            assignment_group_id=self.group_1.id,
            assigned_group=self.group_1.name,
            assigned_to_id=None,
        )
        with patch.object(email_service, "send_event_notification_email", return_value=True) as mock_email:
            notification_engine.dispatch_event(
                self.db, NotificationEvent.WORK_NOTE_ADDED, ticket, actor_id=self.agent_1.id
            )
            self.assertEqual(mock_email.call_count, 0)

        notified_ids = {
            n.user_id for n in self.db.query(InAppNotification).filter(InAppNotification.ticket_id == ticket.id).all()
        }
        self.assertEqual(notified_ids, {self.group_manager_1.id})

    # ------------------------------------------------------------------
    # Issue 6 & Scenario 2 & 3: Unassigned General Queue & Manual Claim Routing
    # ------------------------------------------------------------------
    def test_03_unassigned_general_queue_notifies_all_org_agents_and_managers_not_admins(self):
        ticket = self._make_ticket(
            assignment_group_id=None,
            assigned_group=None,
            assigned_to_id=None,
            priority="P3 - Moderate",
        )
        with patch.object(email_service, "send_event_notification_email", return_value=True) as mock_email:
            notification_engine.dispatch_event(
                self.db, NotificationEvent.INCIDENT_CREATED, ticket, actor_id=self.end_user.id
            )
            emailed_addrs = {c.kwargs.get("recipient_email") for c in mock_email.call_args_list}

        in_app_ids = {
            n.user_id for n in self.db.query(InAppNotification).filter(InAppNotification.ticket_id == ticket.id).all()
        }
        for u in (self.end_user, self.agent_1, self.agent_2, self.target_agent, self.group_manager_1, self.group_manager_2):
            self.assertIn(u.id, in_app_ids, f"{u.role} {u.full_name} must get In-App on General Queue")
            self.assertIn(u.email, emailed_addrs, f"{u.role} {u.full_name} must get Email on General Queue")

        for admin_or_problem in (self.cust_admin, self.msp_admin, self.problem_user):
            self.assertNotIn(admin_or_problem.id, in_app_ids)
            self.assertNotIn(admin_or_problem.email, emailed_addrs)

    def test_04_manual_claim_assign_ticket_and_auto_assigned_general_group(self):
        # Issue 6: assign_ticket to Manual Claim group with assigned_to_id=None MUST trigger INCIDENT_ASSIGNED
        t = self._make_ticket(assignment_group_id=None, assigned_group=None, assigned_to_id=None, priority="P3 - Moderate")
        with patch.object(notification_engine, "dispatch_event") as mock_disp:
            incident_service.assign_ticket(
                self.db,
                t.id,
                TicketAssignRequest(assignment_group_id=self.group_1.id, assigned_to_id=None),
                current_user=self.group_manager_1,
            )
            self.assertTrue(mock_disp.called, "Manual Claim group assignment without agent must dispatch INCIDENT_ASSIGNED")

        # Issue 8: Auto-assigned incident inside a group named 'General' MUST NOT broadcast to all agents,
        # and Assigned Agent's In-App title must say 'Incident Assigned to You'
        t_auto = self._make_ticket(
            assignment_group_id=self.general_group.id,
            assigned_group="General",
            assigned_to_id=self.agent_1.id,
            priority="P3 - Moderate",
        )
        with patch.object(email_service, "send_event_notification_email", return_value=True):
            notification_engine.dispatch_event(
                self.db, NotificationEvent.INCIDENT_CREATED, t_auto, actor_id=self.end_user.id
            )
        notifs = self.db.query(InAppNotification).filter(InAppNotification.ticket_id == t_auto.id).all()
        by_uid = {n.user_id: n for n in notifs}
        self.assertIn(self.agent_1.id, by_uid)
        self.assertIn("Assigned to You", by_uid[self.agent_1.id].title)
        self.assertNotIn(self.agent_2.id, by_uid, "Auto-assigned incident in General group must not broadcast")

    # ------------------------------------------------------------------
    # Issue 2, Issue 5, Issue 7 & Scenarios 4, 5, 8: Reported By & SLA Isolation
    # ------------------------------------------------------------------
    def test_05_reported_by_and_sla_isolation_in_rendered_emails(self):
        captured_emails = []

        def _fake_dispatch(to_email, subject, body_text, html_content=None, attachments=None):
            captured_emails.append({"to": to_email, "subject": subject, "html": html_content or ""})
            return True

        with patch.object(email_service, "_is_enabled", return_value=True), \
             patch.object(email_service, "_dispatch_email", side_effect=_fake_dispatch):

            # 1) End User creates incident -> Reported By = Alice EndUser (NOT Agent/Manager name!)
            #    AND Alice's email contains NO Response SLA / Resolution SLA!
            t_eu = self._make_ticket(
                assignment_group_id=self.group_1.id,
                assigned_group=self.group_1.name,
                assigned_to_id=None,
                priority="P1 - Critical",
                requester_id=self.end_user.id,
                created_by_user_id=self.end_user.id,
                created_by=self.end_user.id,
            )
            notification_engine.dispatch_event(
                self.db, NotificationEvent.INCIDENT_CREATED, t_eu, actor_id=self.end_user.id
            )

            eu_mail = next(e for e in captured_emails if e["to"] == self.end_user.email)
            ag_mail = next(e for e in captured_emails if e["to"] == self.agent_1.email)
            mgr_mail = next(e for e in captured_emails if e["to"] == self.group_manager_1.email)

            self.assertNotIn("Response SLA", eu_mail["html"])
            self.assertNotIn("Resolution SLA", eu_mail["html"])
            self.assertIn("Alice EndUser", ag_mail["html"])
            self.assertNotIn(f"Reported By</td><td class=\"value\" style=\"font-weight: 600; color: #333333; padding: 6px 0;\">{self.agent_1.full_name}", ag_mail["html"])
            self.assertIn("Response SLA", ag_mail["html"])
            self.assertIn("Response SLA", mgr_mail["html"])

            # 2) Agent creates incident via service with requested_for_user_id + on_behalf_of_name (Issue 7)
            captured_emails.clear()
            with patch.object(incident_service, "_generate_ticket_number", return_value=f"INC-{uuid4().hex[:5].upper()}"), \
                 patch("app.modules.incident.service.notification_engine.dispatch_event", side_effect=notification_engine.dispatch_event):
                created_t = incident_service.create_incident(
                    self.db,
                    IncidentCreate(
                        title="Laptop crashed",
                        description="Blue screen",
                        category="Hardware",
                        priority="P3 - Moderate",
                        customer_id=self.customer.id,
                        msp_id=self.msp.id,
                        requested_for_user_id=self.affected_user.id,
                        on_behalf_of_name=self.affected_user.full_name,
                    ),
                    user_id=self.agent_2.id,
                )
            self.assertEqual(created_t.created_by_user_id, self.agent_2.id)
            self.assertEqual(created_t.requested_for_user_id, self.affected_user.id)
            self.assertEqual(created_t.requester_id, self.affected_user.id)

            aff_mail = next(e for e in captured_emails if e["to"] == self.affected_user.email)
            self.assertNotIn("Response SLA", aff_mail["html"])
            self.assertNotIn("Resolution SLA", aff_mail["html"])
            self.assertIn(self.agent_2.full_name, aff_mail["html"])  # Reported By = Agent 2 (actual creator)

            # 3) On Hold / Info Requested / Reopen / Work Resumed to End User -> ZERO SLA timer wording
            captured_emails.clear()
            for ev in (
                NotificationEvent.ON_HOLD,
                NotificationEvent.PENDING_CUSTOMER,
                NotificationEvent.WORK_RESUMED,
                NotificationEvent.INCIDENT_REOPENED,
            ):
                t_eu.hold_reason = "Vendor"
                notification_engine.dispatch_event(
                    self.db, ev, t_eu, actor_id=self.agent_1.id, extra_context={"comment": "Update"}
                )
            eu_lifecycle_mails = [e for e in captured_emails if e["to"] == self.end_user.email]
            self.assertGreaterEqual(len(eu_lifecycle_mails), 4)
            for m in eu_lifecycle_mails:
                self.assertNotIn("Response SLA", m["html"])
                self.assertNotIn("Resolution SLA", m["html"])
                self.assertNotIn("pauses SLA", m["html"])
                self.assertNotIn("pauses the Resolution SLA", m["html"])
                self.assertNotIn("restarts the applicable SLA timers", m["html"])
                self.assertNotIn("SLA target timers have resumed", m["html"])

    # ------------------------------------------------------------------
    # Issue 4 & Scenario 7: Resolved Email Dedup + Role-Specific Content
    # ------------------------------------------------------------------
    def test_06_incident_resolved_no_duplicates_and_role_specific_copy(self):
        ticket = self._make_ticket(
            assignment_group_id=self.group_1.id,
            assigned_group=self.group_1.name,
            assigned_to_id=self.agent_1.id,
            resolved_by=self.agent_1.id,
            status="Resolved",
            resolution_summary="Replaced faulty SFP transceiver",
        )
        # MSP Admin and Customer Admin touched system WorkNotes earlier — must NOT get Resolved mail!
        self.db.add_all([
            WorkNote(id=uuid4(), ticket_id=ticket.id, created_by=self.msp_admin.id, content="[System] Escalated"),
            WorkNote(id=uuid4(), ticket_id=ticket.id, created_by=self.cust_admin.id, content="[System] Updated"),
        ])
        self.db.commit()

        captured = []
        with patch.object(email_service, "_is_enabled", return_value=True), \
             patch.object(email_service, "_dispatch_email", side_effect=lambda to, s, b, html_content=None, attachments=None: captured.append((to, html_content or "")) or True):
            notification_engine.dispatch_event(
                self.db, NotificationEvent.INCIDENT_RESOLVED, ticket, actor_id=self.agent_1.id
            )

        recipients = [c[0] for c in captured]
        # Exact deduplication: each eligible recipient receives at most 1 email
        self.assertEqual(len(recipients), len(set(recipients)), "No duplicate Resolved emails allowed")
        self.assertIn(self.end_user.email, recipients)
        self.assertIn(self.agent_1.email, recipients)
        self.assertIn(self.group_manager_1.email, recipients)
        self.assertNotIn(self.msp_admin.email, recipients, "MSP Admin did not resolve -> must NOT get email")
        self.assertNotIn(self.cust_admin.email, recipients, "Customer Admin must NOT get Resolved email")

        eu_html = next(h for to, h in captured if to == self.end_user.email)
        mgr_html = next(h for to, h in captured if to == self.group_manager_1.email)
        self.assertIn("Confirm Resolution", eu_html)
        self.assertNotIn("Confirm Resolution", mgr_html, "Manager should not receive End-User Confirm Resolution copy")

    # ------------------------------------------------------------------
    # Scenario 6: Agent Accepts Ticket -> No SLA Status & Respects Prefs
    # ------------------------------------------------------------------
    def test_07_accept_ticket_no_sla_and_respects_preferences(self):
        ticket = self._make_ticket(
            assignment_group_id=self.group_1.id,
            assigned_group=self.group_1.name,
            assigned_to_id=self.agent_1.id,
            status="Assigned",
        )
        captured = []
        with patch.object(email_service, "_is_enabled", return_value=True), \
             patch.object(email_service, "_dispatch_email", side_effect=lambda to, s, b, html_content=None, attachments=None: captured.append((to, html_content or "")) or True):
            incident_service.accept_ticket(self.db, ticket.id, self.agent_1)

        self.assertEqual(len(captured), 1)
        to_addr, html = captured[0]
        self.assertEqual(to_addr, self.end_user.email)
        self.assertNotIn("SLA Status", html)
        self.assertIn(f"/{self.customer.slug}/incidents/{ticket.id}", html)

    # ------------------------------------------------------------------
    # Issue 3 & Scenario 14-15: Multi-Tenant & Cross-Env URL Resolution + Prefs + Problem Role
    # ------------------------------------------------------------------
    def test_08_urls_preferences_and_hidden_problem_role(self):
        # 1. ContextVar origin overrides static OPSIQ_BASE_DOMAIN
        tok = UrlService.set_request_portal_base_url("http://localhost:5173")
        try:
            t = self._make_ticket()
            cust_url = UrlService.get_incident_url(t, recipient_user=self.end_user, db=self.db)
            msp_url = UrlService.get_incident_url(t, recipient_user=self.msp_admin, db=self.db)
            self.assertEqual(cust_url, f"http://localhost:5173/{self.customer.slug}/incidents/{t.id}")
            self.assertEqual(msp_url, f"http://localhost:5173/incidents/{t.id}")
        finally:
            UrlService.reset_request_portal_base_url(tok)

        # 2. Hidden problem_manager role treated as End User
        self.assertEqual(notification_engine._normalize_user_role(self.problem_user), "Requester")
        t_prob = self._make_ticket(
            assignment_group_id=self.group_1.id,
            assigned_group=self.group_1.name,
            assigned_to_id=self.agent_1.id,
            requester_id=self.problem_user.id,
            created_by_user_id=self.problem_user.id,
            created_by=self.problem_user.id,
        )
        notification_engine.dispatch_event(
            self.db, NotificationEvent.WORK_NOTE_ADDED, t_prob, actor_id=self.agent_1.id
        )
        self.assertEqual(
            self.db.query(InAppNotification).filter(
                InAppNotification.ticket_id == t_prob.id,
                InAppNotification.user_id == self.problem_user.id,
            ).count(),
            0,
            "Hidden problem role treated as End User must NEVER receive internal work notes",
        )

        # 3. User with notifications_enabled=False receives zero In-App and zero Email
        self.end_user.notifications_enabled = False
        self.db.commit()
        in_app_ok, email_ok = notification_engine._resolve_channel_eligibility(
            self.db, "Requester", NotificationEvent.INCIDENT_CREATED, self.end_user, {}
        )
        self.assertEqual((in_app_ok, email_ok), (False, False))

    # ------------------------------------------------------------------
    # Scenarios 11-13: Escalation, Transfer, SLA Warnings (50/75), Breach, Info Request, Closed
    # ------------------------------------------------------------------
    def test_09_escalation_transfer_sla_and_closure_matrix(self):
        # 1. SLA Warning 50% -> Assigned Agent In-App ONLY; Group Mgr ❌
        t_sla = self._make_ticket(
            assignment_group_id=self.group_1.id,
            assigned_group=self.group_1.name,
            assigned_to_id=self.agent_1.id,
            status="In Progress",
        )
        with patch.object(email_service, "send_event_notification_email", return_value=True) as mock_50:
            notification_engine.dispatch_event(
                self.db, NotificationEvent.SLA_WARNING, t_sla,
                extra_context={"threshold": 50, "sla_percent": "50%", "sla_target": "Resolution"}
            )
            self.assertEqual(mock_50.call_count, 0)
        ids_50 = {n.user_id for n in self.db.query(InAppNotification).filter(InAppNotification.ticket_id == t_sla.id).all()}
        self.assertEqual(ids_50, {self.agent_1.id})

        # 2. SLA Warning 75% -> Assigned Agent + Group Mgr (Mail + In-App)
        t_sla_75 = self._make_ticket(
            assignment_group_id=self.group_1.id,
            assigned_group=self.group_1.name,
            assigned_to_id=self.agent_1.id,
            status="In Progress",
        )
        with patch.object(email_service, "send_event_notification_email", return_value=True) as mock_75:
            notification_engine.dispatch_event(
                self.db, NotificationEvent.SLA_WARNING, t_sla_75,
                extra_context={"threshold": 75, "sla_percent": "75%", "sla_target": "Resolution"}
            )
            emailed_75 = {c.kwargs.get("recipient_email") for c in mock_75.call_args_list}
        self.assertEqual(emailed_75, {self.agent_1.email, self.group_manager_1.email})

        # 3. SLA Breached 100% -> Agent + Group Mgr + Cust Admin + MSP Admin (End User ❌)
        with patch.object(email_service, "send_event_notification_email", return_value=True) as mock_breach:
            notification_engine.dispatch_event(
                self.db, NotificationEvent.SLA_BREACHED, t_sla_75,
                extra_context={"breached_by": "15m"}
            )
            emailed_b = {c.kwargs.get("recipient_email") for c in mock_breach.call_args_list}
        for staff in (self.agent_1.email, self.group_manager_1.email, self.cust_admin.email, self.msp_admin.email):
            self.assertIn(staff, emailed_b)
        self.assertNotIn(self.end_user.email, emailed_b)

        # 4. Escalation -> Current & Previous Agent/Mgr + Customer Admin + MSP Admin (End User ❌)
        t_esc = self._make_ticket(
            assignment_group_id=self.group_2.id,
            assigned_group=self.group_2.name,
            assigned_to_id=self.target_agent.id,
            previous_assignment_group_id=self.group_1.id,
            waiting_for_msp=True,
            is_escalated=True,
        )
        with patch.object(email_service, "send_event_notification_email", return_value=True) as mock_esc:
            notification_engine.dispatch_event(
                self.db, NotificationEvent.INCIDENT_ESCALATED, t_esc,
                actor_id=self.agent_1.id,
                extra_context={"source_group_id": str(self.group_1.id), "source_agent_id": str(self.agent_1.id)}
            )
            emailed_e = {c.kwargs.get("recipient_email") for c in mock_esc.call_args_list}
        for u in (self.target_agent.email, self.agent_1.email, self.group_manager_2.email, self.group_manager_1.email, self.cust_admin.email, self.msp_admin.email):
            self.assertIn(u, emailed_e)
        self.assertNotIn(self.end_user.email, emailed_e)

        # 5. Request Information -> End User + Assigned Agent ONLY (Group Mgr & Admins ❌)
        with patch.object(email_service, "send_event_notification_email", return_value=True) as mock_req:
            notification_engine.dispatch_event(
                self.db, NotificationEvent.PENDING_CUSTOMER, t_sla, actor_id=self.agent_1.id
            )
            emailed_r = {c.kwargs.get("recipient_email") for c in mock_req.call_args_list}
        self.assertEqual(emailed_r, {self.end_user.email, self.agent_1.email})

    def test_10_transfer_ticket_to_msp_escalation_with_sla(self):
        msp_esc_group = AssignmentGroup(
            id=uuid4(), name="MSP_2ECA_Escalation", msp_id=self.msp.id,
            customer_id=None, owner_type="MSP", support_level="L3",
            assignment_method="Manual Claim", is_deleted=False,
        )
        msp_sla = SLA(
            id=uuid4(), name="MSP Escalation P1", priority="P1 - Critical",
            response_time_minutes=10, resolution_time_minutes=60,
            msp_id=self.msp.id, customer_id=None,
        )
        self.db.add_all([msp_esc_group, msp_sla])
        self.db.commit()

        t = self._make_ticket(
            assignment_group_id=self.group_1.id,
            assigned_group=self.group_1.name,
            assigned_to_id=self.agent_1.id,
            status="In Progress",
            priority="P1 - Critical",
        )
        with patch.object(email_service, "send_event_notification_email", return_value=True):
            transferred = incident_service.transfer_ticket(
                self.db,
                t.id,
                TicketTransferRequest(assignment_group_id=msp_esc_group.id, transfer_reason="dcsd"),
                current_user=self.msp_admin,
            )
        self.assertTrue(transferred.waiting_for_msp)
        self.assertTrue(transferred.is_escalated)
        self.assertEqual(transferred.assignment_group_id, msp_esc_group.id)
        self.assertIsNotNone(transferred.escalated_at)
        self.assertIsNotNone(transferred.response_sla_due)
        self.assertIsNotNone(transferred.resolution_sla_due)

    def test_11_self_assign_agent_and_manager_created_incidents(self):
        # 1) Agent raises incident without End User and self-assigns via assign_ticket ->
        #    self-assigning agent MUST receive Assigned Agent email (with Staff SLA) & In-App ('Incident Assigned to You')
        t1 = self._make_ticket(
            assignment_group_id=self.group_1.id,
            assigned_group=self.group_1.name,
            assigned_to_id=None,
            requester_id=self.agent_1.id,
            created_by_user_id=self.agent_1.id,
            created_by=self.agent_1.id,
            status="New",
        )
        captured_1 = []
        with patch.object(email_service, "_is_enabled", return_value=True), \
             patch.object(email_service, "_dispatch_email", side_effect=lambda to, s, b, html_content=None, attachments=None: captured_1.append((to, s, html_content or "")) or True):
            incident_service.assign_ticket(
                self.db,
                t1.id,
                TicketAssignRequest(assignment_group_id=self.group_1.id, assigned_to_id=self.agent_1.id),
                current_user=self.agent_1,
            )
        ag_email_1 = next((c for c in captured_1 if c[0] == self.agent_1.email), None)
        self.assertIsNotNone(ag_email_1, "Self-assigning agent who raised the incident must receive email")
        self.assertIn("Response SLA", ag_email_1[2], "Self-assigning agent must get staff email (not stripped End-User template)")
        ag_notif_1 = self.db.query(InAppNotification).filter(
            InAppNotification.ticket_id == t1.id,
            InAppNotification.user_id == self.agent_1.id,
            InAppNotification.notification_type == NotificationEvent.INCIDENT_ASSIGNED,
        ).first()
        self.assertIsNotNone(ag_notif_1)
        self.assertIn("Assigned to You", ag_notif_1.title)

        # 2) Manager raises incident and Agent claims/self-assigns via assign_ticket (Row 5) vs accept_ticket (Row 4)
        t2 = self._make_ticket(
            assignment_group_id=self.group_1.id,
            assigned_group=self.group_1.name,
            assigned_to_id=None,
            requester_id=self.group_manager_1.id,
            created_by_user_id=self.group_manager_1.id,
            created_by=self.group_manager_1.id,
            status="New",
        )
        captured_2 = []
        with patch.object(email_service, "_is_enabled", return_value=True), \
             patch.object(email_service, "_dispatch_email", side_effect=lambda to, s, b, html_content=None, attachments=None: captured_2.append((to, s)) or True):
            incident_service.assign_ticket(
                self.db,
                t2.id,
                TicketAssignRequest(assignment_group_id=self.group_1.id, assigned_to_id=self.agent_1.id),
                current_user=self.agent_1,
            )
        emailed_2 = {to for to, _ in captured_2}
        self.assertIn(self.agent_1.email, emailed_2)
        self.assertIn(self.group_manager_1.email, emailed_2)
        notified_uids_2 = {n.user_id for n in self.db.query(InAppNotification).filter(InAppNotification.ticket_id == t2.id).all()}
        self.assertIn(self.agent_1.id, notified_uids_2)
        self.assertIn(self.group_manager_1.id, notified_uids_2)

        # Row 4: accept_ticket notifies Requester ONLY (actor & Manager excluded)
        t3 = self._make_ticket(
            assignment_group_id=self.group_1.id,
            assigned_group=self.group_1.name,
            assigned_to_id=None,
            requester_id=self.end_user.id,
            created_by_user_id=self.end_user.id,
            created_by=self.end_user.id,
            status="New",
        )
        captured_3 = []
        with patch.object(email_service, "_is_enabled", return_value=True), \
             patch.object(email_service, "_dispatch_email", side_effect=lambda to, s, b, html_content=None, attachments=None: captured_3.append(to) or True):
            incident_service.accept_ticket(self.db, t3.id, current_user=self.agent_1)
        self.assertEqual(captured_3, [self.end_user.email])
        self.assertEqual(
            [n.user_id for n in self.db.query(InAppNotification).filter(InAppNotification.ticket_id == t3.id).all()],
            [self.end_user.id],
        )

    def test_12_info_requested_resolved_resume_and_created_notifications(self):
        t = self._make_ticket(
            assignment_group_id=self.group_1.id,
            assigned_group=self.group_1.name,
            assigned_to_id=self.agent_1.id,
            priority="P1 - Critical",
            status="In Progress",
        )

        # 1) INFO_REQUESTED: End User vs Staff email formatting differ
        captured_info = []
        with patch.object(email_service, "_is_enabled", return_value=True), \
             patch.object(email_service, "_dispatch_email", side_effect=lambda to, s, b, html_content=None, attachments=None: captured_info.append((to, html_content or "")) or True):
            notification_engine.dispatch_event(
                self.db, NotificationEvent.PENDING_CUSTOMER, t, actor_id=self.agent_1.id,
                extra_context={"comment": "Please share screenshot"}
            )
        eu_info = next(h for to, h in captured_info if to == self.end_user.email)
        ag_info = next(h for to, h in captured_info if to == self.agent_1.email)
        self.assertIn("Provide Information", eu_info)
        self.assertIn("Message To Customer", eu_info)
        self.assertNotIn("Provide Information", ag_info)
        self.assertIn("View Incident Details", ag_info)
        self.assertIn("Information Requested", ag_info)

        # 2) RESOLVED with None fields: proper Title/Priority/Group, never renders literal 'None'
        t.status = "Resolved"
        t.resolution_code = None
        t.root_cause = None
        t.resolution_summary = "Restarted service."
        t.resolved_by = self.agent_1.id
        self.db.commit()
        captured_res = []
        with patch.object(email_service, "_is_enabled", return_value=True), \
             patch.object(email_service, "_dispatch_email", side_effect=lambda to, s, b, html_content=None, attachments=None: captured_res.append((to, html_content or "")) or True):
            notification_engine.dispatch_event(self.db, NotificationEvent.INCIDENT_RESOLVED, t, actor_id=self.agent_1.id)
        res_html = next(h for to, h in captured_res if to == self.group_manager_1.email)
        self.assertIn(t.title, res_html)
        self.assertIn(self.group_1.name, res_html)
        self.assertNotIn(">None<", res_html)

        # 3) WORK_RESUMED (Row 10): End User, Assigned Agent, AND Group Manager get Mail + In-App
        t.status = "In Progress"
        self.db.commit()
        captured_resume = []
        with patch.object(email_service, "_is_enabled", return_value=True), \
             patch.object(email_service, "_dispatch_email", side_effect=lambda to, s, b, html_content=None, attachments=None: captured_resume.append(to) or True):
            notification_engine.dispatch_event(self.db, NotificationEvent.WORK_RESUMED, t, actor_id=self.agent_1.id)
        self.assertIn(self.group_manager_1.email, captured_resume, "Manager MUST receive email on Resume per matrix Row 10")
        self.assertIn(self.end_user.email, captured_resume)
        self.assertIn(self.agent_1.email, captured_resume)
        mgr_resume_inapp = self.db.query(InAppNotification).filter(
            InAppNotification.ticket_id == t.id,
            InAppNotification.user_id == self.group_manager_1.id,
            InAppNotification.notification_type == NotificationEvent.WORK_RESUMED,
        ).first()
        self.assertIsNotNone(mgr_resume_inapp, "Manager must receive In-App notification on Resume")

        # 4) INCIDENT_CREATED by Agent: In-App message includes complete incident details
        t_new = self._make_ticket(
            assignment_group_id=self.group_1.id,
            assigned_group=self.group_1.name,
            assigned_to_id=None,
            requester_id=self.agent_1.id,
            created_by_user_id=self.agent_1.id,
            created_by=self.agent_1.id,
            priority="P2 - High",
        )
        with patch.object(email_service, "send_event_notification_email", return_value=True):
            notification_engine.dispatch_event(self.db, NotificationEvent.INCIDENT_CREATED, t_new, actor_id=self.agent_1.id)
        creator_notif = self.db.query(InAppNotification).filter(
            InAppNotification.ticket_id == t_new.id,
            InAppNotification.user_id == self.agent_1.id,
        ).first()
        self.assertIsNotNone(creator_notif)
        self.assertIn("P2 - High", creator_notif.message)
        self.assertIn(self.group_1.name, creator_notif.message)

    def test_13_outbox_recovery_retries_stale_pending_notifications(self):
        from app.models.notification import NotificationOutbox
        t = self._make_ticket(
            assignment_group_id=self.group_1.id,
            assigned_group=self.group_1.name,
            assigned_to_id=self.agent_1.id,
            status="In Progress",
        )
        stale_outbox = NotificationOutbox(
            id=uuid4(),
            event_id=uuid4().hex,
            event_type=NotificationEvent.ON_HOLD,
            ticket_id=t.id,
            ticket_number=t.ticket_number,
            actor_id=self.agent_1.id,
            actor_role="Agent",
            payload={"actor_id": str(self.agent_1.id)},
            status="PENDING",
            attempts=0,
            msp_id=self.msp.id,
            customer_id=self.customer.id,
            created_at=datetime.utcnow() - timedelta(minutes=2),
        )
        self.db.add(stale_outbox)
        self.db.commit()

        with patch.object(email_service, "send_event_notification_email", return_value=True):
            recovered = notification_engine.recover_pending_outbox(self.db, max_age_seconds=30)
        self.assertEqual(recovered, 1)
        self.db.refresh(stale_outbox)
        self.assertEqual(stale_outbox.status, "PROCESSED")
        notifs = self.db.query(InAppNotification).filter(InAppNotification.ticket_id == t.id).all()
        self.assertGreaterEqual(len(notifs), 2)


if __name__ == "__main__":
    unittest.main()
