import unittest
from datetime import datetime, timedelta
from uuid import uuid4

from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.db.base import Base
from app.models.assignment_group import AssignmentGroup
from app.models.customer import Customer
from app.models.msp import MSP
from app.models.ticket import Ticket
from app.models.user import User
from app.modules.incident.api import _calculate_ticket_slas
from app.modules.incident.repository import incident_repo
from app.modules.incident.schemas import IncidentUpdate, TicketHoldRequest, TicketRequestInfoRequest
from app.modules.incident.service import incident_service
from app.services.escalation_engine import evaluate_sla_warnings_and_breaches


class TestStatusHoldPauseAndSLAFilters(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine("sqlite:///:memory:", connect_args={"check_same_thread": False})
        Base.metadata.create_all(bind=self.engine)
        SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=self.engine)
        self.db = SessionLocal()
        self.now = datetime.utcnow()

        self.msp = MSP(id=uuid4(), name="Primary MSP", code="PMSP", domain="pmsp.local", is_active=True)
        self.db.add(self.msp)

        self.customer = Customer(id=uuid4(), msp_id=self.msp.id, name="Acme Corp", code="ACME", is_active=True)
        self.db.add(self.customer)

        self.group = AssignmentGroup(
            id=uuid4(), name="Support", owner_type="MSP", msp_id=self.msp.id, is_active=True, is_deleted=False
        )
        self.db.add(self.group)

        self.agent = User(
            id=uuid4(),
            email="agent@pmsp.local",
            full_name="Agent",
            hashed_password="x",
            role="msp_admin",
            user_type="msp_staff",
            msp_id=self.msp.id,
            assignment_group_id=self.group.id,
            is_active=True,
            is_superuser=True,
        )
        self.db.add(self.agent)
        self.db.commit()

    def tearDown(self):
        self.db.close()
        Base.metadata.drop_all(bind=self.engine)

    def _make_ticket(self, num, status="In Progress", sla_paused=False, due_offset_mins=60, res_breached=False):
        t = Ticket(
            id=uuid4(),
            ticket_number=num,
            title=f"Title {num}",
            description="desc",
            priority="P2 - High",
            status=status,
            msp_id=self.msp.id,
            customer_id=self.customer.id,
            requester_id=self.agent.id,
            created_by=self.agent.id,
            assigned_to_id=self.agent.id,
            assignment_group_id=self.group.id,
            assigned_group=self.group.name,
            waiting_for_msp=True,
            sla_paused=sla_paused,
            sla_paused_at=(self.now - timedelta(minutes=15)) if sla_paused else None,
            response_sla_start=self.now - timedelta(hours=2),
            resolution_sla_start=self.now - timedelta(hours=2),
            response_sla_due=self.now - timedelta(hours=1),
            resolution_sla_due=self.now + timedelta(minutes=due_offset_mins),
            resolution_breached=res_breached,
            created_at=self.now - timedelta(hours=2),
        )
        self.db.add(t)
        return t

    def test_on_hold_and_waiting_for_customer_status_filters_are_strictly_separate(self):
        t_hold = self._make_ticket("INC-HOLD", status="On Hold", sla_paused=False)
        t_wait = self._make_ticket("INC-WAIT", status="Waiting for Customer", sla_paused=True)
        t_prog_paused = self._make_ticket("INC-PROG-PAUSED", status="In Progress", sla_paused=True)
        self.db.commit()

        hold_items, _, _ = incident_repo.get_paginated(self.db, msp_id=self.msp.id, status="On Hold")
        self.assertEqual([i.ticket_number for i in hold_items], [t_hold.ticket_number])

        wait_items, _, _ = incident_repo.get_paginated(self.db, msp_id=self.msp.id, status="Waiting for Customer")
        self.assertEqual([i.ticket_number for i in wait_items], [t_wait.ticket_number])

        # Status filter works on Ticket.status, not SLA pause state
        prog_items, _, _ = incident_repo.get_paginated(self.db, msp_id=self.msp.id, status="In Progress")
        self.assertEqual([i.ticket_number for i in prog_items], [t_prog_paused.ticket_number])

    def test_hold_and_waiting_for_customer_pause_sla_and_resume_accumulates(self):
        ticket = self._make_ticket("INC-PAUSE-FLOW", status="In Progress", sla_paused=False)
        self.db.commit()

        incident_service.put_on_hold(
            self.db, ticket.id, TicketHoldRequest(hold_reason="Awaiting patch"), self.agent
        )
        self.db.refresh(ticket)
        self.assertEqual(ticket.status, "On Hold")
        self.assertTrue(ticket.sla_paused)
        self.assertIsNotNone(ticket.sla_paused_at)
        _, res_sla, _, _, _ = _calculate_ticket_slas(ticket, db=self.db)
        self.assertEqual(res_sla.status, "paused")

        # Simulate 5 mins paused then transition to Request Info
        ticket.sla_paused_at = datetime.utcnow() - timedelta(minutes=5)
        self.db.commit()
        incident_service.request_info(
            self.db, ticket.id, TicketRequestInfoRequest(message="Please share logs"), self.agent
        )
        self.db.refresh(ticket)
        self.assertEqual(ticket.status, "Waiting for Customer")
        self.assertTrue(ticket.sla_paused)
        self.assertGreaterEqual(ticket.total_paused_seconds or 0, 295)
        _, res_sla2, _, _, _ = _calculate_ticket_slas(ticket, db=self.db)
        self.assertEqual(res_sla2.status, "paused")

        # Direct update_incident status resume clears sla_paused and saves paused seconds
        ticket.sla_paused_at = datetime.utcnow() - timedelta(minutes=2)
        self.db.commit()
        updated = incident_service.update_incident(
            self.db, ticket.id, IncidentUpdate(status="In Progress"), user_id=self.agent.id
        )
        self.assertFalse(updated.sla_paused)
        self.assertIsNone(updated.sla_paused_at)
        self.assertGreaterEqual(updated.total_paused_seconds or 0, 410)

        # Even if sla_paused flag was missed, Waiting for Customer / On Hold must not trigger breach warnings
        t_hold_unflagged = self._make_ticket("INC-HOLD-WARN", status="On Hold", sla_paused=False, due_offset_mins=-10)
        self.db.commit()
        res = evaluate_sla_warnings_and_breaches(self.db)
        self.assertEqual(res["breaches_sent"], 0)
        self.db.refresh(t_hold_unflagged)
        self.assertFalse(t_hold_unflagged.resolution_breached)

    def test_resolution_sla_breached_filter_excludes_paused_incidents(self):
        t_breached = self._make_ticket("INC-BR-ACT", status="In Progress", sla_paused=False, due_offset_mins=-30, res_breached=True)
        t_wait_paused = self._make_ticket("INC-WAIT-PAUSED", status="Waiting for Customer", sla_paused=True, due_offset_mins=-30, res_breached=True)
        t_hold_paused = self._make_ticket("INC-HOLD-PAUSED", status="On Hold", sla_paused=True, due_offset_mins=-30, res_breached=False)
        self.db.commit()

        breached_items, _, _ = incident_repo.get_paginated(self.db, msp_id=self.msp.id, resolution_sla="breached")
        self.assertEqual([i.ticket_number for i in breached_items], [t_breached.ticket_number])

        paused_items, _, _ = incident_repo.get_paginated(self.db, msp_id=self.msp.id, resolution_sla="paused")
        self.assertEqual(
            {i.ticket_number for i in paused_items},
            {t_wait_paused.ticket_number, t_hold_paused.ticket_number},
        )


if __name__ == "__main__":
    unittest.main()
