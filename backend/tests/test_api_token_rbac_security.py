import os
import sys
import unittest
from unittest.mock import patch
from uuid import uuid4

from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

import app.db.base  # noqa: F401 - register all SQLAlchemy models
from app.api.deps import get_db
from app.core.security import create_access_token, get_password_hash
from app.db.base_class import Base
from app.main import app
from app.models.customer import Customer
from app.models.msp import MSP
from app.models.ticket import Ticket
from app.models.user import User


class TestAPITokenRBACSecurity(unittest.TestCase):
    """Comprehensive API token validation and RBAC enforcement regression suite."""

    @classmethod
    def setUpClass(cls):
        cls.engine = create_engine(
            "sqlite://",
            connect_args={"check_same_thread": False},
            poolclass=StaticPool,
        )
        cls.TestingSessionLocal = sessionmaker(
            autocommit=False, autoflush=False, bind=cls.engine
        )

    def setUp(self):
        Base.metadata.create_all(bind=self.engine)
        self.db = self.TestingSessionLocal()

        def override_get_db():
            try:
                yield self.db
            finally:
                pass

        app.dependency_overrides[get_db] = override_get_db
        self.client = TestClient(app)

        self.msp_a = MSP(
            id=uuid4(),
            name="Alpha MSP",
            code=f"ALPHA{uuid4().hex[:4].upper()}",
            domain=f"alpha-{uuid4().hex[:4]}.local",
            is_active=True,
            status="active",
        )
        self.msp_b = MSP(
            id=uuid4(),
            name="Beta MSP",
            code=f"BETA{uuid4().hex[:4].upper()}",
            domain=f"beta-{uuid4().hex[:4]}.local",
            is_active=True,
            status="active",
        )
        self.db.add_all([self.msp_a, self.msp_b])

        self.cust_a = Customer(
            id=uuid4(),
            name="Acme Corp",
            code=f"ACME{uuid4().hex[:4].upper()}",
            msp_id=self.msp_a.id,
            is_active=True,
            is_deleted=False,
            status="active",
        )
        self.cust_b = Customer(
            id=uuid4(),
            name="Beta Corp",
            code=f"BCORP{uuid4().hex[:4].upper()}",
            msp_id=self.msp_b.id,
            is_active=True,
            is_deleted=False,
            status="active",
        )
        self.db.add_all([self.cust_a, self.cust_b])

        pw_hash = get_password_hash("TestPass123!")

        self.msp_admin = User(
            id=uuid4(),
            email="msp_admin@alpha.local",
            full_name="MSP Admin",
            hashed_password=pw_hash,
            role="msp_admin",
            msp_id=self.msp_a.id,
            is_active=True,
            activation_status="Active",
        )
        self.msp_agent = User(
            id=uuid4(),
            email="msp_agent@alpha.local",
            full_name="MSP Agent",
            hashed_password=pw_hash,
            role="agent",
            msp_id=self.msp_a.id,
            is_active=True,
            activation_status="Active",
        )
        self.msp_incident_agent = User(
            id=uuid4(),
            email="inc_l1@alpha.local",
            full_name="Incident L1 Agent",
            hashed_password=pw_hash,
            role="incident_agent_l1",
            msp_id=self.msp_a.id,
            is_active=True,
            activation_status="Active",
        )
        self.msp_manager = User(
            id=uuid4(),
            email="msp_mgr@alpha.local",
            full_name="MSP Manager",
            hashed_password=pw_hash,
            role="manager",
            msp_id=self.msp_a.id,
            is_active=True,
            activation_status="Active",
        )
        self.cust_admin = User(
            id=uuid4(),
            email="cust_admin@acme.local",
            full_name="Customer Admin",
            hashed_password=pw_hash,
            role="customer_admin",
            msp_id=self.msp_a.id,
            customer_id=self.cust_a.id,
            is_active=True,
            activation_status="Active",
        )
        self.cust_user_a1 = User(
            id=uuid4(),
            email="user_a1@acme.local",
            full_name="User A1",
            hashed_password=pw_hash,
            role="user",
            msp_id=self.msp_a.id,
            customer_id=self.cust_a.id,
            is_active=True,
            activation_status="Active",
        )
        self.cust_user_a2 = User(
            id=uuid4(),
            email="user_a2@acme.local",
            full_name="User A2",
            hashed_password=pw_hash,
            role="employee",
            msp_id=self.msp_a.id,
            customer_id=self.cust_a.id,
            is_active=True,
            activation_status="Active",
        )
        self.cust_user_b = User(
            id=uuid4(),
            email="user_b@bcorp.local",
            full_name="User B",
            hashed_password=pw_hash,
            role="user",
            msp_id=self.msp_b.id,
            customer_id=self.cust_b.id,
            is_active=True,
            activation_status="Active",
        )
        # Demoted user: DB says agent (even with stale is_primary_admin flag),
        # while an older JWT still carries role="admin".
        self.demoted_agent = User(
            id=uuid4(),
            email="demoted@alpha.local",
            full_name="Demoted Agent",
            hashed_password=pw_hash,
            role="agent",
            is_primary_admin=True,
            msp_id=self.msp_a.id,
            is_active=True,
            activation_status="Active",
        )
        self.disabled_user = User(
            id=uuid4(),
            email="disabled@alpha.local",
            full_name="Disabled User",
            hashed_password=pw_hash,
            role="admin",
            msp_id=self.msp_a.id,
            is_active=False,
            activation_status="Disabled",
        )
        self.db.add_all([
            self.msp_admin,
            self.msp_agent,
            self.msp_incident_agent,
            self.msp_manager,
            self.cust_admin,
            self.cust_user_a1,
            self.cust_user_a2,
            self.cust_user_b,
            self.demoted_agent,
            self.disabled_user,
        ])
        self.db.commit()

    def tearDown(self):
        app.dependency_overrides.clear()
        self.db.close()
        Base.metadata.drop_all(bind=self.engine)

    def _headers(self, user: User, claim_role: str = None) -> dict:
        extra = {
            "role": claim_role if claim_role is not None else user.role,
            "msp_id": str(user.msp_id) if user.msp_id else None,
            "customer_id": str(user.customer_id) if user.customer_id else None,
        }
        token = create_access_token(subject=str(user.id), extra_claims=extra)
        return {"Authorization": f"Bearer {token}"}

    # ── 1. SLA & SLA Contracts Enforcement ──────────────────────────────

    def test_sla_upsert_and_bulk_upsert_reject_agent_manager_user_and_stale_admin_token(self):
        upsert_payload = {
            "tier_name": "Platinum SLA",
            "priority": "P1 - Critical",
            "response_time_minutes": 15,
            "resolution_time_minutes": 60,
        }
        bulk_payload = {
            "tier_name": "Enterprise SLA",
            "customer_id": str(self.cust_a.id),
            "items": [
                {"priority": "P1 - Critical", "response_time_minutes": 15, "resolution_time_minutes": 120},
                {"priority": "P2 - High", "response_time_minutes": 30, "resolution_time_minutes": 240},
            ],
        }

        for actor, claim in [
            (self.msp_agent, "agent"),
            (self.msp_incident_agent, "incident_agent_l1"),
            (self.msp_manager, "manager"),
            (self.cust_user_a1, "user"),
            (self.demoted_agent, "admin"),  # Stale admin JWT must NOT bypass DB role
        ]:
            resp = self.client.post("/api/v1/sla/upsert", json=upsert_payload, headers=self._headers(actor, claim))
            self.assertEqual(resp.status_code, 403, f"Expected 403 for {actor.email} on /sla/upsert, got {resp.status_code}: {resp.text}")

            resp_bulk = self.client.post("/api/v1/sla/bulk-upsert", json=bulk_payload, headers=self._headers(actor, claim))
            self.assertEqual(resp_bulk.status_code, 403, f"Expected 403 for {actor.email} on /sla/bulk-upsert, got {resp_bulk.status_code}: {resp_bulk.text}")

        ok_resp = self.client.post("/api/v1/sla/upsert", json=upsert_payload, headers=self._headers(self.msp_admin))
        self.assertEqual(ok_resp.status_code, 200, ok_resp.text)

        ok_bulk = self.client.post("/api/v1/sla/bulk-upsert", json=bulk_payload, headers=self._headers(self.msp_admin))
        self.assertEqual(ok_bulk.status_code, 200, ok_bulk.text)

    def test_contract_creation_rejects_agent_manager_and_customer_admin(self):
        payload = {
            "customer_id": str(self.cust_a.id),
            "contract_name": "Agent Injected SLA Contract",
            "contract_number": f"CNT-{uuid4().hex[:6].upper()}",
            "contract_type": "Gold",
            "sla_template_name": "Gold SLA",
        }

        for actor in [self.msp_agent, self.msp_incident_agent, self.msp_manager, self.cust_admin, self.cust_user_a1, self.demoted_agent]:
            resp = self.client.post("/api/v1/contracts", json=payload, headers=self._headers(actor))
            self.assertEqual(resp.status_code, 403, f"Expected 403 for {actor.email} on POST /contracts, got {resp.status_code}: {resp.text}")

        ok_resp = self.client.post("/api/v1/contracts", json=payload, headers=self._headers(self.msp_admin))
        self.assertEqual(ok_resp.status_code, 201, ok_resp.text)

    def test_problem_sla_rejects_agent_and_customer_admin(self):
        payload = {
            "name": "Customer Injected Problem SLA",
            "customer_id": None,
            "is_active": True,
        }

        for actor in [self.msp_agent, self.msp_manager, self.cust_admin, self.cust_user_a1]:
            resp = self.client.post("/api/v1/problem-sla", json=payload, headers=self._headers(actor))
            self.assertEqual(resp.status_code, 403, f"Expected 403 for {actor.email} on POST /problem-sla, got {resp.status_code}: {resp.text}")

        ok_resp = self.client.post("/api/v1/problem-sla", json=payload, headers=self._headers(self.msp_admin))
        self.assertEqual(ok_resp.status_code, 201, ok_resp.text)

    # ── 2. Other Sensitive / Admin APIs Token Validation ────────────────

    def test_customer_creation_rejects_msp_agent(self):
        payload = {
            "name": "Unauthorized Customer",
            "code": f"UNAUTH{uuid4().hex[:4].upper()}",
            "contact_email": "unauth@example.com",
        }
        resp_agent = self.client.post("/api/v1/customers", json=payload, headers=self._headers(self.msp_agent))
        self.assertEqual(resp_agent.status_code, 403, resp_agent.text)

        resp_mgr = self.client.post("/api/v1/customers", json=payload, headers=self._headers(self.msp_manager))
        self.assertEqual(resp_mgr.status_code, 403, resp_mgr.text)

    def test_audit_logs_and_escalation_evaluate_reject_non_admins(self):
        for actor in [self.msp_agent, self.msp_manager, self.cust_user_a1]:
            resp_audit = self.client.get("/api/v1/audit-logs", headers=self._headers(actor))
            self.assertEqual(resp_audit.status_code, 403, resp_audit.text)

            resp_eval = self.client.post("/api/v1/admin/escalation-rules/evaluate", headers=self._headers(actor))
            self.assertEqual(resp_eval.status_code, 403, resp_eval.text)

        ok_audit = self.client.get("/api/v1/audit-logs", headers=self._headers(self.msp_admin))
        self.assertEqual(ok_audit.status_code, 200, ok_audit.text)

        with patch("app.services.escalation_engine.evaluate_escalation_rules", return_value={"evaluated": 0}):
            ok_eval = self.client.post("/api/v1/admin/escalation-rules/evaluate", headers=self._headers(self.msp_admin))
        self.assertEqual(ok_eval.status_code, 200, ok_eval.text)

    def test_routing_simulator_and_config_endpoints_reject_agents_and_users(self):
        sim_payload = {"category_name": "Network", "priority": "P2 - High"}
        for actor in [self.msp_agent, self.cust_user_a1]:
            resp_sim = self.client.post("/api/v1/routing-rules/test-routing", json=sim_payload, headers=self._headers(actor))
            self.assertEqual(resp_sim.status_code, 403, resp_sim.text)

            resp_cat = self.client.post("/api/v1/categories", json={"name": "RogueCat"}, headers=self._headers(actor))
            self.assertEqual(resp_cat.status_code, 403, resp_cat.text)

            resp_cfg = self.client.put("/api/v1/settings", json={"organization_name": "Hacked"}, headers=self._headers(actor))
            self.assertEqual(resp_cfg.status_code, 403, resp_cfg.text)

        ok_sim = self.client.post("/api/v1/routing-rules/test-routing", json=sim_payload, headers=self._headers(self.msp_admin))
        self.assertEqual(ok_sim.status_code, 200, ok_sim.text)

    def test_incident_patch_and_status_enforce_tenant_and_ownership(self):
        ticket = Ticket(
            id=uuid4(),
            ticket_number="INC990001",
            title="Sensitive Tenant A Incident",
            description="Private details",
            priority="P2 - High",
            status="New",
            msp_id=self.msp_a.id,
            customer_id=self.cust_a.id,
            requester_id=self.cust_user_a1.id,
        )
        self.db.add(ticket)
        self.db.commit()

        # Cross-tenant user must get 404 (not leaking existence or allowing mutation)
        resp_cross_status = self.client.get(f"/api/v1/incidents/{ticket.ticket_number}/status", headers=self._headers(self.cust_user_b))
        self.assertEqual(resp_cross_status.status_code, 404, resp_cross_status.text)

        resp_cross_patch = self.client.patch(
            f"/api/v1/incidents/{ticket.ticket_number}",
            json={"priority": "P1 - Critical"},
            headers=self._headers(self.cust_user_b),
        )
        self.assertEqual(resp_cross_patch.status_code, 404, resp_cross_patch.text)

        # Another end user in the same tenant cannot read/mutate someone else's ticket
        resp_other_status = self.client.get(f"/api/v1/incidents/{ticket.ticket_number}/status", headers=self._headers(self.cust_user_a2))
        self.assertEqual(resp_other_status.status_code, 403, resp_other_status.text)

        resp_other_patch = self.client.patch(
            f"/api/v1/incidents/{ticket.ticket_number}",
            json={"priority": "P1 - Critical"},
            headers=self._headers(self.cust_user_a2),
        )
        self.assertEqual(resp_other_patch.status_code, 403, resp_other_patch.text)

    def test_integration_api_docs_and_inactive_user_tokens_rejected(self):
        fake_id = uuid4()
        self.assertEqual(self.client.get(f"/api/v1/integrations/{fake_id}/api-docs").status_code, 401)
        self.assertEqual(
            self.client.get(f"/api/v1/integrations/{fake_id}/api-docs", headers=self._headers(self.msp_agent)).status_code,
            403,
        )
        # Disabled user token must be rejected
        self.assertIn(
            self.client.get("/api/v1/audit-logs", headers=self._headers(self.disabled_user)).status_code,
            (401, 403),
        )

    def test_manager_agent_end_user_rejected_on_admin_only_endpoints_matching_ui(self):
        from app.models.support_level import SupportLevel
        sl = SupportLevel(
            id=uuid4(),
            level_code="L1",
            level_name="Service Desk",
            msp_id=self.msp_a.id,
            is_active=True,
        )
        self.db.add(sl)
        self.db.commit()

        # Create an assignment group as MSP Admin for PUT/DELETE tests
        ag_resp = self.client.post(
            "/api/v1/assignment-groups",
            json={
                "name": "L1 Support Group",
                "description": "Primary L1",
                "support_level": "L1",
                "support_level_id": str(sl.id),
                "assignment_method": "Manual Claim",
                "is_active": True,
            },
            headers=self._headers(self.msp_admin),
        )
        self.assertEqual(ag_resp.status_code, 201, ag_resp.text)
        ag_id = ag_resp.json()["id"]

        for actor in [self.msp_manager, self.msp_agent, self.cust_user_a1, self.demoted_agent]:
            headers = self._headers(actor)
            # Categories (Admin Console - Admin only on UI)
            cat_resp = self.client.post("/api/v1/categories", json={"name": "ManagerCat"}, headers=headers)
            self.assertEqual(cat_resp.status_code, 403, f"Expected 403 for {actor.email} on POST /categories: {cat_resp.text}")
            self.assertEqual(cat_resp.json().get("detail"), "Admin privileges required to manage categories.")

            # Assignment Groups PUT/DELETE (Admin only on UI)
            self.assertEqual(
                self.client.put(f"/api/v1/assignment-groups/{ag_id}", json={"description": "Hijack"}, headers=headers).status_code,
                403,
            )
            self.assertEqual(
                self.client.delete(f"/api/v1/assignment-groups/{ag_id}", headers=headers).status_code,
                403,
            )

            # Routing Rules (Admin Console - Admin only on UI)
            self.assertEqual(self.client.get("/api/v1/routing-rules", headers=headers).status_code, 403)
            self.assertEqual(
                self.client.post(
                    "/api/v1/routing-rules",
                    json={"rule_name": "Rogue Rule", "target_assignment_group_id": ag_id},
                    headers=headers,
                ).status_code,
                403,
            )

            # Escalation Rules (Admin only on UI)
            self.assertEqual(self.client.get("/api/v1/admin/escalation-rules", headers=headers).status_code, 403)
            self.assertEqual(
                self.client.post(
                    "/api/v1/admin/escalation-rules",
                    json={"name": "Rogue Esc", "source_group_id": ag_id, "target_group_id": ag_id},
                    headers=headers,
                ).status_code,
                403,
            )

            # Integrations (Admin only on UI)
            self.assertEqual(self.client.get("/api/v1/integrations", headers=headers).status_code, 403)
            self.assertEqual(
                self.client.post("/api/v1/integrations", json={"name": "Rogue Int", "integration_type": "webhook"}, headers=headers).status_code,
                403,
            )

            # Support Levels (even demoted agent with stale is_primary_admin=True must be 403)
            self.assertEqual(
                self.client.post(
                    "/api/v1/support-levels",
                    json={"level_code": "L9", "level_name": "Tier Nine"},
                    headers=headers,
                ).status_code,
                403,
            )

        ok_cat = self.client.post("/api/v1/categories", json={"name": "AdminAllowedCat"}, headers=self._headers(self.msp_admin))
        self.assertEqual(ok_cat.status_code, 201, ok_cat.text)

    def test_end_user_rejected_on_staff_only_queue_and_incident_actions(self):
        ticket = Ticket(
            id=uuid4(),
            ticket_number="INC990002",
            title="Requester End User Ticket",
            description="End user cannot run staff workflow actions",
            priority="P2 - High",
            status="New",
            msp_id=self.msp_a.id,
            customer_id=self.cust_a.id,
            requester_id=self.cust_user_a1.id,
            created_by=self.cust_user_a1.id,
        )
        self.db.add(ticket)
        self.db.commit()

        user_headers = self._headers(self.cust_user_a1)
        for path in ["/api/v1/queues/available", "/api/v1/queues/my", "/api/v1/queues/team"]:
            self.assertEqual(self.client.get(path, headers=user_headers).status_code, 403, f"Expected 403 on {path}")

        self.assertEqual(self.client.post(f"/api/v1/incidents/{ticket.id}/accept", headers=user_headers).status_code, 403)
        self.assertEqual(
            self.client.post(
                f"/api/v1/incidents/{ticket.id}/request-info",
                json={"message": "Need info"},
                headers=user_headers,
            ).status_code,
            403,
        )
        self.assertEqual(
            self.client.post(
                f"/api/v1/incidents/{ticket.id}/hold",
                json={"hold_reason": "Vendor"},
                headers=user_headers,
            ).status_code,
            403,
        )
        self.assertEqual(self.client.post(f"/api/v1/incidents/{ticket.id}/acknowledge", headers=user_headers).status_code, 403)
        self.assertEqual(
            self.client.post(
                f"/api/v1/incidents/{ticket.id}/resolve",
                json={"resolution_summary": "Done resolving", "resolution_code": "Solved - Permanently"},
                headers=user_headers,
            ).status_code,
            403,
        )
        self.assertEqual(
            self.client.post(
                f"/api/v1/incidents/{ticket.id}/work-notes",
                json={"content": "Note", "is_public": False},
                headers=user_headers,
            ).status_code,
            403,
        )
        self.assertEqual(self.client.delete(f"/api/v1/incidents/{ticket.id}", headers=user_headers).status_code, 403)

    def test_assignment_group_rejects_invalid_assignment_method_on_create_and_update(self):
        from app.models.support_level import SupportLevel
        sl = SupportLevel(
            id=uuid4(),
            level_code="L1",
            level_name="Service Desk",
            msp_id=self.msp_a.id,
            is_active=True,
        )
        self.db.add(sl)
        self.db.commit()
        admin_headers = self._headers(self.msp_admin)

        for bad_method in ["Manual dfvnfdsjv", "InvalidStrategy", ""]:
            bad_create = self.client.post(
                "/api/v1/assignment-groups",
                json={
                    "name": f"Bad Group {uuid4().hex[:4]}",
                    "description": "Invalid method test",
                    "support_level": "L1",
                    "support_level_id": str(sl.id),
                    "assignment_method": bad_method,
                    "is_active": True,
                },
                headers=admin_headers,
            )
            self.assertIn(
                bad_create.status_code,
                (400, 422),
                f"Expected 400/422 for assignment_method='{bad_method}', got {bad_create.status_code}: {bad_create.text}",
            )
            self.assertIn("Invalid assignment_method", bad_create.text)

        ok_create = self.client.post(
            "/api/v1/assignment-groups",
            json={
                "name": f"Valid RR Group {uuid4().hex[:4]}",
                "description": "Valid method test",
                "support_level": "L1",
                "support_level_id": str(sl.id),
                "assignment_method": "Round Robin",
                "is_active": True,
            },
            headers=admin_headers,
        )
        self.assertEqual(ok_create.status_code, 201, ok_create.text)
        ag_id = ok_create.json()["id"]

        bad_update = self.client.put(
            f"/api/v1/assignment-groups/{ag_id}",
            json={"assignment_method": "Manual dfvnfdsjv"},
            headers=admin_headers,
        )
        self.assertIn(bad_update.status_code, (400, 422), bad_update.text)
        self.assertIn("Invalid assignment_method", bad_update.text)

    def test_reported_for_accepts_empty_or_null_display_order(self):
        admin_headers = self._headers(self.msp_admin)
        resp = self.client.post(
            "/api/v1/incident-form-config/reported-for",
            json={
                "option_key": "Pearline",
                "option_label": "CristianShaniya",
                "option_icon": "user",
                "is_active": True,
                "display_order": "",
            },
            headers=admin_headers,
        )
        self.assertEqual(resp.status_code, 200, resp.text)
        body = resp.json()
        self.assertIsInstance(body["display_order"], int)
        self.assertGreaterEqual(body["display_order"], 1)

        upd = self.client.put(
            f"/api/v1/incident-form-config/reported-for/{body['id']}",
            json={"option_label": "CristianShaniya Updated", "display_order": ""},
            headers=admin_headers,
        )
        self.assertEqual(upd.status_code, 200, upd.text)
        self.assertEqual(upd.json()["display_order"], body["display_order"])

    def _sla_items(self, p1_resp=15, p1_res=120):
        return [
            {"priority": "P1 - Critical", "response_time_minutes": p1_resp, "resolution_time_minutes": p1_res},
            {"priority": "P2 - High", "response_time_minutes": 30, "resolution_time_minutes": 240},
            {"priority": "P3 - Moderate", "response_time_minutes": 60, "resolution_time_minutes": 480},
            {"priority": "P4 - Low", "response_time_minutes": 120, "resolution_time_minutes": 1440},
        ]

    def test_sla_duplicate_tier_name_rejected(self):
        from app.models.sla import SLA

        admin_headers = self._headers(self.msp_admin)
        payload = {
            "name": "Madhu SLA",
            "tier_name": "Madhu SLA",
            "description": "Primary tier",
            "items": self._sla_items(),
        }
        first = self.client.post("/api/v1/sla/bulk-upsert", json=payload, headers=admin_headers)
        self.assertEqual(first.status_code, 200, first.text)

        dup_exact = self.client.post("/api/v1/sla/bulk-upsert", json=payload, headers=admin_headers)
        self.assertEqual(dup_exact.status_code, 400, dup_exact.text)
        self.assertIn("already exists", dup_exact.text)

        dup_case = self.client.post(
            "/api/v1/sla/bulk-upsert",
            json={**payload, "name": "madhu sla", "tier_name": "madhu sla"},
            headers=admin_headers,
        )
        self.assertEqual(dup_case.status_code, 400, dup_case.text)

        count = self.db.query(SLA).filter(SLA.msp_id == self.msp_a.id, SLA.customer_id.is_(None)).count()
        self.assertEqual(count, 4)

        second = self.client.post(
            "/api/v1/sla/bulk-upsert",
            json={**payload, "name": "Backup SLA", "tier_name": "Backup SLA"},
            headers=admin_headers,
        )
        self.assertEqual(second.status_code, 200, second.text)

        rename_collide = self.client.post(
            "/api/v1/sla/bulk-upsert",
            json={**payload, "name": "Madhu SLA", "tier_name": "Madhu SLA", "original_tier_name": "Backup SLA"},
            headers=admin_headers,
        )
        self.assertEqual(rename_collide.status_code, 400, rename_collide.text)

    def test_sla_reopen_window_unit_preserved(self):
        from app.models.sla import SLA

        admin_headers = self._headers(self.msp_admin)
        create_mins = self.client.post(
            "/api/v1/sla/bulk-upsert",
            json={
                "name": "Minutes SLA",
                "tier_name": "Minutes SLA",
                "items": self._sla_items(),
                "reopen_window_hours": 1.0,  # 60 minutes - previously guessed as 1 Hour
                "reopen_window_unit": "mins",
                "auto_close_days": 0.0417,
            },
            headers=admin_headers,
        )
        self.assertEqual(create_mins.status_code, 200, create_mins.text)
        self.assertEqual(create_mins.json().get("reopen_window_unit"), "mins")

        tiers = self.client.get("/api/v1/sla/tiers", headers=admin_headers)
        self.assertEqual(tiers.status_code, 200, tiers.text)
        mins_tier = next((t for t in tiers.json() if t["name"] == "Minutes SLA"), None)
        self.assertIsNotNone(mins_tier)
        self.assertEqual(mins_tier["reopen_window_unit"], "mins")
        self.assertAlmostEqual(mins_tier["reopen_window_hours"], 1.0, places=2)

        slas = self.client.get("/api/v1/sla", headers=admin_headers)
        self.assertEqual(slas.status_code, 200, slas.text)
        slas_data = slas.json()
        slas_list = slas_data if isinstance(slas_data, list) else [slas_data]
        mins_sla = next((t for t in slas_list if t["name"] == "Minutes SLA"), None)
        self.assertIsNotNone(mins_sla)
        self.assertEqual(mins_sla["reopen_window_unit"], "mins")

        update_hrs = self.client.post(
            "/api/v1/sla/bulk-upsert",
            json={
                "name": "Minutes SLA",
                "tier_name": "Minutes SLA",
                "original_tier_name": "Minutes SLA",
                "items": self._sla_items(),
                "reopen_window_hours": 24.0,  # 24 hours - previously guessed as 1 Day
                "reopen_window_unit": "hrs",
                "auto_close_days": 1.0,
            },
            headers=admin_headers,
        )
        self.assertEqual(update_hrs.status_code, 200, update_hrs.text)
        self.assertEqual(update_hrs.json().get("reopen_window_unit"), "hrs")

        row = self.db.query(SLA).filter(SLA.msp_id == self.msp_a.id, SLA.tier_name == "Minutes SLA").first()
        self.assertEqual(row.reopen_window_unit, "hrs")

        tiers_after = self.client.get("/api/v1/sla/tiers", headers=admin_headers)
        hrs_tier = next((t for t in tiers_after.json() if t["name"] == "Minutes SLA"), None)
        self.assertEqual(hrs_tier["reopen_window_unit"], "hrs")
        self.assertAlmostEqual(hrs_tier["reopen_window_hours"], 24.0, places=2)

    def test_msp_sla_edit_reflects_on_associated_customers(self):
        from app.models.sla import SLA

        admin_headers = self._headers(self.msp_admin)
        cust_headers = self._headers(self.cust_admin)

        self.cust_a.sla_contract = "Madhu SLA"
        cust_a2 = Customer(
            id=uuid4(),
            name="Acme Sync Corp",
            code=f"ACMES{uuid4().hex[:4].upper()}",
            msp_id=self.msp_a.id,
            sla_contract="Madhu SLA",
            is_active=True,
            is_deleted=False,
            status="active",
        )
        self.db.add(cust_a2)
        self.db.commit()

        created = self.client.post(
            "/api/v1/sla/bulk-upsert",
            json={
                "name": "Madhu SLA",
                "tier_name": "Madhu SLA",
                "description": "Initial MSP SLA",
                "items": self._sla_items(p1_resp=15, p1_res=120),
                "business_hours_mode": "24x7",
                "business_hours_text": "24x7 Support",
                "reopen_window_hours": 12.0,
                "reopen_window_unit": "hrs",
                "auto_close_days": 0.5,
            },
            headers=admin_headers,
        )
        self.assertEqual(created.status_code, 200, created.text)

        # Customer with sla_contract='Madhu SLA' sees inherited MSP SLA
        cust_tiers = self.client.get("/api/v1/sla/tiers", headers=cust_headers)
        self.assertEqual(cust_tiers.status_code, 200, cust_tiers.text)
        tier_names = [t["name"] for t in cust_tiers.json()]
        self.assertIn("Madhu SLA", tier_names)
        madhu_before = next(t for t in cust_tiers.json() if t["name"] == "Madhu SLA")
        self.assertEqual(madhu_before["p1"]["respMins"], 15)

        # Seed a customer-scoped SLA row on cust_a2 for the same contracted tier to verify sync
        self.db.add(
            SLA(
                id=uuid4(),
                name="Madhu SLA - P1",
                tier_name="Madhu SLA",
                description="Stale customer row",
                priority="P1 - Critical",
                response_time_minutes=15,
                resolution_time_minutes=120,
                msp_id=self.msp_a.id,
                customer_id=cust_a2.id,
                reopen_window_hours=48.0,
                reopen_window_unit="days",
            )
        )
        self.db.commit()

        # MSP Admin edits the tier
        updated = self.client.post(
            "/api/v1/sla/bulk-upsert",
            json={
                "name": "Madhu SLA",
                "tier_name": "Madhu SLA",
                "original_tier_name": "Madhu SLA",
                "description": "Updated MSP SLA Details",
                "items": self._sla_items(p1_resp=10, p1_res=90),
                "business_hours_mode": "8x5",
                "business_hours_text": "Mon-Fri 09:00 - 18:00",
                "reopen_window_hours": 0.5,
                "reopen_window_unit": "mins",
                "auto_close_days": 0.0208,
            },
            headers=admin_headers,
        )
        self.assertEqual(updated.status_code, 200, updated.text)

        # Associated customer sees the latest SLA details on /sla/tiers and /sla
        cust_tiers_after = self.client.get("/api/v1/sla/tiers", headers=cust_headers)
        self.assertEqual(cust_tiers_after.status_code, 200, cust_tiers_after.text)
        madhu_after = next(t for t in cust_tiers_after.json() if t["name"] == "Madhu SLA")
        self.assertEqual(madhu_after["p1"]["respMins"], 10)
        self.assertEqual(madhu_after["p1"]["resMins"], 90)
        self.assertEqual(madhu_after["description"], "Updated MSP SLA Details")
        self.assertEqual(madhu_after["reopen_window_unit"], "mins")

        cust_slas_after = self.client.get("/api/v1/sla", headers=cust_headers)
        self.assertEqual(cust_slas_after.status_code, 200, cust_slas_after.text)
        cust_slas_data = cust_slas_after.json()
        cust_slas_list = cust_slas_data if isinstance(cust_slas_data, list) else [cust_slas_data]
        madhu_sla = next(t for t in cust_slas_list if t["name"] == "Madhu SLA")
        p1_target = next(d for d in madhu_sla["data"] if d["priority"] == "P1 - Critical")
        self.assertEqual(p1_target["response_time_minutes"], 10)
        self.assertEqual(madhu_sla["reopen_window_unit"], "mins")

        # Synced customer-scoped row and customer record updated as well
        self.db.refresh(cust_a2)
        self.assertEqual(cust_a2.business_hours, "Mon-Fri 09:00 - 18:00")
        synced_row = (
            self.db.query(SLA)
            .filter(SLA.customer_id == cust_a2.id, SLA.priority == "P1 - Critical")
            .first()
        )
        self.assertIsNotNone(synced_row)
        self.assertEqual(synced_row.response_time_minutes, 10)
        self.assertEqual(synced_row.reopen_window_unit, "mins")

    def test_sla_creation_api_token_validation_and_ui_parity(self):
        from app.models.sla import SLA

        msp_a_headers = self._headers(self.msp_admin)
        cust_a_headers = self._headers(self.cust_admin)
        disabled_headers = self._headers(self.disabled_user)
        invalid_headers = {"Authorization": "Bearer invalid.jwt.token"}

        bulk_msp_payload = {
            "name": "TokenGuard SLA",
            "tier_name": "TokenGuard SLA",
            "description": "Token validation test",
            "items": self._sla_items(p1_resp=15, p1_res=120),
            "business_hours_mode": "24x7",
        }

        # 1. Missing / malformed / disabled tokens rejected on SLA creation & write endpoints
        for hdrs, expected_status in [({}, 401), (invalid_headers, 401), (disabled_headers, 403)]:
            self.assertEqual(self.client.post("/api/v1/sla/bulk-upsert", json=bulk_msp_payload, headers=hdrs).status_code, expected_status)
            self.assertEqual(
                self.client.post(
                    "/api/v1/sla/upsert",
                    json={"name": "Guard Upsert", "priority": "P1 - Critical", "response_time_minutes": 10, "resolution_time_minutes": 60},
                    headers=hdrs,
                ).status_code,
                expected_status,
            )

        # 2. MSP Admin can create an MSP-level SLA tier & Problem SLA
        created = self.client.post("/api/v1/sla/bulk-upsert", json=bulk_msp_payload, headers=msp_a_headers)
        self.assertEqual(created.status_code, 200, created.text)
        msp_sla_id = created.json()["id"]

        # 3. Customer Admin with support_team_available=False (hidden SLA UI) is blocked with 403
        self.cust_a.support_team_available = False
        self.db.commit()
        cust_bulk_payload = {
            "name": "custwcDisabled",
            "tier_name": "custwcDisabled",
            "description": "Should fail when support team disabled",
            "items": self._sla_items(p1_resp=5, p1_res=30),
            "business_hours_mode": "24x7",
        }
        blocked_disabled_cust = self.client.post("/api/v1/sla/bulk-upsert", json=cust_bulk_payload, headers=cust_a_headers)
        self.assertEqual(blocked_disabled_cust.status_code, 403, blocked_disabled_cust.text)
        blocked_upsert_disabled = self.client.post(
            "/api/v1/sla/upsert",
            json={"name": "CustDisabled", "priority": "P1 - Critical", "response_time_minutes": 5, "resolution_time_minutes": 30},
            headers=cust_a_headers,
        )
        self.assertEqual(blocked_upsert_disabled.status_code, 403, blocked_upsert_disabled.text)

        # 4. Customer Admin with support_team_available=True can ONLY manage their own org SLA (no MSP/cross-tenant/delete)
        self.cust_a.support_team_available = True
        self.db.commit()

        # Cannot target MSP-level or another customer's ID
        for bad_target in ("msp_internal", str(self.cust_b.id)):
            bad_cust_resp = self.client.post(
                "/api/v1/sla/bulk-upsert",
                json={**cust_bulk_payload, "name": "custwcBadTarget", "tier_name": "custwcBadTarget", "customer_id": bad_target},
                headers=cust_a_headers,
            )
            self.assertEqual(bad_cust_resp.status_code, 403, f"Expected 403 for customer_id={bad_target}, got {bad_cust_resp.text}")

        # Cannot update MSP-level SLA row or MSP internal config or delete SLA tiers
        self.assertEqual(
            self.client.put(f"/api/v1/sla/{msp_sla_id}", json={"response_time_minutes": 99}, headers=cust_a_headers).status_code,
            403,
        )
        self.assertEqual(
            self.client.put("/api/v1/sla/internal-config", json={"internal_sla_tier": "TokenGuard SLA"}, headers=cust_a_headers).status_code,
            403,
        )
        self.assertEqual(
            self.client.delete("/api/v1/sla/tiers/TokenGuard%20SLA", headers=cust_a_headers).status_code,
            403,
        )
        self.assertEqual(
            self.client.delete("/api/v1/sla/tiers", headers=cust_a_headers).status_code,
            403,
        )

        # Allowed on own org when support_team_available=True
        ok_cust_sla = self.client.post(
            "/api/v1/sla/bulk-upsert",
            json={**cust_bulk_payload, "name": "custwcEnabled", "tier_name": "custwcEnabled"},
            headers=cust_a_headers,
        )
        self.assertEqual(ok_cust_sla.status_code, 200, ok_cust_sla.text)
        cust_sla_id = ok_cust_sla.json()["id"]

        ok_cust_upd = self.client.put(
            f"/api/v1/sla/{cust_sla_id}",
            json={"response_time_minutes": 8},
            headers=cust_a_headers,
        )
        self.assertEqual(ok_cust_upd.status_code, 200, ok_cust_upd.text)

        # 5. Cross-MSP Admin cannot create/modify/delete SLAs or Problem SLAs for another MSP's customer
        cross_msp_bulk = self.client.post(
            "/api/v1/sla/bulk-upsert",
            json={**bulk_msp_payload, "name": "CrossTenant", "tier_name": "CrossTenant", "customer_id": str(self.cust_b.id)},
            headers=msp_a_headers,
        )
        self.assertEqual(cross_msp_bulk.status_code, 403, cross_msp_bulk.text)

        cross_msp_upsert = self.client.post(
            "/api/v1/sla/upsert",
            json={"name": "CrossUpsert", "priority": "P1 - Critical", "response_time_minutes": 10, "resolution_time_minutes": 60, "customer_id": str(self.cust_b.id)},
            headers=msp_a_headers,
        )
        self.assertEqual(cross_msp_upsert.status_code, 403, cross_msp_upsert.text)

        cross_msp_prob = self.client.post(
            "/api/v1/problem-sla",
            json={"name": "Cross MSP Problem SLA", "customer_id": str(self.cust_b.id), "is_active": True},
            headers=msp_a_headers,
        )
        self.assertEqual(cross_msp_prob.status_code, 403, cross_msp_prob.text)

        # Seed a customer SLA for cust_b (MSP B) and ensure MSP A cannot mutate it by ID
        cust_b_sla = SLA(
            id=uuid4(),
            name="Beta SLA - P1",
            tier_name="Beta SLA",
            priority="P1 - Critical",
            response_time_minutes=15,
            resolution_time_minutes=60,
            msp_id=self.msp_b.id,
            customer_id=self.cust_b.id,
        )
        self.db.add(cust_b_sla)
        self.db.commit()
        self.assertEqual(
            self.client.put(f"/api/v1/sla/{cust_b_sla.id}", json={"response_time_minutes": 5}, headers=msp_a_headers).status_code,
            403,
        )

    def test_assignment_group_requires_valid_active_support_level(self):
        from app.models.support_level import SupportLevel

        admin_headers = self._headers(self.msp_admin)

        # 1. Tenant with zero support levels cannot create incident groups (omitted, empty, L1, or unknown UUID)
        for payload in [
            {"name": "No SL Omitted"},
            {"name": "No SL Null", "support_level": None, "support_level_id": None},
            {"name": "No SL Empty", "support_level": "", "support_level_id": ""},
            {"name": "Unseeded L1", "support_level": "L1"},
            {"name": "Fake SL ID", "support_level_id": str(uuid4())},
        ]:
            resp = self.client.post("/api/v1/assignment-groups", json=payload, headers=admin_headers)
            self.assertEqual(resp.status_code, 400, f"Expected 400 for {payload}, got {resp.status_code}: {resp.text}")

        # 2. Problem module assignment group does NOT require an L1/L2 support level
        prob_resp = self.client.post(
            "/api/v1/assignment-groups",
            json={"name": "Problem Advisory Board", "module_type": "problem"},
            headers=admin_headers,
        )
        self.assertEqual(prob_resp.status_code, 201, prob_resp.text)
        self.assertEqual(prob_resp.json()["support_level"], "Problem")

        # 3. Inactive or other-tenant support levels are rejected
        inactive_sl = SupportLevel(
            id=uuid4(),
            level_code="L9",
            level_name="Inactive Level",
            msp_id=self.msp_a.id,
            is_active=False,
        )
        other_msp_sl = SupportLevel(
            id=uuid4(),
            level_code="L1",
            level_name="Beta L1",
            msp_id=self.msp_b.id,
            is_active=True,
        )
        active_sl = SupportLevel(
            id=uuid4(),
            level_code="L1",
            level_name="Service Desk",
            msp_id=self.msp_a.id,
            is_active=True,
        )
        self.db.add_all([inactive_sl, other_msp_sl, active_sl])
        self.db.commit()

        self.assertEqual(
            self.client.post(
                "/api/v1/assignment-groups",
                json={"name": "Inactive SL Group", "support_level_id": str(inactive_sl.id)},
                headers=admin_headers,
            ).status_code,
            400,
        )
        self.assertEqual(
            self.client.post(
                "/api/v1/assignment-groups",
                json={"name": "Other MSP SL Group", "support_level_id": str(other_msp_sl.id)},
                headers=admin_headers,
            ).status_code,
            400,
        )

        # Explicit whitespace/empty support_level or support_level_id, or missing support_level_id even with valid code, must fail with proper message
        no_id_resp = self.client.post(
            "/api/v1/assignment-groups",
            json={"name": "Missing SL ID With Code", "support_level": "L1"},
            headers=admin_headers,
        )
        self.assertEqual(no_id_resp.status_code, 400, no_id_resp.text)
        self.assertIn("Support Level ID is mandatory for incident assignment groups", no_id_resp.json().get("detail", ""))

        for bad_mixed_payload in [
            {"name": "Blank SL Code With ID", "support_level": " ", "support_level_id": str(active_sl.id)},
            {"name": "Empty SL Code With ID", "support_level": "", "support_level_id": str(active_sl.id)},
            {"name": "Null SL Code With ID", "support_level": None, "support_level_id": str(active_sl.id)},
            {"name": "Blank SL ID With Code", "support_level": "L1", "support_level_id": " "},
            {"name": "Null SL ID With Code", "support_level": "L1", "support_level_id": None},
        ]:
            mixed_resp = self.client.post(
                "/api/v1/assignment-groups",
                json=bad_mixed_payload,
                headers=admin_headers,
            )
            self.assertEqual(
                mixed_resp.status_code,
                400,
                f"Expected 400 for {bad_mixed_payload}, got {mixed_resp.status_code}: {mixed_resp.text}",
            )
            self.assertIn("Support Level", mixed_resp.json().get("detail", ""))
            self.assertNotIn("The field field is required", mixed_resp.text)

        # 4. Valid active support level succeeds (by ID and by code) and blocks clearing on PUT
        ok_resp = self.client.post(
            "/api/v1/assignment-groups",
            json={"name": "Valid L1 Queue", "support_level_id": str(active_sl.id)},
            headers=admin_headers,
        )
        self.assertEqual(ok_resp.status_code, 201, ok_resp.text)
        ag_id = ok_resp.json()["id"]
        self.assertEqual(str(ok_resp.json()["support_level_id"]), str(active_sl.id))

        self.assertEqual(
            self.client.put(
                f"/api/v1/assignment-groups/{ag_id}",
                json={"support_level": "", "support_level_id": None},
                headers=admin_headers,
            ).status_code,
            400,
        )
        self.assertEqual(
            self.client.put(
                f"/api/v1/assignment-groups/{ag_id}",
                json={"support_level": "NONEXISTENT"},
                headers=admin_headers,
            ).status_code,
            400,
        )
        self.assertIn(
            self.client.put(
                f"/api/v1/assignment-groups/{ag_id}",
                json={"support_level": " ", "support_level_id": str(active_sl.id)},
                headers=admin_headers,
            ).status_code,
            (400, 422),
        )

    def test_support_level_rejects_empty_code_and_name_via_http(self):
        admin_headers = self._headers(self.msp_admin)

        for bad_payload in [
            {"level_code": "", "level_name": "Service Desk"},
            {"level_code": "   ", "level_name": "Service Desk"},
            {"level_code": " L1 ", "level_name": "Service Desk"},
            {"level_code": "L 1", "level_name": "Service Desk"},
            {"level_code": None, "level_name": "Service Desk"},
            {"level_code": "L1", "level_name": ""},
            {"level_code": "L1", "level_name": "   "},
            {"level_code": "L1", "level_name": " Service Desk"},
            {"level_code": "L1", "level_name": "Service Desk "},
            {"level_code": "L1", "level_name": None},
        ]:
            resp = self.client.post("/api/v1/support-levels", json=bad_payload, headers=admin_headers)
            self.assertIn(resp.status_code, (400, 422), f"Expected 400/422 for {bad_payload}, got {resp.status_code}: {resp.text}")

        ok_sl = self.client.post(
            "/api/v1/support-levels",
            json={"level_code": "L1", "level_name": "Service Desk"},
            headers=admin_headers,
        )
        self.assertEqual(ok_sl.status_code, 200, ok_sl.text)
        sl_id = ok_sl.json()["id"]

        for bad_upd in [
            {"level_code": ""},
            {"level_code": "   "},
            {"level_code": " L2 "},
            {"level_code": "L 2"},
            {"level_code": None},
            {"level_name": ""},
            {"level_name": "   "},
            {"level_name": " Support"},
            {"level_name": "Support "},
            {"level_name": None},
        ]:
            upd_resp = self.client.put(f"/api/v1/support-levels/{sl_id}", json=bad_upd, headers=admin_headers)
            self.assertIn(upd_resp.status_code, (400, 422), f"Expected 400/422 on PUT for {bad_upd}, got {upd_resp.status_code}: {upd_resp.text}")

    def test_routing_rule_rejects_empty_or_missing_rule_name(self):
        from app.models.support_level import SupportLevel

        admin_headers = self._headers(self.msp_admin)
        sl = SupportLevel(
            id=uuid4(),
            level_code="L1",
            level_name="Service Desk",
            msp_id=self.msp_a.id,
            is_active=True,
        )
        self.db.add(sl)
        self.db.commit()

        ag_resp = self.client.post(
            "/api/v1/assignment-groups",
            json={"name": "Routing Target Group", "support_level_id": str(sl.id)},
            headers=admin_headers,
        )
        self.assertEqual(ag_resp.status_code, 201, ag_resp.text)
        ag_id = ag_resp.json()["id"]

        for bad_payload in [
            {"target_assignment_group_id": ag_id},
            {"rule_name": "", "target_assignment_group_id": ag_id},
            {"rule_name": "   ", "target_assignment_group_id": ag_id},
            {"rule_name": None, "target_assignment_group_id": ag_id},
        ]:
            resp = self.client.post("/api/v1/routing-rules", json=bad_payload, headers=admin_headers)
            self.assertEqual(resp.status_code, 400, f"Expected 400 for {bad_payload}, got {resp.status_code}: {resp.text}")
            self.assertEqual(resp.json().get("detail"), "Rule Name is mandatory and cannot be empty.")
            self.assertNotIn("The field field is required", resp.text)

        ok_resp = self.client.post(
            "/api/v1/routing-rules",
            json={"rule_name": "  Primary Network Route  ", "target_assignment_group_id": ag_id},
            headers=admin_headers,
        )
        self.assertEqual(ok_resp.status_code, 200, ok_resp.text)
        rule_id = ok_resp.json()["id"]
        self.assertEqual(ok_resp.json()["rule_name"], "Primary Network Route")

        # Partial update without rule_name still works
        partial_upd = self.client.put(
            f"/api/v1/routing-rules/{rule_id}",
            json={"is_active": False},
            headers=admin_headers,
        )
        self.assertEqual(partial_upd.status_code, 200, partial_upd.text)

        # Updating rule_name to empty/whitespace/null is rejected with proper detail
        for bad_upd in [{"rule_name": ""}, {"rule_name": "   "}, {"rule_name": None}]:
            upd_resp = self.client.put(f"/api/v1/routing-rules/{rule_id}", json=bad_upd, headers=admin_headers)
            self.assertEqual(upd_resp.status_code, 400, f"Expected 400 on PUT for {bad_upd}, got {upd_resp.status_code}: {upd_resp.text}")
            self.assertEqual(upd_resp.json().get("detail"), "Rule Name is mandatory and cannot be empty.")

    def test_sla_rejects_empty_and_whitespace_names_via_http(self):
        admin_headers = self._headers(self.msp_admin)
        valid_items = self._sla_items(p1_resp=15, p1_res=120)

        for bad_bulk in [
            {"items": valid_items},
            {"name": "", "tier_name": "", "items": valid_items},
            {"name": "   ", "tier_name": "   ", "items": valid_items},
            {"name": " Valid", "tier_name": " Valid", "items": valid_items},
            {"name": "Valid ", "tier_name": "Valid ", "items": valid_items},
            {"name": " ", "tier_name": "ValidTier", "items": valid_items},
            {"name": "ValidTier", "tier_name": " ", "items": valid_items},
            {"name": "EmptyItems", "tier_name": "EmptyItems", "items": []},
            {"name": "BlankPrio", "tier_name": "BlankPrio", "items": [{"priority": "   ", "response_time_minutes": 10, "resolution_time_minutes": 60}]},
        ]:
            resp = self.client.post("/api/v1/sla/bulk-upsert", json=bad_bulk, headers=admin_headers)
            self.assertIn(resp.status_code, (400, 422), f"Expected 400/422 on /sla/bulk-upsert for {bad_bulk}, got {resp.status_code}: {resp.text}")

        for bad_upsert in [
            {"priority": "P1 - Critical", "response_time_minutes": 10, "resolution_time_minutes": 60},
            {"name": "", "priority": "P1 - Critical", "response_time_minutes": 10, "resolution_time_minutes": 60},
            {"name": "   ", "priority": "P1 - Critical", "response_time_minutes": 10, "resolution_time_minutes": 60},
            {"name": " BlankLead", "priority": "P1 - Critical", "response_time_minutes": 10, "resolution_time_minutes": 60},
            {"name": "ValidUpsert", "priority": "   ", "response_time_minutes": 10, "resolution_time_minutes": 60},
        ]:
            resp_u = self.client.post("/api/v1/sla/upsert", json=bad_upsert, headers=admin_headers)
            self.assertIn(resp_u.status_code, (400, 422), f"Expected 400/422 on /sla/upsert for {bad_upsert}, got {resp_u.status_code}: {resp_u.text}")

        ok_sla = self.client.post(
            "/api/v1/sla/bulk-upsert",
            json={"name": "ValidSLA", "tier_name": "ValidSLA", "items": valid_items},
            headers=admin_headers,
        )
        self.assertEqual(ok_sla.status_code, 200, ok_sla.text)
        sla_id = ok_sla.json()["id"]

        for bad_upd in [{"name": ""}, {"name": "   "}, {"name": " Valid"}, {"name": None}]:
            resp_put = self.client.put(f"/api/v1/sla/{sla_id}", json=bad_upd, headers=admin_headers)
            self.assertIn(resp_put.status_code, (400, 422), f"Expected 400/422 on PUT /sla/{sla_id} for {bad_upd}, got {resp_put.status_code}: {resp_put.text}")

        for bad_prob_name in ["", "   ", " ProbLead", "ProbTrail "]:
            resp_prob = self.client.post("/api/v1/problem-sla", json={"name": bad_prob_name}, headers=admin_headers)
            self.assertIn(resp_prob.status_code, (400, 422), f"Expected 400/422 on /problem-sla for {bad_prob_name!r}, got {resp_prob.status_code}: {resp_prob.text}")

    def test_sla_minutes_auto_close_preserves_fractional_hours_and_days(self):
        admin_headers = self._headers(self.msp_admin)
        payload = {
            "name": "MinSLA",
            "tier_name": "MinSLA",
            "items": self._sla_items(p1_resp=2, p1_res=3),
            "business_hours_mode": "24x7",
            "reopen_window_hours": 0.0167,
            "reopen_window_unit": "mins",
            "auto_close_days": 0.0167 / 24.0,
        }
        created = self.client.post("/api/v1/sla/bulk-upsert", json=payload, headers=admin_headers)
        self.assertEqual(created.status_code, 200, created.text)
        body = created.json()
        self.assertAlmostEqual(body["reopen_window_hours"], 0.0167, places=4)
        self.assertEqual(body["reopen_window_unit"], "mins")
        self.assertAlmostEqual(body["auto_close_days"], 0.0167 / 24.0, places=6)

        tiers_resp = self.client.get("/api/v1/sla/tiers", headers=admin_headers)
        self.assertEqual(tiers_resp.status_code, 200, tiers_resp.text)
        min_tier = next(t for t in tiers_resp.json() if t["name"] == "MinSLA")
        self.assertAlmostEqual(min_tier["reopen_window_hours"], 0.0167, places=4)
        self.assertAlmostEqual(min_tier["auto_close_days"], 0.0167 / 24.0, places=6)

    def test_customer_domain_rejects_oversized_labels_tlds_and_length(self):
        admin_headers = self._headers(self.msp_admin)
        oversized_tld_domain = "mmmm." + ("a" * 70)
        over_100_domain = ("a" * 50) + "." + ("b" * 50) + ".com"
        over_24_tld_domain = "acme." + ("x" * 25)

        for bad_domain in [oversized_tld_domain, over_100_domain, over_24_tld_domain]:
            val_resp = self.client.get(
                f"/api/v1/customers/validate?domain={bad_domain}",
                headers=admin_headers,
            )
            self.assertEqual(val_resp.status_code, 200, val_resp.text)
            self.assertFalse(val_resp.json()["available"], f"Expected unavailable for {bad_domain}")

            create_resp = self.client.post(
                "/api/v1/customers",
                json={
                    "name": "Bad Domain Org",
                    "code": "BDOM01",
                    "domain": bad_domain,
                    "contact_email": f"admin@{bad_domain[:20]}.com",
                },
                headers=admin_headers,
            )
            self.assertEqual(create_resp.status_code, 400, f"Expected 400 for {bad_domain}: {create_resp.text}")
            self.assertFalse(create_resp.json()["success"])
            self.assertEqual(create_resp.json()["message"], "Bad request")

    def test_support_level_rejects_invalid_strings_via_http(self):
        admin_headers = self._headers(self.msp_admin)
        for bad_payload in [
            {"level_code": "1234", "level_name": "Numeric Code"},
            {"level_code": "L1", "level_name": "!@#$%"},
            {"level_code": "L1", "level_name": "12345"},
            {"level_code": "L1", "level_name": "Level@#$1"},
            {"level_code": "L1", "level_name": "Tier_1_Test"},
            {"level_code": "L1", "level_name": "---"},
        ]:
            resp = self.client.post("/api/v1/support-levels", json=bad_payload, headers=admin_headers)
            self.assertEqual(resp.status_code, 400, f"Expected 400 for {bad_payload}, got {resp.status_code}: {resp.text}")
            body = resp.json()
            self.assertFalse(body["success"])
            self.assertEqual(body["status"], 400)
            self.assertEqual(body["message"], "Bad request")

    def test_user_and_category_trim_trailing_whitespace_on_names(self):
        self.msp_a.domain = "alpha-msp.com"
        self.db.commit()
        admin_headers = self._headers(self.msp_admin)
        user_resp = self.client.post(
            "/api/v1/users",
            json={
                "email": "sincere.trim@alpha-msp.com",
                "full_name": "Sincere ",
                "employee_id": "EMPTRM1",
                "role": "user",
            },
            headers=admin_headers,
        )
        self.assertIn(user_resp.status_code, (200, 201), user_resp.text)
        self.assertEqual(user_resp.json()["full_name"], "Sincere")

        cat_resp = self.client.post(
            "/api/v1/categories",
            json={"name": "Hardware "},
            headers=admin_headers,
        )
        self.assertIn(cat_resp.status_code, (200, 201), cat_resp.text)
        self.assertEqual(cat_resp.json()["name"], "Hardware")

    def test_auth_preferences_update_preserves_full_user_session_context(self):
        # Verify PUT /api/v1/auth/me/preferences returns full get_me session context (slugs, role_type, role)
        self.msp_a.slug = "alpha-msp"
        self.cust_a.slug = "acme-corp"
        self.db.commit()

        cust_headers = self._headers(self.cust_admin)
        pref_resp = self.client.put(
            "/api/v1/auth/me/preferences",
            json={"notifications_enabled": False},
            headers=cust_headers,
        )
        self.assertEqual(pref_resp.status_code, 200, pref_resp.text)
        body = pref_resp.json()
        self.assertFalse(body["notifications_enabled"])
        self.assertEqual(body["customer_slug"], "acme-corp")
        self.assertEqual(body["msp_slug"], "alpha-msp")
        self.assertEqual(body["role_type"], "customer")
        self.assertEqual(body["role"], "customer_admin")
        self.assertTrue(body["has_itsm_access"])

        msp_headers = self._headers(self.msp_admin)
        msp_pref_resp = self.client.put(
            "/api/v1/auth/me/preferences",
            json={"notifications_enabled": False},
            headers=msp_headers,
        )
        self.assertEqual(msp_pref_resp.status_code, 200, msp_pref_resp.text)
        msp_body = msp_pref_resp.json()
        self.assertFalse(msp_body["notifications_enabled"])
        self.assertEqual(msp_body["msp_slug"], "alpha-msp")
        self.assertEqual(msp_body["role_type"], "msp")
        self.assertEqual(msp_body["role"], "admin")

    def test_hidden_problem_and_unrecognized_roles_normalize_to_employee(self):
        from app.modules.auth.api import normalize_itsm_role

        for legacy_or_issue_role in (
            "problem_manager",
            "problem manager",
            "problem_agent",
            "problem_agent_l1",
            "problem_agent_l2",
            "problem_agent_l3",
            "problem",
            "issue",
            "broken_role",
            "unknown_custom_role",
        ):
            self.assertEqual(
                normalize_itsm_role(legacy_or_issue_role, customer_id=None),
                "employee",
                f"Expected '{legacy_or_issue_role}' to fall back to 'employee'",
            )
            self.assertEqual(
                normalize_itsm_role(legacy_or_issue_role, customer_id=str(self.cust_a.id)),
                "employee",
                f"Expected customer-scoped '{legacy_or_issue_role}' to fall back to 'employee'",
            )

        # Valid Incident Manager / dynamic Incident Agent / Admin roles remain intact
        self.assertEqual(normalize_itsm_role("incident_manager"), "incident_manager")
        self.assertEqual(normalize_itsm_role("incident_agent_l1"), "incident_agent_l1")
        self.assertEqual(normalize_itsm_role("incident_agent_tier_1"), "incident_agent_tier_1")
        self.assertEqual(normalize_itsm_role("manager"), "manager")
        self.assertEqual(normalize_itsm_role("admin"), "admin")
        self.assertEqual(normalize_itsm_role("admin", customer_id=str(self.cust_a.id)), "customer_admin")


if __name__ == "__main__":
    unittest.main()
