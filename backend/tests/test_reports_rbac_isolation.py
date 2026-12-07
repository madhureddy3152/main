import json
import unittest
from datetime import datetime, timezone
from uuid import uuid4

from fastapi import HTTPException
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.db.base import Base
from app.models.assignment_group import AssignmentGroup, GroupManager, GroupMember
from app.models.customer import Customer
from app.models.msp import MSP
from app.models.ticket import Ticket
from app.models.user import User
from app.modules.reports.api import (
    get_monthly_lifecycle_report,
    get_report_tab_data,
    get_reports_metadata,
    get_reports_summary,
)


class TestReportsRBACIsolation(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine("sqlite:///:memory:", connect_args={"check_same_thread": False})
        Base.metadata.create_all(bind=self.engine)
        SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=self.engine)
        self.db = SessionLocal()
        self.now = datetime.now(timezone.utc).replace(tzinfo=None)

        self.msp = MSP(
            id=uuid4(),
            name="Primary MSP",
            code="PMSP",
            domain="primary-msp.local",
        )
        self.db.add(self.msp)

        self.cust_test = Customer(
            id=uuid4(),
            msp_id=self.msp.id,
            name="Test",
            code="TEST",
        )
        self.cust_other = Customer(
            id=uuid4(),
            msp_id=self.msp.id,
            name="Other Corp",
            code="OTHER",
        )
        self.db.add_all([self.cust_test, self.cust_other])
        self.db.commit()

    def tearDown(self):
        self.db.close()
        Base.metadata.drop_all(bind=self.engine)

    def _make_user(
        self,
        email,
        full_name,
        role="agent",
        user_type="msp_staff",
        customer_id=None,
        assignment_group_id=None,
        reports_to_user_id=None,
        module_roles=None,
    ):
        user = User(
            id=uuid4(),
            email=email,
            full_name=full_name,
            hashed_password="hashed-test-password",
            role=role,
            module_roles=module_roles or {},
            user_type=user_type,
            msp_id=self.msp.id,
            customer_id=customer_id,
            assignment_group_id=assignment_group_id,
            reports_to_user_id=reports_to_user_id,
            is_active=True,
        )
        self.db.add(user)
        return user

    def _make_group(self, name, customer_id=None, is_active=True, is_deleted=False):
        group = AssignmentGroup(
            id=uuid4(),
            name=name,
            owner_type="CUSTOMER" if customer_id else "MSP",
            msp_id=self.msp.id,
            customer_id=customer_id,
            is_active=is_active,
            is_deleted=is_deleted,
        )
        self.db.add(group)
        return group

    def _make_ticket(
        self,
        ticket_number,
        created_by,
        customer_id=None,
        assignment_group_id=None,
        assigned_group=None,
        assigned_to_id=None,
        resolved_by=None,
        closed_by=None,
        status="Open",
        priority="P2",
        category="Network",
        waiting_for_msp=False,
        sla_breached=False,
        reopened_count=0,
        resolved_at=None,
        closed_at=None,
        reopened_at=None,
    ):
        ticket = Ticket(
            id=uuid4(),
            ticket_number=ticket_number,
            title=f"Title {ticket_number}",
            description=f"Description {ticket_number}",
            status=status,
            priority=priority,
            category=category,
            msp_id=self.msp.id,
            customer_id=customer_id,
            requester_id=created_by,
            created_by=created_by,
            assignment_group_id=assignment_group_id,
            assigned_group=assigned_group,
            assigned_to_id=assigned_to_id,
            resolved_by=resolved_by,
            closed_by=closed_by,
            waiting_for_msp=waiting_for_msp,
            resolution_breached=sla_breached,
            reopened_count=reopened_count,
            created_at=self.now,
            updated_at=self.now,
            resolved_at=resolved_at,
            closed_at=closed_at,
            reopened_at=reopened_at,
        )
        self.db.add(ticket)
        return ticket

    def test_manager_scope_isolation_across_all_report_endpoints(self):
        group_a = self._make_group("Group A")
        group_b = self._make_group("Group B")
        group_c = self._make_group("Group C")
        group_deleted = self._make_group("Group Deleted", is_deleted=True)
        self.db.flush()

        # Full name "Test" must NEVER trigger substring match to Customer "Test" for MSP staff
        manager_1 = self._make_user(
            "m1@test-msp.local",
            "Test",
            role="incident_manager",
            user_type="msp_staff",
        )
        manager_2 = self._make_user(
            "m2@msp.local",
            "Manager Two",
            role="incident_manager",
            user_type="msp_staff",
        )
        agent_1 = self._make_user(
            "a1@msp.local",
            "Agent One",
            role="incident_agent_tier_1",
            user_type="msp_staff",
            assignment_group_id=group_a.id,
        )
        agent_2 = self._make_user(
            "a2@msp.local",
            "Agent Two",
            role="agent",
            user_type="msp_staff",
            assignment_group_id=group_a.id,
        )
        agent_3 = self._make_user(
            "a3@msp.local",
            "Agent Three",
            role="agent",
            user_type="msp_staff",
            assignment_group_id=group_b.id,
        )
        agent_4_removed = self._make_user(
            "a4@msp.local",
            "Agent Four Removed",
            role="agent",
            user_type="msp_staff",
        )
        agent_5_reports_to = self._make_user(
            "a5@msp.local",
            "Agent Five ReportsTo",
            role="agent",
            user_type="msp_staff",
            assignment_group_id=group_b.id,
            reports_to_user_id=None,
        )
        self.db.flush()
        agent_5_reports_to.reports_to_user_id = manager_1.id

        # Explicit group management & memberships
        self.db.add_all([
            GroupManager(id=uuid4(), group_id=group_a.id, manager_id=manager_1.id),
            GroupManager(id=uuid4(), group_id=group_b.id, manager_id=manager_2.id),
            GroupManager(id=uuid4(), group_id=group_deleted.id, manager_id=manager_1.id),
            GroupMember(id=uuid4(), group_id=group_a.id, user_id=agent_1.id, is_deleted=False),
            GroupMember(id=uuid4(), group_id=group_a.id, user_id=agent_2.id, is_deleted=False),
            GroupMember(id=uuid4(), group_id=group_b.id, user_id=agent_2.id, is_deleted=False),
            GroupMember(id=uuid4(), group_id=group_b.id, user_id=agent_3.id, is_deleted=False),
            GroupMember(id=uuid4(), group_id=group_a.id, user_id=agent_4_removed.id, is_deleted=True),
            GroupMember(id=uuid4(), group_id=group_b.id, user_id=agent_5_reports_to.id, is_deleted=False),
            # Manager 1 is only an agent/member in Group C, NOT manager of Group C
            GroupMember(id=uuid4(), group_id=group_c.id, user_id=manager_1.id, is_deleted=False),
            GroupMember(id=uuid4(), group_id=group_c.id, user_id=agent_3.id, is_deleted=False),
        ])

        # Group A tickets (3 total -> visible to Manager 1)
        t_ga_1 = self._make_ticket(
            "INC-GA-1",
            created_by=manager_1.id,
            customer_id=self.cust_test.id,
            assignment_group_id=group_a.id,
            assigned_group="Group A",
            assigned_to_id=agent_1.id,
            status="In Progress",
            sla_breached=True,
        )
        t_ga_2 = self._make_ticket(
            "INC-GA-2",
            created_by=manager_1.id,
            customer_id=self.cust_other.id,
            assignment_group_id=group_a.id,
            assigned_group="Group A",
            assigned_to_id=agent_2.id,
            resolved_by=agent_2.id,
            status="Resolved",
            resolved_at=self.now,
        )
        t_ga_3 = self._make_ticket(
            "INC-GA-3",
            created_by=manager_1.id,
            customer_id=self.cust_test.id,
            assignment_group_id=group_a.id,
            assigned_group="Group A",
            assigned_to_id=agent_1.id,
            status="In Progress",
            reopened_count=1,
            reopened_at=self.now,
        )

        # Unmanaged tickets that MUST NOT leak to Manager 1
        self._make_ticket(
            "INC-GB-MULTI",
            created_by=manager_2.id,
            customer_id=self.cust_test.id,
            assignment_group_id=group_b.id,
            assigned_group="Group B",
            assigned_to_id=agent_2.id,
            status="Open",
        )
        self._make_ticket(
            "INC-GB-TRANSFERRED",
            created_by=manager_2.id,
            customer_id=self.cust_test.id,
            assignment_group_id=group_b.id,
            assigned_group="Group A",  # Stale legacy string after transfer
            assigned_to_id=agent_3.id,
            status="Open",
        )
        self._make_ticket(
            "INC-GB-REPORTSTO",
            created_by=manager_2.id,
            customer_id=self.cust_test.id,
            assignment_group_id=group_b.id,
            assigned_group="Group B",
            assigned_to_id=agent_5_reports_to.id,
            status="Open",
        )
        self._make_ticket(
            "INC-GC-MEMBERONLY",
            created_by=manager_2.id,
            customer_id=self.cust_test.id,
            assignment_group_id=group_c.id,
            assigned_group="Group C",
            assigned_to_id=agent_3.id,
            status="Open",
        )
        self.db.commit()

        # 1. Metadata
        meta = get_reports_metadata(db=self.db, current_user=manager_1)
        self.assertEqual(meta["rbac"]["reporting_role"], "manager")
        self.assertTrue(meta["rbac"]["is_manager"])
        self.assertEqual([g["name"] for g in meta["assignment_groups"]], ["Group A"])
        agent_names = {a["name"] for a in meta["agents"]}
        self.assertEqual(agent_names, {"Agent One", "Agent Two"})

        # 2. Summary
        summary = get_reports_summary(group="All", db=self.db, current_user=manager_1)
        self.assertEqual(summary.total_tickets, 3)

        # 3. Overview
        overview = get_report_tab_data(tab="overview", db=self.db, current_user=manager_1)
        self.assertEqual(overview["total_incidents"], 3)

        # 4. Incidents
        incidents = get_report_tab_data(tab="incidents", page_size=50, db=self.db, current_user=manager_1)
        returned_numbers = {item["ticket_number"] for item in incidents["table"]["items"]}
        self.assertEqual(returned_numbers, {t_ga_1.ticket_number, t_ga_2.ticket_number, t_ga_3.ticket_number})

        # 5. SLA tab must only show Group A, never Group B or Group C
        sla = get_report_tab_data(tab="sla", db=self.db, current_user=manager_1)
        sla_blob = json.dumps(sla)
        self.assertIn("Group A", sla_blob)
        self.assertNotIn("Group B", sla_blob)
        self.assertNotIn("Group C", sla_blob)
        self.assertNotIn("Group Deleted", sla_blob)

        # 6. Assignment Groups tab must only show Group A with total 3
        groups_tab = get_report_tab_data(tab="assignment_groups", db=self.db, current_user=manager_1)
        group_names = [g["assignment_group"] for g in groups_tab["table"]]
        self.assertEqual(group_names, ["Group A"])
        self.assertEqual(groups_tab["table"][0]["total_incidents"], 3)

        # 7. Agents tab: only agent_1 & agent_2, and agent_2 has ONLY 1 ticket (from Group A, NOT Group B)
        agents_tab = get_report_tab_data(tab="agents", db=self.db, current_user=manager_1)
        agent_counts = {a["agent"]: a["total_incidents"] for a in agents_tab["table"]}
        self.assertEqual(agent_counts, {"Agent One": 2, "Agent Two": 1})

        # 8. Resolution & Reopened
        resolution = get_report_tab_data(tab="resolution", db=self.db, current_user=manager_1)
        self.assertNotIn("Group B", json.dumps(resolution))
        self.assertEqual(resolution["total_resolved"], 1)

        reopened = get_report_tab_data(tab="reopened", db=self.db, current_user=manager_1)
        self.assertNotIn("Group B", json.dumps(reopened))
        self.assertEqual(reopened["total_reopened"], 1)

        # 9. Monthly
        monthly = get_monthly_lifecycle_report(db=self.db, current_user=manager_1)
        self.assertEqual(monthly["selected_month"]["raised"], 3)
        self.assertEqual(len(monthly["table"]["items"]), 3)

        # 10. Customers tab blocked (403)
        with self.assertRaises(HTTPException) as ctx:
            get_report_tab_data(tab="customers", db=self.db, current_user=manager_1)
        self.assertEqual(ctx.exception.status_code, 403)

        # 11. Parameter tampering: unmanaged group or unmanaged agent blocked or empty
        tampered_group = get_report_tab_data(tab="incidents", group="Group B", db=self.db, current_user=manager_1)
        self.assertEqual(tampered_group["table"]["items"], [])
        tampered_agent = get_report_tab_data(tab="incidents", agent_id=str(agent_3.id), db=self.db, current_user=manager_1)
        self.assertEqual(tampered_agent["table"]["items"], [])

    def test_agent_scope_isolation_across_all_report_endpoints(self):
        group_a = self._make_group("Alpha Ops")
        group_b = self._make_group("Beta Security")
        self.db.flush()

        agent_1 = self._make_user("agent1@msp.local", "Agent One", role="agent", assignment_group_id=group_a.id)
        agent_2 = self._make_user("agent2@msp.local", "Agent Two", role="agent", assignment_group_id=group_a.id)
        self.db.flush()

        self.db.add_all([
            GroupMember(id=uuid4(), group_id=group_a.id, user_id=agent_1.id, is_deleted=False),
            GroupMember(id=uuid4(), group_id=group_a.id, user_id=agent_2.id, is_deleted=False),
        ])

        t_a1_open = self._make_ticket(
            "INC-AG-1",
            created_by=agent_1.id,
            customer_id=self.cust_test.id,
            assignment_group_id=group_a.id,
            assigned_group="Alpha Ops",
            assigned_to_id=agent_1.id,
            status="In Progress",
            category="Network",
            reopened_count=1,
            reopened_at=self.now,
        )
        t_a1_closed = self._make_ticket(
            "INC-AG-2",
            created_by=agent_2.id,
            customer_id=self.cust_test.id,
            assignment_group_id=group_a.id,
            assigned_group="Alpha Ops",
            assigned_to_id=None,
            resolved_by=agent_1.id,
            closed_by=agent_1.id,
            status="Closed",
            category="Hardware",
            resolved_at=self.now,
            closed_at=self.now,
        )
        # Other agent & other group tickets MUST NOT be visible to agent_1
        self._make_ticket(
            "INC-AG-OTHER1",
            created_by=agent_2.id,
            customer_id=self.cust_test.id,
            assignment_group_id=group_a.id,
            assigned_group="Alpha Ops",
            assigned_to_id=agent_2.id,
            status="Open",
        )
        self._make_ticket(
            "INC-AG-OTHER2",
            created_by=agent_2.id,
            customer_id=self.cust_other.id,
            assignment_group_id=group_b.id,
            assigned_group="Beta Security",
            assigned_to_id=agent_2.id,
            status="Open",
        )
        self.db.commit()

        meta = get_reports_metadata(db=self.db, current_user=agent_1)
        self.assertEqual(meta["rbac"]["reporting_role"], "agent")
        self.assertTrue(meta["rbac"]["is_agent"])
        self.assertEqual([g["name"] for g in meta["assignment_groups"]], ["Alpha Ops"])

        summary = get_reports_summary(group="All", db=self.db, current_user=agent_1)
        self.assertEqual(summary.total_tickets, 2)

        overview = get_report_tab_data(tab="overview", db=self.db, current_user=agent_1)
        self.assertEqual(overview["total_incidents"], 2)

        incidents = get_report_tab_data(tab="incidents", page_size=50, db=self.db, current_user=agent_1)
        self.assertEqual(
            {i["ticket_number"] for i in incidents["table"]["items"]},
            {t_a1_open.ticket_number, t_a1_closed.ticket_number},
        )

        # SLA tab must NOT leak Beta Security
        sla = get_report_tab_data(tab="sla", db=self.db, current_user=agent_1)
        self.assertNotIn("Beta Security", json.dumps(sla))

        categories = get_report_tab_data(tab="categories", db=self.db, current_user=agent_1)
        self.assertEqual(sum(c["total_incidents"] for c in categories["table"]), 2)

        resolution = get_report_tab_data(tab="resolution", db=self.db, current_user=agent_1)
        self.assertEqual(resolution["total_resolved"], 1)
        self.assertNotIn("Beta Security", json.dumps(resolution))

        reopened = get_report_tab_data(tab="reopened", db=self.db, current_user=agent_1)
        self.assertEqual(reopened["total_reopened"], 1)
        self.assertNotIn("Beta Security", json.dumps(reopened))

        monthly = get_monthly_lifecycle_report(db=self.db, current_user=agent_1)
        self.assertEqual(monthly["selected_month"]["raised"], 2)
        self.assertEqual(len(monthly["table"]["items"]), 2)

        # Restricted tabs blocked (403)
        for forbidden_tab in ("assignment_groups", "customers"):
            with self.assertRaises(HTTPException) as ctx:
                get_report_tab_data(tab=forbidden_tab, db=self.db, current_user=agent_1)
            self.assertEqual(ctx.exception.status_code, 403)

        # Agent parameter tampering still ignores agent_2 and cannot view agent_2 tickets
        tampered = get_report_tab_data(tab="incidents", agent_id=str(agent_2.id), db=self.db, current_user=agent_1)
        self.assertNotIn("INC-AG-OTHER1", json.dumps(tampered))
        self.assertNotIn("INC-AG-OTHER2", json.dumps(tampered))

    def test_customer_manager_and_agent_isolation(self):
        c1_group = self._make_group("C1 Helpdesk", customer_id=self.cust_test.id)
        c2_group = self._make_group("C2 Helpdesk", customer_id=self.cust_other.id)
        self.db.flush()

        cust_mgr = self._make_user(
            "cmgr@testcorp.local",
            "Cust Manager",
            role="incident_manager",
            user_type="customer",
            customer_id=self.cust_test.id,
        )
        cust_agent = self._make_user(
            "cagent@testcorp.local",
            "Cust Agent",
            role="agent",
            user_type="customer",
            customer_id=self.cust_test.id,
            assignment_group_id=c1_group.id,
        )
        c2_agent = self._make_user(
            "c2agent@other.local",
            "C2 Agent",
            role="agent",
            user_type="customer",
            customer_id=self.cust_other.id,
            assignment_group_id=c2_group.id,
        )
        self.db.flush()

        self.db.add_all([
            GroupManager(id=uuid4(), group_id=c1_group.id, manager_id=cust_mgr.id),
            GroupMember(id=uuid4(), group_id=c1_group.id, user_id=cust_agent.id, is_deleted=False),
            GroupMember(id=uuid4(), group_id=c2_group.id, user_id=c2_agent.id, is_deleted=False),
        ])

        # Ticket with assigned_group=None (tests SQL NULL trap on assigned_group != 'Pending MSP')
        t_c1_valid = self._make_ticket(
            "INC-C1-VALID",
            created_by=cust_mgr.id,
            customer_id=self.cust_test.id,
            assignment_group_id=c1_group.id,
            assigned_group=None,
            assigned_to_id=cust_agent.id,
            waiting_for_msp=False,
            status="Open",
        )
        # Escalated / waiting_for_msp tickets must stay hidden from customer manager & customer agent
        self._make_ticket(
            "INC-C1-WAITING",
            created_by=cust_mgr.id,
            customer_id=self.cust_test.id,
            assignment_group_id=c1_group.id,
            assigned_group="C1 Helpdesk",
            assigned_to_id=cust_agent.id,
            waiting_for_msp=True,
            status="Open",
        )
        self._make_ticket(
            "INC-C1-PENDING-MSP",
            created_by=cust_mgr.id,
            customer_id=self.cust_test.id,
            assignment_group_id=c1_group.id,
            assigned_group="Pending MSP",
            assigned_to_id=cust_agent.id,
            waiting_for_msp=False,
            status="Open",
        )
        # Other customer & MSP internal tickets must stay hidden even with tampered customer_id
        self._make_ticket(
            "INC-C2-OTHER",
            created_by=c2_agent.id,
            customer_id=self.cust_other.id,
            assignment_group_id=c2_group.id,
            assigned_group="C2 Helpdesk",
            assigned_to_id=c2_agent.id,
            status="Open",
        )
        self._make_ticket(
            "INC-MSP-INTERNAL",
            created_by=c2_agent.id,
            customer_id=None,
            assignment_group_id=c1_group.id,
            assigned_group="C1 Helpdesk",
            assigned_to_id=cust_agent.id,
            status="Open",
        )
        self.db.commit()

        for user in (cust_mgr, cust_agent):
            incidents = get_report_tab_data(
                tab="incidents",
                page_size=50,
                db=self.db,
                current_user=user,
            )
            self.assertEqual([i["ticket_number"] for i in incidents["table"]["items"]], [t_c1_valid.ticket_number])

            tampered = get_report_tab_data(
                tab="incidents",
                customer_id=str(self.cust_other.id),  # Tamper attempt toward cust_other
                page_size=50,
                db=self.db,
                current_user=user,
            )
            self.assertEqual(tampered["table"]["items"], [])

    def test_reports_show_actual_working_agent_for_general_incidents(self):
        from app.models.ticket import WorkNote

        msp_admin = self._make_user("msp_admin@test.local", "MSP Admin", role="msp_admin", customer_id=None)
        agent_1 = self._make_user("agent1@test.local", "Agent Alpha", role="agent", customer_id=None)
        agent_2 = self._make_user("agent2@test.local", "Agent Beta", role="agent", customer_id=None)
        requester = self._make_user("req@test.local", "End Requester", role="user", user_type="customer", customer_id=self.cust_test.id)
        group_gen = AssignmentGroup(id=uuid4(), msp_id=self.msp.id, name="General Support", owner_type="MSP", is_deleted=False)
        self.db.add(group_gen)
        self.db.flush()
        self.db.add_all([
            GroupMember(id=uuid4(), group_id=group_gen.id, user_id=agent_1.id, is_deleted=False),
            GroupMember(id=uuid4(), group_id=group_gen.id, user_id=agent_2.id, is_deleted=False),
        ])

        # Case 1: Unassigned general incident resolved by Agent Beta and closed by End Requester
        t_resolved_unassigned = self._make_ticket(
            "INC-GEN-RES",
            created_by=requester.id,
            customer_id=self.cust_test.id,
            assignment_group_id=group_gen.id,
            assigned_group="General Support",
            assigned_to_id=None,
            resolved_by=agent_2.id,
            status="Closed",
            resolved_at=self.now,
        )
        t_resolved_unassigned.closed_by = requester.id
        t_resolved_unassigned.closed_at = self.now

        # Case 2: Initially assigned to Agent Alpha, actually resolved by Agent Beta
        t_wrong_assignee = self._make_ticket(
            "INC-GEN-TAKEOVER",
            created_by=requester.id,
            customer_id=self.cust_test.id,
            assignment_group_id=group_gen.id,
            assigned_group="General Support",
            assigned_to_id=agent_1.id,
            resolved_by=agent_2.id,
            status="Resolved",
            resolved_at=self.now,
        )

        # Case 3: Active unassigned incident where Agent Alpha added internal WorkNote
        t_worknote_only = self._make_ticket(
            "INC-GEN-WORKNOTE",
            created_by=requester.id,
            customer_id=self.cust_test.id,
            assignment_group_id=group_gen.id,
            assigned_group="General Support",
            assigned_to_id=None,
            resolved_by=None,
            status="In Progress",
            reopened_count=1,
            reopened_at=self.now,
        )
        # Case 4: Truly untouched unassigned incident (updated_by requester only)
        t_unassigned = self._make_ticket(
            "INC-GEN-NEW",
            created_by=requester.id,
            customer_id=self.cust_test.id,
            assignment_group_id=group_gen.id,
            assigned_group="General Support",
            assigned_to_id=None,
            resolved_by=None,
            status="New",
        )
        t_unassigned.updated_by = requester.id
        self.db.commit()

        self.db.add(WorkNote(
            id=uuid4(),
            ticket_id=t_worknote_only.id,
            msp_id=self.msp.id,
            content="Investigating general incident",
            is_public=False,
            created_by=agent_1.id,
            is_deleted=False,
        ))
        self.db.commit()

        inc_res = get_report_tab_data(tab="incidents", page_size=50, db=self.db, current_user=msp_admin)
        inc_map = {r["ticket_number"]: r["assigned_agent"] for r in inc_res["table"]["items"]}
        self.assertEqual(inc_map["INC-GEN-RES"], "Agent Beta")
        self.assertEqual(inc_map["INC-GEN-TAKEOVER"], "Agent Beta")
        self.assertEqual(inc_map["INC-GEN-WORKNOTE"], "Agent Alpha")
        self.assertEqual(inc_map["INC-GEN-NEW"], "Unassigned")

        monthly_res = get_monthly_lifecycle_report(
            month=f"{self.now.year}-{self.now.month:02d}",
            page_size=50,
            db=self.db,
            current_user=msp_admin,
        )
        monthly_map = {r["ticket_number"]: r["agent_name"] for r in monthly_res["table"]["items"]}
        self.assertEqual(monthly_map["INC-GEN-RES"], "Agent Beta")
        self.assertEqual(monthly_map["INC-GEN-TAKEOVER"], "Agent Beta")
        self.assertEqual(monthly_map["INC-GEN-WORKNOTE"], "Agent Alpha")
        self.assertEqual(monthly_map["INC-GEN-NEW"], "Unassigned")

        bundle_res = get_monthly_lifecycle_report(
            month=f"{self.now.year}-{self.now.month:02d}",
            metric="export_bundle",
            page_size=50,
            db=self.db,
            current_user=msp_admin,
        )
        bundle_map = {r["ticket_number"]: r["agent_name"] for r in bundle_res["bundle"]["this_raised"]}
        self.assertEqual(bundle_map["INC-GEN-RES"], "Agent Beta")
        self.assertEqual(bundle_map["INC-GEN-TAKEOVER"], "Agent Beta")
        self.assertEqual(bundle_map["INC-GEN-WORKNOTE"], "Agent Alpha")

        aging_tab = get_report_tab_data(tab="aging", page_size=50, db=self.db, current_user=msp_admin)
        aging_map = {r["ticket_number"]: r["assigned_agent"] for r in aging_tab["table"]["items"]}
        self.assertEqual(aging_map["INC-GEN-WORKNOTE"], "Agent Alpha")
        self.assertEqual(aging_map["INC-GEN-NEW"], "Unassigned")

        reopen_tab = get_report_tab_data(tab="reopened", page_size=50, db=self.db, current_user=msp_admin)
        reopen_map = {r["ticket_number"]: r["agent"] for r in reopen_tab["table"]["items"]}
        self.assertEqual(reopen_map["INC-GEN-WORKNOTE"], "Agent Alpha")

        agents_tab = get_report_tab_data(tab="agents", page_size=50, db=self.db, current_user=msp_admin)
        agents_map = {r["agent"]: r for r in agents_tab["table"]}
        self.assertEqual(agents_map["Agent Beta"]["resolved"], 2)

    def test_multi_group_agent_manager_and_monthly_group_incidents(self):
        from datetime import timedelta

        grp_1 = self._make_group("Support Tier 1")
        grp_2 = self._make_group("Network Escalation")
        grp_3 = self._make_group("Cloud Operations")
        self.db.flush()

        msp_admin = self._make_user("admin.reports@msp.local", "MSP Admin", role="msp_admin")
        mgr_1 = self._make_user("mgr.t1@msp.local", "Manager Alice", role="manager", assignment_group_id=grp_1.id)
        multi_agent = self._make_user("multi.agent@msp.local", "Multi Group Agent", role="agent", assignment_group_id=grp_1.id)
        solo_agent = self._make_user("solo.agent@msp.local", "Solo Agent", role="agent", assignment_group_id=grp_2.id)
        self.db.flush()

        self.db.add_all([
            GroupManager(group_id=grp_1.id, manager_id=mgr_1.id, is_deleted=False),
            GroupMember(group_id=grp_1.id, user_id=multi_agent.id, is_deleted=False),
            GroupMember(group_id=grp_2.id, user_id=multi_agent.id, is_deleted=False),
            GroupMember(group_id=grp_3.id, user_id=multi_agent.id, is_deleted=False),
            GroupMember(group_id=grp_2.id, user_id=solo_agent.id, is_deleted=False),
        ])

        ist_offset = timedelta(hours=5, minutes=30)
        now_ist = datetime.utcnow() + ist_offset
        curr_month_start_utc = now_ist.replace(day=1, hour=0, minute=0, second=0, microsecond=0) - ist_offset
        prev_month_mid_utc = curr_month_start_utc - timedelta(days=10)
        two_months_ago_utc = curr_month_start_utc - timedelta(days=45)
        curr_month_dt = curr_month_start_utc + timedelta(hours=6)

        # Previous month closed ticket in grp_1
        t_prev_closed = Ticket(
            id=uuid4(),
            ticket_number="INC-PREV-G1",
            title="Prev Month Closed G1",
            description="Prev closed",
            priority="P2 - High",
            status="Closed",
            msp_id=self.msp.id,
            assignment_group_id=grp_1.id,
            assigned_group=grp_1.name,
            assigned_to_id=multi_agent.id,
            created_at=prev_month_mid_utc - timedelta(days=2),
            resolved_at=prev_month_mid_utc,
            closed_at=prev_month_mid_utc,
            updated_at=prev_month_mid_utc,
            is_deleted=False,
        )
        # Older ticket resolved during previous month by grp_1
        t_older_res_prev = Ticket(
            id=uuid4(),
            ticket_number="INC-OLD-RES-PREV",
            title="Older Ticket Resolved Prev Month",
            description="Older",
            priority="P3 - Moderate",
            status="Resolved",
            msp_id=self.msp.id,
            assignment_group_id=grp_1.id,
            assigned_group=grp_1.name,
            assigned_to_id=multi_agent.id,
            created_at=two_months_ago_utc,
            resolved_at=prev_month_mid_utc,
            updated_at=prev_month_mid_utc,
            is_deleted=False,
        )
        # Current month active ticket in grp_1
        t_curr = Ticket(
            id=uuid4(),
            ticket_number="INC-CURR-G1",
            title="Current Month Incident G1",
            description="Curr",
            priority="P1 - Critical",
            status="In Progress",
            msp_id=self.msp.id,
            assignment_group_id=grp_1.id,
            assigned_group=grp_1.name,
            assigned_to_id=multi_agent.id,
            created_at=curr_month_dt,
            updated_at=curr_month_dt,
            is_deleted=False,
        )
        # Ticket in grp_2 must not leak when grp_1 is selected
        t_g2 = Ticket(
            id=uuid4(),
            ticket_number="INC-G2-ONLY",
            title="Group 2 Only",
            description="G2",
            priority="P4 - Low",
            status="New",
            msp_id=self.msp.id,
            assignment_group_id=grp_2.id,
            assigned_group=grp_2.name,
            assigned_to_id=solo_agent.id,
            created_at=curr_month_dt,
            updated_at=curr_month_dt,
            is_deleted=False,
        )
        self.db.add_all([t_prev_closed, t_older_res_prev, t_curr, t_g2])
        self.db.commit()

        # 1. Agents tab displays all 3 support groups for multi_agent
        agents_tab = get_report_tab_data(tab="agents", page_size=50, db=self.db, current_user=msp_admin)
        agents_map = {r["agent"]: r for r in agents_tab["table"]}
        self.assertEqual(
            set(agents_map["Multi Group Agent"]["assignment_groups"]),
            {"Support Tier 1", "Network Escalation", "Cloud Operations"},
        )
        self.assertIn("Support Tier 1", agents_map["Multi Group Agent"]["assignment_group"])
        self.assertIn("Network Escalation", agents_map["Multi Group Agent"]["assignment_group"])
        self.assertIn("Cloud Operations", agents_map["Multi Group Agent"]["assignment_group"])

        # Agent's own profile in reports also includes all 3 groups
        agent_overview = get_report_tab_data(tab="overview", db=self.db, current_user=multi_agent)
        self.assertEqual(
            set(agent_overview["current_user_profile"]["assignment_groups"]),
            {"Support Tier 1", "Network Escalation", "Cloud Operations"},
        )

        # 2. Assignment Groups tab returns Manager & Agent details for each group
        ag_all = get_report_tab_data(tab="assignment_groups", db=self.db, current_user=msp_admin)
        ag_rows = {r["assignment_group"]: r for r in ag_all["table"]}
        self.assertEqual(ag_rows["Support Tier 1"]["manager_name"], "Manager Alice")
        self.assertEqual([a["name"] for a in ag_rows["Support Tier 1"]["agents"]], ["Multi Group Agent"])
        self.assertEqual({a["name"] for a in ag_rows["Network Escalation"]["agents"]}, {"Multi Group Agent", "Solo Agent"})

        # 3 & 4. Selecting support group returns Previous Month & Current Month incidents handled by that group
        ag_g1 = get_report_tab_data(tab="assignment_groups", group="Support Tier 1", db=self.db, current_user=msp_admin)
        prev_nums = {i["ticket_number"] for i in ag_g1["previous_month_incidents"]}
        curr_nums = {i["ticket_number"] for i in ag_g1["current_month_incidents"]}
        self.assertEqual(prev_nums, {"INC-PREV-G1", "INC-OLD-RES-PREV"})
        self.assertEqual(curr_nums, {"INC-CURR-G1"})

        # Global date_range=last_month + group also includes handled tickets (including older ticket resolved in prev month)
        inc_prev = get_report_tab_data(tab="incidents", group="Support Tier 1", date_range="last_month", page_size=50, db=self.db, current_user=msp_admin)
        self.assertEqual({i["ticket_number"] for i in inc_prev["table"]["items"]}, {"INC-PREV-G1", "INC-OLD-RES-PREV"})

    def test_hidden_problem_and_unrecognized_roles_resolve_to_end_user(self):
        from app.modules.reports.api import resolve_reporting_role

        for role_val in (
            "problem_manager",
            "problem_agent",
            "problem_agent_l1",
            "problem_agent_l2",
            "problem",
            "issue",
            "unknown_role",
        ):
            msp_u = self._make_user(f"msp_{role_val}@test.local", "MSP Hidden Role", role=role_val)
            cust_u = self._make_user(
                f"cust_{role_val}@test.local",
                "Cust Hidden Role",
                role=role_val,
                user_type="customer",
                customer_id=self.cust_test.id,
            )
            self.assertEqual(resolve_reporting_role(msp_u, self.db), "end_user")
            self.assertEqual(resolve_reporting_role(cust_u, self.db), "end_user")

    def test_assignment_groups_backlog_separates_from_load_and_computes_avg_duration(self):
        from datetime import timedelta
        from app.modules.reports.api import get_report_tab_data, format_duration_str

        self.assertEqual(format_duration_str(0.5), "30s")
        self.assertEqual(format_duration_str(90.0), "1h 30m")

        msp_admin = self._make_user("admin.ag@msp.local", "MSP Admin AG", role="msp_admin")
        grp_alpha = self._make_group("Alpha Ops")
        now_utc = datetime.utcnow()

        # 2 resolved tickets (time_spent=0 so fallback resolved_at - created_at = 30m/90m applies) + 1 Reopened active backlog
        t1 = self._make_ticket("INC-AG-1", msp_admin.id, assignment_group_id=grp_alpha.id, status="Resolved")
        t1.created_at = now_utc - timedelta(minutes=30)
        t1.resolved_at = now_utc
        t1.time_spent = 0
        t2 = self._make_ticket("INC-AG-2", msp_admin.id, assignment_group_id=grp_alpha.id, status="Closed")
        t2.created_at = now_utc - timedelta(minutes=90)
        t2.closed_at = now_utc
        t2.time_spent = 0
        t3 = self._make_ticket("INC-AG-3", msp_admin.id, assignment_group_id=grp_alpha.id, status="Reopened")
        t3.created_at = now_utc - timedelta(minutes=10)
        self.db.commit()

        ag_data = get_report_tab_data(tab="assignment_groups", db=self.db, current_user=msp_admin)
        load_map = {r["name"]: r["count"] for r in ag_data["group_load"]}
        backlog_map = {r["name"]: r["count"] for r in ag_data["group_backlog"]}
        res_map = {r["name"]: r for r in ag_data["group_resolution"]}

        # Total load = 3 (Resolved + Closed + Reopened), Active Backlog = 1 (only Reopened)
        self.assertEqual(load_map["Alpha Ops"], 3)
        self.assertEqual(backlog_map["Alpha Ops"], 1)
        self.assertEqual(res_map["Alpha Ops"]["formatted"], "1h")
        self.assertAlmostEqual(res_map["Alpha Ops"]["avg_minutes"], 60.0, delta=1.0)

    def test_reports_zero_sla_compliance_when_only_closed_incidents(self):
        from app.modules.reports.api import get_report_tab_data, get_reports_summary

        msp_admin = self._make_user("admin.closed@msp.local", "MSP Admin Closed", role="msp_admin")
        t1 = self._make_ticket("INC-CL-1", msp_admin.id, status="Closed", closed_at=self.now)
        t1.response_breached = True
        t2 = self._make_ticket("INC-CL-2", msp_admin.id, status="Closed", closed_at=self.now)
        self.db.commit()

        summary = get_reports_summary(db=self.db, current_user=msp_admin)
        self.assertEqual(summary.sla_compliance_rate, 0.0)
        self.assertEqual(summary.resp_compliance_rate, 0.0)
        self.assertEqual(summary.res_compliance_rate, 0.0)

        ov = get_report_tab_data(tab="overview", db=self.db, current_user=msp_admin)
        self.assertEqual(ov["sla_compliance_rate"], 0.0)
        self.assertEqual(ov["resp_compliance_rate"], 0.0)
        self.assertEqual(ov["res_compliance_rate"], 0.0)

        sla = get_report_tab_data(tab="sla", db=self.db, current_user=msp_admin)
        self.assertEqual(sla["compliance_rate"], 0.0)
        self.assertEqual(sla["response_sla"]["compliance_rate"], 0.0)
        self.assertEqual(sla["resolution_sla"]["compliance_rate"], 0.0)

    def test_manager_sees_escalated_incidents_from_managed_group(self):
        grp_l1 = self._make_group("L1 Helpdesk")
        grp_msp = self._make_group("MSP Escalation Tier")
        grp_other = self._make_group("Other Unmanaged")
        self.db.flush()

        mgr_l1 = self._make_user("mgr.l1@msp.local", "L1 Manager", role="incident_manager", user_type="msp_staff")
        mgr_other = self._make_user("mgr.other@msp.local", "Other Manager", role="incident_manager", user_type="msp_staff")
        ag_l1 = self._make_user("ag.l1@msp.local", "L1 Agent", role="agent", user_type="msp_staff", assignment_group_id=grp_l1.id)
        self.db.flush()
        self.db.add_all([
            GroupManager(id=uuid4(), group_id=grp_l1.id, manager_id=mgr_l1.id),
            GroupManager(id=uuid4(), group_id=grp_other.id, manager_id=mgr_other.id),
            GroupMember(id=uuid4(), group_id=grp_l1.id, user_id=ag_l1.id, is_deleted=False),
        ])

        t_esc = self._make_ticket(
            "INC-ESC-MGR-1",
            created_by=ag_l1.id,
            assignment_group_id=grp_msp.id,
            assigned_group="MSP Escalation Tier",
            assigned_to_id=ag_l1.id,
            status="Pending MSP",
            waiting_for_msp=True,
        )
        t_esc.previous_assignment_group_id = grp_l1.id
        t_esc.is_escalated = True
        t_esc.escalated_at = self.now
        self.db.commit()

        ag_inc = get_report_tab_data(tab="incidents", page_size=50, db=self.db, current_user=ag_l1)
        mgr_inc = get_report_tab_data(tab="incidents", page_size=50, db=self.db, current_user=mgr_l1)
        other_inc = get_report_tab_data(tab="incidents", page_size=50, db=self.db, current_user=mgr_other)

        self.assertEqual([i["ticket_number"] for i in ag_inc["table"]["items"]], ["INC-ESC-MGR-1"])
        self.assertEqual([i["ticket_number"] for i in mgr_inc["table"]["items"]], ["INC-ESC-MGR-1"])
        self.assertEqual(other_inc["table"]["items"], [])


if __name__ == "__main__":
    unittest.main()
