import unittest
from uuid import uuid4
from datetime import datetime
from unittest.mock import MagicMock

import app.db.base
from app.models.msp import MSP
from app.models.customer import Customer
from app.models.problem_sla import ProblemSLAPolicy
from app.models.problem import Problem
from app.modules.problem_sla.schemas import ProblemSLAPolicyCreate, ProblemSLAPolicyUpdate
from app.modules.problem_sla.service import problem_sla_service
from app.modules.problem.service import ProblemService


class TestProblemSLAManagement(unittest.TestCase):

    def setUp(self):
        self.msp_id = uuid4()
        self.customer_id = uuid4()
        self.user_id = uuid4()

        self.msp = MSP(
            id=self.msp_id,
            name="CloudOps MSP",
            code="CLOUDOPS",
            is_active=True
        )

        self.customer = Customer(
            id=self.customer_id,
            name="Acme Corp",
            code="ACME",
            msp_id=self.msp_id,
            is_active=True
        )

    def test_01_create_problem_sla_policy_msp_internal(self):
        """Verify creating an MSP Internal Problem SLA policy with custom targets and 24x7 coverage."""
        db = MagicMock()

        policy_in = ProblemSLAPolicyCreate(
            name="MSP Core Problem SLA",
            description="24x7 SLA policy for internal infrastructure problems",
            customer_id=None,
            is_active=True,
            is_default=True,
            business_hours_mode="24x7",
            timezone="IST (+5:30)",
            p1_assessment_minutes=60,    # 1 hour
            p1_rca_minutes=240,          # 4 hours
            p1_resolution_minutes=720,   # 12 hours
            p2_assessment_minutes=120,
            p2_rca_minutes=480,
            p2_resolution_minutes=1440,
            p3_assessment_minutes=240,
            p3_rca_minutes=1440,
            p3_resolution_minutes=4320,
            p4_assessment_minutes=480,
            p4_rca_minutes=4320,
            p4_resolution_minutes=10080,
            allow_pause=True,
            max_pause_days=14,
            pause_reasons=["Awaiting Vendor RCA", "Maintenance Window Scheduled"]
        )

        policy = problem_sla_service.create_policy(
            db=db,
            data=policy_in,
            msp_id=self.msp_id,
            current_user_id=self.user_id
        )

        self.assertEqual(policy.name, "MSP Core Problem SLA")
        self.assertIsNone(policy.customer_id)
        self.assertEqual(policy.p1_assessment_minutes, 60)
        self.assertEqual(policy.p1_rca_minutes, 240)
        self.assertEqual(policy.p1_resolution_minutes, 720)
        self.assertEqual(policy.business_hours_mode, "24x7")
        self.assertTrue(policy.is_active)
        self.assertTrue(policy.is_default)
        db.add.assert_called_once()
        db.commit.assert_called()

    def test_02_create_customer_specific_problem_sla_policy(self):
        """Verify creating a customer-specific Problem SLA policy with 8x5 business hours."""
        db = MagicMock()

        policy_in = ProblemSLAPolicyCreate(
            name="Acme Corp Dedicated SLA",
            description="8x5 SLA policy for Acme Corp",
            customer_id=self.customer_id,
            is_active=True,
            is_default=True,
            business_hours_mode="8x5",
            business_days=["Mon", "Tue", "Wed", "Thu", "Fri"],
            business_hours_start="09:00",
            business_hours_end="18:00",
            timezone="IST (+5:30)",
            p1_assessment_minutes=120,
            p1_rca_minutes=480,
            p1_resolution_minutes=1440,
            p2_assessment_minutes=240,
            p2_rca_minutes=1440,
            p2_resolution_minutes=4320,
            p3_assessment_minutes=480,
            p3_rca_minutes=4320,
            p3_resolution_minutes=10080,
            p4_assessment_minutes=1440,
            p4_rca_minutes=10080,
            p4_resolution_minutes=20160
        )

        policy = problem_sla_service.create_policy(
            db=db,
            data=policy_in,
            msp_id=self.msp_id,
            current_user_id=self.user_id
        )

        self.assertEqual(policy.name, "Acme Corp Dedicated SLA")
        self.assertEqual(policy.customer_id, self.customer_id)
        self.assertEqual(policy.business_hours_mode, "8x5")

    def test_03_update_and_toggle_active_status(self):
        """Verify updating targets and deactivating/activating policies."""
        db = MagicMock()

        policy = ProblemSLAPolicy(
            id=uuid4(),
            msp_id=self.msp_id,
            name="Old SLA Name",
            is_active=True,
            p1_assessment_minutes=120
        )

        # Update
        updates = ProblemSLAPolicyUpdate(
            name="New Updated SLA Name",
            p1_assessment_minutes=90
        )
        updated = problem_sla_service.update_policy(db, policy, updates)
        self.assertEqual(updated.name, "New Updated SLA Name")
        self.assertEqual(updated.p1_assessment_minutes, 90)

        # Toggle Deactivate
        toggled = problem_sla_service.toggle_active(db, updated)
        self.assertFalse(toggled.is_active)

        # Toggle Activate
        toggled2 = problem_sla_service.toggle_active(db, toggled)
        self.assertTrue(toggled2.is_active)

    def test_04_applicable_policy_resolution(self):
        """Verify applicable policy correctly resolves customer-specific vs MSP Internal policies."""
        db = MagicMock()

        cust_policy = ProblemSLAPolicy(
            id=uuid4(),
            msp_id=self.msp_id,
            customer_id=self.customer_id,
            name="Acme Custom SLA",
            is_active=True
        )
        internal_policy = ProblemSLAPolicy(
            id=uuid4(),
            msp_id=self.msp_id,
            customer_id=None,
            name="MSP Internal Global SLA",
            is_active=True
        )

        # 1. Customer query returns customer policy
        db.query.return_value.filter.return_value.order_by.return_value.first.return_value = cust_policy
        resolved = problem_sla_service.get_applicable_policy(db, self.msp_id, customer_id=self.customer_id)
        self.assertEqual(resolved.name, "Acme Custom SLA")

        # 2. MSP internal query returns internal policy
        db.query.return_value.filter.return_value.order_by.return_value.first.return_value = internal_policy
        resolved_internal = problem_sla_service.get_applicable_policy(db, self.msp_id, customer_id=None)
        self.assertEqual(resolved_internal.name, "MSP Internal Global SLA")

    def test_05_problem_sla_target_extraction_from_policy(self):
        """Verify ProblemService._get_problem_sla_targets extracts concrete targets from ProblemSLAPolicy."""
        db = MagicMock()

        policy = ProblemSLAPolicy(
            id=uuid4(),
            msp_id=self.msp_id,
            customer_id=None,
            name="Tier 1 Problem SLA",
            business_hours_mode="24x7",
            timezone="IST (+5:30)",
            p1_assessment_minutes=45,
            p1_rca_minutes=180,
            p1_resolution_minutes=540,
            p2_assessment_minutes=90,
            p2_rca_minutes=360,
            p2_resolution_minutes=1080,
            p3_assessment_minutes=180,
            p3_rca_minutes=720,
            p3_resolution_minutes=2160,
            p4_assessment_minutes=360,
            p4_rca_minutes=1440,
            p4_resolution_minutes=4320
        )

        problem = Problem(
            id=uuid4(),
            problem_number="PRB000001",
            title="Core Router Failure",
            priority="P1 - Critical",
            customer_id=None,
            sla_id=policy.id
        )

        db.query.return_value.filter.return_value.first.return_value = policy

        targets = ProblemService._get_problem_sla_targets(db, problem)
        self.assertEqual(targets["sla_name"], "Tier 1 Problem SLA")
        self.assertEqual(targets["assess"], 45)       # P1 assessment
        self.assertEqual(targets["rca"], 180)         # P1 RCA
        self.assertEqual(targets["resolution"], 540)  # P1 resolution
        self.assertEqual(targets["mode"], "24x7")
        self.assertEqual(targets["tz"], "IST (+5:30)")


if __name__ == "__main__":
    unittest.main()
