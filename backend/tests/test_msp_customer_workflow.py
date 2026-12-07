import unittest
from unittest.mock import patch
from datetime import datetime, timedelta
from uuid import uuid4
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

import app.db.base
from app.db.base_class import Base
from app.models.user import User
from app.models.customer import Customer
from app.models.msp import MSP
from app.models.assignment_group import AssignmentGroup
from app.models.ticket import Ticket
from app.models.escalation_rule import EscalationRule
from app.modules.incident.service import incident_service, is_ticket_msp_escalated
from app.modules.incident.repository import incident_repo
from app.services.escalation_engine import evaluate_escalation_rules
from app.modules.incident.schemas import TicketCommentCreate, IncidentCreate, TicketEscalateRequest

class TestMspCustomerWorkflow(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine("sqlite:///:memory:")
        self.Session = sessionmaker(bind=self.engine)
        Base.metadata.create_all(bind=self.engine)
        self.db = self.Session()

        # Create MSP
        self.msp = MSP(id=uuid4(), name="Test MSP", code="TMSP", domain="msp.test", is_active=True)
        self.db.add(self.msp)

        # Create Customer with Internal Support = TRUE
        self.cust_internal = Customer(
            id=uuid4(),
            msp_id=self.msp.id,
            name="Acme Corp",
            code="ACME",
            support_team_available=True,
            is_active=True
        )
        self.db.add(self.cust_internal)

        # Create Customer with Internal Support = FALSE
        self.cust_direct_msp = Customer(
            id=uuid4(),
            msp_id=self.msp.id,
            name="Beta Corp",
            code="BETA",
            support_team_available=False,
            is_active=True
        )
        self.db.add(self.cust_direct_msp)

        # Create Groups
        self.cust_group = AssignmentGroup(
            id=uuid4(),
            name="Acme Internal IT L1",
            owner_type="CUSTOMER",
            customer_id=self.cust_internal.id,
            msp_id=self.msp.id,
            is_active=True,
            assignment_method="Round Robin"
        )
        self.cust_l2_group = AssignmentGroup(
            id=uuid4(),
            name="Acme Internal IT L2",
            owner_type="CUSTOMER",
            customer_id=self.cust_internal.id,
            msp_id=self.msp.id,
            is_active=True,
            assignment_method="Round Robin"
        )
        self.msp_group = AssignmentGroup(
            id=uuid4(),
            name="MSP Global NOC",
            owner_type="MSP",
            customer_id=None,
            msp_id=self.msp.id,
            is_active=True,
            assignment_method="Round Robin"
        )
        self.db.add_all([self.cust_group, self.cust_l2_group, self.msp_group])

        # Create Users
        self.cust_requester = User(
            id=uuid4(),
            email=f"user-{uuid4().hex[:6]}@acme.com",
            full_name="Acme EndUser",
            role="user",
            customer_id=self.cust_internal.id,
            msp_id=self.msp.id,
            is_active=True
        )
        self.cust_direct_requester = User(
            id=uuid4(),
            email=f"user-{uuid4().hex[:6]}@beta.com",
            full_name="Beta EndUser",
            role="user",
            customer_id=self.cust_direct_msp.id,
            msp_id=self.msp.id,
            is_active=True
        )
        self.cust_admin = User(
            id=uuid4(),
            email=f"admin-{uuid4().hex[:6]}@acme.com",
            full_name="Acme Admin",
            role="customer_admin",
            customer_id=self.cust_internal.id,
            msp_id=self.msp.id,
            is_active=True
        )
        self.msp_agent = User(
            id=uuid4(),
            email=f"agent-{uuid4().hex[:6]}@msp.com",
            full_name="MSP Agent",
            role="agent",
            customer_id=None,
            msp_id=self.msp.id,
            is_active=True
        )
        self.db.add_all([self.cust_requester, self.cust_direct_requester, self.cust_admin, self.msp_agent])
        self.db.commit()

    def tearDown(self):
        self.db.close()

    @patch.object(incident_service, "_generate_ticket_number", return_value="INC-TEST-001")
    def test_customer_internal_support_enabled_no_rule_match_stays_in_customer(self, mock_num):
        """When internal support is enabled and no routing rule matches, ticket stays in Customer General Queue and never routes to MSP."""
        payload = IncidentCreate(
            title="Laptop Screen Broken",
            description="Display flicker",
            category="Hardware",
            impact="Low",
            urgency="Low",
            customer_id=self.cust_internal.id,
            created_by_user_id=self.cust_requester.id
        )
        ticket = incident_service.create_incident(self.db, payload, user_id=self.cust_requester.id)
        self.assertEqual(ticket.support_team_available, True)
        self.assertEqual(ticket.waiting_for_msp, False)
        self.assertIn("Customer", ticket.current_owner)
        self.assertNotIn("MSP", ticket.current_owner)

    @patch.object(incident_service, "_generate_ticket_number", return_value="INC-TEST-002")
    def test_customer_internal_support_disabled_routes_directly_to_msp(self, mock_num):
        """When internal support is disabled, ticket routes directly into MSP ownership."""
        payload = IncidentCreate(
            title="Server down",
            description="Beta server is unreachable",
            category="Server",
            impact="High",
            urgency="High",
            customer_id=self.cust_direct_msp.id,
            created_by_user_id=self.cust_direct_requester.id
        )
        ticket = incident_service.create_incident(self.db, payload, user_id=self.cust_direct_requester.id)
        self.assertEqual(ticket.support_team_available, False)
        self.assertEqual(ticket.waiting_for_msp, True)
        self.assertIn("MSP", ticket.current_owner)

    def test_manual_escalate_to_msp_validation(self):
        """Escalate to MSP requires authorized role and rejects tickets already owned by MSP."""
        from fastapi import HTTPException
        # Ticket already MSP-owned
        ticket_msp = Ticket(
            id=uuid4(),
            ticket_number="INC-MSP-1",
            title="Direct MSP ticket",
            description="Test MSP ticket description",
            category="General IT",
            customer_id=self.cust_direct_msp.id,
            msp_id=self.msp.id,
            support_team_available=False,
            waiting_for_msp=True,
            current_owner="MSP (General)",
            status="New"
        )
        self.db.add(ticket_msp)
        self.db.commit()

        # Attempt to escalate already MSP ticket should fail
        req = TicketEscalateRequest(reason="Escalating issue to MSP tier")
        with self.assertRaises(HTTPException) as ctx:
            incident_service.escalate_ticket(self.db, ticket_msp.id, req, self.cust_admin)
        self.assertEqual(ctx.exception.status_code, 400)

    def test_rfi_auto_resume_on_requester_reply(self):
        """When ticket is 'Waiting for Customer', requester reply auto-resumes ticket to 'In Progress'."""
        ticket = Ticket(
            id=uuid4(),
            ticket_number="INC-RFI-1",
            title="Need info ticket",
            description="Needs info description",
            category="Hardware",
            customer_id=self.cust_internal.id,
            msp_id=self.msp.id,
            support_team_available=True,
            waiting_for_msp=False,
            current_owner="Customer (Acme Internal IT L1)",
            status="Waiting for Customer",
            sla_paused_at=datetime.utcnow(),
            total_paused_seconds=0,
            requester_id=self.cust_requester.id
        )
        self.db.add(ticket)
        self.db.commit()

        comment_payload = TicketCommentCreate(
            content="Here is the serial number requested: SN-998877",
            is_internal=False
        )
        incident_service.add_comment(self.db, ticket.id, comment_payload, self.cust_requester)
        self.db.refresh(ticket)

        self.assertEqual(ticket.status, "In Progress")
        self.assertIsNone(ticket.sla_paused_at)

    def test_customer_internal_escalation_stays_strictly_in_customer(self):
        """When customer side group triggers an escalation rule to an internal group (L1 -> L2):
        1. Target group is updated to Customer L2.
        2. Ticket remains strictly customer-owned (waiting_for_msp = False, current_owner = Customer (...)).
        3. is_ticket_msp_escalated is False.
        4. MSP queue queries (waiting_for_msp=True) do NOT return this ticket.
        5. Customer queue queries (waiting_for_msp=False) DO return this ticket.
        """
        # Create ticket in Customer L1 group
        now = datetime.utcnow()
        ticket = Ticket(
            id=uuid4(),
            ticket_number="INC-INT-ESC-1",
            title="Internal Escalation Test",
            description="L1 ticket needing L2 internal escalation",
            category="Software",
            priority="P2 - High",
            customer_id=self.cust_internal.id,
            msp_id=self.msp.id,
            support_team_available=True,
            waiting_for_msp=False,
            is_escalated=False,
            assignment_group_id=self.cust_group.id,
            assigned_group=self.cust_group.name,
            current_owner=f"Customer ({self.cust_group.name})",
            status="New",
            created_at=now - timedelta(hours=3),
            group_assigned_at=now - timedelta(hours=3)
        )
        self.db.add(ticket)

        # Create Customer Internal Escalation Rule: if in L1 group for > 60 mins -> transfer to L2 group
        rule = EscalationRule(
            id=uuid4(),
            name="Acme L1 to L2 Escalation",
            customer_id=self.cust_internal.id,
            msp_id=self.msp.id,
            source_group_id=self.cust_group.id,
            target_group_id=self.cust_l2_group.id,
            trigger_type="unassigned_time",
            trigger_value=60,
            priority="All",
            category="*",
            is_active=True,
            created_at=now - timedelta(days=1)
        )
        self.db.add(rule)
        self.db.commit()

        # Run escalation engine
        evaluate_escalation_rules(self.db)
        self.db.refresh(ticket)

        # 1. Group transferred to Customer L2
        self.assertEqual(ticket.assignment_group_id, self.cust_l2_group.id)
        self.assertEqual(ticket.assigned_group, self.cust_l2_group.name)

        # 2. Must remain in Customer ownership, NEVER MSP
        self.assertEqual(ticket.waiting_for_msp, False)
        self.assertEqual(ticket.is_escalated, False)
        self.assertEqual(ticket.current_owner, f"Customer ({self.cust_l2_group.name})")

        # 3. is_ticket_msp_escalated MUST be False
        self.assertFalse(is_ticket_msp_escalated(ticket))

        # 4. MSP queue queries (via get_paginated with waiting_for_msp=True) MUST NOT see this ticket
        msp_items, total_msp, _ = incident_repo.get_paginated(self.db, waiting_for_msp=True, msp_id=self.msp.id)
        msp_ids = [t.id for t in msp_items]
        self.assertNotIn(ticket.id, msp_ids, "Internal customer escalated ticket must NEVER appear on MSP side!")

        # 5. Customer queue queries (via get_paginated with waiting_for_msp=False) MUST see this ticket
        cust_items, total_cust, _ = incident_repo.get_paginated(self.db, waiting_for_msp=False, customer_id=self.cust_internal.id)
        cust_ids = [t.id for t in cust_items]
        self.assertIn(ticket.id, cust_ids, "Internal customer escalated ticket MUST appear on Customer side!")

    @patch.object(incident_service, "_generate_ticket_number", side_effect=["INC-SLA-001", "INC-SLA-002"])
    def test_customer_internal_support_enabled_applies_configured_sla(self, mock_num):
        """Customer with internal support enabled + SLA configured gets active SLA on customer-side incident creation."""
        from app.models.sla import SLA
        from app.modules.incident.api import _calculate_ticket_slas
        from app.modules.incident.schemas import IncidentCreate

        # 1. MSP-assigned SLA contract tier (no customer-specific SLA override rows)
        msp_gold = SLA(
            id=uuid4(),
            name="Enterprise Gold - P2",
            tier_name="Enterprise Gold",
            priority="P2 - High",
            response_time_minutes=15,
            resolution_time_minutes=120,
            business_hours_mode="24x7",
            msp_id=self.msp.id,
            customer_id=None,
        )
        self.db.add(msp_gold)
        self.cust_internal.sla_contract = "Enterprise Gold"
        self.cust_internal.support_team_available = True
        self.db.commit()

        ticket_in = IncidentCreate(
            title="Customer internal SLA check",
            description="Testing SLA assignment when internal support is enabled",
            category="Software",
            impact="High",
            urgency="Medium",
            priority="P2 - High",
        )
        created = incident_service.create_incident(self.db, ticket_in, user_id=self.cust_requester.id)
        self.assertTrue(created.support_team_available)
        self.assertFalse(created.waiting_for_msp)
        self.assertEqual(created.sla_id, msp_gold.id)
        self.assertIsNotNone(created.response_sla_due)
        self.assertIsNotNone(created.resolution_sla_due)

        resp_sla, res_sla, _, _, _ = _calculate_ticket_slas(created, db=self.db)
        self.assertIsNotNone(resp_sla)
        self.assertIsNotNone(res_sla)

        # 2. Customer-specific SLA overrides MSP tier even if sla_contract was "None"
        cust_sla = SLA(
            id=uuid4(),
            name="Cust Override - P2",
            tier_name="Cust Override",
            priority="P2 - High",
            response_time_minutes=10,
            resolution_time_minutes=60,
            business_hours_mode="24x7",
            msp_id=self.msp.id,
            customer_id=self.cust_internal.id,
        )
        self.cust_internal.sla_contract = "None"
        self.db.add(cust_sla)
        self.db.commit()

        created_override = incident_service.create_incident(self.db, ticket_in, user_id=self.cust_requester.id)
        self.assertEqual(created_override.sla_id, cust_sla.id)
        self.assertIsNotNone(created_override.response_sla_due)
        self.assertIsNotNone(created_override.resolution_sla_due)


if __name__ == "__main__":
    unittest.main()
