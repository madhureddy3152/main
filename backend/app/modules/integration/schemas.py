from typing import Optional, List, Dict, Any
from uuid import UUID
from datetime import datetime
from pydantic import BaseModel, Field, ConfigDict, computed_field, model_validator


# ------------------------------------------------------------------------------
# INTEGRATION REGISTRY SCHEMAS
# ------------------------------------------------------------------------------

class IntegrationBase(BaseModel):
    name: str = Field(..., max_length=255, description="Unique human-readable integration name")
    integration_type: str = Field("custom", max_length=100, description="e.g. hr, monitoring, cicd, crm, chat, custom")
    type: Optional[str] = Field(None, description="Compatibility alias for integration_type")
    status: str = Field("active", description="'active', 'inactive', or 'draft'")
    description: Optional[str] = None
    owner: Optional[str] = None

    default_assignment_group_id: Optional[UUID] = None
    default_category: Optional[str] = "General IT"
    default_subcategory: Optional[str] = None
    default_ticket_type: str = Field("incident", description="'incident' or 'service_request'")
    default_priority: Optional[str] = "P4 - Low"
    default_impact: Optional[str] = "Low"
    default_urgency: Optional[str] = "Low"
    source_name: Optional[str] = None

    scopes: List[str] = Field(default_factory=lambda: ["incidents:create", "incidents:read", "incidents:update"])
    mapping_config: Dict[str, Any] = Field(default_factory=dict)
    dedupe_config: Dict[str, Any] = Field(default_factory=dict)
    hmac_config: Dict[str, Any] = Field(default_factory=dict)

    @model_validator(mode="after")
    def sync_type_fields(self):
        if self.type and (not self.integration_type or self.integration_type == "custom"):
            self.integration_type = self.type
        elif self.integration_type and not self.type:
            self.type = self.integration_type
        return self


class IntegrationCreate(IntegrationBase):
    pass


class IntegrationUpdate(BaseModel):
    name: Optional[str] = None
    integration_type: Optional[str] = None
    status: Optional[str] = None
    description: Optional[str] = None
    owner: Optional[str] = None

    default_assignment_group_id: Optional[UUID] = None
    default_category: Optional[str] = None
    default_subcategory: Optional[str] = None
    default_ticket_type: Optional[str] = None
    default_priority: Optional[str] = None
    default_impact: Optional[str] = None
    default_urgency: Optional[str] = None
    source_name: Optional[str] = None

    scopes: Optional[List[str]] = None
    mapping_config: Optional[Dict[str, Any]] = None
    dedupe_config: Optional[Dict[str, Any]] = None
    hmac_config: Optional[Dict[str, Any]] = None


class IntegrationResponse(IntegrationBase):
    id: UUID
    msp_id: Optional[UUID] = None
    customer_id: Optional[UUID] = None
    is_deleted: bool = False
    created_at: Optional[datetime] = None
    updated_at: Optional[datetime] = None
    credentials_count: int = 0
    events_count: int = 0

    model_config = ConfigDict(from_attributes=True)


class IntegrationListResponse(BaseModel):
    items: List[IntegrationResponse]
    total: int
    page: int
    page_size: int


class IntegrationCloneRequest(BaseModel):
    name: str = Field(..., description="Name for the cloned integration")
    description: Optional[str] = None


# ------------------------------------------------------------------------------
# CREDENTIAL SCHEMAS
# ------------------------------------------------------------------------------

class CredentialCreate(BaseModel):
    name: str = Field(..., max_length=255, description="Label for this API key (e.g. Production Key)")
    scopes: Optional[List[str]] = Field(default_factory=lambda: ["incidents:create", "incidents:read"])
    rate_limit_per_minute: Optional[int] = Field(120, ge=1, le=10000)
    expires_at: Optional[datetime] = None
    expires_in_days: Optional[int] = Field(None, ge=0, le=3650)


class CredentialResponse(BaseModel):
    id: UUID
    integration_id: UUID
    name: str
    key_prefix: str
    client_id: Optional[str] = None
    scopes: List[str]
    rate_limit_per_minute: int
    expires_at: Optional[datetime] = None
    is_revoked: bool
    revoked_at: Optional[datetime] = None
    last_used_at: Optional[datetime] = None
    created_at: Optional[datetime] = None

    model_config = ConfigDict(from_attributes=True)


class CredentialCreatedResponse(CredentialResponse):
    raw_api_key: str = Field(..., description="Raw secret API key. Displayed ONLY once upon creation.")


# ------------------------------------------------------------------------------
# OAUTH2 CLIENT CREDENTIALS SCHEMAS
# ------------------------------------------------------------------------------

class OAuth2TokenRequest(BaseModel):
    grant_type: str = Field(..., description="Must be 'client_credentials'")
    client_id: Optional[str] = Field(None, description="OAuth2 Client ID")
    client_secret: Optional[str] = Field(None, description="OAuth2 Client Secret / Raw API Key")
    scope: Optional[str] = Field(None, description="Requested space-separated scopes")


class OAuth2TokenResponse(BaseModel):
    access_token: str
    token_type: str = "Bearer"
    expires_in: int = 3600
    scope: str


# ------------------------------------------------------------------------------
# INBOUND EVENT & DRY-RUN SCHEMAS
# ------------------------------------------------------------------------------

class EventIngestResponse(BaseModel):
    success: bool = True
    status: str = Field(..., description="'success', 'duplicate_ignored', 'updated_existing', 'dry_run', 'error'")
    action: str = Field(..., description="'incident_created', 'duplicate_ignored', 'work_note_added', 'incident_updated', 'dry_run_simulated'")
    message: str = ""
    event_id: Optional[UUID] = None
    incident_id: Optional[UUID] = None
    incident_number: Optional[str] = None
    ticket_number: Optional[str] = None
    external_reference_id: Optional[str] = None
    idempotency_key: Optional[str] = None
    correlation_id: Optional[str] = None
    external_event_id: Optional[str] = None
    integration_id: Optional[UUID] = None
    mapped_result: Optional[Dict[str, Any]] = None
    duration_ms: float = 0.0


# ------------------------------------------------------------------------------
# EVENT LOG SCHEMAS
# ------------------------------------------------------------------------------

class EventLogResponse(BaseModel):
    id: UUID
    integration_id: Optional[UUID] = None
    credential_id: Optional[UUID] = None
    endpoint: Optional[str] = None
    method: Optional[str] = None
    client_ip: Optional[str] = None
    redacted_headers: Optional[Dict[str, Any]] = None
    raw_payload: Optional[Any] = None
    mapped_result: Optional[Dict[str, Any]] = None
    status: str
    error_message: Optional[str] = None
    incident_id: Optional[UUID] = None
    incident_number: Optional[str] = None
    idempotency_key: Optional[str] = None
    external_event_id: Optional[str] = None
    correlation_id: Optional[str] = None
    application_name: Optional[str] = None
    source_system: Optional[str] = None
    event_type: Optional[str] = None
    processed_at: Optional[datetime] = None
    duration_ms: float = 0.0
    created_at: Optional[datetime] = None

    @computed_field
    @property
    def source_ip(self) -> Optional[str]:
        return self.client_ip

    @computed_field
    @property
    def request_headers(self) -> Optional[Dict[str, Any]]:
        return self.redacted_headers

    @computed_field
    @property
    def execution_time_ms(self) -> float:
        return self.duration_ms

    model_config = ConfigDict(from_attributes=True)


class PaginatedEventLogResponse(BaseModel):
    items: List[EventLogResponse]
    total: int
    page: int
    page_size: int


# ------------------------------------------------------------------------------
# INTEGRATION TEMPLATE SCHEMAS
# ------------------------------------------------------------------------------

class IntegrationTemplateResponse(BaseModel):
    id: UUID
    name: str
    integration_type: str
    description: Optional[str] = None
    icon: Optional[str] = None
    default_mapping_config: Dict[str, Any]
    default_dedupe_config: Dict[str, Any]
    sample_payload: Dict[str, Any]
    default_category: Optional[str] = None
    default_subcategory: Optional[str] = None
    default_ticket_type: str = "incident"
    default_priority: Optional[str] = None
    source_name: Optional[str] = None
    is_system: bool = True
    created_at: Optional[datetime] = None

    @computed_field
    @property
    def type(self) -> str:
        return self.integration_type

    @computed_field
    @property
    def mapping_config(self) -> Dict[str, Any]:
        return self.default_mapping_config

    @computed_field
    @property
    def dedupe_config(self) -> Dict[str, Any]:
        return self.default_dedupe_config

    model_config = ConfigDict(from_attributes=True)


class IntegrationTemplateCreate(BaseModel):
    name: str = Field(..., max_length=255)
    integration_type: str = Field("custom", max_length=100)
    description: Optional[str] = None
    icon: Optional[str] = "Layers"
    default_mapping_config: Dict[str, Any] = Field(default_factory=dict)
    default_dedupe_config: Dict[str, Any] = Field(default_factory=dict)
    sample_payload: Dict[str, Any] = Field(default_factory=dict)
    default_category: Optional[str] = "General IT"
    default_subcategory: Optional[str] = None
    default_ticket_type: str = "incident"
    default_priority: Optional[str] = "P3 - Moderate"
    source_name: Optional[str] = None


# ------------------------------------------------------------------------------
# OUTBOUND WEBHOOK SUBSCRIPTION SCHEMAS
# ------------------------------------------------------------------------------

class WebhookSubscriptionBase(BaseModel):
    name: str = Field(..., max_length=255)
    url: Optional[str] = Field(None, max_length=1024)
    target_url: Optional[str] = Field(None, max_length=1024)
    secret: Optional[str] = Field(None, max_length=255)
    events: List[str] = Field(default_factory=lambda: ["incident.created", "incident.updated", "incident.resolved"])
    filters: Dict[str, Any] = Field(default_factory=dict)
    headers: Optional[Dict[str, str]] = Field(default_factory=dict)
    is_active: bool = True
    retry_max_attempts: int = Field(5, ge=1, le=10)
    integration_id: Optional[UUID] = None

    @model_validator(mode="before")
    @classmethod
    def validate_and_normalize_url(cls, data: Any) -> Any:
        if isinstance(data, dict):
            raw_url = data.get("url") or data.get("target_url")
            if not raw_url or not str(raw_url).strip():
                raise ValueError("Target destination URL is required.")
            val = str(raw_url).strip()
            if not (val.startswith("http://") or val.startswith("https://")):
                raise ValueError("Target destination URL must start with http:// or https:// (e.g. https://api.your-domain.com/webhook)")
            data["url"] = val
            data["target_url"] = val
        elif hasattr(data, "url"):
            val = getattr(data, "url", None)
            if hasattr(data, "__dict__"):
                data.__dict__["target_url"] = val
        return data


class WebhookSubscriptionCreate(WebhookSubscriptionBase):
    pass


class WebhookSubscriptionUpdate(BaseModel):
    name: Optional[str] = None
    url: Optional[str] = None
    target_url: Optional[str] = None
    secret: Optional[str] = None
    events: Optional[List[str]] = None
    filters: Optional[Dict[str, Any]] = None
    headers: Optional[Dict[str, str]] = None
    is_active: Optional[bool] = None
    retry_max_attempts: Optional[int] = None
    integration_id: Optional[UUID] = None

    @model_validator(mode="before")
    @classmethod
    def normalize_update_url(cls, data: Any) -> Any:
        if isinstance(data, dict):
            raw_url = data.get("url") or data.get("target_url")
            if raw_url is not None:
                val = str(raw_url).strip()
                if val and not (val.startswith("http://") or val.startswith("https://")):
                    raise ValueError("Target destination URL must start with http:// or https:// (e.g. https://api.your-domain.com/webhook)")
                data["url"] = val
                data["target_url"] = val
        return data


class WebhookSubscriptionResponse(WebhookSubscriptionBase):
    id: UUID
    target_url: Optional[str] = None
    msp_id: Optional[UUID] = None
    customer_id: Optional[UUID] = None
    created_at: Optional[datetime] = None
    updated_at: Optional[datetime] = None
    deliveries_count: int = 0

    model_config = ConfigDict(from_attributes=True)

    @model_validator(mode="after")
    def sync_target_url(self):
        if not self.target_url and self.url:
            self.target_url = self.url
        elif not self.url and self.target_url:
            self.url = self.target_url
        return self


class PaginatedWebhookSubscriptionResponse(BaseModel):
    items: List[WebhookSubscriptionResponse]
    total: int
    page: int
    page_size: int


class WebhookDeliveryLogResponse(BaseModel):
    id: UUID
    subscription_id: UUID
    incident_id: Optional[UUID] = None
    integration_id: Optional[UUID] = None
    correlation_id: Optional[str] = None
    external_event_id: Optional[str] = None
    application_name: Optional[str] = None
    event_type: str
    event_id: str
    target_url: str
    payload: Dict[str, Any]
    request_headers: Optional[Dict[str, Any]] = None
    response_status_code: Optional[int] = None
    response_body: Optional[str] = None
    error_message: Optional[str] = None
    duration_ms: float = 0.0
    status: str
    attempt: int
    max_attempts: int
    next_retry_at: Optional[datetime] = None
    delivered_at: Optional[datetime] = None
    created_at: Optional[datetime] = None

    model_config = ConfigDict(from_attributes=True)


class PaginatedWebhookDeliveryLogResponse(BaseModel):
    items: List[WebhookDeliveryLogResponse]
    total: int
    page: int
    page_size: int


# ------------------------------------------------------------------------------
# MAPPING SIMULATION SCHEMAS (LIVE PREVIEW IN ADMIN UI)
# ------------------------------------------------------------------------------

class SimulateMappingRequest(BaseModel):
    sample_payload: Optional[Dict[str, Any]] = None
    source_payload: Optional[Dict[str, Any]] = None
    mapping_config: Dict[str, Any] = Field(..., description="Mapping configuration rules to test")
    defaults: Optional[Dict[str, Any]] = Field(default_factory=dict)
    default_category: Optional[str] = None
    default_subcategory: Optional[str] = None
    default_priority: Optional[str] = None
    default_ticket_type: Optional[str] = None
    source_name: Optional[str] = None


class SimulateMappingResponse(BaseModel):
    success: bool = True
    valid: bool = True
    mapped_result: Dict[str, Any]
    mapped_incident: Optional[Dict[str, Any]] = None
    duration_ms: float = 0.0
    errors: List[str] = Field(default_factory=list)


# ------------------------------------------------------------------------------
# REST API MANAGEMENT & CORRELATION SCHEMAS
# ------------------------------------------------------------------------------

class IncidentStatusResponse(BaseModel):
    id: str
    incident_id: UUID
    ticket_number: str
    status: str
    priority: str
    updated_at: Optional[datetime] = None


class ExternalIncidentUpdateRequest(BaseModel):
    description: Optional[str] = None
    category: Optional[str] = None
    subcategory: Optional[str] = None
    priority: Optional[str] = None
    impact: Optional[str] = None
    urgency: Optional[str] = None
    custom_fields: Optional[Dict[str, Any]] = None


class ExternalCommentCreateRequest(BaseModel):
    content: str = Field(..., min_length=1)
    is_public: bool = Field(True, description="True for client-facing comments, False for internal work notes")


class EventTrackingResponse(BaseModel):
    event_id: UUID
    integration_id: Optional[UUID] = None
    correlation_id: Optional[str] = None
    external_event_id: Optional[str] = None
    incident_id: Optional[UUID] = None
    incident_number: Optional[str] = None
    status: str
    duration_ms: float = 0.0
    error_message: Optional[str] = None
    raw_payload: Optional[Any] = None
    mapped_result: Optional[Any] = None
    created_at: Optional[datetime] = None
    processed_at: Optional[datetime] = None


class ConnectorHealthResponse(BaseModel):
    status: str = Field(..., description="'healthy', 'inactive', 'degraded'")
    integration_id: UUID
    name: str
    is_active: bool
    credentials_count: int = 0
    active_subscriptions_count: int = 0
    last_event_at: Optional[datetime] = None
    timestamp: datetime = Field(default_factory=datetime.utcnow)


class IntegrationCorrelationResponse(BaseModel):
    id: UUID
    integration_id: UUID
    incident_id: UUID
    external_record_id: str
    correlation_id: str
    external_app_id: Optional[str] = None
    inbound_event_id: Optional[UUID] = None
    created_at: Optional[datetime] = None

    model_config = ConfigDict(from_attributes=True)


class ApiEndpointDocItem(BaseModel):
    id: str
    method: str
    path: str
    relative_path: str
    purpose: str
    description: str
    required_scope: str
    category: str = Field(..., description="'inbound', 'incident_rest', 'audit_health'")
    is_implemented: bool = True
    is_active: bool = True
    headers: Dict[str, str] = Field(default_factory=dict)
    parameters: Optional[List[Dict[str, Any]]] = None
    sample_request: Optional[Dict[str, Any]] = None
    sample_response: Optional[Dict[str, Any]] = None


class OutboundWebhookDocItem(BaseModel):
    notice: str = "Outbound Webhooks are ITSM-initiated HTTP requests to external applications' configured callback URLs, not APIs that external applications call."
    architecture_description: str
    supported_events: List[Dict[str, str]] = Field(default_factory=list)
    hmac_header: str = "X-ITSM-Signature"
    hmac_algorithm: str = "HMAC-SHA256 (lowercase hex digest prefixed with sha256=)"
    hmac_signed_input: str = "Exact raw UTF-8 JSON HTTP request body bytes"
    callback_headers: Dict[str, str] = Field(default_factory=dict)
    custom_headers_supported: bool = True
    sample_payload: Dict[str, Any] = Field(default_factory=dict)


class DynamicApiDocsResponse(BaseModel):
    integration_id: UUID
    integration_name: str
    source_name: Optional[str] = None
    base_url: str
    active_endpoints: List[ApiEndpointDocItem]
    outbound_webhook_info: OutboundWebhookDocItem
    generated_at: datetime = Field(default_factory=datetime.utcnow)

