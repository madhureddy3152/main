from pydantic import BaseModel, UUID4, ConfigDict, field_validator
from typing import Optional, List, Dict, Any
from datetime import datetime

class ProblemBase(BaseModel):
    title: str
    description: str
    problem_type: str = "Reactive" # "Reactive", "Proactive"
    source: str = "Manual" # "Manual", "Related Incidents", "Major Incident", "Monitoring/NMT", "Failed Change", "Proactive Investigation"
    category: str = "General IT"
    subcategory: Optional[str] = None
    priority: str = "P3 - Moderate"
    impact: str = "Medium"
    urgency: str = "Medium"
    affected_service: Optional[str] = None
    configuration_item: Optional[str] = None

    @field_validator("title")
    @classmethod
    def validate_title(cls, v: str) -> str:
        clean = (v or "").strip()
        if not clean:
            raise ValueError("Problem title is mandatory.")
        return clean

    @field_validator("description")
    @classmethod
    def validate_description(cls, v: str) -> str:
        clean = (v or "").strip()
        if not clean:
            raise ValueError("Problem description is mandatory.")
        return clean


class ProblemCreate(ProblemBase):
    customer_id: Optional[UUID4] = None
    assignment_group_id: Optional[UUID4] = None
    assigned_to_id: Optional[UUID4] = None
    primary_technical_owner_id: Optional[UUID4] = None
    problem_manager_id: Optional[UUID4] = None
    work_mode: Optional[str] = "Individual Resolution" # "Individual Resolution", "Delegated Resolution"
    target_resolution_date: Optional[datetime] = None
    initial_investigation_notes: Optional[str] = None
    initial_workaround: Optional[str] = None
    workaround: Optional[str] = None
    linked_incident_ids: Optional[List[UUID4]] = []


class ProblemUpdate(BaseModel):
    title: Optional[str] = None
    description: Optional[str] = None
    problem_type: Optional[str] = None
    source: Optional[str] = None
    category: Optional[str] = None
    subcategory: Optional[str] = None
    priority: Optional[str] = None
    impact: Optional[str] = None
    urgency: Optional[str] = None
    affected_service: Optional[str] = None
    configuration_item: Optional[str] = None
    assignment_group_id: Optional[UUID4] = None
    assigned_to_id: Optional[UUID4] = None
    primary_technical_owner_id: Optional[UUID4] = None
    problem_manager_id: Optional[UUID4] = None
    work_mode: Optional[str] = None
    target_resolution_date: Optional[datetime] = None
    status: Optional[str] = None
    hold_reason: Optional[str] = None
    related_change_number: Optional[str] = None
    related_change_title: Optional[str] = None
    related_change_status: Optional[str] = None


class ProblemInvestigationUpdate(BaseModel):
    suspected_cause: Optional[str] = None
    root_cause: Optional[str] = None
    contributing_factors: Optional[str] = None
    evidence_references: Optional[str] = None
    investigation_findings: Optional[str] = None
    investigation_owner_id: Optional[UUID4] = None


class ProblemWorkaroundUpdate(BaseModel):
    workaround_available: Optional[bool] = None
    workaround: Optional[str] = None
    workaround_instructions: Optional[str] = None
    workaround_status: Optional[str] = None # "Draft", "Approved", "Deprecated"
    is_known_error: Optional[bool] = None
    known_error_details: Optional[str] = None
    kb_article_id: Optional[UUID4] = None


class ProblemResolveRequest(BaseModel):
    permanent_resolution: Optional[str] = None
    permanent_fix_description: Optional[str] = None
    resolution_code: str
    resolution_notes: Optional[str] = None
    verification_result: Optional[str] = None
    root_cause: Optional[str] = None
    workaround: Optional[str] = None
    related_change_number: Optional[str] = None
    auto_resolve_children: Optional[bool] = None
    resolve_child_ids: Optional[List[UUID4]] = None
    resolve_linked_incidents: Optional[bool] = True

    @field_validator("permanent_resolution")
    @classmethod
    def validate_permanent_resolution(cls, v: Optional[str]) -> Optional[str]:
        if v is not None:
            clean = v.strip()
            if not clean:
                raise ValueError("Permanent resolution description cannot be empty whitespace.")
            return clean
        return v

    @field_validator("resolution_code")
    @classmethod
    def validate_res_code(cls, v: str) -> str:
        clean = (v or "").strip()
        if not clean:
            raise ValueError("Resolution code is required to resolve a problem.")
        return clean


class ProblemCloseRequest(BaseModel):
    closure_reason: str
    closure_notes: str

    @field_validator("closure_reason")
    @classmethod
    def validate_closure_reason(cls, v: str) -> str:
        clean = (v or "").strip()
        valid_reasons = [
            "Root Cause Eliminated",
            "Known Error Documented",
            "Duplicate Problem",
            "No Further Action Required",
            "Risk Accepted"
        ]
        if not any(r.lower() == clean.lower() for r in valid_reasons):
            raise ValueError(f"Closure reason must be one of: {', '.join(valid_reasons)}")
        return clean

    @field_validator("closure_notes")
    @classmethod
    def validate_closure_notes(cls, v: str) -> str:
        clean = (v or "").strip()
        if not clean:
            raise ValueError("Closure notes are required to close a problem.")
        return clean


class ProblemReopenRequest(BaseModel):
    reopen_reason: str

    @field_validator("reopen_reason")
    @classmethod
    def validate_reopen_reason(cls, v: str) -> str:
        clean = (v or "").strip()
        if not clean:
            raise ValueError("Reopen reason is required to reopen a problem.")
        return clean


class ProblemCancelRequest(BaseModel):
    cancellation_reason: str

    @field_validator("cancellation_reason")
    @classmethod
    def validate_cancellation_reason(cls, v: str) -> str:
        clean = (v or "").strip()
        if not clean:
            raise ValueError("Cancellation reason is required to cancel a problem.")
        return clean


class ProblemIncidentLinkCreate(BaseModel):
    incident_id: UUID4


class ProblemBatchIncidentLink(BaseModel):
    incident_ids: List[UUID4]
    link_reason: Optional[str] = None


class ProblemChangeUpdate(BaseModel):
    related_change_number: Optional[str] = None
    related_change_title: Optional[str] = None
    related_change_status: Optional[str] = None


class ProblemFindingCreate(BaseModel):
    finding: str

    @field_validator("finding")
    @classmethod
    def validate_finding(cls, v: str) -> str:
        clean = (v or "").strip()
        if not clean:
            raise ValueError("Finding details cannot be empty.")
        return clean


class CreateParentProblemRequest(BaseModel):
    title: str
    description: str
    child_problem_ids: List[UUID4]
    category: str = "General IT"
    problem_type: str = "Reactive"
    source: str = "Proactive Investigation"
    assignment_group_id: Optional[UUID4] = None
    assigned_to_id: Optional[UUID4] = None
    auto_resolve_children: bool = False

    @field_validator("title")
    @classmethod
    def validate_title(cls, v: str) -> str:
        clean = (v or "").strip()
        if not clean:
            raise ValueError("Parent problem title cannot be empty.")
        return clean

    @field_validator("description")
    @classmethod
    def validate_description(cls, v: str) -> str:
        clean = (v or "").strip()
        if not clean:
            raise ValueError("Parent problem description cannot be empty.")
        return clean

    @field_validator("child_problem_ids")
    @classmethod
    def validate_child_ids(cls, v: List[UUID4]) -> List[UUID4]:
        if not v or len(v) == 0:
            raise ValueError("At least one child problem must be selected to create a parent problem.")
        return list(dict.fromkeys(v)) # deduplicate while preserving order


class LinkChildProblemRequest(BaseModel):
    child_problem_ids: List[UUID4]
    link_reason: Optional[str] = None

    @field_validator("child_problem_ids")
    @classmethod
    def validate_child_ids(cls, v: List[UUID4]) -> List[UUID4]:
        if not v or len(v) == 0:
            raise ValueError("At least one child problem ID is required.")
        return list(dict.fromkeys(v))


class UnlinkChildProblemRequest(BaseModel):
    unlink_reason: str

    @field_validator("unlink_reason")
    @classmethod
    def validate_unlink_reason(cls, v: str) -> str:
        clean = (v or "").strip()
        if not clean:
            raise ValueError("Reason for unlinking child problem is required.")
        return clean


class MergeDuplicateProblemsRequest(BaseModel):
    surviving_problem_id: UUID4
    duplicate_problem_ids: List[UUID4]
    merge_reason: str

    @field_validator("merge_reason")
    @classmethod
    def validate_merge_reason(cls, v: str) -> str:
        clean = (v or "").strip()
        if not clean:
            raise ValueError("Merge reason is mandatory.")
        return clean

    @field_validator("duplicate_problem_ids")
    @classmethod
    def validate_duplicate_ids(cls, v: List[UUID4]) -> List[UUID4]:
        if not v or len(v) == 0:
            raise ValueError("At least one duplicate problem must be selected to merge.")
        return list(dict.fromkeys(v))


class ProblemChildSummary(BaseModel):
    id: UUID4
    problem_number: str
    title: str = ""
    status: str = "New"
    priority: str = "P3 - Moderate"
    customer_id: Optional[UUID4] = None
    customer_name: Optional[str] = None
    assigned_to_name: Optional[str] = None
    assignment_group_name: Optional[str] = None
    created_at: Optional[datetime] = None

    model_config = ConfigDict(from_attributes=True)


class ProblemAgentDashboardMetrics(BaseModel):
    my_active_problems: int = 0
    new_assignments: int = 0
    available_problems: int = 0
    in_investigation: int = 0
    investigation_pending_approval: int = 0
    investigation_rework_required: int = 0
    rca_in_progress: int = 0
    rca_pending: int = 0
    rca_rework_required: int = 0
    workaround_pending_approval: int = 0
    fix_in_progress: int = 0
    resolved_by_me: int = 0
    team_problems: int = 0
    published_known_errors: int = 0

    model_config = ConfigDict(from_attributes=True)


class ProblemIncidentResponse(BaseModel):
    id: UUID4
    problem_id: UUID4
    incident_id: UUID4
    incident_number: Optional[str] = None
    incident_title: Optional[str] = None
    incident_status: Optional[str] = None
    incident_priority: Optional[str] = None
    incident_assigned_to: Optional[str] = None
    incident_created_at: Optional[datetime] = None
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


class ProblemTimelineResponse(BaseModel):
    id: UUID4
    problem_id: UUID4
    actor_id: Optional[UUID4] = None
    actor_name: Optional[str] = None
    action_type: str
    description: str
    details: Optional[Dict[str, Any]] = None
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


class ProblemVerifyRequest(BaseModel):
    verification_status: str # "Verified" or "Failed"
    verification_notes: str
    resolution_code: Optional[str] = "Customer Environment Verified"
    resolve_linked_incidents: Optional[bool] = True

    @field_validator("verification_status")
    @classmethod
    def validate_status(cls, v):
        if v not in ("Verified", "Failed"):
            raise ValueError("Verification status must be 'Verified' or 'Failed'.")
        return v


class ProblemTaskCreate(BaseModel):
    title: str
    description: str
    task_type: Optional[str] = "application_investigation"
    priority: Optional[str] = "P3 - Moderate"
    assignment_group_id: Optional[UUID4] = None
    assigned_to_id: Optional[UUID4] = None
    task_instructions: Optional[str] = None
    task_data: Optional[Dict[str, Any]] = None
    attachments: Optional[List[Dict[str, Any]]] = None
    due_date: Optional[datetime] = None
    assigned_by_id: Optional[UUID4] = None

    @field_validator("title")
    @classmethod
    def validate_title(cls, v):
        if not v or not v.strip():
            raise ValueError("Task title is required.")
        return v.strip()


class ProblemTaskUpdate(BaseModel):
    title: Optional[str] = None
    description: Optional[str] = None
    task_type: Optional[str] = None
    task_instructions: Optional[str] = None
    task_data: Optional[Dict[str, Any]] = None
    attachments: Optional[List[Dict[str, Any]]] = None
    due_date: Optional[datetime] = None
    status: Optional[str] = None # "New", "Accepted", "In Progress", "Pending Review", "Rework Required", "Completed", "Cancelled"
    priority: Optional[str] = None
    assignment_group_id: Optional[UUID4] = None
    assigned_to_id: Optional[UUID4] = None
    work_notes: Optional[str] = None
    completion_notes: Optional[str] = None
    review_notes: Optional[str] = None

    @field_validator("status")
    @classmethod
    def validate_status(cls, v):
        allowed = ("New", "Accepted", "In Progress", "Pending Review", "Rework Required", "Completed", "Cancelled")
        if v is not None and v not in allowed:
            raise ValueError(f"Status must be one of: {', '.join(allowed)}")
        return v


class ProblemTaskSubmitReviewRequest(BaseModel):
    work_notes: Optional[str] = None
    completion_notes: Optional[str] = None
    task_data: Optional[Dict[str, Any]] = None
    attachments: Optional[List[Dict[str, Any]]] = None


class ProblemTaskReviewActionRequest(BaseModel):
    action: str # "approve" (complete) or "rework" (request rework)
    review_notes: str # Mandatory review feedback or rework reason

    @field_validator("action")
    @classmethod
    def validate_action(cls, v: str) -> str:
        clean = (v or "").strip().lower()
        if clean not in ("approve", "rework", "complete", "reject"):
            raise ValueError("Review action must be 'approve' or 'rework'.")
        return clean

    @field_validator("review_notes")
    @classmethod
    def validate_review_notes(cls, v: str) -> str:
        clean = (v or "").strip()
        if not clean:
            raise ValueError("Review comments or rework instructions are mandatory.")
        return clean


class ProblemTaskResponse(BaseModel):
    id: UUID4
    msp_id: Optional[UUID4] = None
    customer_id: Optional[UUID4] = None
    problem_id: UUID4
    problem_number: Optional[str] = None
    problem_title: Optional[str] = None
    task_number: str
    title: str
    description: str
    task_type: Optional[str] = "application_investigation"
    task_instructions: Optional[str] = None
    task_data: Optional[Dict[str, Any]] = None
    attachments: Optional[List[Dict[str, Any]]] = None
    due_date: Optional[datetime] = None
    status: str
    priority: str
    assignment_group_id: Optional[UUID4] = None
    assignment_group_name: Optional[str] = None
    assigned_to_id: Optional[UUID4] = None
    assigned_to_name: Optional[str] = None
    assigned_by_id: Optional[UUID4] = None
    assigned_by_name: Optional[str] = None
    work_notes: Optional[str] = None
    completion_notes: Optional[str] = None
    review_notes: Optional[str] = None
    reviewed_by_id: Optional[UUID4] = None
    reviewed_by_name: Optional[str] = None
    reviewed_at: Optional[datetime] = None
    rework_count: int = 0
    completed_by_id: Optional[UUID4] = None
    completed_by_name: Optional[str] = None
    completed_at: Optional[datetime] = None
    created_at: datetime
    updated_at: Optional[datetime] = None
    created_by: Optional[UUID4] = None
    created_by_name: Optional[str] = None

    model_config = ConfigDict(from_attributes=True)


class ProblemWorkNoteCreate(BaseModel):
    content: str

    @field_validator("content")
    @classmethod
    def validate_content(cls, v: str) -> str:
        clean = (v or "").strip()
        if not clean:
            raise ValueError("Work note content cannot be empty.")
        return clean


class ProblemWorkNoteResponse(BaseModel):
    id: UUID4
    problem_id: UUID4
    author_id: Optional[UUID4] = None
    author_name: Optional[str] = None
    author_email: Optional[str] = None
    author_role: Optional[str] = None
    content: str
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


class ProblemSLATarget(BaseModel):
    stage: str # "Assessment", "RCA", "Resolution"
    start_time: Optional[datetime] = None
    due_time: Optional[datetime] = None
    completed_at: Optional[datetime] = None
    target_minutes: int = 0
    elapsed_minutes: int = 0
    remaining_seconds: int = 0
    is_breached: bool = False
    is_completed: bool = False
    is_active: bool = False
    percentage: float = 0.0


class ProblemSLADetails(BaseModel):
    sla_name: Optional[str] = "Standard Problem SLA"
    priority: str = "P3 - Moderate"
    business_hours_mode: str = "24x7"
    timezone: str = "IST (+5:30)"
    is_paused: bool = False
    paused_at: Optional[datetime] = None
    pause_reason: Optional[str] = None
    total_paused_minutes: int = 0
    assessment: Optional[ProblemSLATarget] = None
    rca: Optional[ProblemSLATarget] = None
    resolution: Optional[ProblemSLATarget] = None
    overall_breached: bool = False


class ProblemTransitionRequest(BaseModel):
    target_status: str # "Assess", "RCA", "Fix in Progress", "Resolved", "Closed"
    notes: Optional[str] = None
    root_cause: Optional[str] = None
    permanent_fix_description: Optional[str] = None
    resolution_code: Optional[str] = None
    closure_reason: Optional[str] = None
    closure_notes: Optional[str] = None
    reopen_reason: Optional[str] = None


class ProblemSLAPauseRequest(BaseModel):
    pause_reason: str

    @field_validator("pause_reason")
    @classmethod
    def validate_reason(cls, v: str) -> str:
        clean = (v or "").strip()
        if not clean:
            raise ValueError("Pause reason is required.")
        return clean


class ProblemApprovalHistoryResponse(BaseModel):
    id: UUID4
    problem_id: UUID4
    stage: str # "Investigation", "RCA", "Workaround"
    action: str # "Draft Saved", "Submitted", "Approved", "Rework Required", "Published", "Rejected"
    actor_id: Optional[UUID4] = None
    actor_name: Optional[str] = None
    actor_role: Optional[str] = None
    comments: Optional[str] = None
    rejection_reason: Optional[str] = None
    snapshot_data: Optional[Dict[str, Any]] = None
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


class ProblemInvestigationSubmitRequest(BaseModel):
    investigation_summary: str
    technical_findings: str
    investigation_evidence: Optional[str] = None
    investigation_checklist: Optional[Dict[str, Any]] = None
    investigation_agent_comments: Optional[str] = None
    save_as_draft: Optional[bool] = False


class ProblemInvestigationReviewRequest(BaseModel):
    action: str # "approve", "rework", or "reject"
    review_comments: Optional[str] = None
    rejection_reason: Optional[str] = None

    @field_validator("action")
    @classmethod
    def validate_action(cls, v: str) -> str:
        clean = (v or "").strip().lower()
        if clean == "reject":
            clean = "rework"
        if clean not in ("approve", "rework"):
            raise ValueError("Review action must be 'approve', 'rework', or 'reject'.")
        return clean


class ProblemRCASubmitRequest(BaseModel):
    rca_title: str
    rca_description: str
    technical_explanation: str
    why_occurred: str
    contributing_factors: Optional[str] = None
    corrective_actions: Optional[str] = None
    preventive_actions: Optional[str] = None
    permanent_fix_recommendation: Optional[str] = None
    rca_evidence: Optional[str] = None
    rca_category: Optional[str] = None
    save_as_draft: Optional[bool] = False


class ProblemRCAReviewRequest(BaseModel):
    action: str # "approve", "rework", or "reject"
    review_comments: Optional[str] = None
    rejection_reason: Optional[str] = None

    @field_validator("action")
    @classmethod
    def validate_action(cls, v: str) -> str:
        clean = (v or "").strip().lower()
        if clean == "reject":
            clean = "rework"
        if clean not in ("approve", "rework"):
            raise ValueError("Review action must be 'approve', 'rework', or 'reject'.")
        return clean


class ProblemWorkaroundSubmitRequest(BaseModel):
    workaround_title: Optional[str] = None
    workaround_instructions: str
    workaround_prerequisites: Optional[str] = None
    workaround_risks: Optional[str] = None
    workaround_validation_evidence: Optional[str] = None
    save_as_draft: Optional[bool] = False


class ProblemWorkaroundReviewRequest(BaseModel):
    action: str # "approve", "publish", "reject", "withdraw"
    review_comments: Optional[str] = None
    rejection_reason: Optional[str] = None

    @field_validator("action")
    @classmethod
    def validate_action(cls, v: str) -> str:
        clean = (v or "").strip().lower()
        if clean not in ("approve", "publish", "reject", "withdraw"):
            raise ValueError("Action must be 'approve', 'publish', 'reject', or 'withdraw'.")
        return clean


class ProblemResponse(BaseModel):
    id: UUID4
    msp_id: Optional[UUID4] = None
    customer_id: Optional[UUID4] = None
    customer_name: Optional[str] = None
    problem_number: str
    title: str
    description: str
    problem_type: str = "Reactive"
    source: str = "Manual"
    category: str
    subcategory: Optional[str] = None
    priority: str
    impact: str
    urgency: str
    status: str
    affected_service: Optional[str] = None
    configuration_item: Optional[str] = None

    assignment_group_id: Optional[UUID4] = None
    assignment_group_name: Optional[str] = None
    assigned_to_id: Optional[UUID4] = None
    assigned_to_name: Optional[str] = None
    primary_technical_owner_id: Optional[UUID4] = None
    primary_technical_owner_name: Optional[str] = None
    primary_technical_owner_email: Optional[str] = None
    problem_manager_id: Optional[UUID4] = None
    problem_manager_name: Optional[str] = None
    problem_manager_ownership_history: Optional[List[Dict[str, Any]]] = None
    transfer_history: Optional[List[Dict[str, Any]]] = None
    work_mode: Optional[str] = "Individual Resolution" # "Individual Resolution", "Delegated Resolution"
    target_resolution_date: Optional[datetime] = None
    task_summary: Optional[Dict[str, int]] = None # breakdown: total, unassigned, in_progress, pending_review, completed, overdue

    # Investigation & Root Cause
    suspected_cause: Optional[str] = None
    root_cause: Optional[str] = None
    rca_category: Optional[str] = None
    rca_status: Optional[str] = "Not Started"
    rca_approved_by: Optional[UUID4] = None
    rca_approved_by_name: Optional[str] = None
    rca_approved_at: Optional[datetime] = None
    rca_rejection_reason: Optional[str] = None
    contributing_factors: Optional[str] = None
    evidence_references: Optional[str] = None
    investigation_findings: Optional[str] = None
    investigation_owner_id: Optional[UUID4] = None
    investigation_owner_name: Optional[str] = None

    # Mandatory Investigation Approval Lifecycle
    investigation_approval_status: Optional[str] = "Draft"
    investigation_submitted_by: Optional[UUID4] = None
    investigation_submitted_by_name: Optional[str] = None
    investigation_submitted_at: Optional[datetime] = None
    investigation_approved_by: Optional[UUID4] = None
    investigation_approved_by_name: Optional[str] = None
    investigation_approved_at: Optional[datetime] = None
    investigation_rejection_reason: Optional[str] = None
    investigation_review_comments: Optional[str] = None
    investigation_checklist: Optional[Dict[str, Any]] = None
    investigation_summary: Optional[str] = None
    technical_findings: Optional[str] = None
    investigation_evidence: Optional[str] = None
    investigation_agent_comments: Optional[str] = None

    # Mandatory RCA Approval Lifecycle
    rca_approval_status: Optional[str] = "Draft"
    rca_submitted_by: Optional[UUID4] = None
    rca_submitted_by_name: Optional[str] = None
    rca_submitted_at: Optional[datetime] = None
    rca_review_comments: Optional[str] = None
    rca_title: Optional[str] = None
    rca_description: Optional[str] = None
    technical_explanation: Optional[str] = None
    why_occurred: Optional[str] = None
    corrective_actions: Optional[str] = None
    preventive_actions: Optional[str] = None
    permanent_fix_recommendation: Optional[str] = None
    rca_evidence: Optional[str] = None

    # Workaround
    workaround_title: Optional[str] = None
    workaround_available: bool = False
    workaround: Optional[str] = None
    workaround_instructions: Optional[str] = None
    workaround_prerequisites: Optional[str] = None
    workaround_risks: Optional[str] = None
    workaround_validation_evidence: Optional[str] = None
    workaround_rejection_reason: Optional[str] = None
    workaround_submitted_by: Optional[UUID4] = None
    workaround_submitted_by_name: Optional[str] = None
    workaround_submitted_at: Optional[datetime] = None
    workaround_status: Optional[str] = "Draft"
    workaround_reviewed_at: Optional[datetime] = None
    workaround_reviewed_by_id: Optional[UUID4] = None
    workaround_reviewed_by_name: Optional[str] = None
    workaround_published_at: Optional[datetime] = None
    workaround_published_by: Optional[UUID4] = None
    workaround_published_by_name: Optional[str] = None
    is_known_error: bool = False
    known_error_details: Optional[str] = None
    known_error_approved_by: Optional[UUID4] = None
    known_error_approved_by_name: Optional[str] = None
    known_error_approved_at: Optional[datetime] = None
    known_error_rejection_reason: Optional[str] = None
    kb_article_id: Optional[UUID4] = None

    # Related Changes & Fix Tracking
    fix_status: Optional[str] = "Pending"
    fix_owner_id: Optional[UUID4] = None
    fix_owner_name: Optional[str] = None
    fix_plan: Optional[str] = None
    planned_start_date: Optional[datetime] = None
    planned_completion_date: Optional[datetime] = None
    actual_completion_date: Optional[datetime] = None
    related_change_number: Optional[str] = None
    related_change_title: Optional[str] = None
    related_change_status: Optional[str] = None

    # Resolution & Closure
    permanent_fix_description: Optional[str] = None
    permanent_resolution: Optional[str] = None
    verification_result: Optional[str] = None
    resolution_code: Optional[str] = None
    resolution_notes: Optional[str] = None
    resolved_by: Optional[UUID4] = None
    resolved_by_name: Optional[str] = None
    resolved_at: Optional[datetime] = None

    closure_reason: Optional[str] = None
    closure_notes: Optional[str] = None
    closed_by: Optional[UUID4] = None
    closed_by_name: Optional[str] = None
    closed_at: Optional[datetime] = None
    hold_reason: Optional[str] = None
    reopen_reason: Optional[str] = None

    # Parent - Child Hierarchy
    is_parent: bool = False
    parent_id: Optional[UUID4] = None
    parent_number: Optional[str] = None
    parent_title: Optional[str] = None
    child_problems_count: int = 0
    child_problems: Optional[List[ProblemChildSummary]] = []
    auto_resolve_children: bool = False
    verification_required: bool = True
    verification_status: Optional[str] = "Not Required"
    verification_notes: Optional[str] = None
    verified_by_name: Optional[str] = None
    verified_at: Optional[datetime] = None

    # Tasks
    tasks_count: int = 0
    tasks: Optional[List[ProblemTaskResponse]] = []

    # Duplicate Merging
    duplicate_of_id: Optional[UUID4] = None
    duplicate_of_number: Optional[str] = None
    duplicate_of_title: Optional[str] = None
    merged_at: Optional[datetime] = None
    merged_by_name: Optional[str] = None
    merged_reason: Optional[str] = None

    linked_incidents_count: int = 0
    linked_incidents: Optional[List[ProblemIncidentResponse]] = []
    timeline: Optional[List[ProblemTimelineResponse]] = []
    approval_history: Optional[List[ProblemApprovalHistoryResponse]] = []
    work_notes: Optional[List[ProblemWorkNoteResponse]] = []
    sla: Optional[ProblemSLADetails] = None
    created_at: datetime
    updated_at: Optional[datetime] = None
    created_by: Optional[UUID4] = None
    created_by_name: Optional[str] = None

    model_config = ConfigDict(from_attributes=True)


class ProblemListResponse(BaseModel):
    items: List[ProblemResponse]
    total: int
    page: int
    size: int
    total_pages: int


class IncidentProblemLinkCheck(BaseModel):
    is_linked: bool
    problem_id: Optional[str] = None
    problem_number: Optional[str] = None
    problem_title: Optional[str] = None
    problem_status: Optional[str] = None
    problem_priority: Optional[str] = None
    incident_id: Optional[str] = None
    incident_number: Optional[str] = None


class CheckIncidentsBatchRequest(BaseModel):
    incident_ids: List[UUID4]


class CheckIncidentsBatchResponse(BaseModel):
    has_linked: bool
    linked_items: List[IncidentProblemLinkCheck]


# -------------------------------------------------------------
# Problem Investigation Requests (PIR) Schemas
# -------------------------------------------------------------

class ProblemInvestigationRequestCreate(BaseModel):
    title: str
    description: str
    affected_service: Optional[str] = None
    category: Optional[str] = None
    subcategory: Optional[str] = None
    impact: str = "P3 - Moderate"
    urgency: str = "P3 - Moderate"
    priority: str = "P3 - Moderate"
    affected_users_count: Optional[int] = 1
    supporting_evidence: Optional[str] = None
    investigation_notes: Optional[str] = None
    source_incident_id: Optional[UUID4] = None
    customer_id: Optional[UUID4] = None
    customer_name: Optional[str] = None


class ProblemInvestigationRequestUpdate(BaseModel):
    title: Optional[str] = None
    description: Optional[str] = None
    affected_service: Optional[str] = None
    category: Optional[str] = None
    subcategory: Optional[str] = None
    impact: Optional[str] = None
    urgency: Optional[str] = None
    priority: Optional[str] = None
    affected_users_count: Optional[int] = None
    supporting_evidence: Optional[str] = None
    investigation_notes: Optional[str] = None


class ProblemInvestigationRequestReview(BaseModel):
    action: str # "approve", "reject", "request_info", "link_existing", "transfer"
    rejection_reason: Optional[str] = None
    more_info_notes: Optional[str] = None
    linked_problem_id: Optional[UUID4] = None
    relationship_type: Optional[str] = None # "Duplicate / Same Underlying Issue", "Related Problem", "Parent/Child Relationship"
    linking_justification: Optional[str] = None
    problem_type: Optional[str] = "Reactive"
    assignment_group_id: Optional[UUID4] = None
    assigned_to_id: Optional[UUID4] = None
    new_reviewer_id: Optional[UUID4] = None
    transfer_reason: Optional[str] = None
    additional_comments: Optional[str] = None
    assessment: Optional[Dict[str, Any]] = None
    exception_justification: Optional[str] = None


class ProblemInvestigationRequestTransfer(BaseModel):
    new_reviewer_id: UUID4
    transfer_reason: str
    additional_comments: Optional[str] = None


class ProblemInvestigationRequestProvideInfo(BaseModel):
    additional_info: str
    supporting_evidence: Optional[str] = None


class BulkCreateProblemFromPIRsRequest(BaseModel):
    pir_ids: List[UUID4]
    title: str
    description: str
    category: Optional[str] = "Application"
    subcategory: Optional[str] = None
    affected_service: Optional[str] = None
    priority: Optional[str] = "P3 - Moderate"
    impact: Optional[str] = "P3 - Moderate"
    urgency: Optional[str] = "P3 - Moderate"
    assignment_group_id: Optional[UUID4] = None
    assigned_to_id: Optional[UUID4] = None
    problem_type: Optional[str] = "Reactive"


class BulkLinkPIRsToProblemRequest(BaseModel):
    pir_ids: List[UUID4]
    target_problem_id: UUID4
    relationship_type: Optional[str] = "Duplicate / Same Underlying Issue"
    linking_justification: str


class BulkPIRActionResponse(BaseModel):
    success: bool
    processed_count: int
    problem_id: UUID4
    problem_number: str
    message: str


class ProblemInvestigationRequestResponse(BaseModel):
    id: UUID4
    request_number: str
    title: str
    description: str
    affected_service: Optional[str] = None
    category: Optional[str] = None
    subcategory: Optional[str] = None
    impact: str
    urgency: str
    priority: str
    affected_users_count: Optional[int] = 1
    supporting_evidence: Optional[str] = None
    investigation_notes: Optional[str] = None
    status: str
    requested_by_id: Optional[UUID4] = None
    requested_by_name: Optional[str] = None
    requested_date: Optional[datetime] = None
    reviewed_by_id: Optional[UUID4] = None
    reviewed_by_name: Optional[str] = None
    reviewed_date: Optional[datetime] = None
    assigned_reviewer_id: Optional[UUID4] = None
    assigned_reviewer_name: Optional[str] = None
    target_assignment_group_id: Optional[UUID4] = None
    target_assignment_group_name: Optional[str] = None
    relationship_type: Optional[str] = None
    linking_justification: Optional[str] = None
    transfer_history: Optional[List[Dict[str, Any]]] = None
    review_history: Optional[List[Dict[str, Any]]] = None
    assessment: Optional[Dict[str, Any]] = None
    sla_start_date: Optional[datetime] = None
    sla_due_date: Optional[datetime] = None
    sla_paused: Optional[bool] = False
    total_paused_seconds: Optional[int] = 0
    rejection_reason: Optional[str] = None
    more_info_notes: Optional[str] = None
    linked_problem_id: Optional[UUID4] = None
    linked_problem_number: Optional[str] = None
    source_incident_id: Optional[UUID4] = None
    source_incident_number: Optional[str] = None
    customer_id: Optional[UUID4] = None
    customer_name: Optional[str] = None
    created_at: datetime
    updated_at: Optional[datetime] = None

    model_config = ConfigDict(from_attributes=True)


class ProblemInvestigationRequestListResponse(BaseModel):
    items: List[ProblemInvestigationRequestResponse]
    total: int


class ProblemOwnershipTransferRequest(BaseModel):
    new_problem_manager_id: UUID4
    transfer_reason: str
    effective_date: Optional[datetime] = None
    comments: Optional[str] = None


class ProblemTransferRequest(BaseModel):
    new_assignment_group_id: UUID4
    new_assigned_to_id: Optional[UUID4] = None
    new_problem_manager_id: Optional[UUID4] = None
    transfer_reason: str
    comments: Optional[str] = None


class ProblemRelationshipCreate(BaseModel):
    target_problem_id: UUID4
    relationship_type: str # "Duplicate / Same Underlying Issue", "Related Problem", "Parent/Child Relationship"
    reason: str


class ProblemRelationshipResponse(BaseModel):
    id: UUID4
    source_problem_id: UUID4
    target_problem_id: UUID4
    relationship_type: str
    reason: str
    created_by_id: Optional[UUID4] = None
    created_by_name: Optional[str] = None
    created_at: datetime
    target_problem_number: Optional[str] = None
    target_problem_title: Optional[str] = None
    target_problem_status: Optional[str] = None

    model_config = ConfigDict(from_attributes=True)


class EligibleReviewerResponse(BaseModel):
    id: UUID4
    full_name: Optional[str] = None
    email: str
    role: str
    is_active: bool = True

    model_config = ConfigDict(from_attributes=True)


# -------------------------------------------------------------
# Incident Workaround Execution Schemas
# -------------------------------------------------------------

class IncidentWorkaroundExecutionCreate(BaseModel):
    incident_id: UUID4
    problem_id: UUID4
    workaround_summary: str
    execution_notes: Optional[str] = None
    outcome: str = "Successful" # Successful, Partially Successful, Failed


class IncidentWorkaroundExecutionResponse(BaseModel):
    id: UUID4
    incident_id: UUID4
    incident_number: Optional[str] = None
    problem_id: UUID4
    problem_number: Optional[str] = None
    executed_by_id: Optional[UUID4] = None
    executed_by_name: Optional[str] = None
    executed_at: datetime
    workaround_summary: str
    execution_notes: Optional[str] = None
    outcome: str

    model_config = ConfigDict(from_attributes=True)


# -------------------------------------------------------------
# RCA & Known Error Governance Schemas
# -------------------------------------------------------------

class RCAUpdateRequest(BaseModel):
    rca_category: Optional[str] = None
    root_cause: Optional[str] = None
    contributing_factors: Optional[str] = None
    evidence_references: Optional[str] = None
    investigation_findings: Optional[str] = None
    submit_for_review: bool = False


class RCAReviewActionRequest(BaseModel):
    action: str # "approve" or "reject"
    rejection_reason: Optional[str] = None


class KnownErrorActionRequest(BaseModel):
    action: str # "approve" or "reject"
    known_error_details: Optional[str] = None
    rejection_reason: Optional[str] = None


class WorkaroundReviewActionRequest(BaseModel):
    action: str # "approve" or "reject"
    rejection_reason: Optional[str] = None


class PermanentFixUpdateRequest(BaseModel):
    fix_status: str # "Pending", "Planned", "Fix in Progress", "Implemented", "Verification Pending", "Verified", "Failed"
    fix_plan: Optional[str] = None
    fix_owner_id: Optional[UUID4] = None
    planned_start_date: Optional[datetime] = None
    planned_completion_date: Optional[datetime] = None
    actual_completion_date: Optional[datetime] = None
    related_change_number: Optional[str] = None
    verification_result: Optional[str] = None




# ─── KEDB (Known Error Database) Schemas ───────────────────────────────────

class KnownErrorCreate(BaseModel):
    title: str
    symptoms: Optional[str] = None
    error_messages: Optional[str] = None
    root_cause: Optional[str] = None
    technical_diagnosis: Optional[str] = None
    evidence_references: Optional[str] = None
    category: Optional[str] = None
    subcategory: Optional[str] = None
    affected_service: Optional[str] = None
    configuration_item: Optional[str] = None
    priority: Optional[str] = None
    workaround_status: str = "Draft"
    workaround_instructions: Optional[str] = None
    workaround_prerequisites: Optional[str] = None
    workaround_risks: Optional[str] = None
    workaround_verification_steps: Optional[str] = None
    permanent_fix_description: Optional[str] = None
    fix_owner_id: Optional[UUID4] = None
    target_date: Optional[datetime] = None
    related_change_number: Optional[str] = None
    fix_status: str = "Not Started"
    attachments: Optional[List[Any]] = None

    @field_validator("title")
    @classmethod
    def validate_title(cls, v: str) -> str:
        clean = (v or "").strip()
        if not clean:
            raise ValueError("KEDB title is mandatory.")
        return clean

    @field_validator("root_cause")
    @classmethod
    def validate_root_cause(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        return v.strip() or None

    @field_validator("workaround_status")
    @classmethod
    def validate_workaround_status(cls, v: str) -> str:
        valid = {"Draft", "Pending Approval", "Approved", "Published", "Rejected", "Withdrawn", "None"}
        if v not in valid:
            raise ValueError(f"workaround_status must be one of: {', '.join(valid)}")
        return v


class KnownErrorUpdate(BaseModel):
    title: Optional[str] = None
    symptoms: Optional[str] = None
    error_messages: Optional[str] = None
    technical_diagnosis: Optional[str] = None
    evidence_references: Optional[str] = None
    category: Optional[str] = None
    subcategory: Optional[str] = None
    affected_service: Optional[str] = None
    configuration_item: Optional[str] = None
    priority: Optional[str] = None
    workaround_instructions: Optional[str] = None
    workaround_prerequisites: Optional[str] = None
    workaround_risks: Optional[str] = None
    workaround_verification_steps: Optional[str] = None
    permanent_fix_description: Optional[str] = None
    fix_owner_id: Optional[UUID4] = None
    target_date: Optional[datetime] = None
    related_change_number: Optional[str] = None
    attachments: Optional[List[Any]] = None


class KnownErrorWorkaroundReview(BaseModel):
    action: str  # "approve", "publish", "reject", "withdraw"
    rejection_reason: Optional[str] = None

    @field_validator("action")
    @classmethod
    def validate_action(cls, v: str) -> str:
        valid = {"approve", "publish", "reject", "withdraw"}
        if v not in valid:
            raise ValueError(f"action must be one of: {', '.join(valid)}")
        return v


class KnownErrorPermanentFixUpdate(BaseModel):
    fix_status: Optional[str] = None
    permanent_fix_description: Optional[str] = None
    fix_owner_id: Optional[UUID4] = None
    target_date: Optional[datetime] = None
    related_change_number: Optional[str] = None
    related_change_id: Optional[UUID4] = None
    fix_implementation_evidence: Optional[str] = None
    fix_verification_result: Optional[str] = None
    fix_verified_by_id: Optional[UUID4] = None
    mark_verified: bool = False

    @field_validator("fix_status")
    @classmethod
    def validate_fix_status(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return v
        valid = {"Not Started", "Planned", "In Progress", "Pending Verification", "Verified", "Failed", "Cancelled"}
        if v not in valid:
            raise ValueError(f"fix_status must be one of: {', '.join(valid)}")
        return v


class KnownErrorRetireRequest(BaseModel):
    retirement_reason: str

    @field_validator("retirement_reason")
    @classmethod
    def validate_retirement_reason(cls, v: str) -> str:
        clean = (v or "").strip()
        if not clean:
            raise ValueError("retirement_reason is mandatory to retire a Known Error.")
        return clean


class KEDBWorkaroundExecutionResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: UUID4
    incident_id: UUID4
    kedb_id: Optional[UUID4] = None
    kedb_number: Optional[str] = None
    problem_id: UUID4
    executed_at: datetime
    workaround_summary: str
    execution_notes: Optional[str] = None
    outcome: str
    executed_by_name: Optional[str] = None


class KnownErrorResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: UUID4
    kedb_number: str
    title: str
    problem_id: UUID4
    problem_number: Optional[str] = None
    problem_title: Optional[str] = None
    category: Optional[str] = None
    subcategory: Optional[str] = None
    affected_service: Optional[str] = None
    configuration_item: Optional[str] = None
    priority: Optional[str] = None
    symptoms: Optional[str] = None
    error_messages: Optional[str] = None
    root_cause: Optional[str] = None
    technical_diagnosis: Optional[str] = None
    evidence_references: Optional[str] = None
    attachments: Optional[List[Any]] = None
    workaround_status: str
    workaround_instructions: Optional[str] = None
    workaround_prerequisites: Optional[str] = None
    workaround_risks: Optional[str] = None
    workaround_verification_steps: Optional[str] = None
    workaround_approved_by_id: Optional[UUID4] = None
    workaround_approved_by_name: Optional[str] = None
    workaround_approved_at: Optional[datetime] = None
    workaround_rejection_reason: Optional[str] = None
    workaround_approval_history: Optional[List[Any]] = None
    fix_status: str
    permanent_fix_description: Optional[str] = None
    fix_owner_id: Optional[UUID4] = None
    fix_owner_name: Optional[str] = None
    target_date: Optional[datetime] = None
    related_change_number: Optional[str] = None
    related_change_id: Optional[UUID4] = None
    fix_implementation_evidence: Optional[str] = None
    fix_verification_result: Optional[str] = None
    fix_verified_by_id: Optional[UUID4] = None
    fix_verified_by_name: Optional[str] = None
    fix_verified_at: Optional[datetime] = None
    status: str
    retirement_reason: Optional[str] = None
    retired_by_id: Optional[UUID4] = None
    retired_by_name: Optional[str] = None
    retired_at: Optional[datetime] = None
    published_by_id: Optional[UUID4] = None
    published_by_name: Optional[str] = None
    published_at: Optional[datetime] = None
    msp_id: Optional[UUID4] = None
    customer_id: Optional[UUID4] = None
    customer_name: Optional[str] = None
    created_at: Optional[datetime] = None
    updated_at: Optional[datetime] = None
    workaround_executions_count: int = 0


class KnownErrorListMetrics(BaseModel):
    total_count: int = 0
    active_count: int = 0
    with_approved_workaround_count: int = 0
    fix_pending_count: int = 0
    fix_verified_count: int = 0
    retired_count: int = 0


class KnownErrorListResponse(BaseModel):
    items: List[KnownErrorResponse]
    total: int
    page: int
    size: int
    total_pages: int
    metrics: KnownErrorListMetrics


class ApplyKEDBWorkaroundRequest(BaseModel):
    kedb_id: UUID4
    incident_id: UUID4
    workaround_summary: str
    execution_notes: Optional[str] = None
    outcome: str = "Successful"  # Successful, Partially Successful, Failed
    link_incident_to_problem: bool = True

    @field_validator("outcome")
    @classmethod
    def validate_outcome(cls, v: str) -> str:
        valid = {"Successful", "Partially Successful", "Failed"}
        if v not in valid:
            raise ValueError(f"outcome must be one of: {', '.join(valid)}")
        return v


class KEDBSearchResult(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: UUID4
    kedb_number: str
    title: str
    problem_id: UUID4
    problem_number: Optional[str] = None
    category: Optional[str] = None
    subcategory: Optional[str] = None
    affected_service: Optional[str] = None
    configuration_item: Optional[str] = None
    symptoms: Optional[str] = None
    error_messages: Optional[str] = None
    root_cause: Optional[str] = None
    workaround_status: str
    workaround_instructions: Optional[str] = None
    fix_status: str
    status: str
    published_at: Optional[datetime] = None


class KEDBUsageStatsItem(BaseModel):
    kedb_id: UUID4
    kedb_number: str
    title: str
    total_executions: int
    successful_count: int
    partially_successful_count: int = 0
    failed_count: int
    success_rate: float
    workaround_status: str


class WorkaroundFailureRateItem(BaseModel):
    kedb_id: UUID4
    kedb_number: str
    title: str
    total_executions: int
    failed_count: int
    failure_rate: float
    workaround_instructions: Optional[str] = None


class KEDBOperationalMetricsResponse(BaseModel):
    total_applications: int
    total_incidents_with_workaround: int
    successful_applications: int
    partially_successful_applications: int
    failed_applications: int
    incidents_resolved_with_workaround: int
    top_used_known_errors: List[KEDBUsageStatsItem] = []
    high_failure_known_errors: List[WorkaroundFailureRateItem] = []


# ─── Workaround Management Schemas ──────────────────────────────────────────

class ProblemWorkaroundCreateRequest(BaseModel):
    problem_id: UUID4
    title: str
    summary: Optional[str] = None
    instructions: str
    prerequisites: Optional[str] = None
    impact: Optional[str] = None
    rollback_steps: Optional[str] = None
    verification_steps: Optional[str] = None
    save_as_draft: bool = False

    @field_validator("title")
    @classmethod
    def validate_title(cls, v: str) -> str:
        clean = (v or "").strip()
        if not clean:
            raise ValueError("Workaround title is mandatory.")
        return clean

    @field_validator("instructions")
    @classmethod
    def validate_instructions(cls, v: str) -> str:
        clean = (v or "").strip()
        if not clean:
            raise ValueError("Workaround instructions are mandatory.")
        return clean


class ProblemWorkaroundUpdateRequest(BaseModel):
    title: Optional[str] = None
    summary: Optional[str] = None
    instructions: Optional[str] = None
    prerequisites: Optional[str] = None
    impact: Optional[str] = None
    rollback_steps: Optional[str] = None
    verification_steps: Optional[str] = None
    submit_for_review: bool = False


class ProblemWorkaroundReviewRequest(BaseModel):
    action: str  # "approve", "publish", "request_changes", "reject"
    review_comments: Optional[str] = None
    rejection_reason: Optional[str] = None
    changes_requested_comments: Optional[str] = None
    publish_to_kedb: bool = False

    @field_validator("action")
    @classmethod
    def validate_action(cls, v: str) -> str:
        clean = (v or "").strip().lower()
        if clean not in {"approve", "publish", "request_changes", "reject"}:
            raise ValueError(f"Invalid review action: {v}. Must be approve, publish, request_changes, or reject.")
        return clean


class ProblemWorkaroundRetireRequest(BaseModel):
    retirement_reason: str

    @field_validator("retirement_reason")
    @classmethod
    def validate_reason(cls, v: str) -> str:
        clean = (v or "").strip()
        if not clean:
            raise ValueError("Retirement reason is mandatory.")
        return clean


class ProblemWorkaroundApplyRequest(BaseModel):
    incident_id: UUID4
    execution_notes: Optional[str] = None
    outcome: str = "Successful"  # Successful, Partially Successful, Failed


class ProblemWorkaroundResponse(BaseModel):
    id: UUID4
    workaround_number: str
    problem_id: UUID4
    problem_number: Optional[str] = None
    problem_title: Optional[str] = None
    customer_id: Optional[UUID4] = None
    customer_name: Optional[str] = None
    msp_id: Optional[UUID4] = None
    category: Optional[str] = None
    priority: Optional[str] = None
    title: str
    summary: Optional[str] = None
    instructions: str
    prerequisites: Optional[str] = None
    impact: Optional[str] = None
    rollback_steps: Optional[str] = None
    verification_steps: Optional[str] = None
    status: str
    submitted_by_id: Optional[UUID4] = None
    submitted_by_name: Optional[str] = None
    submitted_at: Optional[datetime] = None
    reviewed_by_id: Optional[UUID4] = None
    reviewed_by_name: Optional[str] = None
    reviewed_at: Optional[datetime] = None
    review_comments: Optional[str] = None
    rejection_reason: Optional[str] = None
    changes_requested_comments: Optional[str] = None
    approved_by_id: Optional[UUID4] = None
    approved_by_name: Optional[str] = None
    approved_at: Optional[datetime] = None
    published_by_id: Optional[UUID4] = None
    published_by_name: Optional[str] = None
    published_at: Optional[datetime] = None
    retired_by_id: Optional[UUID4] = None
    retired_by_name: Optional[str] = None
    retired_at: Optional[datetime] = None
    retirement_reason: Optional[str] = None
    kedb_id: Optional[UUID4] = None
    kedb_number: Optional[str] = None
    usage_count: int = 0
    created_at: Optional[datetime] = None
    updated_at: Optional[datetime] = None
    audit_trail: Optional[List[Any]] = None

    class Config:
        from_attributes = True


class ProblemWorkaroundListResponse(BaseModel):
    items: List[ProblemWorkaroundResponse]
    total: int
    page: int
    size: int
    counts: dict


