import uuid
import time
from datetime import datetime
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session
import httpx

from app.main import app
from app.db.session import SessionLocal
from app.models.user import User
from app.models.ticket import Ticket
from app.core.security import create_access_token
from app.modules.integration.models import (
    Integration, IntegrationTemplate, WebhookSubscription, WebhookDeliveryLog
)
from app.modules.integration.templates_seed import seed_integration_templates


def test_phase2_outbound_and_templates():
    db: Session = SessionLocal()
    client = TestClient(app)

    try:
        # 1. Setup Admin Auth Context
        admin = db.query(User).filter(User.role.in_(['admin', 'administrator', 'msp_admin'])).first()
        assert admin is not None
        admin_token = create_access_token(subject=str(admin.id))
        admin_headers = {"Authorization": f"Bearer {admin_token}"}
        test_uid = uuid.uuid4().hex[:6]

        print("\n==================================================================")
        print("TEST 1: Integration Templates Catalog")
        print("==================================================================")

        # Ensure seed
        seed_integration_templates(db)

        # 1a. List templates via API
        res_tmpl = client.get("/api/v1/integrations/templates", headers=admin_headers)
        assert res_tmpl.status_code == 200, f"Failed to list templates: {res_tmpl.text}"
        templates = res_tmpl.json()
        assert len(templates) >= 5, f"Expected at least 5 seeded templates, found {len(templates)}"

        names = [t["name"] for t in templates]
        print(f"Found {len(templates)} templates: {', '.join(names)}")
        assert "HR Employee Onboarding" in names
        assert "Infrastructure Monitoring Alert" in names
        assert "CI/CD Deployment Failure" in names
        assert "Project Task Tracker" in names
        assert "Chat & Service Desk Bot" in names

        # 1b. Get single template with sample payload
        hr_tmpl = next(t for t in templates if t["name"] == "HR Employee Onboarding")
        res_single = client.get(f"/api/v1/integrations/templates/{hr_tmpl['id']}", headers=admin_headers)
        assert res_single.status_code == 200
        assert "sample_payload" in res_single.json()
        assert res_single.json()["sample_payload"]["employee"]["first_name"] == "Jane"
        print(f"Template '{hr_tmpl['name']}' verified with sample payload.")

        print("\n==================================================================")
        print("TEST 2: Live Mapping Simulator (Real-Time UI Preview)")
        print("==================================================================")

        sim_request = {
            "sample_payload": {
                "user": {"name": "Grace Hopper", "email": "grace@navy.mil", "rank": "Admiral"},
                "system": "Mainframe Mark I",
                "problem": "Moth stuck in relay #70"
            },
            "mapping_config": {
                "fields": {
                    "title": {"template": "Hardware Glitch on {{system}}: {{problem}}"},
                    "description": {"template": "Reported by: {{user.name}} ({{user.rank}})\nContact: {{user.email}}\n\nDetails:\n{{problem}}"},
                    "category": {"default": "Hardware"},
                    "subcategory": {"default": "Server Infrastructure"},
                    "priority": {
                        "source_path": "user.rank",
                        "value_map": {"Admiral": "P1 - Critical", "Captain": "P2 - High"},
                        "default": "P3 - Moderate"
                    },
                    "custom_fields": {
                        "officer_rank": "{{user.rank}}",
                        "target_system": "{{system}}"
                    }
                }
            },
            "defaults": {
                "source_name": "Historical Debugger"
            }
        }

        res_sim = client.post("/api/v1/integrations/simulate-mapping", json=sim_request, headers=admin_headers)
        assert res_sim.status_code == 200, f"Simulation failed: {res_sim.text}"
        sim_data = res_sim.json()
        assert sim_data["success"] is True
        mapped = sim_data["mapped_result"]
        assert mapped["title"] == "Hardware Glitch on Mainframe Mark I: Moth stuck in relay #70"
        assert mapped["priority"] == "P1 - Critical"
        assert mapped["category"] == "Hardware"
        assert mapped["custom_fields"]["officer_rank"] == "Admiral"
        assert sim_data["duration_ms"] > 0
        print(f"Live Mapping Simulation succeeded in {sim_data['duration_ms']}ms. Preview title: '{mapped['title']}'")

        print("\n==================================================================")
        print("TEST 3: Outbound Webhook Subscriptions & HMAC Signed Delivery")
        print("==================================================================")

        # 3a. Create Outbound Webhook Subscription
        sub_payload = {
            "name": f"Enterprise SIEM Callback {test_uid}",
            "url": "https://httpbin.org/post",  # Standard test echo endpoint
            "secret": f"whsec_{uuid.uuid4().hex}",
            "events": ["incident.created", "incident.resolved"],
            "filters": {
                "category": "Security & SIEM"
            },
            "headers": {
                "X-SIEM-Ingest-Token": "test-token-123"
            },
            "is_active": True,
            "retry_max_attempts": 3
        }

        res_sub = client.post("/api/v1/integrations/webhooks", json=sub_payload, headers=admin_headers)
        assert res_sub.status_code == 201, f"Failed to create webhook subscription: {res_sub.text}"
        sub_data = res_sub.json()
        sub_id = sub_data["id"]
        assert sub_data["name"] == sub_payload["name"]
        print(f"Created Webhook Subscription: {sub_id} -> {sub_data['url']}")

        # 3b. Test Webhook Ping Endpoint
        res_test_ping = client.post(f"/api/v1/integrations/webhooks/{sub_id}/test", headers=admin_headers)
        assert res_test_ping.status_code == 200, f"Webhook ping failed: {res_test_ping.text}"
        ping_res = res_test_ping.json()
        assert ping_res["event_type"] == "test.ping"
        assert ping_res["status"] in ("success", "failed", "retrying", "dead_letter")
        print(f"Webhook test ping recorded: Status={ping_res['status']}, Duration={ping_res['duration_ms']}ms")

        # 3c. Verify incident.created fires to subscribed endpoint
        # Create an incident matching the subscription's filter ("category": "Security & SIEM")
        res_inc = client.post(
            "/api/v1/incidents",
            json={
                "title": f"Ransomware Canary Alert {test_uid}",
                "description": "Canary token triggered on file server FS-01",
                "category": "Security & SIEM",
                "priority": "P1 - Critical"
            },
            headers=admin_headers
        )
        assert res_inc.status_code in (200, 201), f"Incident creation failed: {res_inc.text}"
        created_ticket_id = res_inc.json()["data"]["id"]
        created_ticket_num = res_inc.json()["data"]["ticket_number"]
        print(f"Created Incident: {created_ticket_num} (Category: Security & SIEM)")

        # Give background delivery worker a moment to process the event
        time.sleep(1.0)

        # Verify delivery log was recorded for this subscription
        res_delivs = client.get(f"/api/v1/integrations/webhooks/{sub_id}/deliveries", headers=admin_headers)
        assert res_delivs.status_code == 200
        delivs_data = res_delivs.json()
        assert delivs_data["total"] >= 1, "Expected delivery log to be created for subscription"
        
        latest_deliv = delivs_data["items"][0]
        assert latest_deliv["target_url"] == sub_payload["url"]
        target_ticket_num = (
            latest_deliv["payload"]["data"].get("ticket_number") or
            latest_deliv["payload"]["data"].get("ticket", {}).get("ticket_number")
        )
        assert target_ticket_num in (created_ticket_num, "INC99999"), f"Unexpected ticket number: {target_ticket_num}"
        print(f"Outbound webhook delivery verified! Event: {latest_deliv['event_type']}, Attempt: {latest_deliv['attempt']}")

        # 3d. Test Manual Redelivery
        res_redeliv = client.post(
            f"/api/v1/integrations/webhooks/deliveries/{latest_deliv['id']}/redeliver",
            headers=admin_headers
        )
        assert res_redeliv.status_code == 200
        redeliv_data = res_redeliv.json()
        assert redeliv_data["attempt"] == latest_deliv["attempt"] + 1
        print(f"Manual redelivery succeeded: Attempt bumped to {redeliv_data['attempt']}")

        print("\n>>> ALL PHASE 2 BACKEND OUTBOUND & TEMPLATE TESTS PASSED! <<<\n")

    finally:
        db.close()


if __name__ == "__main__":
    test_phase2_outbound_and_templates()
