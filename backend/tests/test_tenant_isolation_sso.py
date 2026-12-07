import unittest
from uuid import uuid4
from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.db.session import SessionLocal
from app.models.user import User
from app.models.msp import MSP
from app.models.customer import Customer
from app.models.user_membership import UserMembership
from app.models.deleted_user_registry import DeletedUserRegistry
from app.models.audit_log import AuditLog
from app.modules.user_management.repository import user_mgmt_repo
from app.modules.user_management.schemas import UserAdminCreate, UserAdminUpdate
from app.modules.auth.api import sso_login, SSOLoginRequest, login
from app.core.security import get_password_hash, create_access_token


class MockRequest:
    def __init__(self, headers=None, client_ip="127.0.0.1"):
        self.headers = headers or {}
        self.client = type("Client", (), {"host": client_ip})()


class TestTenantIsolationAndSSO(unittest.TestCase):
    def setUp(self):
        self.db: Session = SessionLocal()
        self.cleanup_user_ids = []
        self.cleanup_msp_ids = []
        self.cleanup_customer_ids = []
        self.cleanup_tombstone_emails = []

        # Create Test MSP A
        self.msp_a = MSP(
            id=uuid4(),
            name="Test MSP Alpha",
            slug=f"msp-alpha-{uuid4().hex[:6]}",
            code=f"MSP_A_{uuid4().hex[:6]}",
            domain=f"alpha-{uuid4().hex[:6]}.com",
            status="active"
        )
        self.db.add(self.msp_a)

        # Create Test MSP B
        self.msp_b = MSP(
            id=uuid4(),
            name="Test MSP Beta",
            slug=f"msp-beta-{uuid4().hex[:6]}",
            code=f"MSP_B_{uuid4().hex[:6]}",
            domain=f"beta-{uuid4().hex[:6]}.com",
            status="active"
        )
        self.db.add(self.msp_b)
        self.db.commit()
        self.cleanup_msp_ids.extend([self.msp_a.id, self.msp_b.id])

        # Create Customer 1 under MSP A
        self.cust_1 = Customer(
            id=uuid4(),
            name="Customer One",
            code=f"CUST1_{uuid4().hex[:6]}",
            slug=f"cust1-{uuid4().hex[:6]}",
            msp_id=self.msp_a.id,
            is_active=True,
            is_deleted=False
        )
        self.db.add(self.cust_1)

        # Create Customer 2 under MSP A
        self.cust_2 = Customer(
            id=uuid4(),
            name="Customer Two",
            code=f"CUST2_{uuid4().hex[:6]}",
            slug=f"cust2-{uuid4().hex[:6]}",
            msp_id=self.msp_a.id,
            is_active=True,
            is_deleted=False
        )
        self.db.add(self.cust_2)
        self.db.commit()
        self.cleanup_customer_ids.extend([self.cust_1.id, self.cust_2.id])

    def tearDown(self):
        # Rollback any uncommitted transaction first
        try:
            self.db.rollback()
        except Exception:
            pass

        # Cleanup test records
        for uid in self.cleanup_user_ids:
            self.db.query(UserMembership).filter(UserMembership.user_id == uid).delete()
            self.db.query(User).filter(User.id == uid).delete()

        for em in self.cleanup_tombstone_emails:
            self.db.query(DeletedUserRegistry).filter(DeletedUserRegistry.email == em.lower()).delete()

        for cid in self.cleanup_customer_ids:
            self.db.query(Customer).filter(Customer.id == cid).delete()

        for mid in self.cleanup_msp_ids:
            self.db.query(MSP).filter(MSP.id == mid).delete()

        self.db.commit()
        self.db.close()

    def test_01_user_deletion_creates_tombstone(self):
        """Verify deleting a user creates an active durable deletion record and marks user deleted"""
        email = f"delete_test_{uuid4().hex[:6]}@example.com"
        self.cleanup_tombstone_emails.append(email)

        user = User(
            id=uuid4(),
            email=email,
            full_name="Delete Candidate",
            hashed_password=get_password_hash("password123"),
            role="employee",
            is_active=True,
            is_deleted=False,
            msp_id=self.msp_a.id,
            customer_id=self.cust_1.id,
            workspace_user_id=f"ws-{uuid4().hex[:8]}"
        )
        self.db.add(user)
        self.db.commit()
        self.cleanup_user_ids.append(user.id)

        # Authorized admin deletes the user
        deleted_user = user_mgmt_repo.remove(
            self.db,
            user=user,
            deleted_by_id=None,
            deleted_by_email="admin@test.com"
        )
        self.assertTrue(deleted_user)
        self.db.refresh(user)
        self.assertTrue(user.is_deleted)
        self.assertFalse(user.is_active)

        # Verify durable tombstone was recorded in DeletedUserRegistry
        tombstone = self.db.query(DeletedUserRegistry).filter(
            DeletedUserRegistry.email == email.lower(),
            DeletedUserRegistry.msp_id == self.msp_a.id
        ).first()
        self.assertIsNotNone(tombstone, "Tombstone must be created in DeletedUserRegistry")
        self.assertTrue(tombstone.is_active)
        self.assertEqual(tombstone.customer_id, self.cust_1.id)

    def test_02_deleted_user_sso_rejected_and_not_recreated(self):
        """Verify SSO login of a deleted user is rejected with 403 ACCOUNT_DELETED and not recreated"""
        email = f"sso_deleted_{uuid4().hex[:6]}@example.com"
        ws_id = f"ws-{uuid4().hex[:8]}"
        self.cleanup_tombstone_emails.append(email)

        # Place tombstone in DeletedUserRegistry
        tombstone = DeletedUserRegistry(
            id=uuid4(),
            workspace_user_id=ws_id,
            email=email.lower(),
            msp_id=self.msp_a.id,
            customer_id=self.cust_1.id,
            deleted_by_email="admin@test.com",
            reason="Authorized admin deletion",
            is_active=True
        )
        self.db.add(tombstone)
        self.db.commit()

        # Simulate Workspace SSO token payload for deleted user
        raw_payload = {
            "email": email,
            "sub": ws_id,
            "role": "Employee",
            "tenant": self.msp_a.slug,
            "apps": ["itsm"],
        }
        # Create a signed token with backend's secret key
        sso_token = create_access_token(
            subject=ws_id,
            extra_claims=raw_payload
        )

        req = MockRequest(headers={"x-tenant-slug": self.msp_a.slug})
        sso_req = SSOLoginRequest(token=sso_token)

        # Attempt SSO login - must raise 403 ACCOUNT_DELETED
        with self.assertRaises(HTTPException) as ctx:
            sso_login(request=req, payload=sso_req, db=self.db)

        self.assertEqual(ctx.exception.status_code, 403)
        self.assertEqual(ctx.exception.detail.get("error_code"), "ACCOUNT_DELETED")

        # Verify no active user was recreated in ITSM DB
        recreated = self.db.query(User).filter(
            User.email == email,
            User.is_deleted == False
        ).first()
        self.assertIsNone(recreated, "Deleted user must NOT be recreated by SSO")

    def test_03_deactivated_user_sso_rejected_and_not_reactivated(self):
        """Verify SSO login of an inactive user is rejected with 403 ACCOUNT_INACTIVE and not reactivated"""
        email = f"inactive_{uuid4().hex[:6]}@example.com"
        ws_id = f"ws-{uuid4().hex[:8]}"

        user = User(
            id=uuid4(),
            email=email,
            full_name="Inactive Person",
            hashed_password=get_password_hash("password123"),
            role="employee",
            is_active=False,
            activation_status="Disabled",
            is_deleted=False,
            msp_id=self.msp_a.id,
            customer_id=self.cust_1.id,
            workspace_user_id=ws_id
        )
        self.db.add(user)
        self.db.commit()
        self.cleanup_user_ids.append(user.id)

        sso_token = create_access_token(
            subject=ws_id,
            extra_claims={
                "email": email,
                "sub": ws_id,
                "role": "Employee",
                "tenant": self.msp_a.slug,
                "apps": ["itsm"],
            }
        )
        req = MockRequest(headers={"x-tenant-slug": self.msp_a.slug})
        sso_req = SSOLoginRequest(token=sso_token)

        with self.assertRaises(HTTPException) as ctx:
            sso_login(request=req, payload=sso_req, db=self.db)

        self.assertEqual(ctx.exception.status_code, 403)
        self.assertEqual(ctx.exception.detail.get("error_code"), "ACCOUNT_INACTIVE")

        # Verify user remains deactivated
        self.db.refresh(user)
        self.assertFalse(user.is_active, "Inactive user must NOT be reactivated by SSO")

    def test_03b_pending_activation_user_is_activated_on_sso_login(self):
        """Verify a user in 'Pending Activation' is NOT rejected as inactive and is activated upon SSO login."""
        email = f"pending_{uuid4().hex[:6]}@example.com"
        ws_id = f"ws-{uuid4().hex[:8]}"
        user = User(
            email=email,
            full_name="Pending Activation User",
            role="employee",
            is_active=False,
            activation_status="Pending Activation",
            is_deleted=False,
            msp_id=self.msp_a.id,
            customer_id=self.cust_1.id,
            workspace_user_id=ws_id
        )
        self.db.add(user)
        self.db.commit()
        self.cleanup_user_ids.append(user.id)

        sso_token = create_access_token(
            subject=ws_id,
            extra_claims={
                "email": email,
                "sub": ws_id,
                "role": "Employee",
                "tenant": self.msp_a.slug,
                "apps": ["itsm"],
                "assigned_products": ["ITSM"],
            }
        )
        req = MockRequest(headers={"x-tenant-slug": self.msp_a.slug})
        sso_req = SSOLoginRequest(token=sso_token)

        res = sso_login(request=req, payload=sso_req, db=self.db)
        self.assertIsNotNone(res)
        self.assertIn("access_token", res)

        self.db.refresh(user)
        self.assertTrue(user.is_active, "Pending Activation user must be activated on SSO login")
        self.assertEqual(user.activation_status, "Active")

    def test_04_unknown_user_without_itsm_access_rejected_and_with_access_provisioned(self):
        """Verify an unknown user without ITSM product access is rejected, and with ITSM product access is auto-provisioned."""
        # 1. User without ITSM access -> rejected
        email_no_itsm = f"no_itsm_{uuid4().hex[:6]}@example.com"
        ws_id_no_itsm = f"ws-{uuid4().hex[:8]}"

        sso_token_no = create_access_token(
            subject=ws_id_no_itsm,
            extra_claims={
                "email": email_no_itsm,
                "sub": ws_id_no_itsm,
                "role": "Employee",
                "tenant": self.msp_a.slug,
                "apps": ["hrms"],
                "assigned_products": ["HRMS"],
            }
        )
        req = MockRequest(headers={"x-tenant-slug": self.msp_a.slug})
        sso_req_no = SSOLoginRequest(token=sso_token_no)

        with self.assertRaises(HTTPException) as ctx:
            sso_login(request=req, payload=sso_req_no, db=self.db)

        self.assertEqual(ctx.exception.status_code, 403)
        self.assertEqual(ctx.exception.detail.get("error_code"), "NO_ITSM_ACCESS")

        # Verify user was NOT created in DB
        uncreated = self.db.query(User).filter(User.email == email_no_itsm).first()
        self.assertIsNone(uncreated, "User without ITSM access must not be auto-created")

        # 2. User onboarded in Workspace with ITSM access -> successfully provisioned
        email_with_itsm = f"onboarded_{uuid4().hex[:6]}@example.com"
        ws_id_with_itsm = f"ws-{uuid4().hex[:8]}"

        sso_token_yes = create_access_token(
            subject=ws_id_with_itsm,
            extra_claims={
                "email": email_with_itsm,
                "sub": ws_id_with_itsm,
                "role": "Employee",
                "tenant": self.msp_a.slug,
                "apps": ["itsm"],
                "assigned_products": ["ITSM"],
            }
        )
        sso_req_yes = SSOLoginRequest(token=sso_token_yes)
        res = sso_login(request=req, payload=sso_req_yes, db=self.db)

        self.assertIsNotNone(res)
        self.assertIn("access_token", res)

        created_user = self.db.query(User).filter(User.email == email_with_itsm).first()
        self.assertIsNotNone(created_user)
        self.assertTrue(created_user.is_active)
        self.assertEqual(created_user.activation_status, "Active")

    def test_05_cross_tenant_sso_rejected(self):
        """Verify an existing user in MSP A attempting to SSO into MSP B is denied with 403 CROSS_TENANT_ACCESS_DENIED"""
        email = f"user_msp_a_{uuid4().hex[:6]}@example.com"
        ws_id = f"ws-{uuid4().hex[:8]}"

        user = User(
            id=uuid4(),
            email=email,
            full_name="MSP A Staff",
            hashed_password=get_password_hash("password123"),
            role="employee",
            is_active=True,
            is_deleted=False,
            msp_id=self.msp_a.id,
            workspace_user_id=ws_id
        )
        self.db.add(user)
        self.db.commit()
        self.cleanup_user_ids.append(user.id)

        # User attempts SSO while pointing to MSP B
        sso_token = create_access_token(
            subject=ws_id,
            extra_claims={
                "email": email,
                "sub": ws_id,
                "role": "Employee",
                "tenant": self.msp_b.slug,
                "apps": ["itsm"],
            }
        )
        req = MockRequest(headers={"x-tenant-slug": self.msp_b.slug})
        sso_req = SSOLoginRequest(token=sso_token)

        with self.assertRaises(HTTPException) as ctx:
            sso_login(request=req, payload=sso_req, db=self.db)

        self.assertEqual(ctx.exception.status_code, 403)
        self.assertEqual(ctx.exception.detail.get("error_code"), "CROSS_TENANT_ACCESS_DENIED")

        # Verify user's msp_id in DB is unchanged
        self.db.refresh(user)
        self.assertEqual(user.msp_id, self.msp_a.id)

    def test_06_customer_user_preserves_customer_mapping(self):
        """Verify customer user doesn't lose customer_id or become MSP-level staff when token has no customer_id"""
        email = f"cust_user_{uuid4().hex[:6]}@example.com"
        ws_id = f"ws-{uuid4().hex[:8]}"

        user = User(
            id=uuid4(),
            email=email,
            full_name="Customer Employee",
            hashed_password=get_password_hash("password123"),
            role="employee",
            is_active=True,
            is_deleted=False,
            msp_id=self.msp_a.id,
            customer_id=self.cust_1.id,
            workspace_user_id=ws_id
        )
        self.db.add(user)
        self.db.commit()
        self.cleanup_user_ids.append(user.id)

        # Token without customer claim
        sso_token = create_access_token(
            subject=ws_id,
            extra_claims={
                "email": email,
                "sub": ws_id,
                "role": "Employee",
                "tenant": self.msp_a.slug,
                "apps": ["itsm"],
            }
        )
        req = MockRequest(headers={"x-tenant-slug": self.msp_a.slug})
        sso_req = SSOLoginRequest(token=sso_token)

        res = sso_login(request=req, payload=sso_req, db=self.db)
        self.assertIn("access_token", res)

        # Check DB - customer_id must remain self.cust_1.id
        self.db.refresh(user)
        self.assertEqual(user.customer_id, self.cust_1.id, "Customer ID must not be wiped to None")

    def test_07_authorized_reboarding_clears_tombstone(self):
        """Verify authorized admin re-onboarding clears tombstone and restores user cleanly"""
        email = f"reonboard_{uuid4().hex[:6]}@example.com"
        self.cleanup_tombstone_emails.append(email)

        # Record active tombstone
        tombstone = DeletedUserRegistry(
            id=uuid4(),
            email=email.lower(),
            msp_id=self.msp_a.id,
            customer_id=self.cust_1.id,
            deleted_by_email="admin@test.com",
            reason="Previous deletion",
            is_active=True
        )
        self.db.add(tombstone)
        self.db.commit()

        # Authorized admin creates the user via repository
        user_in = UserAdminCreate(
            email=email,
            full_name="Reonboarded Employee",
            role="employee",
            customer_id=self.cust_1.id,
            msp_id=self.msp_a.id,
            password="StrongPassword123!"
        )
        new_user = user_mgmt_repo.create(
            self.db,
            obj_in=user_in,
            raw_temp_password="StrongPassword123!",
            creator_msp_id=self.msp_a.id,
            creator_customer_id=self.cust_1.id
        )
        self.cleanup_user_ids.append(new_user.id)

        self.assertIsNotNone(new_user)
        self.assertEqual(new_user.email, email.lower())
        self.assertTrue(new_user.is_active)
        self.assertFalse(new_user.is_deleted)

        # Check tombstone is deactivated
        self.db.refresh(tombstone)
        self.assertFalse(tombstone.is_active, "Tombstone must be deactivated upon explicit re-addition")

    def test_08_customer_admin_cannot_access_other_customer_user(self):
        """Verify Customer Admin cannot access user from another customer via GET /users/{id}"""
        from app.modules.user_management.api import get_user_by_id

        # Admin for Customer 1
        admin_c1 = User(
            id=uuid4(),
            email=f"admin_c1_{uuid4().hex[:6]}@example.com",
            full_name="Admin Cust 1",
            hashed_password=get_password_hash("pass"),
            role="customer_admin",
            is_active=True,
            is_deleted=False,
            msp_id=self.msp_a.id,
            customer_id=self.cust_1.id
        )
        self.db.add(admin_c1)

        # User in Customer 2
        user_c2 = User(
            id=uuid4(),
            email=f"user_c2_{uuid4().hex[:6]}@example.com",
            full_name="User Cust 2",
            hashed_password=get_password_hash("pass"),
            role="employee",
            is_active=True,
            is_deleted=False,
            msp_id=self.msp_a.id,
            customer_id=self.cust_2.id
        )
        self.db.add(user_c2)
        self.db.commit()
        self.cleanup_user_ids.extend([admin_c1.id, user_c2.id])

        # Attempt to access user_c2 using admin_c1
        with self.assertRaises(HTTPException) as ctx:
            get_user_by_id(id=user_c2.id, db=self.db, current_user=admin_c1)

        self.assertEqual(ctx.exception.status_code, 403)
        self.assertIn("not authorized", str(ctx.exception.detail).lower())

    def test_09_customer_admin_list_users_only_sees_own_customer(self):
        """Verify Customer Admin list_users only returns users belonging to their own customer"""
        from app.modules.user_management.api import list_users

        admin_c1 = User(
            id=uuid4(),
            email=f"admin_c1_list_{uuid4().hex[:6]}@example.com",
            full_name="Admin Cust 1 List",
            hashed_password=get_password_hash("pass"),
            role="customer_admin",
            is_active=True,
            is_deleted=False,
            msp_id=self.msp_a.id,
            customer_id=self.cust_1.id
        )
        self.db.add(admin_c1)

        user_c1 = User(
            id=uuid4(),
            email=f"user_c1_list_{uuid4().hex[:6]}@example.com",
            full_name="User Cust 1 List",
            hashed_password=get_password_hash("pass"),
            role="employee",
            is_active=True,
            is_deleted=False,
            msp_id=self.msp_a.id,
            customer_id=self.cust_1.id
        )
        self.db.add(user_c1)

        # User in Customer 2
        user_c2 = User(
            id=uuid4(),
            email=f"user_c2_list_{uuid4().hex[:6]}@example.com",
            full_name="User Cust 2 List",
            hashed_password=get_password_hash("pass"),
            role="employee",
            is_active=True,
            is_deleted=False,
            msp_id=self.msp_a.id,
            customer_id=self.cust_2.id
        )
        self.db.add(user_c2)

        # MSP-internal user (no customer_id)
        msp_staff = User(
            id=uuid4(),
            email=f"msp_staff_{uuid4().hex[:6]}@example.com",
            full_name="MSP Staff",
            hashed_password=get_password_hash("pass"),
            role="agent",
            is_active=True,
            is_deleted=False,
            msp_id=self.msp_a.id,
            customer_id=None
        )
        self.db.add(msp_staff)
        self.db.commit()
        self.cleanup_user_ids.extend([admin_c1.id, user_c1.id, user_c2.id, msp_staff.id])

        results = list_users(skip=0, limit=100, db=self.db, current_user=admin_c1)
        returned_emails = [u["email"] if isinstance(u, dict) else u.email for u in results]

        self.assertIn(admin_c1.email, returned_emails)
        self.assertIn(user_c1.email, returned_emails)
        self.assertNotIn(user_c2.email, returned_emails, "Customer 2 user must not appear in Customer 1 list")
        self.assertNotIn(msp_staff.email, returned_emails, "MSP staff must not appear in Customer 1 list")

    def test_10_msp_admin_cannot_access_other_msp_user(self):
        """Verify MSP Admin from MSP A cannot access user belonging to MSP B"""
        from app.modules.user_management.api import get_user_by_id

        admin_msp_a = User(
            id=uuid4(),
            email=f"admin_msp_a_{uuid4().hex[:6]}@example.com",
            full_name="Admin MSP A",
            hashed_password=get_password_hash("pass"),
            role="admin",
            is_active=True,
            is_deleted=False,
            msp_id=self.msp_a.id,
            customer_id=None
        )
        self.db.add(admin_msp_a)

        user_msp_b = User(
            id=uuid4(),
            email=f"user_msp_b_{uuid4().hex[:6]}@example.com",
            full_name="User MSP B",
            hashed_password=get_password_hash("pass"),
            role="employee",
            is_active=True,
            is_deleted=False,
            msp_id=self.msp_b.id,
            customer_id=None
        )
        self.db.add(user_msp_b)
        self.db.commit()
        self.cleanup_user_ids.extend([admin_msp_a.id, user_msp_b.id])

        with self.assertRaises(HTTPException) as ctx:
            get_user_by_id(id=user_msp_b.id, db=self.db, current_user=admin_msp_a)

        self.assertEqual(ctx.exception.status_code, 403)
        self.assertIn("not authorized", str(ctx.exception.detail).lower())

    def test_11_active_user_with_past_tombstone_can_login(self):
        """Verify that an active user in ITSM is NOT blocked by an old tombstone or past soft-deleted record"""
        email = f"active_restored_{uuid4().hex[:6]}@example.com"
        ws_id = f"ws-{uuid4().hex[:8]}"
        self.cleanup_tombstone_emails.append(email)

        # 1. Existing tombstone in DeletedUserRegistry from past deletion
        tombstone = DeletedUserRegistry(
            id=uuid4(),
            workspace_user_id=ws_id,
            email=email.lower(),
            msp_id=self.msp_a.id,
            customer_id=self.cust_1.id,
            deleted_by_email="admin@test.com",
            reason="Old deletion",
            is_active=True
        )
        self.db.add(tombstone)

        # 2. An active user now exists in ITSM DB (e.g. restored or re-added)
        active_user = User(
            id=uuid4(),
            workspace_user_id=ws_id,
            email=email.lower(),
            full_name="Active Restored User",
            hashed_password=get_password_hash("pass"),
            role="employee",
            is_active=True,
            activation_status="Active",
            is_deleted=False,
            msp_id=self.msp_a.id,
            customer_id=self.cust_1.id
        )
        self.db.add(active_user)
        self.db.commit()
        self.cleanup_user_ids.append(active_user.id)

        # 3. Simulate SSO login for the active user
        raw_payload = {
            "email": email,
            "sub": ws_id,
            "role": "Employee",
            "tenant": self.msp_a.slug,
            "customer": self.cust_1.slug,
            "apps": ["itsm"],
        }
        sso_token = create_access_token(subject=ws_id, extra_claims=raw_payload)
        req = MockRequest(headers={"x-tenant-slug": self.msp_a.slug})
        sso_req = SSOLoginRequest(token=sso_token)

        # Must succeed and return auth token, NOT raise 403 ACCOUNT_DELETED!
        res = sso_login(request=req, payload=sso_req, db=self.db)
        self.assertIn("access_token", res)

        # The stale tombstone should now be deactivated
        self.db.refresh(tombstone)
        self.assertFalse(tombstone.is_active, "Stale tombstone must be marked inactive upon active user login")

    def test_12_cross_customer_tombstone_does_not_block_different_customer(self):
        """Verify that a tombstone in Customer 1 does NOT block login to Customer 2 under the same MSP"""
        email = f"shared_emp_{uuid4().hex[:6]}@example.com"
        ws_id = f"ws-{uuid4().hex[:8]}"
        self.cleanup_tombstone_emails.append(email)

        # Tombstone exists ONLY for Customer 1
        tombstone = DeletedUserRegistry(
            id=uuid4(),
            workspace_user_id=ws_id,
            email=email.lower(),
            msp_id=self.msp_a.id,
            customer_id=self.cust_1.id,
            deleted_by_email="admin@test.com",
            reason="Deleted from Customer 1",
            is_active=True
        )
        self.db.add(tombstone)

        # Active user exists in Customer 2
        user_cust_2 = User(
            id=uuid4(),
            workspace_user_id=ws_id,
            email=email.lower(),
            full_name="User Customer 2",
            hashed_password=get_password_hash("pass"),
            role="employee",
            is_active=True,
            activation_status="Active",
            is_deleted=False,
            msp_id=self.msp_a.id,
            customer_id=self.cust_2.id
        )
        self.db.add(user_cust_2)
        self.db.commit()
        self.cleanup_user_ids.append(user_cust_2.id)

        # User logs into Customer 2
        raw_payload = {
            "email": email,
            "sub": ws_id,
            "role": "Employee",
            "tenant": self.msp_a.slug,
            "customer": self.cust_2.slug,
            "apps": ["itsm"],
        }
        sso_token = create_access_token(subject=ws_id, extra_claims=raw_payload)
        req = MockRequest(headers={"x-tenant-slug": self.msp_a.slug})
        sso_req = SSOLoginRequest(token=sso_token)

        # Must succeed for Customer 2
        res = sso_login(request=req, payload=sso_req, db=self.db)
        self.assertIn("access_token", res)


if __name__ == "__main__":
    unittest.main()


