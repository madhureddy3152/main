import unittest
from uuid import uuid4
from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.db.session import SessionLocal
from app.models.user import User
from app.models.msp import MSP
from app.models.customer import Customer
from app.models.support_level import SupportLevel
from app.models.assignment_group import AssignmentGroup
from app.modules.support_level.api import get_support_levels, create_support_level, update_support_level, delete_support_level
from app.modules.support_level.schemas import SupportLevelCreate, SupportLevelUpdate
from app.modules.support_level.repository import support_level_repo
from app.modules.assignment_group.repository import assignment_group_repo
from app.modules.assignment_group.schemas import AssignmentGroupCreate


class TestSupportLevelTenantIsolation(unittest.TestCase):
    def setUp(self):
        self.db: Session = SessionLocal()
        self.cleanup_sl_ids = []
        self.cleanup_ag_ids = []
        self.cleanup_user_ids = []
        self.cleanup_cust_ids = []
        self.cleanup_msp_ids = []

        # Create MSP A
        self.msp_a = MSP(
            id=uuid4(),
            name=f"MSP Alpha {uuid4().hex[:6]}",
            slug=f"msp-alpha-{uuid4().hex[:6]}",
            code=f"MSP_A_{uuid4().hex[:6]}",
            domain=f"alpha-{uuid4().hex[:6]}.com",
            status="active"
        )
        self.db.add(self.msp_a)

        # Create MSP B
        self.msp_b = MSP(
            id=uuid4(),
            name=f"MSP Beta {uuid4().hex[:6]}",
            slug=f"msp-beta-{uuid4().hex[:6]}",
            code=f"MSP_B_{uuid4().hex[:6]}",
            domain=f"beta-{uuid4().hex[:6]}.com",
            status="active"
        )
        self.db.add(self.msp_b)
        self.db.commit()
        self.cleanup_msp_ids.extend([self.msp_a.id, self.msp_b.id])

        # Create Admin User for MSP A
        self.user_a = User(
            id=uuid4(),
            email=f"admin-a-{uuid4().hex[:6]}@alpha.com",
            full_name="Admin Alpha",
            role="msp_admin",
            msp_id=self.msp_a.id,
            customer_id=None,
            is_active=True,
            is_superuser=False
        )
        self.db.add(self.user_a)

        # Create Admin User for MSP B
        self.user_b = User(
            id=uuid4(),
            email=f"admin-b-{uuid4().hex[:6]}@beta.com",
            full_name="Admin Beta",
            role="msp_admin",
            msp_id=self.msp_b.id,
            customer_id=None,
            is_active=True,
            is_superuser=False
        )
        self.db.add(self.user_b)
        self.db.commit()
        self.cleanup_user_ids.extend([self.user_a.id, self.user_b.id])

    def tearDown(self):
        try:
            for ag_id in self.cleanup_ag_ids:
                self.db.query(AssignmentGroup).filter(AssignmentGroup.id == ag_id).delete(synchronize_session=False)
            for sl_id in self.cleanup_sl_ids:
                self.db.query(SupportLevel).filter(SupportLevel.id == sl_id).delete(synchronize_session=False)
            for u_id in self.cleanup_user_ids:
                self.db.query(User).filter(User.id == u_id).delete(synchronize_session=False)
            for c_id in self.cleanup_cust_ids:
                self.db.query(Customer).filter(Customer.id == c_id).delete(synchronize_session=False)
            for m_id in self.cleanup_msp_ids:
                self.db.query(MSP).filter(MSP.id == m_id).delete(synchronize_session=False)
            self.db.commit()
        except Exception:
            self.db.rollback()
        finally:
            self.db.close()

    def test_support_level_group_count_strict_tenant_isolation(self):
        """
        Verify that when Tenant A creates 5 groups under Support Level 'L1',
        Tenant B with the exact same Support Level code/name displays 0 assigned groups.
        """
        # 1. Create Support Level 'L1' in MSP A
        sl_a = SupportLevel(
            id=uuid4(),
            level_code="L1",
            level_name="First Line Support",
            description="First contact tier",
            display_order=1,
            is_active=True,
            msp_id=self.msp_a.id,
            customer_id=None
        )
        self.db.add(sl_a)

        # 2. Create Support Level 'L1' in MSP B with identical code and name
        sl_b = SupportLevel(
            id=uuid4(),
            level_code="L1",
            level_name="First Line Support",
            description="First contact tier in MSP B",
            display_order=1,
            is_active=True,
            msp_id=self.msp_b.id,
            customer_id=None
        )
        self.db.add(sl_b)
        self.db.commit()
        self.cleanup_sl_ids.extend([sl_a.id, sl_b.id])

        # 3. Create 5 Assignment Groups under MSP A
        for i in range(5):
            ag = AssignmentGroup(
                id=uuid4(),
                name=f"MSP A Group {i+1}",
                owner_type="MSP",
                support_level="L1",
                support_level_id=sl_a.id,
                is_active=True,
                is_deleted=False,
                msp_id=self.msp_a.id,
                customer_id=None
            )
            self.db.add(ag)
            self.cleanup_ag_ids.append(ag.id)
        self.db.commit()

        # 4. Fetch support levels as MSP A user
        levels_a = get_support_levels(active_only=False, db=self.db, current_user=self.user_a)
        self.assertEqual(len(levels_a), 1)
        self.assertEqual(levels_a[0].id, sl_a.id)
        self.assertEqual(levels_a[0].level_code, "L1")
        self.assertEqual(levels_a[0].assigned_groups_count, 5, "MSP A must show all 5 groups assigned")

        # 5. Fetch support levels as MSP B user
        levels_b = get_support_levels(active_only=False, db=self.db, current_user=self.user_b)
        self.assertEqual(len(levels_b), 1)
        self.assertEqual(levels_b[0].id, sl_b.id)
        self.assertEqual(levels_b[0].level_code, "L1")
        self.assertEqual(
            levels_b[0].assigned_groups_count, 0,
            "CRITICAL: MSP B must NOT show MSP A's 5 groups even with identical support level code/name!"
        )

        # 6. Verify repository method get_assigned_groups_count also strictly respects tenant scoping
        count_a = support_level_repo.get_assigned_groups_count(self.db, sl_a.id, msp_id=self.msp_a.id, customer_id=None)
        count_b = support_level_repo.get_assigned_groups_count(self.db, sl_b.id, msp_id=self.msp_b.id, customer_id=None)
        self.assertEqual(count_a, 5)
        self.assertEqual(count_b, 0)

    def test_legacy_unlinked_group_count_isolated_to_tenant(self):
        """
        Verify that legacy assignment groups (where support_level_id is None and only support_level='L1')
        only increment counts within their own tenant.
        """
        # Create Support Level 'L2' in MSP A
        sl_a = SupportLevel(
            id=uuid4(),
            level_code="L2",
            level_name="Tier 2 Engineering",
            display_order=2,
            is_active=True,
            msp_id=self.msp_a.id,
            customer_id=None
        )
        self.db.add(sl_a)

        # Create Support Level 'L2' in MSP B
        sl_b = SupportLevel(
            id=uuid4(),
            level_code="L2",
            level_name="Tier 2 Engineering",
            display_order=2,
            is_active=True,
            msp_id=self.msp_b.id,
            customer_id=None
        )
        self.db.add(sl_b)
        self.db.commit()
        self.cleanup_sl_ids.extend([sl_a.id, sl_b.id])

        # Create 3 legacy unlinked groups in MSP A (support_level_id is None, support_level="L2")
        for i in range(3):
            ag = AssignmentGroup(
                id=uuid4(),
                name=f"Legacy Group {i+1}",
                owner_type="MSP",
                support_level="L2",
                support_level_id=None,
                is_active=True,
                is_deleted=False,
                msp_id=self.msp_a.id,
                customer_id=None
            )
            self.db.add(ag)
            self.cleanup_ag_ids.append(ag.id)
        self.db.commit()

        # MSP A must see count 3
        levels_a = get_support_levels(active_only=False, db=self.db, current_user=self.user_a)
        l2_a = next(l for l in levels_a if l.id == sl_a.id)
        self.assertEqual(l2_a.assigned_groups_count, 3)

        # MSP B must see count 0
        levels_b = get_support_levels(active_only=False, db=self.db, current_user=self.user_b)
        l2_b = next(l for l in levels_b if l.id == sl_b.id)
        self.assertEqual(l2_b.assigned_groups_count, 0)

    def test_cross_tenant_update_and_delete_prevented(self):
        """
        Verify that User A cannot modify or delete User B's support level.
        """
        sl_b = SupportLevel(
            id=uuid4(),
            level_code="L3-B",
            level_name="Tier 3 Escalation B",
            display_order=3,
            is_active=True,
            msp_id=self.msp_b.id,
            customer_id=None
        )
        self.db.add(sl_b)
        self.db.commit()
        self.cleanup_sl_ids.append(sl_b.id)

        # User A attempts to update sl_b -> must be 404
        with self.assertRaises(HTTPException) as cm_update:
            update_support_level(
                level_id=sl_b.id,
                level_in=SupportLevelUpdate(level_name="Hacked Name"),
                db=self.db,
                current_user=self.user_a
            )
        self.assertEqual(cm_update.exception.status_code, 404)

        # User A attempts to delete sl_b -> must be 404
        with self.assertRaises(HTTPException) as cm_delete:
            delete_support_level(
                level_id=sl_b.id,
                db=self.db,
                current_user=self.user_a
            )
        self.assertEqual(cm_delete.exception.status_code, 404)


if __name__ == "__main__":
    unittest.main()
