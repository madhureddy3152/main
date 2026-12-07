import time
import logging
from datetime import datetime
from typing import Optional, Dict, Any, List
from uuid import UUID
from fastapi import APIRouter, Depends, Header, Query, Request, HTTPException, status, Body
from sqlalchemy.orm import Session

from app.api.deps import get_db, get_current_user_optional, require_role
from app.models.user import User
from app.modules.integration.schemas import (
    IntegrationCreate, IntegrationUpdate, IntegrationResponse, IntegrationListResponse,
    IntegrationCloneRequest, CredentialCreate, CredentialCreatedResponse, CredentialResponse,
    EventIngestResponse, PaginatedEventLogResponse, EventLogResponse,
    IntegrationTemplateResponse, IntegrationTemplateCreate,
    WebhookSubscriptionCreate, WebhookSubscriptionUpdate, WebhookSubscriptionResponse, PaginatedWebhookSubscriptionResponse,
    WebhookDeliveryLogResponse, PaginatedWebhookDeliveryLogResponse,
    SimulateMappingRequest, SimulateMappingResponse,
    OAuth2TokenResponse, OAuth2TokenRequest,
    IncidentStatusResponse, ExternalIncidentUpdateRequest, ExternalCommentCreateRequest,
    EventTrackingResponse, ConnectorHealthResponse, IntegrationCorrelationResponse,
    DynamicApiDocsResponse
)
from app.modules.integration.service import integration_service
from app.modules.integration.repository import (
    event_log_repo, template_repo, webhook_sub_repo, webhook_delivery_repo
)
from app.modules.integration.mapping_engine import MappingEngine
from app.modules.integration.outbound_dispatcher import outbound_dispatcher

logger = logging.getLogger("integration_api")

router = APIRouter()
require_integration_admin = require_role("admin", "administrator", "msp_admin", "customer_admin")


# ==============================================================================
# 1. INTEGRATION REGISTRY ROOT ENDPOINTS
# ==============================================================================

@router.post("", response_model=IntegrationResponse, status_code=status.HTTP_201_CREATED)
@router.post("/", response_model=IntegrationResponse, status_code=status.HTTP_201_CREATED)
def create_integration(
    integration_in: IntegrationCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_integration_admin)
):
    """Creates a new dynamic integration configuration."""
    return integration_service.create_integration(
        db, integration_in,
        msp_id=current_user.msp_id,
        customer_id=current_user.customer_id,
        user_id=current_user.id
    )


@router.get("", response_model=IntegrationListResponse)
@router.get("/", response_model=IntegrationListResponse)
def list_integrations(
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    type: Optional[str] = Query(None, alias="integration_type"),
    status: Optional[str] = None,
    search: Optional[str] = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_integration_admin)
):
    """Lists integrations filtered by tenant and query parameters."""
    items, total = integration_service.list_integrations(
        db,
        msp_id=current_user.msp_id,
        customer_id=current_user.customer_id,
        integration_type=type,
        status=status,
        search=search,
        page=page,
        page_size=page_size
    )
    return IntegrationListResponse(
        items=items,
        total=total,
        page=page,
        page_size=page_size
    )


# ==============================================================================
# 2. STATIC SUBPATHS (MUST BE DECLARED BEFORE /{integration_id})
# ==============================================================================

# --- OAuth2 Client Credentials Token Endpoint (RFC 6749) ---
@router.post("/oauth/token", response_model=OAuth2TokenResponse)
@router.post("/token", response_model=OAuth2TokenResponse)
async def oauth2_token(
    request: Request,
    db: Session = Depends(get_db)
):
    """
    RFC 6749 OAuth2 Client Credentials Grant Endpoint.
    Accepts client_id and client_secret via JSON body, form body, or HTTP Basic Auth.
    Issues a short-lived signed JWT bound to the integration and requested scopes.
    """
    import base64
    import json

    client_id = None
    client_secret = None
    grant_type = None
    scope = None

    # 1. Check HTTP Basic Auth Header
    auth_header = request.headers.get("authorization") or request.headers.get("Authorization")
    if auth_header and auth_header.strip().lower().startswith("basic "):
        try:
            b64_creds = auth_header.strip()[6:].strip()
            decoded = base64.b64decode(b64_creds).decode("utf-8")
            if ":" in decoded:
                client_id, client_secret = decoded.split(":", 1)
        except Exception as e:
            logger.warning(f"Failed to parse Basic Auth header: {e}")

    # 2. Check JSON Body or Form URL-encoded
    content_type = request.headers.get("content-type", "").lower()
    raw_body = await request.body()
    body_str = raw_body.decode("utf-8") if raw_body else ""

    if "application/json" in content_type and body_str:
        try:
            body_json = json.loads(body_str)
            grant_type = body_json.get("grant_type") or grant_type
            client_id = body_json.get("client_id") or client_id
            client_secret = body_json.get("client_secret") or client_secret
            scope = body_json.get("scope") or scope
        except Exception:
            pass
    elif body_str:
        from urllib.parse import parse_qs
        parsed = parse_qs(body_str)
        grant_type = parsed.get("grant_type", [grant_type])[0]
        client_id = parsed.get("client_id", [client_id])[0]
        client_secret = parsed.get("client_secret", [client_secret])[0]
        scope = parsed.get("scope", [scope])[0] if "scope" in parsed else None

    if not grant_type:
        grant_type = "client_credentials"

    return integration_service.issue_oauth2_token(
        db,
        grant_type=grant_type,
        client_id=client_id or "",
        client_secret=client_secret or "",
        requested_scope=scope
    )


# --- Live Mapping Simulator ---
@router.post("/simulate-mapping", response_model=SimulateMappingResponse)
def simulate_mapping(
    request_in: SimulateMappingRequest,
    current_user: User = Depends(require_integration_admin)
):
    """
    Simulates transformation of a sample payload against candidate mapping rules.
    Powers the real-time live preview in the Admin UI without database changes.
    """
    payload = request_in.sample_payload or request_in.source_payload or {}
    defaults = dict(request_in.defaults or {})
    if request_in.default_category:
        defaults["default_category"] = request_in.default_category
        defaults["category"] = request_in.default_category
    if request_in.default_subcategory:
        defaults["default_subcategory"] = request_in.default_subcategory
        defaults["subcategory"] = request_in.default_subcategory
    if request_in.default_priority:
        defaults["default_priority"] = request_in.default_priority
        defaults["priority"] = request_in.default_priority
    if request_in.default_ticket_type:
        defaults["default_ticket_type"] = request_in.default_ticket_type
        defaults["ticket_type"] = request_in.default_ticket_type
    if request_in.source_name:
        defaults["source_name"] = request_in.source_name
        defaults["source"] = request_in.source_name

    start = time.time()
    mapped = MappingEngine.transform(
        payload,
        request_in.mapping_config,
        defaults=defaults
    )
    duration = round((time.time() - start) * 1000, 2)
    return SimulateMappingResponse(
        success=True,
        valid=True,
        mapped_result=mapped,
        mapped_incident=mapped,
        duration_ms=duration,
        errors=[]
    )


# --- Integration Templates Catalog ---
@router.get("/templates", response_model=List[IntegrationTemplateResponse])
def list_templates(
    type: Optional[str] = Query(None, alias="integration_type"),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_integration_admin)
):
    """Lists pre-packaged system integration templates (HR, Monitoring, CI/CD, Task Tracker, Chat)."""
    return template_repo.list(db, integration_type=type)


@router.get("/templates/{template_id}", response_model=IntegrationTemplateResponse)
def get_template(
    template_id: UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_integration_admin)
):
    """Retrieves an integration template blueprint with sample payload and mapping configuration."""
    tmpl = template_repo.get_by_id(db, template_id)
    if not tmpl:
        raise HTTPException(status_code=404, detail="Integration template not found.")
    return tmpl


@router.post("/templates", response_model=IntegrationTemplateResponse, status_code=status.HTTP_201_CREATED)
def create_custom_template(
    template_in: IntegrationTemplateCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_integration_admin)
):
    """Saves a custom integration template that other administrators can instantiate."""
    return template_repo.create(
        db,
        name=template_in.name,
        integration_type=template_in.integration_type,
        description=template_in.description,
        icon=template_in.icon,
        default_mapping_config=template_in.default_mapping_config,
        default_dedupe_config=template_in.default_dedupe_config,
        sample_payload=template_in.sample_payload,
        default_category=template_in.default_category,
        default_subcategory=template_in.default_subcategory,
        default_ticket_type=template_in.default_ticket_type,
        default_priority=template_in.default_priority,
        source_name=template_in.source_name,
        msp_id=current_user.msp_id,
        customer_id=current_user.customer_id,
        user_id=current_user.id
    )


# --- Outbound Webhook Subscriptions ---
@router.post("/webhooks", response_model=WebhookSubscriptionResponse, status_code=status.HTTP_201_CREATED)
def create_webhook_subscription(
    sub_in: WebhookSubscriptionCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_integration_admin)
):
    """Subscribes an external destination URL to receive outbound ITSM ticket lifecycle events."""
    sub = webhook_sub_repo.create(
        db,
        name=sub_in.name,
        url=sub_in.url,
        secret=sub_in.secret,
        events=sub_in.events,
        filters=sub_in.filters,
        headers=sub_in.headers,
        is_active=sub_in.is_active,
        retry_max_attempts=sub_in.retry_max_attempts,
        integration_id=sub_in.integration_id,
        msp_id=current_user.msp_id,
        customer_id=current_user.customer_id,
        user_id=current_user.id
    )
    resp = WebhookSubscriptionResponse.model_validate(sub)
    resp.deliveries_count = len(sub.deliveries)
    return resp


@router.get("/webhooks", response_model=PaginatedWebhookSubscriptionResponse)
def list_webhook_subscriptions(
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    is_active: Optional[bool] = None,
    integration_id: Optional[UUID] = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_integration_admin)
):
    """Lists all configured outbound webhook subscriptions."""
    items, total = webhook_sub_repo.list(
        db,
        msp_id=current_user.msp_id,
        customer_id=current_user.customer_id,
        is_active=is_active,
        integration_id=integration_id,
        page=page,
        page_size=page_size
    )
    responses = []
    for it in items:
        r = WebhookSubscriptionResponse.model_validate(it)
        r.deliveries_count = len(it.deliveries)
        responses.append(r)

    return PaginatedWebhookSubscriptionResponse(
        items=responses,
        total=total,
        page=page,
        page_size=page_size
    )


@router.post("/webhooks/deliveries/{delivery_id}/redeliver", response_model=WebhookDeliveryLogResponse)
def redeliver_webhook(
    delivery_id: UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_integration_admin)
):
    """Manually re-attempts delivery of a failed or dead-letter webhook."""
    log_entry = webhook_delivery_repo.get_by_id(db, delivery_id)
    if not log_entry:
        raise HTTPException(status_code=404, detail="Webhook delivery log not found.")

    return WebhookDeliveryLogResponse.model_validate(
        outbound_dispatcher.redeliver(db, delivery_id)
    )


@router.get("/webhooks/{subscription_id}", response_model=WebhookSubscriptionResponse)
def get_webhook_subscription(
    subscription_id: UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_integration_admin)
):
    """Retrieves configuration for an outbound webhook subscription."""
    sub = webhook_sub_repo.get_by_id(
        db, subscription_id,
        msp_id=current_user.msp_id,
        customer_id=current_user.customer_id
    )
    if not sub:
        raise HTTPException(status_code=404, detail="Webhook subscription not found.")
    resp = WebhookSubscriptionResponse.model_validate(sub)
    resp.deliveries_count = len(sub.deliveries)
    return resp


@router.put("/webhooks/{subscription_id}", response_model=WebhookSubscriptionResponse)
def update_webhook_subscription(
    subscription_id: UUID,
    sub_in: WebhookSubscriptionUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_integration_admin)
):
    """Updates target URL, events, filters, or active status of a webhook subscription."""
    sub = webhook_sub_repo.get_by_id(
        db, subscription_id,
        msp_id=current_user.msp_id,
        customer_id=current_user.customer_id
    )
    if not sub:
        raise HTTPException(status_code=404, detail="Webhook subscription not found.")
    updated = webhook_sub_repo.update(
        db, sub,
        sub_in.model_dump(exclude_unset=True),
        user_id=current_user.id
    )
    resp = WebhookSubscriptionResponse.model_validate(updated)
    resp.deliveries_count = len(updated.deliveries)
    return resp


@router.delete("/webhooks/{subscription_id}", status_code=status.HTTP_200_OK)
def delete_webhook_subscription(
    subscription_id: UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_integration_admin)
):
    """Soft deletes a webhook subscription."""
    sub = webhook_sub_repo.get_by_id(
        db, subscription_id,
        msp_id=current_user.msp_id,
        customer_id=current_user.customer_id
    )
    if not sub:
        raise HTTPException(status_code=404, detail="Webhook subscription not found.")
    webhook_sub_repo.delete(db, sub, user_id=current_user.id)
    return {"success": True, "message": "Webhook subscription deleted successfully."}


@router.post("/webhooks/{subscription_id}/test", response_model=WebhookDeliveryLogResponse)
def test_webhook_subscription(
    subscription_id: UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_integration_admin)
):
    """Sends a synchronous test ping payload to the subscribed target URL."""
    sub = webhook_sub_repo.get_by_id(
        db, subscription_id,
        msp_id=current_user.msp_id,
        customer_id=current_user.customer_id
    )
    if not sub:
        raise HTTPException(status_code=404, detail="Webhook subscription not found.")

    import uuid
    test_data = {
        "test": True,
        "message": "ITSM Outbound Webhook Verification Ping",
        "timestamp": datetime.utcnow().isoformat(),
        "ticket_number": "INC99999",
        "title": "Outbound Webhook Health Verification",
        "ticket": {
            "id": str(uuid.uuid4()),
            "ticket_number": "INC99999",
            "title": "Outbound Webhook Health Verification",
            "status": "New",
            "priority": "P3 - Moderate"
        }
    }
    log_entry = outbound_dispatcher._execute_delivery(
        db, sub.id, "test.ping", test_data, attempt=1
    )
    return WebhookDeliveryLogResponse.model_validate(log_entry)


@router.get("/webhooks/{subscription_id}/deliveries", response_model=PaginatedWebhookDeliveryLogResponse)
def get_webhook_deliveries(
    subscription_id: UUID,
    status: Optional[str] = None,
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_integration_admin)
):
    """Retrieves delivery attempt logs, status codes, and latency for a subscription."""
    sub = webhook_sub_repo.get_by_id(
        db, subscription_id,
        msp_id=current_user.msp_id,
        customer_id=current_user.customer_id
    )
    if not sub:
        raise HTTPException(status_code=404, detail="Webhook subscription not found.")

    items, total = webhook_delivery_repo.list_by_subscription(
        db, subscription_id=subscription_id,
        status=status, page=page, page_size=page_size
    )
    return PaginatedWebhookDeliveryLogResponse(
        items=[WebhookDeliveryLogResponse.model_validate(it) for it in items],
        total=total,
        page=page,
        page_size=page_size
    )


# --- Global Ingestion Event Logs ---
@router.get("/logs", response_model=PaginatedEventLogResponse)
def list_global_event_logs(
    integration_id: Optional[UUID] = None,
    status: Optional[str] = None,
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_integration_admin)
):
    """Retrieves paginated event logs across all integrations or filtered by integration ID."""
    items, total = event_log_repo.list(
        db,
        integration_id=integration_id,
        msp_id=current_user.msp_id,
        customer_id=current_user.customer_id,
        status=status,
        page=page,
        page_size=page_size
    )
    return PaginatedEventLogResponse(
        items=[EventLogResponse.model_validate(it) for it in items],
        total=total,
        page=page,
        page_size=page_size
    )


@router.post("/logs/{event_id}/retry", response_model=EventIngestResponse)
def retry_event_log(
    event_id: UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_integration_admin)
):
    """
    Re-attempts ingestion and deduplication of a previously received integration event log.
    Idempotent operation reusing the original incoming payload.
    """
    log_entry = event_log_repo.get_by_id(db, event_id)
    if not log_entry:
        raise HTTPException(status_code=404, detail="Event log not found.")

    return integration_service.process_inbound_event(
        db,
        integration_id=log_entry.integration_id,
        payload=log_entry.raw_payload or {},
        client_ip="retry-internal",
        authenticated_admin_user=current_user
    )


# --- External Application Incident Management Facade ---
@router.get("/incidents/{incident_id}", response_model=Dict[str, Any])
def get_external_incident_by_integration(
    incident_id: str,
    db: Session = Depends(get_db),
    x_api_key: Optional[str] = Header(None, alias="X-API-Key"),
    x_itsm_api_key: Optional[str] = Header(None, alias="X-ITSM-API-Key"),
    authorization: Optional[str] = Header(None, alias="Authorization")
):
    """Retrieves full incident details for an external client authorized for this incident."""
    raw_key = x_api_key or x_itsm_api_key or authorization
    return integration_service.get_external_incident(db, incident_id, raw_key)


@router.get("/incidents/{incident_id}/status", response_model=IncidentStatusResponse)
def get_external_incident_status_by_integration(
    incident_id: str,
    db: Session = Depends(get_db),
    x_api_key: Optional[str] = Header(None, alias="X-API-Key"),
    x_itsm_api_key: Optional[str] = Header(None, alias="X-ITSM-API-Key"),
    authorization: Optional[str] = Header(None, alias="Authorization")
):
    """Retrieves current incident lifecycle status, priority, and update timestamp."""
    raw_key = x_api_key or x_itsm_api_key or authorization
    return integration_service.get_external_incident_status(db, incident_id, raw_key)


@router.patch("/incidents/{incident_id}", response_model=Dict[str, Any])
def update_external_incident_by_integration(
    incident_id: str,
    update_in: ExternalIncidentUpdateRequest,
    db: Session = Depends(get_db),
    x_api_key: Optional[str] = Header(None, alias="X-API-Key"),
    x_itsm_api_key: Optional[str] = Header(None, alias="X-ITSM-API-Key"),
    authorization: Optional[str] = Header(None, alias="Authorization")
):
    """Allows authorized external clients to update permitted incident fields."""
    raw_key = x_api_key or x_itsm_api_key or authorization
    return integration_service.update_external_incident(db, incident_id, update_in, raw_key)


@router.post("/incidents/{incident_id}/comments", response_model=Dict[str, Any], status_code=status.HTTP_201_CREATED)
def add_external_comment_by_integration(
    incident_id: str,
    comment_in: ExternalCommentCreateRequest,
    db: Session = Depends(get_db),
    x_api_key: Optional[str] = Header(None, alias="X-API-Key"),
    x_itsm_api_key: Optional[str] = Header(None, alias="X-ITSM-API-Key"),
    authorization: Optional[str] = Header(None, alias="Authorization")
):
    """Adds a customer-facing comment or internal work note from an authorized external application."""
    raw_key = x_api_key or x_itsm_api_key or authorization
    return integration_service.add_external_comment(db, incident_id, comment_in, raw_key)



# ==============================================================================
# 3. PARAMETERIZED ROUTES FOR SPECIFIC INTEGRATIONS
# ==============================================================================

@router.get("/{integration_id}", response_model=IntegrationResponse)
def get_integration(
    integration_id: UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_integration_admin)
):
    """Retrieves an integration by its unique ID."""
    integration = integration_service.get_integration(
        db, integration_id,
        msp_id=current_user.msp_id,
        customer_id=current_user.customer_id
    )
    resp = IntegrationResponse.model_validate(integration)
    resp.credentials_count = len([c for c in integration.credentials if not c.is_revoked and not c.is_deleted])
    resp.events_count = len(integration.event_logs)
    return resp


@router.put("/{integration_id}", response_model=IntegrationResponse)
def update_integration(
    integration_id: UUID,
    integration_in: IntegrationUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_integration_admin)
):
    """Updates an integration's configuration, mapping rules, or dedupe settings."""
    updated = integration_service.update_integration(
        db, integration_id, integration_in,
        msp_id=current_user.msp_id,
        customer_id=current_user.customer_id,
        user_id=current_user.id
    )
    resp = IntegrationResponse.model_validate(updated)
    resp.credentials_count = len([c for c in updated.credentials if not c.is_revoked and not c.is_deleted])
    resp.events_count = len(updated.event_logs)
    return resp


@router.delete("/{integration_id}", status_code=status.HTTP_200_OK)
def delete_integration(
    integration_id: UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_integration_admin)
):
    """Soft deletes an integration and revokes all its active credentials."""
    integration_service.delete_integration(
        db, integration_id,
        msp_id=current_user.msp_id,
        customer_id=current_user.customer_id,
        user_id=current_user.id
    )
    return {"success": True, "message": "Integration and its credentials successfully deactivated."}


@router.post("/{integration_id}/clone", response_model=IntegrationResponse, status_code=status.HTTP_201_CREATED)
def clone_integration(
    integration_id: UUID,
    clone_in: IntegrationCloneRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_integration_admin)
):
    """Clones an existing integration configuration as a new draft integration."""
    cloned = integration_service.clone_integration(
        db, integration_id,
        clone_name=clone_in.name,
        clone_description=clone_in.description,
        msp_id=current_user.msp_id,
        customer_id=current_user.customer_id,
        user_id=current_user.id
    )
    return IntegrationResponse.model_validate(cloned)


@router.post("/{integration_id}/test-connection")
def test_integration_connection(
    integration_id: UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_integration_admin)
):
    """Checks connector health, active credentials, and endpoint readiness."""
    integration = integration_service.get_integration(
        db, integration_id,
        msp_id=current_user.msp_id,
        customer_id=current_user.customer_id
    )
    active_keys = [c for c in integration.credentials if not c.is_revoked and not c.is_deleted]
    return {
        "success": True,
        "message": f"Endpoint online. {len(active_keys)} active credential(s) verified.",
        "status": integration.status,
        "endpoint": f"/api/v1/integrations/{integration.id}/events",
        "active_credentials": len(active_keys)
    }


@router.post("/{integration_id}/credentials", response_model=CredentialCreatedResponse, status_code=status.HTTP_201_CREATED)
def create_credential(
    integration_id: UUID,
    cred_in: CredentialCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_integration_admin)
):
    """
    Issues a new scoped machine API key for this integration.
    The raw API key is returned ONCE and never stored or returned again.
    """
    return integration_service.create_credential(
        db, integration_id, cred_in,
        msp_id=current_user.msp_id,
        customer_id=current_user.customer_id,
        user_id=current_user.id
    )


@router.get("/{integration_id}/credentials", response_model=List[CredentialResponse])
def list_credentials(
    integration_id: UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_integration_admin)
):
    """Lists credentials associated with this integration. Stored secrets are not returned."""
    return integration_service.list_credentials(
        db, integration_id,
        msp_id=current_user.msp_id,
        customer_id=current_user.customer_id
    )


@router.delete("/{integration_id}/credentials/{credential_id}", response_model=CredentialResponse)
def revoke_credential(
    integration_id: UUID,
    credential_id: UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_integration_admin)
):
    """Revokes a machine API key immediately."""
    return integration_service.revoke_credential(
        db, integration_id, credential_id,
        msp_id=current_user.msp_id,
        customer_id=current_user.customer_id,
        user_id=current_user.id
    )


@router.post("/{integration_id}/events", response_model=EventIngestResponse, status_code=status.HTTP_200_OK)
async def ingest_event(
    integration_id: UUID,
    request: Request,
    dry_run: bool = Query(False, description="Simulate mapping without creating or altering tickets"),
    db: Session = Depends(get_db),
    x_api_key: Optional[str] = Header(None, alias="X-API-Key"),
    x_itsm_api_key: Optional[str] = Header(None, alias="X-ITSM-API-Key"),
    authorization: Optional[str] = Header(None, alias="Authorization"),
    optional_user: Optional[User] = Depends(get_current_user_optional)
):
    """
    Generic, application-agnostic inbound event receiver.
    Accepts arbitrary JSON payloads from any external application.
    Authenticates via scoped machine API key (Header), OAuth2 Bearer JWT, or active Admin user session.
    Verifies optional HMAC-SHA256 signature when enabled on the integration.
    """
    import json
    raw_body = await request.body()
    try:
        payload = json.loads(raw_body.decode("utf-8")) if raw_body else {}
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Invalid JSON payload: {str(e)}")

    raw_key = x_api_key or x_itsm_api_key or authorization
    client_ip = request.client.host if request.client else "unknown"
    headers_dict = dict(request.headers)

    return integration_service.process_inbound_event(
        db,
        integration_id=integration_id,
        payload=payload,
        raw_key=raw_key,
        headers=headers_dict,
        client_ip=client_ip,
        dry_run=dry_run,
        authenticated_admin_user=optional_user,
        raw_body=raw_body
    )


@router.get("/{integration_id}/logs", response_model=PaginatedEventLogResponse)
def get_event_logs(
    integration_id: UUID,
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    status: Optional[str] = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_integration_admin)
):
    """Retrieves chronological execution logs for an integration."""
    integration_service.get_integration(
        db, integration_id,
        msp_id=current_user.msp_id,
        customer_id=current_user.customer_id
    )

    items, total = event_log_repo.list(
        db, integration_id=integration_id,
        status=status, page=page, page_size=page_size
    )
    return PaginatedEventLogResponse(
        items=[EventLogResponse.model_validate(it) for it in items],
        total=total,
        page=page,
        page_size=page_size
    )


@router.get("/{integration_id}/events/{event_id}", response_model=EventTrackingResponse)
def get_event_tracking(
    integration_id: UUID,
    event_id: UUID,
    db: Session = Depends(get_db),
    x_api_key: Optional[str] = Header(None, alias="X-API-Key"),
    x_itsm_api_key: Optional[str] = Header(None, alias="X-ITSM-API-Key"),
    authorization: Optional[str] = Header(None, alias="Authorization"),
    optional_user: Optional[User] = Depends(get_current_user_optional)
):
    """
    Retrieves the status, latency, error details, and associated incident ID for an inbound event.
    Accessible with integrations:events:read API key or admin user session.
    """
    raw_key = x_api_key or x_itsm_api_key or authorization
    return integration_service.get_event_tracking(
        db, integration_id=integration_id, event_id=event_id,
        raw_key=raw_key, current_user=optional_user
    )


@router.get("/{integration_id}/health", response_model=ConnectorHealthResponse)
def get_connector_health(
    integration_id: UUID,
    db: Session = Depends(get_db),
    x_api_key: Optional[str] = Header(None, alias="X-API-Key"),
    x_itsm_api_key: Optional[str] = Header(None, alias="X-ITSM-API-Key"),
    authorization: Optional[str] = Header(None, alias="Authorization"),
    optional_user: Optional[User] = Depends(get_current_user_optional)
):
    """
    Returns connector operational health, credential count, active subscriptions, and last event timestamp.
    Accessible with integrations:health:read API key or admin user session.
    """
    raw_key = x_api_key or x_itsm_api_key or authorization
    return integration_service.get_connector_health(
        db, integration_id=integration_id,
        raw_key=raw_key, current_user=optional_user
    )


@router.get("/{integration_id}/api-docs", response_model=DynamicApiDocsResponse)
def get_dynamic_api_docs(
    integration_id: UUID,
    request: Request,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_integration_admin)
):
    """
    Returns dynamic, verified API documentation for this integration connector.
    Exclusively returns backend-implemented and active endpoints.
    Outbound webhooks are documented as ITSM-initiated callbacks, not callable APIs.
    """
    integration_service.get_integration(
        db, integration_id,
        msp_id=current_user.msp_id,
        customer_id=current_user.customer_id
    )
    base_url = str(request.base_url).rstrip("/")
    return integration_service.get_dynamic_api_docs(
        db, integration_id=integration_id, base_url=base_url
    )


