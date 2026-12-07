import unittest
from uuid import uuid4
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from app.db.base_class import Base
from app.models.msp import MSP
from app.models.customer import Customer
from app.models.user import User
from app.modules.user_management.repository import user_mgmt_repo
from app.modules.user_management.api import list_users
from app.api.tenant_scope import TenantScope

class TestCustomerDeletionUserIsolation(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine("sqlite:///:memory:")
        Base.metadata.create_all(bind=self.engine)
        Session = sessionmaker(bind=self.engine)
        self.db = Session()

        # Create MSP
        self.msp = MSP(id=uuid4(), name="Test MSP", code="TMSP", domain="testmsp.com", is_active=True)
        self.db.add(self.msp)

        # Create MSP Admin
        self.msp_admin = User(
            id=uuid4(),
            email="mspadmin@test.com",
            full_name="MSP Admin",
            role="admin",
            user_type="msp",
            msp_id=self.msp.id,
            customer_id=None,
            is_active=True,
            is_deleted=False
        )
        self.db.add(self.msp_admin)

        # Create MSP Internal Agent
        self.msp_agent = User(
            id=uuid4(),
            email="mspot@test.com",
            full_name="MSP Agent",
            role="agent",
            user_type="msp",
            msp_id=self.msp.id,
            customer_id=None,
            is_active=True,
            is_deleted=False
        )
        self.db.add(self.msp_agent)

        # Create Customer
        self.customer = Customer(
            id=uuid4(),
            name="Acme Corp",
            code="ACME",
            slug="acme",
            msp_id=self.msp.id,
            is_active=True,
            status="active"
        )
        self.db.add(self.customer)

        # Create Customer Admin
        self.cust_admin = User(
            id=uuid4(),
            email="admin@acme.com",
            full_name="Acme Admin",
            role="customer_admin",
            user_type="customer",
            msp_id=self.msp.id,
            customer_id=self.customer.id,
            is_active=True,
            is_deleted=False
        )
        self.db.add(self.cust_admin)

        # Create Customer Employee
        self.cust_emp = User(
            id=uuid4(),
            email="employee@acme.com",
            full_name="Acme Employee",
            role="employee",
            user_type="customer",
            msp_id=self.msp.id,
            customer_id=self.customer.id,
            is_active=True,
            is_deleted=False
        )
        self.db.add(self.cust_emp)
        self.db.commit()

    def tearDown(self):
        self.db.close()
        Base.metadata.drop_all(bind=self.engine)

    def test_msp_internal_list_only_contains_msp_users(self):
        """MSP internal query must strictly return MSP users, not customer users."""
        users = user_mgmt_repo.get_multi(self.db, msp_id=self.msp.id)
        emails = [u.email for u in users]
        self.assertIn("mspadmin@test.com", emails)
        self.assertIn("mspot@test.com", emails)
        self.assertNotIn("admin@acme.com", emails)
        self.assertNotIn("employee@acme.com", emails)

    def test_customer_deletion_deactivates_and_excludes_customer_employees(self):
        """When a customer is deleted, customer employees must be deactivated, soft-deleted, and never show up in MSP list."""
        # Delete customer
        self.db.delete(self.customer)
        self.db.commit()

        # Refresh customer users
        cust_admin_db = self.db.query(User).filter(User.id == self.cust_admin.id).first()
        cust_emp_db = self.db.query(User).filter(User.id == self.cust_emp.id).first()

        self.assertFalse(cust_admin_db.is_active)
        self.assertTrue(cust_admin_db.is_deleted)
        self.assertEqual(cust_admin_db.activation_status, "Disabled")
        self.assertEqual(cust_admin_db.user_type, "customer")

        self.assertFalse(cust_emp_db.is_active)
        self.assertTrue(cust_emp_db.is_deleted)
        self.assertEqual(cust_emp_db.activation_status, "Disabled")
        self.assertEqual(cust_emp_db.user_type, "customer")

        # Verify MSP query does NOT contain deleted customer users
        users = user_mgmt_repo.get_multi(self.db, msp_id=self.msp.id)
        emails = [u.email for u in users]
        self.assertEqual(len(users), 2)
        self.assertIn("mspadmin@test.com", emails)
        self.assertIn("mspot@test.com", emails)
        self.assertNotIn("admin@acme.com", emails)
        self.assertNotIn("employee@acme.com", emails)

    def test_orphaned_customer_user_with_null_customer_id_is_never_msp_staff(self):
        """Even if an orphaned user row somehow has customer_id=None, user_type='customer' or customer_admin role prevents leaking into MSP staff."""
        orphaned_user = User(
            id=uuid4(),
            email="orphaned@client.com",
            full_name="Orphaned Client User",
            role="customer_admin",
            user_type="customer",
            msp_id=self.msp.id,
            customer_id=None,  # simulating hard DB delete that set customer_id = NULL
            is_active=True,
            is_deleted=False
        )
        self.db.add(orphaned_user)
        self.db.commit()

        # Verify get_multi does NOT return orphaned customer user
        users = user_mgmt_repo.get_multi(self.db, msp_id=self.msp.id)
        emails = [u.email for u in users]
        self.assertNotIn("orphaned@client.com", emails)

        # Verify list_users API with MSP internal scope does NOT return orphaned customer user
        msp_users = list_users(
            skip=0,
            limit=50,
            customer_id="msp_internal",
            db=self.db,
            current_user=self.msp_admin
        )
        api_emails = [u.email for u in msp_users]
        self.assertNotIn("orphaned@client.com", api_emails)
        self.assertIn("mspadmin@test.com", api_emails)
        self.assertIn("mspot@test.com", api_emails)
