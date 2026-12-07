import unittest
from uuid import uuid4
from datetime import datetime, timedelta
from unittest.mock import patch
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.db.base_class import Base
from app.models.user import User
from app.models.msp import MSP
from app.models.customer import Customer
from app.models.ticket import Ticket
from app.models.assignment_group import AssignmentGroup, GroupManager, GroupMember
from app.models.notification import InAppNotification
from app.modules.incident.service import incident_service
from app.modules.incident.schemas import TicketAssignRequest, TicketTransferRequest
from app.services.notification_engine import notification_engine, NotificationEvent
from app.services.email_service import email_service


class TestComplete18RowNotificationMatrix(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.engine = create_engine("sqlite:///:memory:")
        Base.metadata.create_all(cls.engine)
        cls.SessionLocal = sessionmaker(bind=cls.engine)

    def setUp(self):
        self.db = self.SessionLocal()
        self.msp = MSP(
            id=uuid4(),
            name=f"MSP {uuid4().hex[:6]}",
            slug=f"msp-{uuid4().hex[:6]}",
            code=f"MSP{uuid4().hex[:4]}",
            domain=f"msp-{uuid4().hex[:6]}.local",
            status="active",
        )
        self.db.add(self.msp)
        self.customer = Customer(
            id=uuid4(),
            name=f"Cust {uuid4().hex[:6]}",
            slug=f"cust-{uuid4().hex[:6]}",
            code=f"C{uuid4().hex[:4]}",
            domain=f"cust-{uuid4().hex[:6]}.local",
            msp_id=self.msp.id,
            status="active",
            support_team_available=True,
        )
        self.db.add(self.customer)

        self.group_src = AssignmentGroup(
            id=uuid4(), name="Support L1", msp_id=self.msp.id, customer_id=self.customer.id,
            owner_type="CUSTOMER", assignment_method="Manual Claim", is_active=True, is_deleted=False,
        )
        self.group_tgt = AssignmentGroup(
            id=uuid4(), name="App L2", msp_id=self.msp.id, customer_id=self.customer.id,
            owner_type="CUSTOMER", assignment_method="Manual Claim", is_active=True, is_deleted=False,
        )
        self.group_msp = AssignmentGroup(
            id=uuid4(), name="MSP Esc L3", msp_id=self.msp.id, customer_id=None,
            owner_type="MSP", assignment_method="Manual Claim", is_active=True, is_deleted=False,
        )
        self.db.add_all([self.group_src, self.group_tgt, self.group_msp])
        self.db.flush()

        def _u(name, email, role, cust_id=self.customer.id, grp_id=None):
            u = User(
                id=uuid4(), email=f"{email}-{uuid4().hex[:4]}@test.local", full_name=name,
                role=role, msp_id=self.msp.id, customer_id=cust_id, assignment_group_id=grp_id,
                is_active=True, is_deleted=False, notifications_enabled=True, notification_mode="all",
            )
            self.db.add(u)
            return u

        self.end_user = _u("End User", "eu", "end_user")
        self.agent_assigned = _u("Agent One", "ag1", "agent", grp_id=self.group_src.id)
        self.agent_pool = _u("Agent Pool", "agp", "agent", grp_id=self.group_src.id)
        self.agent_target = _u("Agent Target", "agt", "agent", grp_id=self.group_tgt.id)
        self.agent_target_pool = _u("Agent Target Pool", "agtp", "agent", grp_id=self.group_tgt.id)
        self.agent_msp = _u("MSP Agent", "agm", "agent", cust_id=None, grp_id=self.group_msp.id)

        self.mgr_src = _u("Mgr Src", "mgr1", "manager")
        self.mgr_tgt = _u("Mgr Tgt", "mgr2", "manager")
        self.mgr_msp = _u("Mgr MSP", "mgrmsp", "manager", cust_id=None)

        self.cust_admin = _u("Cust Admin", "ca", "customer_admin")
        self.msp_admin = _u("MSP Admin", "ma", "msp_admin", cust_id=None)
        self.db.flush()

        self.db.add_all([
            GroupMember(id=uuid4(), group_id=self.group_src.id, user_id=self.agent_assigned.id, is_deleted=False),
            GroupMember(id=uuid4(), group_id=self.group_src.id, user_id=self.agent_pool.id, is_deleted=False),
            GroupMember(id=uuid4(), group_id=self.group_tgt.id, user_id=self.agent_target.id, is_deleted=False),
            GroupMember(id=uuid4(), group_id=self.group_tgt.id, user_id=self.agent_target_pool.id, is_deleted=False),
            GroupMember(id=uuid4(), group_id=self.group_msp.id, user_id=self.agent_msp.id, is_deleted=False),
            GroupManager(id=uuid4(), group_id=self.group_src.id, manager_id=self.mgr_src.id),
            GroupManager(id=uuid4(), group_id=self.group_tgt.id, manager_id=self.mgr_tgt.id),
            GroupManager(id=uuid4(), group_id=self.group_msp.id, manager_id=self.mgr_msp.id),
        ])
        self.db.commit()

    def tearDown(self):
        self.db.close()

    def _make_ticket(self, **kw):
        defaults = dict(
            id=uuid4(),
            ticket_number=f"INC{uuid4().hex[:6]}",
            title="Matrix Incident",
            description="Testing notification matrix",
            category="Network",
            priority="P3 - Moderate",
            status="New",
            msp_id=self.msp.id,
            customer_id=self.customer.id,
            requester_id=self.end_user.id,
            created_by_user_id=self.end_user.id,
            created_by=self.end_user.id,
            support_team_available=True,
            is_deleted=False,
        )
        defaults.update(kw)
        t = Ticket(**defaults)
        self.db.add(t)
        self.db.commit()
        return t

    def _run_event(self, event_type, ticket, actor_id=None, extra_context=None):
        emails = set()
        with patch.object(email_service, "_is_enabled", return_value=True), \
             patch.object(email_service, "_dispatch_email", side_effect=lambda to, s, b, html_content=None, attachments=None: emails.add(to.lower()) or True):
            notification_engine.dispatch_event(
                self.db, event_type, ticket, actor_id=actor_id, extra_context=extra_context, sync_delivery=True
            )
        in_apps = {
            n.user_id for n in self.db.query(InAppNotification).filter(InAppNotification.ticket_id == ticket.id).all()
        }
        return emails, in_apps

    def _assert_channels(self, label, user, emails, in_apps, expect_mail, expect_inapp):
        em = user.email.lower()
        if expect_mail:
            self.assertIn(em, emails, f"[{label}] Expected EMAIL to {user.full_name} ({user.role})")
        else:
            self.assertNotIn(em, emails, f"[{label}] Unexpected EMAIL to {user.full_name} ({user.role})")
        if expect_inapp:
            self.assertIn(user.id, in_apps, f"[{label}] Expected IN-APP to {user.full_name} ({user.role})")
        else:
            self.assertNotIn(user.id, in_apps, f"[{label}] Unexpected IN-APP to {user.full_name} ({user.role})")

    def test_rows_01_02_03_incident_created(self):
        # Row 1 (P1): Assigned -> EndUser(M+N), AssignedAgent(M+N), Pool(X), Mgr(M+N for P1/P2), CustAdmin(X), MSPAdmin(X)
        t1_p1 = self._make_ticket(
            priority="P1 - Critical", assignment_group_id=self.group_src.id,
            assigned_group=self.group_src.name, assigned_to_id=self.agent_assigned.id, status="In Progress",
        )
        e, n = self._run_event(NotificationEvent.INCIDENT_CREATED, t1_p1, actor_id=self.end_user.id)
        self._assert_channels("R1-P1 EU", self.end_user, e, n, True, True)
        self._assert_channels("R1-P1 Assigned", self.agent_assigned, e, n, True, True)
        self._assert_channels("R1-P1 Pool", self.agent_pool, e, n, False, False)
        self._assert_channels("R1-P1 Mgr", self.mgr_src, e, n, True, True)
        self._assert_channels("R1-P1 CustAdmin", self.cust_admin, e, n, False, False)
        self._assert_channels("R1-P1 MSPAdmin", self.msp_admin, e, n, False, False)

        # Row 1 (P3): Assigned -> Mgr MUST NOT receive M+N
        t1_p3 = self._make_ticket(
            priority="P3 - Moderate", assignment_group_id=self.group_src.id,
            assigned_group=self.group_src.name, assigned_to_id=self.agent_assigned.id, status="In Progress",
        )
        e, n = self._run_event(NotificationEvent.INCIDENT_CREATED, t1_p3, actor_id=self.end_user.id)
        self._assert_channels("R1-P3 Mgr", self.mgr_src, e, n, False, False)

        # Row 2 (Manual Claim Unassigned): P1 -> EU(M+N), Pool(M+N), Mgr(M+N); P3 -> Mgr(X)
        t2_p1 = self._make_ticket(
            priority="P2 - High", assignment_group_id=self.group_src.id,
            assigned_group=self.group_src.name, assigned_to_id=None,
        )
        e, n = self._run_event(NotificationEvent.INCIDENT_CREATED, t2_p1, actor_id=self.end_user.id)
        self._assert_channels("R2-P2 EU", self.end_user, e, n, True, True)
        self._assert_channels("R2-P2 Pool1", self.agent_assigned, e, n, True, True)
        self._assert_channels("R2-P2 Pool2", self.agent_pool, e, n, True, True)
        self._assert_channels("R2-P2 Mgr", self.mgr_src, e, n, True, True)
        self._assert_channels("R2-P2 CustAdmin", self.cust_admin, e, n, False, False)
        self._assert_channels("R2-P2 MSPAdmin", self.msp_admin, e, n, False, False)

        t2_p3 = self._make_ticket(
            priority="P3 - Moderate", assignment_group_id=self.group_src.id,
            assigned_group=self.group_src.name, assigned_to_id=None,
        )
        e, n = self._run_event(NotificationEvent.INCIDENT_CREATED, t2_p3, actor_id=self.end_user.id)
        self._assert_channels("R2-P3 Mgr", self.mgr_src, e, n, False, False)

        # Row 3 (Unassigned / General Queue): EU(M+N), All Org Agents(M+N, excl actor), All Managers(M+N, excl actor), Admins(X)
        t3 = self._make_ticket(priority="P3 - Moderate", assignment_group_id=None, assigned_group="General", assigned_to_id=None)
        e, n = self._run_event(NotificationEvent.INCIDENT_CREATED, t3, actor_id=self.end_user.id)
        self._assert_channels("R3 EU", self.end_user, e, n, True, True)
        self._assert_channels("R3 Agent1", self.agent_assigned, e, n, True, True)
        self._assert_channels("R3 AgentPool", self.agent_pool, e, n, True, True)
        self._assert_channels("R3 AgentTarget", self.agent_target, e, n, True, True)
        self._assert_channels("R3 Mgr1", self.mgr_src, e, n, True, True)
        self._assert_channels("R3 Mgr2", self.mgr_tgt, e, n, True, True)
        self._assert_channels("R3 CustAdmin", self.cust_admin, e, n, False, False)
        self._assert_channels("R3 MSPAdmin", self.msp_admin, e, n, False, False)

    def test_rows_04_05_06_07_accept_assign_transfer_escalate(self):
        # Row 4 (accept_ticket): Requester(M+N), Actor(X), Pool(X), Mgr(X), Admins(X)
        t4 = self._make_ticket(assignment_group_id=self.group_src.id, assigned_group=self.group_src.name, assigned_to_id=None)
        emails4 = set()
        with patch.object(email_service, "_is_enabled", return_value=True), \
             patch.object(email_service, "_dispatch_email", side_effect=lambda to, s, b, html_content=None, attachments=None: emails4.add(to.lower()) or True):
            incident_service.accept_ticket(self.db, t4.id, self.agent_assigned)
        n4 = {x.user_id for x in self.db.query(InAppNotification).filter(InAppNotification.ticket_id == t4.id).all()}
        self._assert_channels("R4 EU", self.end_user, emails4, n4, True, True)
        self._assert_channels("R4 Actor", self.agent_assigned, emails4, n4, False, False)
        self._assert_channels("R4 Pool", self.agent_pool, emails4, n4, False, False)
        self._assert_channels("R4 Mgr", self.mgr_src, emails4, n4, False, False)
        self._assert_channels("R4 CustAdmin", self.cust_admin, emails4, n4, False, False)
        self._assert_channels("R4 MSPAdmin", self.msp_admin, emails4, n4, False, False)

        # Row 5A (Assigned to specific agent): EU(M+N), Assigned(M+N), Pool(X), Mgr(M+N), Admins(X)
        t5a = self._make_ticket(assignment_group_id=self.group_src.id, assigned_group=self.group_src.name, assigned_to_id=None)
        emails5a = set()
        with patch.object(email_service, "_is_enabled", return_value=True), \
             patch.object(email_service, "_dispatch_email", side_effect=lambda to, s, b, html_content=None, attachments=None: emails5a.add(to.lower()) or True):
            incident_service.assign_ticket(
                self.db, t5a.id,
                TicketAssignRequest(assignment_group_id=self.group_src.id, assigned_to_id=self.agent_assigned.id),
                current_user=self.mgr_src,
            )
        n5a = {x.user_id for x in self.db.query(InAppNotification).filter(InAppNotification.ticket_id == t5a.id).all()}
        self._assert_channels("R5A EU", self.end_user, emails5a, n5a, True, True)
        self._assert_channels("R5A Assigned", self.agent_assigned, emails5a, n5a, True, True)
        self._assert_channels("R5A Pool", self.agent_pool, emails5a, n5a, False, False)
        self._assert_channels("R5A Mgr", self.mgr_src, emails5a, n5a, True, True)
        self._assert_channels("R5A CustAdmin", self.cust_admin, emails5a, n5a, False, False)
        self._assert_channels("R5A MSPAdmin", self.msp_admin, emails5a, n5a, False, False)

        # Row 5B (Assigned to group with NO agent): EU(M+N), Pool(M+N), Mgr(M+N), Admins(X)
        t5b = self._make_ticket(assignment_group_id=self.group_src.id, assigned_group=self.group_src.name, assigned_to_id=None)
        e5b, n5b = self._run_event(NotificationEvent.INCIDENT_ASSIGNED, t5b, actor_id=self.mgr_src.id)
        self._assert_channels("R5B EU", self.end_user, e5b, n5b, True, True)
        self._assert_channels("R5B Pool1", self.agent_assigned, e5b, n5b, True, True)
        self._assert_channels("R5B Pool2", self.agent_pool, e5b, n5b, True, True)
        self._assert_channels("R5B Mgr", self.mgr_src, e5b, n5b, True, True)

        # Row 6 (Group Transfer, unassigned target group): EU(X), SrcAgent(M+N), SrcMgr(M+N), TargetPool(M+N), TargetMgr(X), Admins(X)
        t6 = self._make_ticket(
            assignment_group_id=self.group_tgt.id, assigned_group=self.group_tgt.name,
            previous_assignment_group_id=self.group_src.id, assigned_to_id=None,
        )
        e6, n6 = self._run_event(
            NotificationEvent.INCIDENT_GROUP_TRANSFERRED, t6, actor_id=self.agent_assigned.id,
            extra_context={
                "source_group_id": str(self.group_src.id),
                "target_group_id": str(self.group_tgt.id),
                "source_agent_id": str(self.agent_assigned.id),
            },
        )
        self._assert_channels("R6 EU", self.end_user, e6, n6, False, False)
        self._assert_channels("R6 SrcAgent/Init", self.agent_assigned, e6, n6, True, True)
        self._assert_channels("R6 SrcMgr", self.mgr_src, e6, n6, True, True)
        self._assert_channels("R6 TgtPool1", self.agent_target, e6, n6, True, True)
        self._assert_channels("R6 TgtPool2", self.agent_target_pool, e6, n6, True, True)
        self._assert_channels("R6 TgtMgr", self.mgr_tgt, e6, n6, False, False)
        self._assert_channels("R6 CustAdmin", self.cust_admin, e6, n6, False, False)
        self._assert_channels("R6 MSPAdmin", self.msp_admin, e6, n6, False, False)

        # Row 7 (Escalated): EU(X), Current+Prev Agent(M+N), Current+Prev Mgr(M+N), CustAdmin(M+N), MSPAdmin(M+N, excl actor)
        t7 = self._make_ticket(
            assignment_group_id=self.group_msp.id, assigned_group=self.group_msp.name,
            previous_assignment_group_id=self.group_src.id, assigned_to_id=self.agent_msp.id,
            waiting_for_msp=True, is_escalated=True,
        )
        e7, n7 = self._run_event(
            NotificationEvent.INCIDENT_ESCALATED, t7, actor_id=self.agent_assigned.id,
            extra_context={"source_group_id": str(self.group_src.id), "source_agent_id": str(self.agent_assigned.id)},
        )
        self._assert_channels("R7 EU", self.end_user, e7, n7, False, False)
        self._assert_channels("R7 CurAgent", self.agent_msp, e7, n7, True, True)
        self._assert_channels("R7 PrevAgent", self.agent_assigned, e7, n7, True, True)
        self._assert_channels("R7 CurMgr", self.mgr_msp, e7, n7, True, True)
        self._assert_channels("R7 PrevMgr", self.mgr_src, e7, n7, True, True)
        self._assert_channels("R7 CustAdmin", self.cust_admin, e7, n7, True, True)
        self._assert_channels("R7 MSPAdmin", self.msp_admin, e7, n7, True, True)

    def test_rows_08_09_10_11_12_lifecycle_notes_comments(self):
        # Row 8 (Request Info): EU(M+N), Assigned(M+N), Pool/Mgr/Admins(X)
        t8 = self._make_ticket(assignment_group_id=self.group_src.id, assigned_to_id=self.agent_assigned.id, status="Waiting for Customer")
        e8, n8 = self._run_event(NotificationEvent.PENDING_CUSTOMER, t8, actor_id=self.agent_assigned.id)
        self._assert_channels("R8 EU", self.end_user, e8, n8, True, True)
        self._assert_channels("R8 Assigned", self.agent_assigned, e8, n8, True, True)
        self._assert_channels("R8 Pool", self.agent_pool, e8, n8, False, False)
        self._assert_channels("R8 Mgr", self.mgr_src, e8, n8, False, False)
        self._assert_channels("R8 CustAdmin", self.cust_admin, e8, n8, False, False)
        self._assert_channels("R8 MSPAdmin", self.msp_admin, e8, n8, False, False)

        # Row 9 (Put On Hold): EU(M+N), Assigned(M+N), Mgr(M+N), Pool/Admins(X)
        t9 = self._make_ticket(assignment_group_id=self.group_src.id, assigned_to_id=self.agent_assigned.id, status="On Hold")
        e9, n9 = self._run_event(NotificationEvent.ON_HOLD, t9, actor_id=self.agent_assigned.id)
        self._assert_channels("R9 EU", self.end_user, e9, n9, True, True)
        self._assert_channels("R9 Assigned", self.agent_assigned, e9, n9, True, True)
        self._assert_channels("R9 Pool", self.agent_pool, e9, n9, False, False)
        self._assert_channels("R9 Mgr", self.mgr_src, e9, n9, True, True)
        self._assert_channels("R9 CustAdmin", self.cust_admin, e9, n9, False, False)

        # Row 10 (Work Resumed): EU(M+N), Assigned(M+N), Mgr(M+N), Pool/Admins(X)
        t10 = self._make_ticket(assignment_group_id=self.group_src.id, assigned_to_id=self.agent_assigned.id, status="In Progress")
        e10, n10 = self._run_event(NotificationEvent.WORK_RESUMED, t10, actor_id=self.agent_assigned.id)
        self._assert_channels("R10 EU", self.end_user, e10, n10, True, True)
        self._assert_channels("R10 Assigned", self.agent_assigned, e10, n10, True, True)
        self._assert_channels("R10 Pool", self.agent_pool, e10, n10, False, False)
        self._assert_channels("R10 Mgr", self.mgr_src, e10, n10, True, True)
        self._assert_channels("R10 CustAdmin", self.cust_admin, e10, n10, False, False)

        # Row 11A (Public Comment, assigned): EU(M+N, excl author), WorkingAgent(M+N, excl author), Mgr(X because assigned!)
        t11a = self._make_ticket(assignment_group_id=self.group_src.id, assigned_to_id=self.agent_assigned.id, status="In Progress")
        e11a, n11a = self._run_event(NotificationEvent.PUBLIC_COMMENT_ADDED, t11a, actor_id=self.agent_assigned.id, extra_context={"comment": "Update"})
        self._assert_channels("R11A EU", self.end_user, e11a, n11a, True, True)
        self._assert_channels("R11A Author", self.agent_assigned, e11a, n11a, False, False)
        self._assert_channels("R11A Mgr(assigned)", self.mgr_src, e11a, n11a, False, False)

        # Row 11B (Public Comment, unassigned): Mgr(M+N, excl author)
        t11b = self._make_ticket(assignment_group_id=self.group_src.id, assigned_to_id=None, status="New")
        e11b, n11b = self._run_event(NotificationEvent.PUBLIC_COMMENT_ADDED, t11b, actor_id=self.end_user.id, extra_context={"comment": "Customer update"})
        self._assert_channels("R11B Mgr(unassigned)", self.mgr_src, e11b, n11b, True, True)
        self._assert_channels("R11B Author EU", self.end_user, e11b, n11b, False, False)

        # Row 12A (Internal Work Note, assigned): WorkingAgent(InApp ONLY excl author), EU/Mgr/Pool/Admins(X)
        t12a = self._make_ticket(assignment_group_id=self.group_src.id, assigned_to_id=self.agent_assigned.id, status="In Progress")
        e12a, n12a = self._run_event(
            NotificationEvent.WORK_NOTE_ADDED, t12a, actor_id=self.agent_pool.id,
            extra_context={"working_agents": [self.agent_assigned.id], "comment": "Internal note"},
        )
        self._assert_channels("R12A EU", self.end_user, e12a, n12a, False, False)
        self._assert_channels("R12A WorkingAgent", self.agent_assigned, e12a, n12a, False, True)
        self._assert_channels("R12A Author", self.agent_pool, e12a, n12a, False, False)
        self._assert_channels("R12A Mgr(assigned)", self.mgr_src, e12a, n12a, False, False)
        self._assert_channels("R12A CustAdmin", self.cust_admin, e12a, n12a, False, False)
        self._assert_channels("R12A MSPAdmin", self.msp_admin, e12a, n12a, False, False)

        # Row 12B (Internal Work Note, unassigned): Mgr(InApp ONLY excl author)
        t12b = self._make_ticket(assignment_group_id=self.group_src.id, assigned_to_id=None, status="New")
        e12b, n12b = self._run_event(NotificationEvent.WORK_NOTE_ADDED, t12b, actor_id=self.agent_pool.id, extra_context={"comment": "Unassigned note"})
        self._assert_channels("R12B Mgr(unassigned)", self.mgr_src, e12b, n12b, False, True)
        self._assert_channels("R12B EU", self.end_user, e12b, n12b, False, False)

    def test_rows_13_14_15_16_17_18_resolve_close_reopen_sla(self):
        # Row 13A (Resolved by Agent): EU(M+N), Assigned(M+N), Mgr(M+N), Pool/CustAdmin/MSPAdmin(X)
        t13a = self._make_ticket(assignment_group_id=self.group_src.id, assigned_to_id=self.agent_assigned.id, resolved_by=self.agent_assigned.id, status="Resolved")
        e13a, n13a = self._run_event(NotificationEvent.INCIDENT_RESOLVED, t13a, actor_id=self.agent_assigned.id)
        self._assert_channels("R13A EU", self.end_user, e13a, n13a, True, True)
        self._assert_channels("R13A Assigned", self.agent_assigned, e13a, n13a, True, True)
        self._assert_channels("R13A Pool", self.agent_pool, e13a, n13a, False, False)
        self._assert_channels("R13A Mgr", self.mgr_src, e13a, n13a, True, True)
        self._assert_channels("R13A CustAdmin", self.cust_admin, e13a, n13a, False, False)
        self._assert_channels("R13A MSPAdmin", self.msp_admin, e13a, n13a, False, False)

        # Row 13B (Resolved by MSP Admin): MSPAdmin gets M+N
        t13b = self._make_ticket(assignment_group_id=self.group_msp.id, assigned_to_id=self.agent_msp.id, resolved_by=self.msp_admin.id, status="Resolved")
        e13b, n13b = self._run_event(NotificationEvent.INCIDENT_RESOLVED, t13b, actor_id=self.msp_admin.id)
        self._assert_channels("R13B MSPAdmin(resolver)", self.msp_admin, e13b, n13b, True, True)

        # Row 14A (Closed by Agent): EU(M+N), Resolving/Assigned/Closing(M+N), Mgr(M+N), MSPAdmin(X), CustAdmin(X)
        t14a = self._make_ticket(assignment_group_id=self.group_src.id, assigned_to_id=self.agent_assigned.id, resolved_by=self.agent_assigned.id, closed_by=self.agent_assigned.id, status="Closed")
        e14a, n14a = self._run_event(NotificationEvent.INCIDENT_CLOSED, t14a, actor_id=self.agent_assigned.id)
        self._assert_channels("R14A EU", self.end_user, e14a, n14a, True, True)
        self._assert_channels("R14A Agent", self.agent_assigned, e14a, n14a, True, True)
        self._assert_channels("R14A Mgr", self.mgr_src, e14a, n14a, True, True)
        self._assert_channels("R14A MSPAdmin", self.msp_admin, e14a, n14a, False, False)
        self._assert_channels("R14A CustAdmin", self.cust_admin, e14a, n14a, False, False)

        # Row 14B (Closed by MSP Admin): MSPAdmin(M+N)
        t14b = self._make_ticket(assignment_group_id=self.group_src.id, assigned_to_id=self.agent_assigned.id, resolved_by=self.agent_assigned.id, closed_by=self.msp_admin.id, status="Closed")
        e14b, n14b = self._run_event(NotificationEvent.INCIDENT_CLOSED, t14b, actor_id=self.msp_admin.id)
        self._assert_channels("R14B MSPAdmin(closer)", self.msp_admin, e14b, n14b, True, True)

        # Row 15 (Reopened): EU(M+N), Assigned/Prev Agent + Reopener(M+N), Pool/Mgr/CustAdmin/MSPAdmin(X)
        t15 = self._make_ticket(assignment_group_id=self.group_src.id, assigned_to_id=self.agent_assigned.id, status="Reopened")
        e15, n15 = self._run_event(NotificationEvent.INCIDENT_REOPENED, t15, actor_id=self.end_user.id)
        self._assert_channels("R15 EU", self.end_user, e15, n15, True, True)
        self._assert_channels("R15 Assigned", self.agent_assigned, e15, n15, True, True)
        self._assert_channels("R15 Pool", self.agent_pool, e15, n15, False, False)
        self._assert_channels("R15 Mgr", self.mgr_src, e15, n15, False, False)
        self._assert_channels("R15 CustAdmin", self.cust_admin, e15, n15, False, False)
        self._assert_channels("R15 MSPAdmin", self.msp_admin, e15, n15, False, False)

        # Row 16 (SLA Warning 50%): AssignedAgent(In-App ONLY), EU/Pool/Mgr/CustAdmin/MSPAdmin(X)
        t16 = self._make_ticket(assignment_group_id=self.group_src.id, assigned_to_id=self.agent_assigned.id, status="In Progress")
        e16, n16 = self._run_event(NotificationEvent.SLA_WARNING, t16, extra_context={"threshold": 50, "sla_percent": "50%"})
        self._assert_channels("R16 EU", self.end_user, e16, n16, False, False)
        self._assert_channels("R16 Assigned", self.agent_assigned, e16, n16, False, True)
        self._assert_channels("R16 Pool", self.agent_pool, e16, n16, False, False)
        self._assert_channels("R16 Mgr", self.mgr_src, e16, n16, False, False)
        self._assert_channels("R16 CustAdmin", self.cust_admin, e16, n16, False, False)
        self._assert_channels("R16 MSPAdmin", self.msp_admin, e16, n16, False, False)

        # Row 17 (SLA Warning 75/80/90%): AssignedAgent(M+N), Mgr(M+N), EU/Pool/CustAdmin/MSPAdmin(X)
        for pct in (75, 80, 90):
            t17 = self._make_ticket(assignment_group_id=self.group_src.id, assigned_to_id=self.agent_assigned.id, status="In Progress")
            e17, n17 = self._run_event(NotificationEvent.SLA_WARNING, t17, extra_context={"threshold": pct, "sla_percent": f"{pct}%"})
            self._assert_channels(f"R17-{pct} EU", self.end_user, e17, n17, False, False)
            self._assert_channels(f"R17-{pct} Assigned", self.agent_assigned, e17, n17, True, True)
            self._assert_channels(f"R17-{pct} Pool", self.agent_pool, e17, n17, False, False)
            self._assert_channels(f"R17-{pct} Mgr", self.mgr_src, e17, n17, True, True)
            self._assert_channels(f"R17-{pct} CustAdmin", self.cust_admin, e17, n17, False, False)
            self._assert_channels(f"R17-{pct} MSPAdmin", self.msp_admin, e17, n17, False, False)

        # Row 18 (SLA Breached 100%): AssignedAgent(M+N), Mgr(M+N), CustAdmin(M+N), MSPAdmin(M+N), EU/Pool(X)
        t18 = self._make_ticket(assignment_group_id=self.group_src.id, assigned_to_id=self.agent_assigned.id, status="In Progress")
        e18, n18 = self._run_event(NotificationEvent.SLA_BREACHED, t18, extra_context={"breached_by": "10m"})
        self._assert_channels("R18 EU", self.end_user, e18, n18, False, False)
        self._assert_channels("R18 Assigned", self.agent_assigned, e18, n18, True, True)
        self._assert_channels("R18 Pool", self.agent_pool, e18, n18, False, False)
        self._assert_channels("R18 Mgr", self.mgr_src, e18, n18, True, True)
        self._assert_channels("R18 CustAdmin", self.cust_admin, e18, n18, True, True)
        self._assert_channels("R18 MSPAdmin", self.msp_admin, e18, n18, True, True)

    def test_end_user_creation_manager_assignment_long_text_and_role_emails(self):
        from app.modules.incident.schemas import IncidentCreate
        # 1. End User with mixed-case/NULL preferences raises incident (both Customer internal & Direct to MSP)
        eu_null_mode = User(
            id=uuid4(),
            email=f"eu-null-{uuid4().hex[:4]}@test.local",
            full_name="End User NullPref",
            role="end_user",
            msp_id=self.msp.id,
            customer_id=self.customer.id,
            is_active=True,
            is_deleted=False,
            notifications_enabled=None,
            notification_mode="ALL",
        )
        self.db.add(eu_null_mode)
        self.db.commit()

        sent_create = []
        with patch.object(incident_service, "_generate_ticket_number", return_value="INC990001"), \
             patch.object(email_service, "_dispatch_email", side_effect=lambda to_e, s, b, html_content=None, attachments=None: sent_create.append((to_e.lower(), s, html_content or "")) or True):
            t_eu = incident_service.create_incident(
                self.db,
                IncidentCreate(title="End User Laptop Broken", description="Won't boot", priority="P3 - Moderate", category="Hardware"),
                eu_null_mode.id,
            )
        create_notifs = {n.user_id for n in self.db.query(InAppNotification).filter(InAppNotification.ticket_id == t_eu.id).all()}
        self.assertIn(eu_null_mode.id, create_notifs, "End User raising incident must receive In-App notification even with NULL/mixed-case prefs")
        self.assertTrue(any(e == eu_null_mode.email.lower() for e, _, _ in sent_create), "End User raising incident must receive confirmation email")

        # 2. Agent assigned via GroupMember ONLY (User.assignment_group_id is None) on General/Unassigned incident -> Manager notified
        gm_only_agent = User(
            id=uuid4(),
            email=f"gm-agent-{uuid4().hex[:4]}@test.local",
            full_name="GroupMember Only Agent",
            role="agent",
            msp_id=self.msp.id,
            customer_id=self.customer.id,
            assignment_group_id=None,
            is_active=True,
            is_deleted=False,
            notifications_enabled=True,
            notification_mode="all",
        )
        self.db.add(gm_only_agent)
        self.db.flush()
        self.db.add(GroupMember(id=uuid4(), group_id=self.group_src.id, user_id=gm_only_agent.id, is_deleted=False))
        self.db.commit()

        t_gen = self._make_ticket(assigned_group="General", assignment_group_id=None, assigned_to_id=None, status="New")
        self.db.query(InAppNotification).delete()
        self.db.commit()
        sent_assign = []
        with patch.object(email_service, "_dispatch_email", side_effect=lambda to_e, s, b, html_content=None, attachments=None: sent_assign.append((to_e.lower(), s, html_content or "")) or True):
            incident_service.assign_ticket(
                self.db,
                t_gen.id,
                TicketAssignRequest(assigned_to_id=gm_only_agent.id),
                gm_only_agent,
            )
        assign_notifs = {n.user_id for n in self.db.query(InAppNotification).filter(InAppNotification.ticket_id == t_gen.id).all()}
        self.assertIn(self.mgr_src.id, assign_notifs, "Manager must receive In-App notification when agent is assigned to any incident")
        self.assertTrue(any(e == self.mgr_src.email.lower() for e, _, _ in sent_assign), "Manager must receive Email when agent is assigned to any incident")

        # 3. Very long unbroken title & description with HTML chars must wrap safely & escape HTML
        long_title = "URGENT_" + ("X" * 280) + "_<script>alert(1)</script>"
        long_desc = "DETAILS_" + ("Y" * 600) + "\n& <img src=x onerror=alert(2)>"
        t_long = self._make_ticket(
            title=long_title,
            description=long_desc,
            assignment_group_id=self.group_src.id,
            assigned_to_id=self.agent_assigned.id,
            status="In Progress",
        )
        captured_html = []
        with patch.object(email_service, "_dispatch_email", side_effect=lambda to_e, s, b, html_content=None, attachments=None: captured_html.append(html_content or "") or True):
            email_service.send_event_notification_email(
                recipient_email=self.end_user.email,
                recipient_name=self.end_user.full_name,
                event_type=NotificationEvent.INCIDENT_CREATED,
                title="Incident Created",
                message="Logged",
                ticket=t_long,
                extra_context={"recipient_role": "Requester", "recipient_is_end_user": True},
                recipient_role="Requester",
            )
        self.assertTrue(captured_html)
        rendered_long = captured_html[0]
        self.assertIn("table-layout: fixed", rendered_long)
        self.assertIn("overflow-wrap: anywhere", rendered_long)
        self.assertIn("word-break: break-word", rendered_long)
        self.assertNotIn("<script>alert(1)</script>", rendered_long)
        self.assertIn("&lt;script&gt;alert(1)&lt;/script&gt;", rendered_long)

        # 4. Role-specific action emails: Manager vs Agent vs Requester must receive distinct copy & CTAs
        for ev, extra_ctx in [
            (NotificationEvent.ON_HOLD, {"actor_name": "Agent One", "comment": "Waiting vendor"}),
            (NotificationEvent.WORK_RESUMED, {"actor_name": "Agent One"}),
            (NotificationEvent.INCIDENT_REOPENED, {"actor_name": "End User", "reopen_reason": "Still broken", "comment": "Persists"}),
            (NotificationEvent.PUBLIC_COMMENT_ADDED, {"author_name": "Support Supervisor", "author_email": "supervisor@test.local", "comment": "Any update?"}),
            (NotificationEvent.INCIDENT_GROUP_TRANSFERRED, {"source_group_name": "Support L1", "target_group_name": "App L2", "transfer_reason": "L2 needed"}),
            (NotificationEvent.INCIDENT_ESCALATED, {"escalation_level": 2, "escalation_reason": "SLA risk"}),
        ]:
            role_bodies = {}
            for role_label, user_obj, is_eu in [
                ("Group Manager", self.mgr_src, False),
                ("Assigned Agent", self.agent_assigned, False),
                ("Requester", self.end_user, True),
            ]:
                out_html = []
                ctx_copy = dict(extra_ctx)
                ctx_copy.update({"recipient_role": role_label, "recipient_is_end_user": is_eu, "recipient_id": str(user_obj.id)})
                with patch.object(email_service, "_dispatch_email", side_effect=lambda to_e, s, b, html_content=None, attachments=None: out_html.append(html_content or "") or True):
                    email_service.send_event_notification_email(
                        recipient_email=user_obj.email,
                        recipient_name=user_obj.full_name,
                        event_type=ev,
                        title=f"Event {ev}",
                        message="Update",
                        ticket=t_long,
                        extra_context=ctx_copy,
                        recipient_role=role_label,
                    )
                role_bodies[role_label] = out_html[0]
            # Extract <div class="email-body"...> section to assert body text/CTAs are genuinely distinct across all 3 roles
            mgr_body = role_bodies["Group Manager"].split('class="email-body"', 1)[1]
            agt_body = role_bodies["Assigned Agent"].split('class="email-body"', 1)[1]
            req_body = role_bodies["Requester"].split('class="email-body"', 1)[1]
            self.assertNotEqual(mgr_body, agt_body, f"{ev}: Manager and Agent email body must differ")
            self.assertNotEqual(mgr_body, req_body, f"{ev}: Manager and Requester email body must differ")
            self.assertNotEqual(agt_body, req_body, f"{ev}: Agent and Requester email body must differ")


if __name__ == "__main__":
    unittest.main()
