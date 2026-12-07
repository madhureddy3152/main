from pydantic import BaseModel, UUID4, ConfigDict, Field, field_validator, model_validator
from typing import Optional, List, Any, Dict
from datetime import datetime
from app.core.schemas import StandardResponseMixin

_INCIDENT_UUID_FIELDS = {
    "assignment_group_id", "assigned_to_id", "requester_id",
    "created_by_user_id", "requested_for_user_id", "site_id", "asset_id",
    "customer_id", "msp_id", "integration_id"
}

class RequesterInfoResponse(BaseModel):
    id: Optional[UUID4] = None
    full_name: Optional[str] = None
    email: Optional[str] = ""
    employee_id: Optional[str] = None
    phone_number: Optional[str] = None
    department: Optional[str] = None
    organization_name: Optional[str] = None
    site_name: Optional[str] = None
    job_title: Optional[str] = None
    manager_name: Optional[str] = None
    created_at: Optional[datetime] = None
    last_login: Optional[datetime] = None
    custom_fields: Optional[dict] = None

    model_config = ConfigDict(from_attributes=True)

class IncidentBase(BaseModel):
    title: str
    description: str = Field(..., max_length=1000)
    category: str

    @model_validator(mode="before")
    @classmethod
    def sanitize_empty_uuid_strings(cls, data: Any) -> Any:
        """Convert empty strings to None for UUID fields so Pydantic doesn't fail UUID parsing."""
        if isinstance(data, dict):
            for field in _INCIDENT_UUID_FIELDS:
                if field in data and data[field] == "":
                    data[field] = None
        return data

    @field_validator("title")
    @classmethod
    def validate_title(cls, v: str) -> str:
        if cls.__name__ in ("IncidentResponse", "IncidentBase"):
            return v or ""
        if v and len(str(v)) > 100:
            return str(v)[:100]
        return v

    @field_validator("description")
    @classmethod
    def validate_description(cls, v: str) -> str:
        if cls.__name__ in ("IncidentResponse", "IncidentBase"):
            return v or ""
        if v and len(str(v)) > 500:
            return str(v)[:500]
        return v

    @field_validator("category")
    @classmethod
    def validate_category(cls, v: str) -> str:
        if cls.__name__ in ("IncidentResponse", "IncidentBase"):
            return v or "General IT"
        if not v or not str(v).strip():
            raise ValueError("Category is mandatory and cannot be empty.")
        val = str(v).strip()
        if len(val) < 2:
            raise ValueError("Category name must be at least 2 characters.")
        if len(val) > 100:
            raise ValueError("Category name cannot exceed 100 characters.")
        return val
    subcategory: Optional[str] = None
    product_service: Optional[str] = None
    priority: Optional[str] = "P4 - Low"
    impact: Optional[str] = "Low"
    urgency: Optional[str] = "Low"
    severity: Optional[str] = "Low"
    status: Optional[str] = "New"
    ticket_type: Optional[str] = "incident" # "incident" or "service_request"
    assignment_group_id: Optional[UUID4] = None
    assigned_group: Optional[str] = None
    assigned_to_id: Optional[UUID4] = None
    requester_id: Optional[UUID4] = None
    created_by_user_id: Optional[UUID4] = None
    requested_for_user_id: Optional[UUID4] = None
    site_id: Optional[UUID4] = None
    asset_id: Optional[UUID4] = None
    department: Optional[str] = None
    source: Optional[str] = None
    reported_for_type: Optional[str] = "myself" # "myself", "another_employee", "customer"
    on_behalf_of_name: Optional[str] = None
    on_behalf_of_email: Optional[str] = None
    on_behalf_of_phone: Optional[str] = None
    attachment_data: Optional[str] = None
    attachment_name: Optional[str] = None
    attachment_type: Optional[str] = None
    custom_fields: Optional[dict] = None
    customer_id: Optional[Any] = None
    customer_name: Optional[str] = None
    msp_id: Optional[Any] = None

    model_config = ConfigDict(from_attributes=True, extra="allow")

    # Future MSP Integration & Support Team Config Fields
    support_team_available: Optional[bool] = None
    is_escalated: Optional[bool] = False
    waiting_for_msp: Optional[bool] = False
    escalation_reason: Optional[str] = None
    escalated_at: Optional[datetime] = None
    current_owner: Optional[str] = None

    # Dynamic Integration Platform Fields
    integration_id: Optional[UUID4] = None
    external_reference_id: Optional[str] = None
    idempotency_key: Optional[str] = None
    correlation_id: Optional[str] = None

class IncidentCreate(IncidentBase):
    pass

class TicketReopenRequest(BaseModel):
    reopen_reason: str # "Issue still exists", "Solution didn't work", "Additional issue", "Other"
    comment: Optional[str] = None
    reopen_sla_mode: Optional[str] = None

class IncidentUpdate(BaseModel):
    title: Optional[str] = None
    description: Optional[str] = Field(None, max_length=1000)
    category: Optional[str] = None

    @model_validator(mode="before")
    @classmethod
    def sanitize_empty_uuid_strings(cls, data: Any) -> Any:
        if isinstance(data, dict):
            for field in _INCIDENT_UUID_FIELDS:
                if field in data and data[field] == "":
                    data[field] = None
        return data

    @field_validator("title")
    @classmethod
    def validate_title(cls, v: Optional[str]) -> Optional[str]:
        if v and len(str(v)) > 100:
            return str(v)[:100]
        return v

    @field_validator("description")
    @classmethod
    def validate_description(cls, v: Optional[str]) -> Optional[str]:
        if v and len(str(v)) > 500:
            return str(v)[:500]
        return v

    @field_validator("category")
    @classmethod
    def validate_category(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        val = str(v).strip()
        if not val:
            raise ValueError("Category cannot be empty.")
        if len(val) < 2:
            raise ValueError("Category name must be at least 2 characters.")
        if len(val) > 100:
            raise ValueError("Category name cannot exceed 100 characters.")
        return val

    subcategory: Optional[str] = None
    product_service: Optional[str] = None
    priority: Optional[str] = None
    impact: Optional[str] = None
    urgency: Optional[str] = None
    severity: Optional[str] = None
    status: Optional[str] = None
    ticket_type: Optional[str] = None
    assignment_group_id: Optional[UUID4] = None
    assigned_group: Optional[str] = None
    assigned_to_id: Optional[UUID4] = None
    requester_id: Optional[UUID4] = None
    site_id: Optional[UUID4] = None
    asset_id: Optional[UUID4] = None
    department: Optional[str] = None

class TicketAssignRequest(BaseModel):
    assignment_group_id: Optional[UUID4] = None
    assigned_to_id: Optional[UUID4] = None
    priority: Optional[str] = None
    notes: Optional[str] = None

    @model_validator(mode="before")
    @classmethod
    def sanitize_empty_uuid_strings(cls, data: Any) -> Any:
        if isinstance(data, dict):
            for f in ("assignment_group_id", "assigned_to_id"):
                if f in data and data[f] == "":
                    data[f] = None
        return data

class BulkTicketAssignRequest(BaseModel):
    ticket_ids: List[UUID4]
    assignment_group_id: Optional[UUID4] = None
    assigned_to_id: Optional[UUID4] = None
    priority: Optional[str] = None
    notes: Optional[str] = None

    @model_validator(mode="before")
    @classmethod
    def sanitize_empty_uuid_strings(cls, data: Any) -> Any:
        if isinstance(data, dict):
            for f in ("assignment_group_id", "assigned_to_id"):
                if f in data and data[f] == "":
                    data[f] = None
        return data

class TicketTransferRequest(BaseModel):
    assignment_group_id: UUID4
    reason: Optional[str] = None
    transfer_reason: Optional[str] = None

    @model_validator(mode="before")
    @classmethod
    def sanitize_empty_uuid_strings(cls, data: Any) -> Any:
        if isinstance(data, dict):
            if "assignment_group_id" in data and data["assignment_group_id"] == "":
                data["assignment_group_id"] = None
        return data

class TicketTransferBackRequest(BaseModel):
    notes: Optional[str] = None
    transfer_reason: Optional[str] = None

class TicketRequestInfoRequest(BaseModel):
    message: str

class TicketHoldRequest(BaseModel):
    hold_reason: str # "Waiting Vendor", "Waiting Third Party", "Waiting Hardware", "Waiting Change Window", "Waiting Approval", "Other"

class TicketEscalateRequest(BaseModel):
    target_group_id: Optional[UUID4] = None
    target_group_name: Optional[str] = "L2 Engineering"
    reason: str = Field(..., min_length=5, description="Reason for escalation is mandatory (minimum 5 characters).")

    @field_validator("reason", mode="before")
    @classmethod
    def validate_reason(cls, v):
        if not v or not str(v).strip() or len(str(v).strip()) < 5:
            raise ValueError("Please provide a valid reason for escalation (minimum 5 characters).")
        return str(v).strip()

class TicketResolveRequest(BaseModel):
    resolution_summary: str
    resolution_code: str # "Solved - Permanently", "Solved - Workaround", "Not Reproducible", "Duplicate", "Cancelled"
    time_spent: int = 0 # minutes
    root_cause: Optional[str] = None
    resolution_notes: Optional[str] = None

    @field_validator("resolution_summary")
    @classmethod
    def validate_resolution_summary(cls, v):
        if not v or not str(v).strip():
            raise ValueError("Resolution Summary is required.")
        return str(v).strip()

class TicketCloseRequest(BaseModel):
    notes: Optional[str] = None

class TicketAttachmentResponse(StandardResponseMixin):
    id: Optional[UUID4] = None
    ticket_id: Optional[UUID4] = None
    comment_id: Optional[UUID4] = None
    work_note_id: Optional[UUID4] = None
    filename: Optional[str] = ""
    file_path: Optional[str] = ""
    file_size: Optional[int] = 0
    content_type: Optional[str] = "application/octet-stream"
    created_at: Optional[datetime] = None
    uploaded_by_id: Optional[UUID4] = None
    uploaded_by_name: Optional[str] = None

    model_config = ConfigDict(from_attributes=True)

class TicketCommentCreate(BaseModel):
    content: str
    attachment_ids: Optional[List[UUID4]] = []

class TicketCommentResponse(StandardResponseMixin):
    id: Optional[UUID4] = None
    ticket_id: Optional[UUID4] = None
    content: Optional[str] = ""
    created_at: Optional[datetime] = None
    author_id: Optional[UUID4] = None
    author_name: Optional[str] = None
    author_role: Optional[str] = None
    attachments: Optional[List[TicketAttachmentResponse]] = []

    model_config = ConfigDict(from_attributes=True)

class TicketTimelineResponse(BaseModel):
    id: Optional[UUID4] = None
    ticket_id: Optional[UUID4] = None
    action_type: Optional[str] = ""
    description: Optional[str] = ""
    created_at: Optional[datetime] = None
    actor_id: Optional[UUID4] = None
    actor_name: Optional[str] = None
    actor_role: Optional[str] = None
    actor_email: Optional[str] = None

    model_config = ConfigDict(from_attributes=True)

class SLADetailResponse(BaseModel):
    status: Optional[str] = "running" # "running" | "near_breach" | "met" | "breached" | "paused"
    remaining_seconds: Optional[int] = None
    remaining_formatted: Optional[str] = None
    completed_in_minutes: Optional[int] = None
    completed_in_formatted: Optional[str] = None
    breached_by_seconds: Optional[int] = None
    breached_by_formatted: Optional[str] = None
    due_at: Optional[datetime] = None

    model_config = ConfigDict(from_attributes=True)

class IncidentResponse(IncidentBase, StandardResponseMixin):
    id: Optional[UUID4] = None
    ticket_number: Optional[str] = ""
    title: Optional[str] = ""
    description: Optional[str] = ""
    category: Optional[str] = "General IT"
    created_at: Optional[datetime] = None
    updated_at: Optional[datetime] = None
    created_by: Optional[UUID4] = None
    updated_by: Optional[UUID4] = None
    is_deleted: Optional[bool] = False
    
    # Extended ITIL attributes
    accepted_at: Optional[datetime] = None
    escalation_level: Optional[int] = 0
    hold_reason: Optional[str] = None
    customer_waiting: Optional[bool] = False
    
    # Acknowledgement SLA
    acknowledged_at: Optional[datetime] = None
    acknowledged_by_id: Optional[UUID4] = None
    acknowledgement_sla_due: Optional[datetime] = None
    acknowledgement_breached: Optional[bool] = False

    # SLA Status
    sla_id: Optional[UUID4] = None
    sla_due_at: Optional[datetime] = None
    sla_breached_at: Optional[datetime] = None
    response_sla_start: Optional[datetime] = None
    response_sla_due: Optional[datetime] = None
    resolution_sla_start: Optional[datetime] = None
    resolution_sla_due: Optional[datetime] = None
    response_remaining: Optional[int] = None
    resolution_remaining: Optional[int] = None
    response_breached: Optional[bool] = False
    resolution_breached: Optional[bool] = False
    sla_paused: Optional[bool] = False
    sla_paused_at: Optional[datetime] = None
    total_paused_seconds: Optional[int] = 0
    remaining_resolution_minutes: Optional[int] = None

    # Independent SLA Objects
    response_sla: Optional[SLADetailResponse] = None
    resolution_sla: Optional[SLADetailResponse] = None

    # Reopen details
    reopen_reason: Optional[str] = None
    reopened_count: Optional[int] = 0
    reopened_at: Optional[datetime] = None
    
    # Resolution details
    resolved_by: Optional[UUID4] = None
    resolved_by_name: Optional[str] = None
    resolved_at: Optional[datetime] = None
    closed_by: Optional[UUID4] = None
    closed_by_name: Optional[str] = None
    closed_at: Optional[datetime] = None
    resolution_summary: Optional[str] = None
    resolution_code: Optional[str] = None
    root_cause: Optional[str] = None
    time_spent: Optional[int] = 0
    elapsed_business_minutes: Optional[int] = None
    business_hours_text: Optional[str] = None
    business_hours_mode: Optional[str] = None
    
    # Nested Object summaries
    requester: Optional[RequesterInfoResponse] = None
    created_by_user: Optional[RequesterInfoResponse] = None
    requested_for_user: Optional[RequesterInfoResponse] = None
    assigned_to_user: Optional[RequesterInfoResponse] = None
    created_by_name: Optional[str] = None
    requested_for_name: Optional[str] = None
    assigned_to_name: Optional[str] = None
    # Customer Organization
    customer_name: Optional[str] = None
    customer_id: Optional[UUID4] = None
    msp_id: Optional[UUID4] = None
    
    # Activity & Comment counts
    comments_count: Optional[int] = 0
    activity_count: Optional[int] = 0
    comments_today_count: Optional[int] = 0
    activity_today_count: Optional[int] = 0

    # Linked Problems
    linked_problems: Optional[List[Dict[str, Any]]] = []

    # Problem Investigation Requests (PIR)
    investigation_requests: Optional[List[Dict[str, Any]]] = []

    model_config = ConfigDict(from_attributes=True)

class WorkNoteCreate(BaseModel):
    content: str
    is_public: bool = False
    attachment_ids: Optional[List[UUID4]] = []

class WorkNoteResponse(StandardResponseMixin):
    id: Optional[UUID4] = None
    ticket_id: Optional[UUID4] = None
    content: Optional[str] = ""
    is_public: Optional[bool] = False
    created_at: Optional[datetime] = None
    created_by: Optional[UUID4] = None
    author_name: Optional[str] = None
    attachments: Optional[List[TicketAttachmentResponse]] = []
    
    model_config = ConfigDict(from_attributes=True)

class PaginatedIncidentResponse(StandardResponseMixin):
    items: List[IncidentResponse] = []
    total_count: Optional[int] = 0
    total_pages: Optional[int] = 1
    current_page: Optional[int] = 1
    page_size: Optional[int] = 10

    model_config = ConfigDict(from_attributes=True)

