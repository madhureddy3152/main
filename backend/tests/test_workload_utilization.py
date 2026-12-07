import unittest
from uuid import uuid4
from app.modules.assignment_group.hierarchy_schemas import (
    EngineerWorkload,
    TeamBreakdownItem,
    ManagerDashboardMetrics,
)


def calculate_utilization(active_incidents: int, workload_limit: int) -> float:
    """
    Standard formula for technician utilization percentage:
    utilization_percentage = (active_incident_count / configured_workload_limit) * 100
    """
    if workload_limit <= 0:
        workload_limit = 50
    return round((active_incidents / workload_limit) * 100.0, 2)


class TestWorkloadUtilization(unittest.TestCase):
    def test_zero_incidents(self):
        """Scenario 1: Zero active incidents should yield 0.0% utilization"""
        active = 0
        limit = 10000
        util = calculate_utilization(active, limit)
        self.assertEqual(util, 0.0)

    def test_normal_utilization(self):
        """Scenario 2: Normal utilization - 416 active incidents with 10,000 limit yields 4.16%"""
        active = 416
        limit = 10000
        util = calculate_utilization(active, limit)
        self.assertEqual(util, 4.16)

    def test_full_capacity(self):
        """Scenario 3: Full capacity - 10,000 active incidents with 10,000 limit yields 100.0%"""
        active = 10000
        limit = 10000
        util = calculate_utilization(active, limit)
        self.assertEqual(util, 100.0)

    def test_capacity_exceeded(self):
        """Scenario 4: Capacity exceeded - 12,000 active incidents with 10,000 limit yields 120.0% (uncapped)"""
        active = 12000
        limit = 10000
        util = calculate_utilization(active, limit)
        self.assertEqual(util, 120.0)
        self.assertTrue(util > 100.0, "Overload should be detectable when util > 100")

    def test_engineer_workload_schema(self):
        """Verify EngineerWorkload schema supports capacity_limit and utilization_percentage"""
        eng_id = uuid4()
        workload = EngineerWorkload(
            engineer_id=eng_id,
            engineer_name="dscrrr",
            team_name="support 1",
            group_id=uuid4(),
            open_tickets=416,
            resolved_today=5,
            sla_breached=0,
            capacity_limit=10000,
            max_active_tickets=10000,
            utilization_percentage=calculate_utilization(416, 10000),
        )
        self.assertEqual(workload.open_tickets, 416)
        self.assertEqual(workload.capacity_limit, 10000)
        self.assertEqual(workload.utilization_percentage, 4.16)

    def test_team_breakdown_item_schema(self):
        """Verify TeamBreakdownItem schema supports max_active_tickets and utilization_percentage"""
        group_id = uuid4()
        breakdown = TeamBreakdownItem(
            group_id=group_id,
            group_name="support 1",
            support_level="L1",
            open_tickets=416,
            sla_breached=0,
            avg_mttr_minutes=15.0,
            engineers_count=1,
            unassigned_count=0,
            max_active_tickets=10000,
            utilization_percentage=calculate_utilization(416, 10000),
        )
        self.assertEqual(breakdown.open_tickets, 416)
        self.assertEqual(breakdown.max_active_tickets, 10000)
        self.assertEqual(breakdown.utilization_percentage, 4.16)

    def test_team_average_utilization(self):
        """Scenario 5: Team average calculation across multiple technicians"""
        engineers_util = [
            calculate_utilization(416, 10000),  # 4.16%
            calculate_utilization(50, 50),      # 100.0%
            calculate_utilization(0, 50),       # 0.0%
        ]
        avg_util = round(sum(engineers_util) / len(engineers_util), 2)
        expected = round((4.16 + 100.0 + 0.0) / 3, 2)
        self.assertEqual(avg_util, expected)


if __name__ == "__main__":
    unittest.main()
