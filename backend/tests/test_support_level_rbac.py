import unittest
import uuid
from fastapi import HTTPException, status
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

import app.db.base
from app.db.base_class import Base
from app.models.user import User
from app.models.msp import MSP
from app.models.customer import Customer
from app.models.support_level import SupportLevel
from app.modules.support_level.api import (
    create_support_level,
    update_support_level,
    delete_support_level,
    reorder_support_levels,
    get_support_levels
)
from app.modules.support_level.schemas import (
    SupportLevelCreate,
    SupportLevelUpdate,
    SupportLevelReorderRequest
)


class TestSupportLevelRBAC(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine("sqlite:///:memory:", echo=False)
        Base.metadata.create_all(bind=self.engine)
        SessionLocal = sessionmaker(bind=self.engine)
        self.db = SessionLocal()

        self.msp_id = uuid.uuid4()
        self.customer_id = uuid.uuid4()

        # 1. Admin User
        self.admin = User(
            id=uuid.uuid4(),
            email="admin@test.com",
            full_name="Admin User",
            role="customer_admin",
            customer_id=self.customer_id,
            msp_id=self.msp_id,
            is_active=True,
            is_deleted=False,
            is_superuser=False
        )
        self.db.add(self.admin)

        # 2. Manager User (Hailey)
        self.manager = User(
            id=uuid.uuid4(),
            email="hailey.manager@test.com",
            full_name="Hailey",
            role="manager",
            customer_id=self.customer_id,
            msp_id=self.msp_id,
            is_active=True,
            is_deleted=False,
            is_superuser=False
        )
        self.db.add(self.manager)

        # 3. Incident Manager User
        self.incident_manager = User(
            id=uuid.uuid4(),
            email="inc.manager@test.com",
            full_name="Incident Manager",
            role="incident_manager",
            customer_id=self.customer_id,
            msp_id=self.msp_id,
            is_active=True,
            is_deleted=False,
            is_superuser=False
        )
        self.db.add(self.incident_manager)

        # 4. Problem Manager User
        self.problem_manager = User(
            id=uuid.uuid4(),
            email="prob.manager@test.com",
            full_name="Problem Manager",
            role="problem_manager",
            customer_id=self.customer_id,
            msp_id=self.msp_id,
            is_active=True,
            is_deleted=False,
            is_superuser=False
        )
        self.db.add(self.problem_manager)

        # 5. Agent User
        self.agent = User(
            id=uuid.uuid4(),
            email="agent@test.com",
            full_name="Agent User",
            role="agent",
            customer_id=self.customer_id,
            msp_id=self.msp_id,
            is_active=True,
            is_deleted=False,
            is_superuser=False
        )
        self.db.add(self.agent)

        # 6. Standard End User
        self.standard_user = User(
            id=uuid.uuid4(),
            email="user@test.com",
            full_name="Standard User",
            role="user",
            customer_id=self.customer_id,
            msp_id=self.msp_id,
            is_active=True,
            is_deleted=False,
            is_superuser=False
        )
        self.db.add(self.standard_user)

        self.db.commit()

    def tearDown(self):
        self.db.close()
        Base.metadata.drop_all(bind=self.engine)

    def test_manager_token_cannot_create_support_level(self):
        """Verify that a manager token (e.g. Hailey) is strictly rejected with 403 Forbidden."""
        payload = SupportLevelCreate(
            level_code="L1TEST",
            level_name="Level 1 Support",
            description="Test level created by manager",
            display_order=1
        )
        with self.assertRaises(HTTPException) as ctx:
            create_support_level(level_in=payload, db=self.db, current_user=self.manager)

        self.assertEqual(ctx.exception.status_code, status.HTTP_403_FORBIDDEN)
        self.assertEqual(ctx.exception.detail, "Only Administrators can configure Support Levels.")

    def test_incident_and_problem_managers_cannot_create_support_level(self):
        """Verify that incident_manager and problem_manager tokens are rejected with 403."""
        payload = SupportLevelCreate(
            level_code="L2TEST",
            level_name="Level 2 Support"
        )
        for mgr in [self.incident_manager, self.problem_manager]:
            with self.assertRaises(HTTPException) as ctx:
                create_support_level(level_in=payload, db=self.db, current_user=mgr)
            self.assertEqual(ctx.exception.status_code, status.HTTP_403_FORBIDDEN)
            self.assertEqual(ctx.exception.detail, "Only Administrators can configure Support Levels.")

    def test_agent_and_user_cannot_create_support_level(self):
        """Verify that agents and standard users are rejected with 403."""
        payload = SupportLevelCreate(
            level_code="L3TEST",
            level_name="Level 3 Support"
        )
        for non_admin in [self.agent, self.standard_user]:
            with self.assertRaises(HTTPException) as ctx:
                create_support_level(level_in=payload, db=self.db, current_user=non_admin)
            self.assertEqual(ctx.exception.status_code, status.HTTP_403_FORBIDDEN)
            self.assertEqual(ctx.exception.detail, "Only Administrators can configure Support Levels.")

    def test_admin_can_create_support_level(self):
        """Verify that an Administrator can successfully create a Support Level."""
        payload = SupportLevelCreate(
            level_code="L1ADMIN",
            level_name="Level 1 Admin Support",
            description="Created by Admin",
            display_order=1
        )
        resp = create_support_level(level_in=payload, db=self.db, current_user=self.admin)
        self.assertEqual(resp.httpCode, "200")
        self.assertEqual(resp.message, "support level created successful.")
        self.assertEqual(resp.level_code, "L1ADMIN")
        self.assertEqual(resp.createdByName, "Admin User")

    def test_manager_cannot_update_support_level(self):
        """Verify that a manager cannot update an existing support level."""
        # Create as admin
        payload = SupportLevelCreate(
            level_code="L4UPDATE",
            level_name="Level 4 Original",
            display_order=4
        )
        created = create_support_level(level_in=payload, db=self.db, current_user=self.admin)

        # Attempt update as manager
        update_payload = SupportLevelUpdate(level_name="Modified by Manager")
        with self.assertRaises(HTTPException) as ctx:
            update_support_level(level_id=created.id, level_in=update_payload, db=self.db, current_user=self.manager)

        self.assertEqual(ctx.exception.status_code, status.HTTP_403_FORBIDDEN)
        self.assertEqual(ctx.exception.detail, "Only Administrators can update Support Levels.")

    def test_manager_cannot_delete_support_level(self):
        """Verify that a manager cannot delete a support level."""
        # Create as admin
        payload = SupportLevelCreate(
            level_code="L5DEL",
            level_name="Level 5 Delete",
            display_order=5
        )
        created = create_support_level(level_in=payload, db=self.db, current_user=self.admin)

        # Attempt delete as manager
        with self.assertRaises(HTTPException) as ctx:
            delete_support_level(level_id=created.id, db=self.db, current_user=self.manager)

        self.assertEqual(ctx.exception.status_code, status.HTTP_403_FORBIDDEN)
        self.assertEqual(ctx.exception.detail, "Only Administrators can delete Support Levels.")

    def test_manager_cannot_reorder_support_levels(self):
        """Verify that a manager cannot reorder support levels."""
        payload = SupportLevelCreate(
            level_code="L6ORD",
            level_name="Level 6 Order",
            display_order=6
        )
        created = create_support_level(level_in=payload, db=self.db, current_user=self.admin)

        reorder_payload = SupportLevelReorderRequest(level_ids=[created.id])
        with self.assertRaises(HTTPException) as ctx:
            reorder_support_levels(reorder_in=reorder_payload, db=self.db, current_user=self.manager)

        self.assertEqual(ctx.exception.status_code, status.HTTP_403_FORBIDDEN)
        self.assertEqual(ctx.exception.detail, "Only Administrators can reorder Support Levels.")

    def test_special_characters_in_code_rejected_with_400(self):
        """Verify that special characters in level_code return 400 with expected message."""
        # Construct object bypassing pydantic validator to test endpoint check
        payload = SupportLevelCreate.model_construct(
            level_code="L1@#$",
            level_name="Invalid Characters Support",
            description="",
            display_order=1,
            badge_color=None,
            is_active=True
        )
        with self.assertRaises(HTTPException) as ctx:
            create_support_level(level_in=payload, db=self.db, current_user=self.admin)

        self.assertEqual(ctx.exception.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(
            ctx.exception.detail,
            "Support Level Code must contain only alphanumeric characters (e.g. L0, L1). Spaces and special characters are not allowed."
        )

    def test_invalid_length_in_code_rejected_with_400(self):
        """Verify that code length < 2 or > 10 returns 400 with expected message."""
        payload = SupportLevelCreate.model_construct(
            level_code="A",
            level_name="Short Code Support",
            description="",
            display_order=1,
            badge_color=None,
            is_active=True
        )
        with self.assertRaises(HTTPException) as ctx:
            create_support_level(level_in=payload, db=self.db, current_user=self.admin)

        self.assertEqual(ctx.exception.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(
            ctx.exception.detail,
            "Support Level Code must be between 2 and 10 alphanumeric characters (e.g. L0, L1)."
        )

    def test_empty_code_and_name_rejected_on_create_and_update(self):
        """Verify that empty, whitespace, or null level_code and level_name are strictly rejected."""
        from pydantic import ValidationError

        # Pydantic schema checks on create
        for bad_kwargs in [
            {"level_code": "", "level_name": "Valid Name"},
            {"level_code": "   ", "level_name": "Valid Name"},
            {"level_code": "L1", "level_name": ""},
            {"level_code": "L1", "level_name": "   "},
        ]:
            with self.assertRaises(ValidationError):
                SupportLevelCreate(**bad_kwargs)

        # Pydantic schema checks on update (empty, whitespace, and explicit null)
        for bad_upd in [
            {"level_code": ""},
            {"level_code": "   "},
            {"level_code": None},
            {"level_name": ""},
            {"level_name": "   "},
            {"level_name": None},
        ]:
            with self.assertRaises(ValidationError):
                SupportLevelUpdate(**bad_upd)

        # Endpoint checks bypassing Pydantic via model_construct
        for bad_code, bad_name, expected_msg in [
            ("", "Valid Name", "Support Level Code cannot be empty."),
            (None, "Valid Name", "Support Level Code cannot be empty."),
            ("L1", "", "Support Level Name cannot be empty."),
            ("L1", None, "Support Level Name cannot be empty."),
        ]:
            bad_create = SupportLevelCreate.model_construct(
                level_code=bad_code,
                level_name=bad_name,
                description="",
                display_order=1,
                badge_color=None,
                is_active=True,
            )
            with self.assertRaises(HTTPException) as ctx:
                create_support_level(level_in=bad_create, db=self.db, current_user=self.admin)
            self.assertEqual(ctx.exception.status_code, status.HTTP_400_BAD_REQUEST)
            self.assertEqual(ctx.exception.detail, expected_msg)

        created = create_support_level(
            level_in=SupportLevelCreate(level_code="L7VAL", level_name="Level 7 Valid", display_order=7),
            db=self.db,
            current_user=self.admin,
        )
        bad_upd_null_code = SupportLevelUpdate.model_construct(level_code=None)
        bad_upd_null_code.model_fields_set.add("level_code")
        with self.assertRaises(HTTPException) as ctx_code:
            update_support_level(level_id=created.id, level_in=bad_upd_null_code, db=self.db, current_user=self.admin)
        self.assertEqual(ctx_code.exception.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(ctx_code.exception.detail, "Support Level Code cannot be empty.")

        bad_upd_empty_name = SupportLevelUpdate.model_construct(level_name="   ")
        bad_upd_empty_name.model_fields_set.add("level_name")
        with self.assertRaises(HTTPException) as ctx_name:
            update_support_level(level_id=created.id, level_in=bad_upd_empty_name, db=self.db, current_user=self.admin)
        self.assertEqual(ctx_name.exception.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(ctx_name.exception.detail, "Support Level Name cannot be empty.")

    def test_invalid_strings_in_code_or_name_rejected_with_400(self):
        """Verify numbers-only codes and special-char/numbers-only names raise 400."""
        for bad_code, bad_name in [
            ("1234", "Valid Name"),
            ("L1", "!@#$"),
            ("L1", "123456"),
            ("L1", "Bad@Name!"),
            ("L1", "---"),
        ]:
            payload = SupportLevelCreate.model_construct(
                level_code=bad_code,
                level_name=bad_name,
                description="",
                display_order=1,
                badge_color=None,
                is_active=True,
            )
            with self.assertRaises(HTTPException) as ctx:
                create_support_level(level_in=payload, db=self.db, current_user=self.admin)
            self.assertEqual(ctx.exception.status_code, status.HTTP_400_BAD_REQUEST)


if __name__ == "__main__":
    unittest.main()
