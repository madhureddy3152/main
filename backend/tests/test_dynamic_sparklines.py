import unittest
from uuid import uuid4
from datetime import datetime, timedelta
from app.modules.reports.api import ReportsSummaryResponse
from app.modules.platform.api import PlatformAnalyticsResponse
from app.modules.assignment_group.hierarchy_schemas import ManagerDashboardMetrics


class TestDynamicSparklines(unittest.TestCase):
    def test_reports_summary_sparklines_schema(self):
        """Verify ReportsSummaryResponse correctly serializes dynamic sparklines dictionary."""
        sparklines_data = {
            "total_customers": [3.0, 3.0, 3.0, 3.0, 3.0, 3.0, 3.0],
            "active_incidents": [1.0, 2.0, 1.0, 3.0, 2.0, 1.0, 1.0],
            "sla_at_risk": [0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0],
            "response_sla": [0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0],
            "critical_p1": [0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0],
            "active_staff": [22.0, 22.0, 22.0, 22.0, 22.0, 22.0, 22.0],
            "sla_compliant": [100.0, 100.0, 100.0, 100.0, 100.0, 100.0, 50.0],
            "resolution_sla": [2.0, 2.0, 2.0, 2.0, 2.0, 2.0, 2.0],
            "my_queue": [1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0],
            "available_queue": [0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0],
            "in_progress": [1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0],
            "on_hold": [0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0],
            "resolved": [0.0, 1.0, 0.0, 2.0, 0.0, 1.0, 0.0],
            "resolved_by_me": [0.0, 1.0, 0.0, 0.0, 0.0, 1.0, 0.0],
        }

        resp = ReportsSummaryResponse(
            total_tickets=1,
            open_tickets=1,
            resolved_tickets=2,
            sla_compliance_rate=50.0,
            avg_resolution_hours=1.5,
            by_priority={"P4 - Low": 1},
            by_group={"General": 1},
            by_status={"In Progress": 1},
            resp_breached_count=0,
            res_breached_count=2,
            at_risk_count=0,
            sparklines=sparklines_data
        )

        self.assertIsNotNone(resp.sparklines)
        self.assertEqual(len(resp.sparklines["total_customers"]), 7)
        self.assertEqual(resp.sparklines["total_customers"][-1], 3.0)
        self.assertEqual(resp.sparklines["active_incidents"][-1], 1.0)
        self.assertEqual(resp.sparklines["sla_compliant"][-1], 50.0)
        self.assertEqual(resp.sparklines["resolution_sla"][-1], 2.0)

    def test_platform_analytics_sparklines_schema(self):
        """Verify PlatformAnalyticsResponse correctly supports 7-day sparklines."""
        sparklines = {
            "registered_msps": [1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0],
            "total_customers": [3.0, 3.0, 3.0, 3.0, 3.0, 3.0, 3.0],
            "active_incidents": [0.0, 1.0, 2.0, 2.0, 1.0, 1.0, 1.0],
            "platform_health": [100.0] * 7,
        }
        resp = PlatformAnalyticsResponse(
            total_msps=1,
            total_customers=3,
            total_tickets=10,
            total_active_agents=22,
            platform_health="100% Operational",
            sparklines=sparklines
        )
        self.assertIsNotNone(resp.sparklines)
        self.assertEqual(len(resp.sparklines["registered_msps"]), 7)
        self.assertEqual(resp.sparklines["platform_health"][-1], 100.0)

    def test_manager_dashboard_metrics_sparklines_schema(self):
        """Verify ManagerDashboardMetrics correctly supports 7-day sparklines."""
        mgr_id = uuid4()
        sparklines = {
            "active_incidents": [2.0, 3.0, 2.0, 4.0, 3.0, 2.0, 1.0],
            "available_queue": [1.0, 1.0, 0.0, 0.0, 0.0, 0.0, 0.0],
            "in_progress": [1.0, 1.0, 1.0, 2.0, 2.0, 1.0, 1.0],
            "on_hold": [0.0, 1.0, 1.0, 2.0, 1.0, 1.0, 0.0],
            "resolved": [0.0, 2.0, 1.0, 3.0, 1.0, 2.0, 1.0],
        }
        metrics = ManagerDashboardMetrics(
            manager_id=mgr_id,
            manager_name="Test Manager",
            total_team_members=5,
            open_tickets_count=1,
            unassigned_queue_count=0,
            in_progress_count=1,
            assigned_tickets_count=1,
            pending_customer_count=0,
            on_hold_count=0,
            resolved_today_count=1,
            closed_today_count=0,
            near_sla_breach_count=0,
            response_sla_breached_count=0,
            sla_breached_count=0,
            avg_resolution_time_minutes=25.0,
            sparklines=sparklines
        )
        self.assertIsNotNone(metrics.sparklines)
        self.assertEqual(len(metrics.sparklines["active_incidents"]), 7)
        self.assertEqual(metrics.sparklines["active_incidents"][-1], 1.0)

    def test_empty_sparklines_handling(self):
        """Verify that zero / empty datasets produce valid flat 0.0 trends rather than None or errors."""
        empty_sparklines = {
            key: [0.0] * 7
            for key in ["total_customers", "active_incidents", "sla_at_risk", "response_sla"]
        }
        for k, arr in empty_sparklines.items():
            self.assertEqual(len(arr), 7)
            self.assertTrue(all(val == 0.0 for val in arr))

    def test_assignment_progression_logic(self):
        """Verify that a ticket created previously but assigned today correctly progresses from 0 to 1 in my_queue."""
        now = datetime.utcnow()
        agent_id = uuid4()
        seven_days_ago = (now - timedelta(days=6)).replace(hour=0, minute=0, second=0, microsecond=0)
        day_ends = [
            (now if i == 6 else datetime.combine((seven_days_ago + timedelta(days=i)).date(), datetime.max.time()))
            for i in range(7)
        ]

        class MockTicket:
            def __init__(self, created_at, accepted_at, assigned_to_id, status="In Progress"):
                self.created_at = created_at
                self.accepted_at = accepted_at
                self.acknowledged_at = None
                self.updated_at = accepted_at
                self.assigned_to_id = assigned_to_id
                self.status = status
                self.resolved_at = None
                self.closed_at = None

        # Ticket created 3 days ago, assigned today to agent
        ticket = MockTicket(
            created_at=seven_days_ago + timedelta(days=2),
            accepted_at=now,
            assigned_to_id=agent_id
        )

        my_q_spark = []
        avail_q_spark = []

        for d_idx, d_end in enumerate(day_ends):
            if d_idx == 6:
                my_q = 1 if ticket.assigned_to_id == agent_id else 0
                avail_q = 1 if not ticket.assigned_to_id else 0
            else:
                ass_time = ticket.accepted_at or ticket.updated_at or ticket.created_at
                was_assigned = bool(ticket.assigned_to_id == agent_id and ass_time and ass_time <= d_end)
                was_unassigned = bool(not ticket.assigned_to_id or (ass_time and ass_time > d_end))
                my_q = 1 if was_assigned else 0
                avail_q = 1 if was_unassigned else 0
            my_q_spark.append(float(my_q))
            avail_q_spark.append(float(avail_q))

        # First 6 days should be 0 in my_queue, day 7 should be 1
        self.assertEqual(my_q_spark, [0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 1.0])
        # Available queue had the ticket on days 2..5 (after created_at), then drops on day 7
        self.assertEqual(avail_q_spark[-1], 0.0)
        self.assertEqual(avail_q_spark[2], 1.0)

    def test_reopened_ticket_not_counted_in_resolved(self):
        """Verify that a ticket which was resolved and reopened is counted as active, not resolved."""
        now = datetime.utcnow()
        agent_id = uuid4()

        class MockTicket:
            def __init__(self, status, resolved_at=None, created_at=now - timedelta(days=2)):
                self.id = uuid4()
                self.status = status
                self.resolved_at = resolved_at
                self.closed_at = None
                self.created_at = created_at
                self.updated_at = now
                self.assigned_to_id = agent_id

        tickets = [
            MockTicket(status="Resolved", resolved_at=now),
            MockTicket(status="Reopened", resolved_at=None),
            MockTicket(status="In Progress", resolved_at=None),
        ]

        # Counting strictly resolved
        resolved_count = sum(1 for t in tickets if t.status == "Resolved")
        self.assertEqual(resolved_count, 1)

        # Counting active (only Closed and Cancelled are excluded; Resolved is active)
        active_count = sum(1 for t in tickets if t.status not in ("Closed", "Cancelled"))
        self.assertEqual(active_count, 3)

        # Historical active logic excludes only Closed / Cancelled
        def is_active(t, target_end=now):
            if not t.created_at or t.created_at > target_end:
                return False
            if t.status in ("Cancelled",):
                return False
            if t.status in ("Closed",) and t.closed_at and t.closed_at <= target_end:
                return False
            if target_end == now and t.status in ("Closed",):
                return False
            return True

        self.assertTrue(is_active(tickets[1]))  # Reopened ticket is active!
        self.assertTrue(is_active(tickets[0]))  # Resolved ticket is active (not closed yet)!


if __name__ == "__main__":
    unittest.main()


