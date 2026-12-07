import uuid
import time
import hmac
import hashlib
import json
from datetime import datetime, timedelta
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session
import httpx

from app.main import app
from app.db.session import SessionLocal
from app.models.user import User
from app.core.security import create_access_token
from app.modules.integration.models import Integration, IntegrationCredential


def test_phase3_oauth2_and_hmac():
    db: Session = SessionLocal()
    client = TestClient(app)

    try:
        # Find admin user for setup
        admin_user = db.query(User).filter(User.role.in_(["admin", "msp_admin", "administrator"])).first()
        assert admin_user is not None, "Admin user must exist in test database"

        admin_token = create_access_token(
            subject=str(admin_user.id),
            extra_claims={"role": admin_user.role, "email": admin_user.email}
        )
        admin_headers = {"Authorization": f"Bearer {admin_token}"}

        print("\n==================================================================")
        print("TEST 1: OAuth2 Client-Credentials Grant Flow (RFC 6749)")
        print("==================================================================")

        # 1a. Create Integration
        int_payload = {
            "name": f"OAuth2 Partner Pipeline {uuid.uuid4().hex[:6]}",
            "integration_type": "cicd",
            "source_name": "GitHub Actions Enterprise",
            "default_category": "DevOps & Infrastructure",
            "default_priority": "P2 - High",
            "default_ticket_type": "incident",
            "scopes": ["incidents:create", "incidents:read"],
            "mapping_config": {
                "title": "CI/CD Pipeline Failure: {{workflow.name}} #{{workflow.run_number}}",
                "description": "Branch: {{workflow.branch}}\nCommit: {{workflow.commit}}\nError: {{workflow.error}}",
                "priority": "P2 - High",
                "category": "DevOps & Infrastructure"
            }
        }
        res_int = client.post("/api/v1/integrations", json=int_payload, headers=admin_headers)
        assert res_int.status_code == 201, f"Failed to create integration: {res_int.text}"
        int_data = res_int.json()
        int_id = int_data["id"]

        # 1b. Create Machine Credential (client_id / client_secret)
        cred_payload = {
            "name": "GitHub Actions OAuth2 Client",
            "scopes": ["incidents:create", "incidents:read"],
            "rate_limit_per_minute": 120
        }
        res_cred = client.post(f"/api/v1/integrations/{int_id}/credentials", json=cred_payload, headers=admin_headers)
        assert res_cred.status_code == 201, f"Failed to create credential: {res_cred.text}"
        cred_data = res_cred.json()
        client_id = cred_data["key_prefix"]
        client_secret = cred_data["raw_api_key"]
        print(f"Created Machine Credentials -> client_id: {client_id}")

        # 1c. Test Invalid Grant Type
        res_bad_grant = client.post(
            "/api/v1/integrations/oauth/token",
            json={"grant_type": "password", "client_id": client_id, "client_secret": client_secret}
        )
        assert res_bad_grant.status_code == 400
        print("Rejected invalid grant_type with HTTP 400.")

        # 1d. Test Invalid Client Secret
        res_bad_secret = client.post(
            "/api/v1/integrations/oauth/token",
            json={"grant_type": "client_credentials", "client_id": client_id, "client_secret": "invalid_secret"}
        )
        assert res_bad_secret.status_code == 401
        print("Rejected invalid client_secret with HTTP 401.")

        # 1e. Successful OAuth2 Token Request
        res_token = client.post(
            "/api/v1/integrations/oauth/token",
            json={
                "grant_type": "client_credentials",
                "client_id": client_id,
                "client_secret": client_secret,
                "scope": "incidents:create incidents:read"
            }
        )
        assert res_token.status_code == 200, f"Token request failed: {res_token.text}"
        token_data = res_token.json()
        assert "access_token" in token_data
        assert token_data["token_type"] == "Bearer"
        assert token_data["expires_in"] == 3600
        assert "incidents:create" in token_data["scope"]
        access_token = token_data["access_token"]
        print(f"Issued short-lived OAuth2 JWT access token (expires in {token_data['expires_in']}s).")

        # 1f. Send Inbound Event using Bearer JWT
        workflow_payload = {
            "workflow": {
                "name": "Deploy Production Cluster",
                "run_number": 402,
                "branch": "main",
                "commit": "a8f7c9b",
                "error": "Pod CrashLoopBackOff on service mesh ingress"
            }
        }
        res_oauth_ingest = client.post(
            f"/api/v1/integrations/{int_id}/events",
            json=workflow_payload,
            headers={"Authorization": f"Bearer {access_token}"}
        )
        assert res_oauth_ingest.status_code == 200, f"OAuth2 Ingest failed: {res_oauth_ingest.text}"
        ingest_data = res_oauth_ingest.json()
        assert ingest_data["success"] is True
        assert ingest_data["action"] == "incident_created"
        assert "Deploy Production Cluster #402" in ingest_data["mapped_result"]["title"]
        print(f"Created Incident via OAuth2 Bearer Token: {ingest_data['incident_number']}")

        # 1g. Test Scope Restriction (Lacking incidents:create)
        read_only_cred_res = client.post(
            f"/api/v1/integrations/{int_id}/credentials",
            json={"name": "Read Only Client", "scopes": ["incidents:read"]},
            headers=admin_headers
        )
        assert read_only_cred_res.status_code == 201
        ro_client_id = read_only_cred_res.json()["key_prefix"]
        ro_secret = read_only_cred_res.json()["raw_api_key"]

        ro_token_res = client.post(
            "/api/v1/integrations/oauth/token",
            json={"grant_type": "client_credentials", "client_id": ro_client_id, "client_secret": ro_secret}
        )
        assert ro_token_res.status_code == 200
        ro_token = ro_token_res.json()["access_token"]

        res_forbidden = client.post(
            f"/api/v1/integrations/{int_id}/events",
            json=workflow_payload,
            headers={"Authorization": f"Bearer {ro_token}"}
        )
        assert res_forbidden.status_code == 403, f"Expected 403 Forbidden: {res_forbidden.text}"
        print("OAuth2 token lacking incidents:create rejected with HTTP 403 Forbidden.")

        print("\n==================================================================")
        print("TEST 2: Inbound HMAC-SHA256 Verification & Tamper Protection")
        print("==================================================================")

        hmac_secret_key = "super_secret_hmac_signing_key_42"
        # 2a. Create Integration with Inbound HMAC Enabled
        hmac_int_payload = {
            "name": f"Financial Wire Alerts {uuid.uuid4().hex[:6]}",
            "integration_type": "banking",
            "source_name": "Swift Wire Gateway",
            "default_category": "FinTech Core",
            "default_priority": "P1 - Critical",
            "default_ticket_type": "incident",
            "scopes": ["incidents:create"],
            "mapping_config": {
                "title": "Wire Alert: {{alert.code}} - {{alert.message}}",
                "description": "Amount: {{alert.amount}} {{alert.currency}}\nSender: {{alert.sender}}",
                "priority": "P1 - Critical"
            },
            "hmac_config": {
                "enabled": True,
                "secret": hmac_secret_key,
                "header_name": "X-ITSM-Signature",
                "timestamp_header": "X-ITSM-Timestamp",
                "tolerance_seconds": 300
            }
        }
        res_hmac_int = client.post("/api/v1/integrations", json=hmac_int_payload, headers=admin_headers)
        assert res_hmac_int.status_code == 201
        hmac_int_id = res_hmac_int.json()["id"]

        # Issue API key for this integration
        res_h_cred = client.post(
            f"/api/v1/integrations/{hmac_int_id}/credentials",
            json={"name": "Swift Gateway Key", "scopes": ["incidents:create"]},
            headers=admin_headers
        )
        swift_api_key = res_h_cred.json()["raw_api_key"]

        # 2b. Valid Inbound HMAC Request
        wire_payload = {
            "alert": {
                "code": "SUSPICIOUS_TRANSFER_SPIKE",
                "message": "High frequency outbound transactions detected",
                "amount": "1,250,000",
                "currency": "USD",
                "sender": "Acc #9901-ACME-CORP"
            }
        }
        body_bytes = json.dumps(wire_payload).encode("utf-8")
        timestamp_now = str(int(time.time()))
        valid_signature = hmac.new(hmac_secret_key.encode("utf-8"), msg=body_bytes, digestmod=hashlib.sha256).hexdigest()

        res_valid_hmac = client.post(
            f"/api/v1/integrations/{hmac_int_id}/events",
            content=body_bytes,
            headers={
                "Content-Type": "application/json",
                "X-API-Key": swift_api_key,
                "X-ITSM-Signature": f"sha256={valid_signature}",
                "X-ITSM-Timestamp": timestamp_now
            }
        )
        assert res_valid_hmac.status_code == 200, f"Valid HMAC request failed: {res_valid_hmac.text}"
        print(f"Valid HMAC request succeeded: Created Ticket {res_valid_hmac.json()['incident_number']}")

        # 2c. Tampered Inbound Payload (Payload altered after signature was calculated)
        tampered_body = json.dumps({
            "alert": {
                "code": "TAMPERED_EVENT",
                "message": "Attacker modified body payload in transit",
                "amount": "99,999,999",
                "currency": "USD"
            }
        }).encode("utf-8")

        res_tampered = client.post(
            f"/api/v1/integrations/{hmac_int_id}/events",
            content=tampered_body,
            headers={
                "Content-Type": "application/json",
                "X-API-Key": swift_api_key,
                "X-ITSM-Signature": f"sha256={valid_signature}",  # Original signature for different body
                "X-ITSM-Timestamp": timestamp_now
            }
        )
        assert res_tampered.status_code == 401, f"Expected 401 for tampered body: {res_tampered.text}"
        assert "HMAC verification failed" in res_tampered.json()["detail"]
        print("Tampered payload correctly rejected with HTTP 401.")

        # 2d. Expired / Replayed Request (Timestamp 15 minutes in the past)
        expired_ts = str(int(time.time()) - 900)  # 900s > 300s tolerance
        res_replayed = client.post(
            f"/api/v1/integrations/{hmac_int_id}/events",
            content=body_bytes,
            headers={
                "Content-Type": "application/json",
                "X-API-Key": swift_api_key,
                "X-ITSM-Signature": f"sha256={valid_signature}",
                "X-ITSM-Timestamp": expired_ts
            }
        )
        assert res_replayed.status_code == 401, f"Expected 401 for replayed request: {res_replayed.text}"
        assert "timestamp expired" in res_replayed.json()["detail"].lower() or "replay" in res_replayed.json()["detail"].lower()
        print("Replayed request with expired timestamp rejected with HTTP 401.")

        # 2e. Missing Signature Header
        res_missing_sig = client.post(
            f"/api/v1/integrations/{hmac_int_id}/events",
            content=body_bytes,
            headers={
                "Content-Type": "application/json",
                "X-API-Key": swift_api_key
            }
        )
        assert res_missing_sig.status_code == 401
        print("Missing HMAC signature header rejected with HTTP 401.")

        print("\n>>> ALL PHASE 3 OAUTH2 & HMAC VERIFICATION TESTS PASSED! <<<\n")

    finally:
        db.close()


if __name__ == "__main__":
    test_phase3_oauth2_and_hmac()
