import uuid
import time
from datetime import datetime, timedelta
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.main import app
from app.db.session import SessionLocal
from app.models.user import User
from app.models.ticket import Ticket
from app.models.msp import MSP
from app.core.security import create_access_token
from app.modules.integration.models import Integration, IntegrationCredential, IntegrationEventLog


def test_dynamic_integration_platform():
    db: Session = SessionLocal()
    client = TestClient(app)

    try:
        # 1. Setup Admin Authentication Context
        admin = db.query(User).filter(User.role.in_(['admin', 'administrator', 'msp_admin'])).first()
        assert admin is not None, "Admin user must exist for testing."
        admin_token = create_access_token(subject=str(admin.id))
        admin_headers = {"Authorization": f"Bearer {admin_token}"}
        test_uid = uuid.uuid4().hex[:6]

        print("\n==================================================================")
        print("TEST 1: Dynamic Integration Registry CRUD & Scoped Credential Issuance")
        print("==================================================================")

        # 1a. Create HR System Integration
        hr_int_payload = {
            "name": f"Workday HR Onboarding {test_uid}",
            "integration_type": "hr",
            "status": "active",
            "description": "Dynamic HR onboarding pipeline for new hires",
            "default_category": "HR Operations",
            "default_subcategory": "Employee Onboarding",
            "default_ticket_type": "service_request",
            "default_priority": "P3 - Moderate",
            "source_name": "Workday HRMS",
            "scopes": ["incidents:create", "incidents:read"],
            "mapping_config": {
                "fields": {
                    "title": {
                        "template": "New Hire Onboarding: {{employee.first_name}} {{employee.last_name}} ({{employee.id}})"
                    },
                    "description": {
                        "template": "Please provision IT assets for new hire.\n\nEmployee: {{employee.first_name}} {{employee.last_name}}\nDepartment: {{job.department}}\nRole: {{job.title}}\nStart Date: {{job.joining_date}}"
                    },
                    "category": {"default": "HR Operations"},
                    "subcategory": {"default": "Employee Onboarding"},
                    "ticket_type": {"default": "service_request"},
                    "priority": {
                        "source_path": "employee.tier",
                        "value_map": {
                            "EXECUTIVE": "P1 - Critical",
                            "MANAGEMENT": "P2 - High",
                            "STAFF": "P3 - Moderate"
                        },
                        "default": "P4 - Low"
                    },
                    "department": {"source_path": "job.department"},
                    "on_behalf_of_name": {"template": "{{employee.first_name}} {{employee.last_name}}"},
                    "on_behalf_of_email": {"source_path": "employee.personal_email"},
                    "custom_fields": {
                        "employee_id": "{{employee.id}}",
                        "department": "{{job.department}}",
                        "job_title": "{{job.title}}",
                        "joining_date": "{{job.joining_date}}"
                    }
                },
                "conditional_rules": [
                    {
                        "condition": {"path": "job.department", "operator": "equals", "value": "Executive Leadership"},
                        "set": {"priority": "P1 - Critical", "impact": "High", "urgency": "High"}
                    }
                ]
            },
            "dedupe_config": {
                "enabled": True,
                "key_source": "payload",
                "key_path": "employee.id",
                "on_duplicate": "ignore"
            }
        }

        res_hr_create = client.post("/api/v1/integrations", json=hr_int_payload, headers=admin_headers)
        assert res_hr_create.status_code == 201, f"Failed to create HR integration: {res_hr_create.text}"
        hr_int_data = res_hr_create.json()
        hr_int_id = hr_int_data["id"]
        assert hr_int_data["name"] == hr_int_payload["name"]
        assert hr_int_data["integration_type"] == "hr"
        print(f"Created HR Integration: {hr_int_id} ({hr_int_data['name']})")

        # 1b. Issue Scoped API Key for HR Integration
        res_hr_cred = client.post(
            f"/api/v1/integrations/{hr_int_id}/credentials",
            json={
                "name": "HR Production Ingestion Key",
                "scopes": ["incidents:create"],
                "rate_limit_per_minute": 100
            },
            headers=admin_headers
        )
        assert res_hr_cred.status_code == 201, f"Failed to issue HR credential: {res_hr_cred.text}"
        hr_cred_data = res_hr_cred.json()
        raw_hr_key = hr_cred_data["raw_api_key"]
        assert raw_hr_key.startswith("itsm_live_"), "API key must use itsm_live_ prefix"
        print(f"Issued HR API Key: {raw_hr_key[:24]}...")

        # 1c. Create Monitoring Alert Integration (Completely Different Shape)
        mon_int_payload = {
            "name": f"Datadog Infrastructure Alerts {test_uid}",
            "integration_type": "monitoring",
            "status": "active",
            "description": "Production infrastructure monitoring ingestion",
            "default_category": "Infrastructure",
            "default_subcategory": "Cloud Services",
            "default_ticket_type": "incident",
            "default_priority": "P2 - High",
            "source_name": "Datadog APM",
            "scopes": ["incidents:create", "incidents:read"],
            "mapping_config": {
                "fields": {
                    "title": {
                        "template": "[Datadog] {{alert.severity}}: {{alert.metric}} on {{host.hostname}}"
                    },
                    "description": {
                        "template": "Alert triggered by Datadog.\n\nHost: {{host.hostname}} (IP: {{host.ip}})\nMetric: {{alert.metric}}\nValue: {{alert.current_value}} (Threshold: {{alert.threshold}})\nMessage: {{alert.details}}"
                    },
                    "category": {"default": "Infrastructure"},
                    "subcategory": {"default": "Monitoring Alert"},
                    "ticket_type": {"default": "incident"},
                    "priority": {
                        "source_path": "alert.severity",
                        "value_map": {
                            "CRITICAL": "P1 - Critical",
                            "ERROR": "P2 - High",
                            "WARN": "P3 - Moderate",
                            "INFO": "P4 - Low"
                        },
                        "default": "P3 - Moderate"
                    },
                    "impact": {
                        "source_path": "alert.severity",
                        "value_map": {"CRITICAL": "High", "ERROR": "High", "WARN": "Medium"},
                        "default": "Low"
                    },
                    "urgency": {
                        "source_path": "alert.severity",
                        "value_map": {"CRITICAL": "High", "ERROR": "Medium", "WARN": "Low"},
                        "default": "Low"
                    },
                    "custom_fields": {
                        "alert_id": "{{alert.id}}",
                        "hostname": "{{host.hostname}}",
                        "ip": "{{host.ip}}"
                    }
                }
            },
            "dedupe_config": {
                "enabled": True,
                "key_source": "payload",
                "key_path": "alert.id",
                "on_duplicate": "comment_or_ignore",
                "comment_template": "Additional alert firing recorded at {{timestamp}}.\nMetric value: {{alert.current_value}}"
            }
        }

        res_mon_create = client.post("/api/v1/integrations", json=mon_int_payload, headers=admin_headers)
        assert res_mon_create.status_code == 201, f"Failed to create Monitoring integration: {res_mon_create.text}"
        mon_int_data = res_mon_create.json()
        mon_int_id = mon_int_data["id"]
        print(f"Created Monitoring Integration: {mon_int_id} ({mon_int_data['name']})")

        # 1d. Issue Scoped API Key for Monitoring Integration
        res_mon_cred = client.post(
            f"/api/v1/integrations/{mon_int_id}/credentials",
            json={"name": "Datadog Production Key", "scopes": ["incidents:create"]},
            headers=admin_headers
        )
        assert res_mon_cred.status_code == 201
        raw_mon_key = res_mon_cred.json()["raw_api_key"]
        print(f"Issued Monitoring API Key: {raw_mon_key[:24]}...")

        print("\n==================================================================")
        print("TEST 2: Two Different Integrations via Single Inbound Endpoint")
        print("==================================================================")

        # 2a. Ingest HR System Payload
        hr_payload = {
            "employee": {
                "id": f"EMP-{test_uid}-001",
                "first_name": "Alexander",
                "last_name": "Pierce",
                "tier": "MANAGEMENT",
                "personal_email": "alex.pierce@example.com"
            },
            "job": {
                "department": "Security Operations",
                "title": "Director of Security",
                "joining_date": "2026-12-01"
            }
        }

        res_hr_event = client.post(
            f"/api/v1/integrations/{hr_int_id}/events",
            json=hr_payload,
            headers={"X-API-Key": raw_hr_key}
        )
        assert res_hr_event.status_code == 200, f"HR event ingestion failed: {res_hr_event.text}"
        hr_event_res = res_hr_event.json()
        assert hr_event_res["success"] is True
        assert hr_event_res["action"] == "incident_created"
        hr_t_id = hr_event_res["incident_id"]

        # Verify Created Ticket in DB
        hr_ticket = db.query(Ticket).filter(Ticket.id == hr_t_id).first()
        assert hr_ticket is not None
        assert "Alexander Pierce" in hr_ticket.title
        assert hr_ticket.category == "HR Operations"
        assert hr_ticket.subcategory == "Employee Onboarding"
        assert hr_ticket.ticket_type == "service_request"
        assert hr_ticket.priority == "P2 - High"  # Mapped from MANAGEMENT
        assert hr_ticket.source == "Workday HRMS"
        assert hr_ticket.custom_fields.get("employee_id") == f"EMP-{test_uid}-001"
        assert hr_ticket.custom_fields.get("department") == "Security Operations"
        print(f"Successfully created HR Service Request: {hr_ticket.ticket_number} (Priority: {hr_ticket.priority}, Source: {hr_ticket.source})")

        # 2b. Ingest Monitoring Alert Payload (Completely Different Shape)
        mon_payload = {
            "alert": {
                "id": f"ALT-{test_uid}-999",
                "metric": "Memory_Saturation",
                "severity": "CRITICAL",
                "current_value": "94.2%",
                "threshold": "85.0%",
                "details": "OOM killer triggered on web-prod-02"
            },
            "host": {
                "hostname": "web-prod-02.internal",
                "ip": "10.0.4.15"
            }
        }

        res_mon_event = client.post(
            f"/api/v1/integrations/{mon_int_id}/events",
            json=mon_payload,
            headers={"X-API-Key": raw_mon_key}
        )
        assert res_mon_event.status_code == 200, f"Monitoring event ingestion failed: {res_mon_event.text}"
        mon_event_res = res_mon_event.json()
        assert mon_event_res["success"] is True
        assert mon_event_res["action"] == "incident_created"
        mon_t_id = mon_event_res["incident_id"]

        # Verify Created Monitoring Ticket in DB
        mon_ticket = db.query(Ticket).filter(Ticket.id == mon_t_id).first()
        assert mon_ticket is not None
        assert "[Datadog] CRITICAL: Memory_Saturation on web-prod-02.internal" in mon_ticket.title
        assert mon_ticket.category == "Infrastructure"
        assert mon_ticket.ticket_type == "incident"
        assert mon_ticket.priority == "P1 - Critical"  # Mapped from CRITICAL
        assert mon_ticket.source == "Datadog APM"
        assert mon_ticket.custom_fields.get("alert_id") == f"ALT-{test_uid}-999"
        print(f"Successfully created Monitoring Incident: {mon_ticket.ticket_number} (Priority: {mon_ticket.priority}, Source: {mon_ticket.source})")

        print("\n==================================================================")
        print("TEST 3: Deduplication & Idempotency")
        print("==================================================================")

        # 3a. Send identical HR event with on_duplicate = 'ignore'
        res_hr_dup = client.post(
            f"/api/v1/integrations/{hr_int_id}/events",
            json=hr_payload,
            headers={"X-API-Key": raw_hr_key}
        )
        assert res_hr_dup.status_code == 200
        hr_dup_res = res_hr_dup.json()
        assert hr_dup_res["status"] == "duplicate_ignored"
        assert hr_dup_res["action"] == "duplicate_ignored"
        assert hr_dup_res["incident_id"] == str(hr_t_id)
        print(f"Duplicate HR event correctly ignored, returning existing ticket: {hr_dup_res['incident_number']}")

        # 3b. Send duplicate monitoring alert with on_duplicate = 'comment_or_ignore'
        mon_payload_dup = dict(mon_payload)
        mon_payload_dup["alert"]["current_value"] = "98.7%"
        res_mon_dup = client.post(
            f"/api/v1/integrations/{mon_int_id}/events",
            json=mon_payload_dup,
            headers={"X-API-Key": raw_mon_key}
        )
        assert res_mon_dup.status_code == 200
        mon_dup_res = res_mon_dup.json()
        assert mon_dup_res["status"] == "updated_existing"
        assert mon_dup_res["action"] == "work_note_added"
        assert mon_dup_res["incident_id"] == str(mon_t_id)
        print(f"Duplicate Monitoring event correctly recorded as work note on existing ticket: {mon_dup_res['incident_number']}")

        print("\n==================================================================")
        print("TEST 4: Scoped API Key Permissions & Revocation")
        print("==================================================================")

        # 4a. Issue a read-only credential lacking 'incidents:create'
        res_ro_cred = client.post(
            f"/api/v1/integrations/{hr_int_id}/credentials",
            json={"name": "Read Only Key", "scopes": ["incidents:read"]},
            headers=admin_headers
        )
        assert res_ro_cred.status_code == 201
        ro_key = res_ro_cred.json()["raw_api_key"]
        ro_cred_id = res_ro_cred.json()["id"]

        # Attempt to create incident with read-only key -> Expect 403 Forbidden
        res_forbidden = client.post(
            f"/api/v1/integrations/{hr_int_id}/events",
            json={"employee": {"id": "TEST_RO"}},
            headers={"X-API-Key": ro_key}
        )
        assert res_forbidden.status_code == 403, f"Expected 403 Forbidden for missing scope, got {res_forbidden.status_code}"
        print(f"Key lacking incidents:create rejected with HTTP 403: {res_forbidden.json()['detail']}")

        # 4b. Revoke the key and attempt authentication -> Expect 401 Unauthorized
        res_revoke = client.delete(
            f"/api/v1/integrations/{hr_int_id}/credentials/{ro_cred_id}",
            headers=admin_headers
        )
        assert res_revoke.status_code == 200
        assert res_revoke.json()["is_revoked"] is True

        res_unauth = client.post(
            f"/api/v1/integrations/{hr_int_id}/events",
            json={"employee": {"id": "TEST_RO"}},
            headers={"X-API-Key": ro_key}
        )
        assert res_unauth.status_code == 401, f"Expected 401 Unauthorized for revoked key, got {res_unauth.status_code}"
        print(f"Revoked key rejected with HTTP 401: {res_unauth.json()['detail']}")

        print("\n==================================================================")
        print("TEST 5: Dry-Run Mode Simulation")
        print("==================================================================")

        # Test dry-run with new employee
        dry_run_payload = {
            "employee": {
                "id": f"EMP-DRYRUN-{test_uid}",
                "first_name": "Eleanor",
                "last_name": "Vance",
                "tier": "EXECUTIVE",
                "personal_email": "eleanor.vance@example.com"
            },
            "job": {
                "department": "Executive Leadership",
                "title": "Chief Executive Officer",
                "joining_date": "2027-01-01"
            }
        }

        ticket_count_before = db.query(Ticket).count()

        res_dry_run = client.post(
            f"/api/v1/integrations/{hr_int_id}/events?dry_run=true",
            json=dry_run_payload,
            headers={"X-API-Key": raw_hr_key}
        )
        assert res_dry_run.status_code == 200
        dry_res = res_dry_run.json()
        assert dry_res["status"] == "dry_run"
        assert dry_res["action"] == "dry_run_simulated"
        assert dry_res["incident_id"] is None
        mapped = dry_res["mapped_result"]
        assert "Eleanor Vance" in mapped["title"]
        assert mapped["priority"] == "P1 - Critical"  # Triggered by conditional rule for Executive Leadership

        ticket_count_after = db.query(Ticket).count()
        assert ticket_count_before == ticket_count_after, "Dry-run must not create tickets in database!"
        print(f"Dry run succeeded: simulated mapping without writing to database.")

        print("\n==================================================================")
        print("TEST 6: Zero-Code Unseen Third Integration (Task Tracker)")
        print("==================================================================")

        # Adding a brand-new third integration with arbitrary custom JSON shape through configuration only
        tracker_payload_config = {
            "name": f"Jira Task Tracker {test_uid}",
            "integration_type": "project_management",
            "status": "active",
            "description": "External task tracker synchronization",
            "default_category": "Software",
            "default_subcategory": "Application Support",
            "default_ticket_type": "incident",
            "default_priority": "P3 - Moderate",
            "source_name": "Jira Cloud",
            "scopes": ["incidents:create"],
            "mapping_config": {
                "fields": {
                    "title": {"template": "[{{issue.key}}] {{issue.summary}}"},
                    "description": {"template": "Reporter: {{issue.reporter_name}}\n\nDetails:\n{{issue.description_text}}"},
                    "category": {"default": "Software"},
                    "subcategory": {"default": "Bug Report"},
                    "priority": {
                        "source_path": "issue.priority_level",
                        "value_map": {
                            "Blocker": "P1 - Critical",
                            "High": "P2 - High",
                            "Medium": "P3 - Moderate",
                            "Low": "P4 - Low"
                        },
                        "default": "P3 - Moderate"
                    },
                    "custom_fields": {
                        "jira_key": "{{issue.key}}",
                        "project": "{{issue.project_name}}"
                    }
                }
            },
            "dedupe_config": {
                "enabled": True,
                "key_source": "payload",
                "key_path": "issue.key",
                "on_duplicate": "ignore"
            }
        }

        res_tracker = client.post("/api/v1/integrations", json=tracker_payload_config, headers=admin_headers)
        assert res_tracker.status_code == 201
        tracker_id = res_tracker.json()["id"]

        res_tracker_key = client.post(
            f"/api/v1/integrations/{tracker_id}/credentials",
            json={"name": "Tracker Webhook Key", "scopes": ["incidents:create"]},
            headers=admin_headers
        )
        assert res_tracker_key.status_code == 201
        raw_tracker_key = res_tracker_key.json()["raw_api_key"]

        # Ingest unseen Jira-shaped payload
        jira_event = {
            "issue": {
                "key": f"PROJ-{test_uid}-42",
                "summary": "Database connection pool exhausted during peak load",
                "priority_level": "Blocker",
                "reporter_name": "Grace Hopper",
                "description_text": "Production service returned 500 errors due to pool exhaustion.",
                "project_name": "Core Backend Platform"
            }
        }

        res_jira_ingest = client.post(
            f"/api/v1/integrations/{tracker_id}/events",
            json=jira_event,
            headers={"X-API-Key": raw_tracker_key}
        )
        assert res_jira_ingest.status_code == 200
        jira_res = res_jira_ingest.json()
        assert jira_res["action"] == "incident_created"
        jira_ticket = db.query(Ticket).filter(Ticket.id == jira_res["incident_id"]).first()
        assert jira_ticket is not None
        assert f"[PROJ-{test_uid}-42] Database connection pool exhausted" in jira_ticket.title
        assert jira_ticket.priority == "P1 - Critical"  # Mapped from Blocker
        assert jira_ticket.source == "Jira Cloud"
        assert jira_ticket.custom_fields.get("jira_key") == f"PROJ-{test_uid}-42"
        print(f"Zero-code dynamic integration succeeded! Ticket: {jira_ticket.ticket_number} (Source: {jira_ticket.source}, Priority: {jira_ticket.priority})")

        print("\n==================================================================")
        print("TEST 7: Audit Event Logs & History Verification")
        print("==================================================================")

        res_logs = client.get(f"/api/v1/integrations/{hr_int_id}/logs", headers=admin_headers)
        assert res_logs.status_code == 200
        logs_data = res_logs.json()
        assert logs_data["total"] >= 2, "Expected audit logs for HR integration executions"
        assert any(log["status"] == "success" for log in logs_data["items"])
        assert any(log["status"] == "duplicate_ignored" for log in logs_data["items"])
        # Verify secrets are redacted in logs
        for log in logs_data["items"]:
            if log.get("redacted_headers"):
                for k, v in log["redacted_headers"].items():
                    if "key" in k.lower() or "auth" in k.lower():
                        assert v == "[REDACTED]", f"Secret header {k} was not redacted!"
        print(f"Audit event logs verified successfully ({logs_data['total']} logs recorded with secrets redacted).")

        print("\n>>> ALL PHASE 1 INTEGRATION PLATFORM ACCEPTANCE TESTS PASSED! <<<\n")

    finally:
        db.close()


if __name__ == "__main__":
    test_dynamic_integration_platform()
