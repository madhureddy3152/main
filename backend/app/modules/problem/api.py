from fastapi import APIRouter, Depends, HTTPException, status, Query
from fastapi.responses import Response
from sqlalchemy.orm import Session
from typing import Optional, List, Any
from uuid import UUID
from datetime import datetime
import csv
import io

from app.api.deps import get_db, get_current_active_user
from app.api.tenant_scope import resolve_tenant_scope
from app.models.user import User
from app.modules.problem.schemas import (
    ProblemCreate, ProblemUpdate, ProblemInvestigationUpdate, ProblemWorkaroundUpdate,
    ProblemResolveRequest, ProblemCloseRequest, ProblemReopenRequest, ProblemCancelRequest,
    ProblemIncidentLinkCreate, ProblemIncidentResponse,
    ProblemTimelineResponse, ProblemResponse, ProblemListResponse,
    ProblemBatchIncidentLink, ProblemChangeUpdate, ProblemFindingCreate,
    CreateParentProblemRequest, LinkChildProblemRequest, UnlinkChildProblemRequest,
    MergeDuplicateProblemsRequest, ProblemChildSummary,
    ProblemTaskCreate, ProblemTaskUpdate, ProblemTaskResponse, ProblemVerifyRequest,
    ProblemTaskSubmitReviewRequest, ProblemTaskReviewActionRequest,
    ProblemWorkNoteCreate, ProblemWorkNoteResponse, ProblemTransitionRequest, ProblemSLAPauseRequest,
    IncidentProblemLinkCheck, CheckIncidentsBatchRequest, CheckIncidentsBatchResponse,
    ProblemInvestigationRequestCreate, ProblemInvestigationRequestUpdate,
    ProblemInvestigationRequestReview, ProblemInvestigationRequestResponse,
    IncidentWorkaroundExecutionCreate, IncidentWorkaroundExecutionResponse,
    RCAUpdateRequest, RCAReviewActionRequest, KnownErrorActionRequest,
    PermanentFixUpdateRequest, ProblemAgentDashboardMetrics,
    ProblemInvestigationRequestTransfer, ProblemInvestigationRequestProvideInfo,
    ProblemOwnershipTransferRequest, ProblemTransferRequest, ProblemRelationshipCreate,
    ProblemRelationshipResponse, EligibleReviewerResponse,
    KnownErrorCreate, KnownErrorUpdate, KnownErrorWorkaroundReview,
    KnownErrorPermanentFixUpdate, KnownErrorRetireRequest,
    KnownErrorResponse, KnownErrorListResponse, ApplyKEDBWorkaroundRequest,
    KEDBSearchResult, KEDBWorkaroundExecutionResponse, KEDBOperationalMetricsResponse,
    ProblemApprovalHistoryResponse, ProblemInvestigationSubmitRequest,
    ProblemInvestigationReviewRequest, ProblemRCASubmitRequest,
    ProblemRCAReviewRequest, ProblemWorkaroundSubmitRequest,
    ProblemWorkaroundReviewRequest, BulkCreateProblemFromPIRsRequest,
    BulkLinkPIRsToProblemRequest, BulkPIRActionResponse,
    ProblemWorkaroundCreateRequest, ProblemWorkaroundUpdateRequest,
    ProblemWorkaroundRetireRequest, ProblemWorkaroundApplyRequest,
    ProblemWorkaroundResponse, ProblemWorkaroundListResponse
)
from app.modules.problem.service import ProblemService, KEDBService, WorkaroundService
from app.modules.problem.repository import ProblemRepository

router = APIRouter()

def _get_effective_user_roles(user: User) -> set:
    roles = set()
    if getattr(user, "is_superuser", False):
        roles.add("admin")
    if user.role:
        roles.add((user.role or "").lower().strip().replace(" ", "_").replace("-", "_"))
    if hasattr(user, "module_roles") and user.module_roles:
        if isinstance(user.module_roles, list):
            for r in user.module_roles:
                if r:
                    roles.add(str(r).lower().strip().replace(" ", "_").replace("-", "_"))
        elif isinstance(user.module_roles, str):
            roles.add(user.module_roles.lower().strip().replace(" ", "_").replace("-", "_"))
    return roles


def _check_problem_manage_permission(user: User):
    """Ensure user has Problem Agent or Problem Manager permission to manage problem records."""
    roles = _get_effective_user_roles(user)
    admin_roles = {"admin", "msp_admin", "customer_admin", "administrator", "super_admin"}
    problem_governance_roles = {"problem_manager"}
    problem_agent_roles = {
        "problem_agent", "problem_agent_l1", "problem_agent_l2", "problem_agent_l3",
        "problem_engineer", "problem_coordinator"
    }

    if roles & (admin_roles | problem_governance_roles | problem_agent_roles):
        return

    # If the user has explicit incident-only roles, block them from problem management
    has_explicit_incident_role = any(r.startswith("incident_") for r in roles)
    if not has_explicit_incident_role and (roles & {"manager", "agent", "l1_agent", "l2_engineer", "l3_engineer", "support_engineer"}):
        return

    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="You do not have Problem Agent or Problem Manager permission to manage problem records."
    )


def _check_problem_governance_permission(user: User):
    """Ensure user is an authorized Problem Manager or Administrator."""
    roles = _get_effective_user_roles(user)
    admin_roles = {"admin", "msp_admin", "customer_admin", "administrator", "super_admin"}
    problem_governance_roles = {"problem_manager"}

    if roles & (admin_roles | problem_governance_roles):
        return

    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="Only Problem Managers or Administrators can perform this action."
    )


def _check_can_raise_pir(user: User):
    """Staff users (including incident agents and incident managers) can raise PIRs."""
    roles = _get_effective_user_roles(user)
    if getattr(user, "is_superuser", False):
        return
    if (roles & {"user", "end_user", "employee"}) and not (roles - {"user", "end_user", "employee"}):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access denied. End-users cannot submit Problem Investigation Requests."
        )


def _check_problem_view_permission(user: User):
    """Ensure user has permission to view problems. End users are restricted."""
    roles = _get_effective_user_roles(user)
    if getattr(user, "is_superuser", False):
        return
    if (roles & {"user", "end_user", "employee"}) and not (roles - {"user", "end_user", "employee"}):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access denied. End-users do not have access to Problem Management."
        )


def _resolve_msp_id(current_user: User, db: Session, scope_msp_id: Optional[UUID] = None) -> UUID:
    """Resolve MSP ID with robust fallbacks so users are never blocked by empty claims."""
    msp_id = scope_msp_id or getattr(current_user, "msp_id", None)
    if msp_id:
        return msp_id

    if getattr(current_user, "customer_id", None):
        from app.models.customer import Customer
        cust = db.query(Customer.msp_id).filter(Customer.id == current_user.customer_id).first()
        if cust and cust[0]:
            return cust[0]

    from app.models.customer import Customer
    first_cust = db.query(Customer.msp_id).filter(Customer.msp_id.isnot(None), Customer.is_deleted == False).first()
    if first_cust and first_cust[0]:
        return first_cust[0]

    first_user = db.query(User.msp_id).filter(User.msp_id.isnot(None), User.is_deleted == False).first()
    if first_user and first_user[0]:
        return first_user[0]

    from app.models.msp import MSP
    first_msp = db.query(MSP.id).filter(MSP.is_deleted == False).first()
    if first_msp and first_msp[0]:
        return first_msp[0]

    return None


def _safe_uuid(val: Any) -> Optional[UUID]:
    if not val:
        return None
    val_str = str(val).strip()
    if not val_str or val_str.lower() in ("all", "none", "null", "undefined", "0"):
        return None
    try:
        return UUID(val_str)
    except Exception:
        return None


def _safe_datetime(val: Any) -> Optional[datetime]:
    if not val:
        return None
    val_str = str(val).strip()
    if not val_str or val_str.lower() in ("none", "null", "undefined"):
        return None
    try:
        clean = val_str.replace("Z", "+00:00")
        return datetime.fromisoformat(clean)
    except Exception:
        return None


@router.get("", response_model=ProblemListResponse)
@router.get("/", response_model=ProblemListResponse, include_in_schema=False)
def list_problems(
    search: Optional[str] = Query(None, description="Search term for number, title, description, RCA"),
    status: Optional[str] = Query(None, description="Status filter or 'active'"),
    priority: Optional[str] = Query(None, description="Priority filter"),
    problem_type: Optional[str] = Query(None, description="Filter by Reactive / Proactive"),
    source: Optional[str] = Query(None, description="Filter by Source"),
    category: Optional[str] = Query(None, description="Category filter"),
    assignment_group_id: Optional[str] = Query(None, description="Filter by assignment group"),
    assigned_to_id: Optional[str] = Query(None, description="Filter by assigned agent"),
    is_known_error: Optional[bool] = Query(None, description="Filter Known Errors"),
    customer_id: Optional[str] = Query(None, description="Customer filter"),
    created_from: Optional[str] = Query(None, description="Filter created from timestamp"),
    created_to: Optional[str] = Query(None, description="Filter created to timestamp"),
    page: int = Query(1, ge=1, description="Page number"),
    size: Optional[int] = Query(None, ge=1, le=2000, description="Page size"),
    page_size: Optional[int] = Query(None, ge=1, le=2000, description="Page size alias"),
    sort_by: str = Query("created_at", description="Sort field"),
    sort_order: str = Query("desc", description="Sort direction (asc/desc)"),
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db)
):
    """
    List problems with search, filtering, and tenant isolation.
    """
    _check_problem_view_permission(current_user)
    scope = resolve_tenant_scope(current_user, customer_id, db=db)
    effective_customer_id = scope.customer_id
    msp_id = _resolve_msp_id(current_user, db, scope.msp_id)

    effective_size = size or page_size or 10

    return ProblemService.list_problems(
        db=db,
        msp_id=msp_id,
        customer_id=effective_customer_id,
        search=search,
        status_filter=status,
        priority=priority,
        problem_type=problem_type,
        source=source,
        category=category,
        assignment_group_id=_safe_uuid(assignment_group_id),
        assigned_to_id=_safe_uuid(assigned_to_id),
        is_known_error=is_known_error,
        created_from=_safe_datetime(created_from),
        created_to=_safe_datetime(created_to),
        page=page,
        page_size=effective_size,
        sort_by=sort_by,
        sort_order=sort_order,
        user=current_user
    )


@router.get("/agent-dashboard", response_model=ProblemAgentDashboardMetrics)
def get_problem_agent_dashboard_metrics(
    date_range: Optional[str] = Query(None),
    start_date: Optional[str] = Query(None),
    end_date: Optional[str] = Query(None),
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db)
):
    """
    Dedicated Problem Agent Dashboard metrics strictly scoped to records the agent is authorized to access.
    """
    _check_problem_manage_permission(current_user)
    msp_id = _resolve_msp_id(current_user, db)
    return ProblemService.get_agent_dashboard_metrics(
        db=db,
        current_user=current_user,
        msp_id=msp_id,
        customer_id=current_user.customer_id,
        date_range=date_range,
        start_date=start_date,
        end_date=end_date,
    )


@router.get("/reports/summary")
def get_reports_summary(
    customer_id: Optional[str] = Query(None, description="Filter by customer"),
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db)
):
    """
    Retrieve Problem Management analytical summary (Status, Priority, Group, Aging, Workarounds).
    Enforces tenant and customer isolation. Problem Managers and Administrators only.
    """
    _check_problem_governance_permission(current_user)
    scope = resolve_tenant_scope(current_user, customer_id, db=db)
    effective_customer_id = scope.customer_id
    msp_id = _resolve_msp_id(current_user, db, scope.msp_id)

    return ProblemRepository.get_reports_summary(
        db=db,
        msp_id=msp_id,
        customer_id=effective_customer_id
    )


@router.get("/export")
@router.get("/export/csv")
def export_problems(
    search: Optional[str] = Query(None),
    status: Optional[str] = Query(None),
    priority: Optional[str] = Query(None),
    problem_type: Optional[str] = Query(None),
    customer_id: Optional[str] = Query(None),
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db)
):
    """
    Export filtered problem records as CSV. Enforces tenant scope and formula injection sanitization.
    """
    _check_problem_manage_permission(current_user)
    scope = resolve_tenant_scope(current_user, customer_id, db=db)
    effective_customer_id = scope.customer_id
    msp_id = _resolve_msp_id(current_user, db, scope.msp_id)

    items, _ = ProblemRepository.list_problems(
        db=db,
        msp_id=msp_id,
        customer_id=effective_customer_id,
        search=search,
        status_filter=status,
        priority=priority,
        problem_type=problem_type,
        page=1,
        page_size=1000,
        sort_by="created_at",
        sort_order="desc",
        user=current_user
    )

    output = io.StringIO()
    writer = csv.writer(output)
    writer.writerow([
        "Problem Number", "Title", "Status", "Priority", "Problem Type",
        "Category", "Assignment Group", "Assigned Owner", "Customer",
        "Known Error", "Workaround Available", "Created At", "Resolved At", "Closed At"
    ])

    def _sanitize_csv(val: Any) -> str:
        if val is None:
            return ""
        s = str(val)
        if s and s[0] in ("=", "+", "-", "@", "\t", "\r"):
            return f"'{s}"
        return s

    for p in items:
        owner_name = getattr(p.assigned_to, 'full_name', None) or (p.assigned_to.email if p.assigned_to else "Unassigned")
        writer.writerow([
            _sanitize_csv(p.problem_number),
            _sanitize_csv(p.title),
            _sanitize_csv(p.status),
            _sanitize_csv(p.priority),
            _sanitize_csv(p.problem_type),
            _sanitize_csv(p.category),
            _sanitize_csv(p.assigned_group or (p.assignment_group.name if p.assignment_group else "")),
            _sanitize_csv(owner_name),
            _sanitize_csv(p.customer_name or "MSP Internal"),
            "Yes" if p.is_known_error else "No",
            "Yes" if (p.workaround_available or p.workaround) else "No",
            p.created_at.strftime("%Y-%m-%d %H:%M:%S") if p.created_at else "",
            p.resolved_at.strftime("%Y-%m-%d %H:%M:%S") if p.resolved_at else "",
            p.closed_at.strftime("%Y-%m-%d %H:%M:%S") if p.closed_at else ""
        ])

    csv_data = output.getvalue()
    return Response(
        content=csv_data,
        media_type="text/csv",
        headers={"Content-Disposition": f"attachment; filename=problems_export_{datetime.utcnow().strftime('%Y%m%d_%H%M%S')}.csv"}
    )


@router.get("/check-incident-link/{incident_id}", response_model=IncidentProblemLinkCheck)
def check_incident_link(
    incident_id: UUID,
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db)
):
    """
    Check whether an incident is already linked to an existing active problem record.
    Enforces tenant isolation and returns full problem metadata to prevent duplicates.
    """
    _check_problem_manage_permission(current_user)
    msp_id = _resolve_msp_id(current_user, db)
    return ProblemService.check_incident_problem_link(
        db=db,
        incident_id=incident_id,
        msp_id=msp_id
    )


@router.post("/check-incidents-links", response_model=CheckIncidentsBatchResponse)
def check_incidents_links(
    data: CheckIncidentsBatchRequest,
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db)
):
    """
    Check whether any incident in a list is already linked to an existing problem.
    """
    _check_problem_manage_permission(current_user)
    msp_id = _resolve_msp_id(current_user, db)
    return ProblemService.check_incidents_batch_links(
        db=db,
        incident_ids=data.incident_ids,
        msp_id=msp_id
    )


@router.post("", response_model=ProblemResponse, status_code=status.HTTP_201_CREATED)
@router.post("/", response_model=ProblemResponse, status_code=status.HTTP_201_CREATED, include_in_schema=False)
def create_problem(
    data: ProblemCreate,
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db)
):
    """
    Create a new problem record.
    Strictly restricted to Problem Managers and Administrators.
    """
    _check_problem_governance_permission(current_user)
    msp_id = _resolve_msp_id(current_user, db)

    # Customer user creating problem is strictly scoped to their customer_id
    customer_id = current_user.customer_id if current_user.customer_id else data.customer_id

    return ProblemService.create_problem(
        db=db,
        data=data,
        current_user=current_user,
        msp_id=msp_id,
        customer_id=customer_id
    )


@router.post("/parent", response_model=ProblemResponse, status_code=status.HTTP_201_CREATED)
def create_parent_problem(
    data: CreateParentProblemRequest,
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db)
):
    """
    Create a parent problem correlating multiple child problems.
    Strictly restricted to Problem Managers and Administrators.
    """
    _check_problem_governance_permission(current_user)
    msp_id = _resolve_msp_id(current_user, db)

    return ProblemService.create_parent_problem(
        db=db,
        data=data,
        current_user=current_user,
        msp_id=msp_id
    )


@router.post("/merge-duplicates", response_model=ProblemResponse)
def merge_duplicate_problems(
    data: MergeDuplicateProblemsRequest,
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db)
):
    """
    Merge duplicate problems into a surviving problem.
    Transfers incident links, re-parents children, and marks duplicates closed.
    Strictly forbids cross-customer merges.
    """
    _check_problem_manage_permission(current_user)
    msp_id = _resolve_msp_id(current_user, db)

    return ProblemService.merge_duplicates(
        db=db,
        data=data,
        current_user=current_user,
        msp_id=msp_id
    )


# -------------------------------------------------------------
# Post Incident Review (PIR) Endpoints (Registered before dynamic /{problem_id})
# -------------------------------------------------------------

@router.post("/pir-requests", response_model=ProblemInvestigationRequestResponse, status_code=status.HTTP_201_CREATED)
@router.post("/investigation-requests", response_model=ProblemInvestigationRequestResponse, status_code=status.HTTP_201_CREATED)
def create_investigation_request(
    data: ProblemInvestigationRequestCreate,
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db)
):
    """
    Raise a Problem Investigation Request (PIR) from an incident or proactively.
    """
    _check_can_raise_pir(current_user)
    return ProblemService.create_investigation_request(db, data, current_user)


@router.get("/pir-requests", response_model=List[ProblemInvestigationRequestResponse])
@router.get("/investigation-requests", response_model=List[ProblemInvestigationRequestResponse])
def list_investigation_requests(
    status: Optional[str] = Query(None, description="Filter by PIR status: Draft, Submitted, Under Review, More Information Required, Approved, Rejected"),
    scope: Optional[str] = Query(None, description="Queue scope: 'my', 'team', or 'all'"),
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db)
):
    """
    List Problem Investigation Requests accessible to the current user's organization scope and problem assignment group.
    """
    _check_problem_view_permission(current_user)
    msp_id = _resolve_msp_id(current_user, db)
    customer_id = current_user.customer_id
    return ProblemService.list_investigation_requests(
        db,
        msp_id,
        customer_id=customer_id,
        status_filter=status,
        user=current_user,
        scope=scope
    )


@router.post("/pir-requests/bulk-create-problem", response_model=BulkPIRActionResponse)
@router.post("/investigation-requests/bulk-create-problem", response_model=BulkPIRActionResponse)
def bulk_create_problem_from_pirs(
    data: BulkCreateProblemFromPIRsRequest,
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db)
):
    """
    Bulk consolidate multiple selected PIR requests into a single newly created Problem record.
    """
    _check_problem_governance_permission(current_user)
    return ProblemService.bulk_create_problem_from_pirs(db, data, current_user)


@router.post("/pir-requests/bulk-link-existing", response_model=BulkPIRActionResponse)
@router.post("/investigation-requests/bulk-link-existing", response_model=BulkPIRActionResponse)
def bulk_link_pirs_to_problem(
    data: BulkLinkPIRsToProblemRequest,
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db)
):
    """
    Bulk link multiple selected PIR requests to an existing Problem record.
    """
    _check_problem_governance_permission(current_user)
    return ProblemService.bulk_link_pirs_to_problem(db, data, current_user)


@router.get("/pir-requests/{request_id}", response_model=ProblemInvestigationRequestResponse)
@router.get("/investigation-requests/{request_id}", response_model=ProblemInvestigationRequestResponse)
def get_investigation_request(
    request_id: UUID,
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db)
):
    """
    Get detailed information for a single Problem Investigation Request.
    """
    _check_problem_view_permission(current_user)
    msp_id = _resolve_msp_id(current_user, db)
    return ProblemService.get_investigation_request(db, request_id, msp_id, customer_id=current_user.customer_id)


@router.post("/pir-requests/{request_id}/review", response_model=ProblemInvestigationRequestResponse)
@router.post("/investigation-requests/{request_id}/review", response_model=ProblemInvestigationRequestResponse)
def review_investigation_request(
    request_id: UUID,
    review: ProblemInvestigationRequestReview,
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db)
):
    """
    Problem Manager review queue action: approve (converts to Problem), reject, request info, link to existing problem, or transfer.
    """
    _check_problem_governance_permission(current_user)
    return ProblemService.review_investigation_request(db, request_id, review, current_user)


@router.post("/pir-requests/{request_id}/transfer", response_model=ProblemInvestigationRequestResponse)
@router.post("/investigation-requests/{request_id}/transfer", response_model=ProblemInvestigationRequestResponse)
def transfer_investigation_request(
    request_id: UUID,
    data: ProblemInvestigationRequestTransfer,
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db)
):
    """
    Transfer PIR review from one Problem Manager to another Problem Manager within the same scope.
    """
    _check_problem_governance_permission(current_user)
    return ProblemService.transfer_investigation_request(db, request_id, data, current_user)


@router.post("/pir-requests/{request_id}/provide-info", response_model=ProblemInvestigationRequestResponse)
@router.post("/investigation-requests/{request_id}/provide-info", response_model=ProblemInvestigationRequestResponse)
def provide_investigation_request_info(
    request_id: UUID,
    data: ProblemInvestigationRequestProvideInfo,
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db)
):
    """
    Incident agent or submitter provides additional requested information, resuming the PIR review SLA.
    """
    return ProblemService.provide_investigation_request_info(db, request_id, data, current_user)


@router.get("/pir-requests/{request_id}/duplicates")
@router.get("/investigation-requests/{request_id}/duplicates")
def get_potential_duplicate_problems(
    request_id: UUID,
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db)
):
    """
    Check active Problems for potential duplicates matching category, affected CI, description, symptoms, and customer.
    """
    _check_problem_governance_permission(current_user)
    return ProblemService.get_potential_duplicates(db, request_id, current_user)


@router.get("/pir-requests/eligible-reviewers", response_model=List[EligibleReviewerResponse])
@router.get("/investigation-requests/eligible-reviewers", response_model=List[EligibleReviewerResponse])
@router.get("/eligible-reviewers", response_model=List[EligibleReviewerResponse])
def get_eligible_reviewers(
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db)
):
    """
    List active Problem Managers in the user's organization scope eligible for review assignment or ownership.
    """
    _check_problem_view_permission(current_user)
    msp_id = _resolve_msp_id(current_user, db)
    return ProblemService.get_eligible_reviewers(db, msp_id, customer_id=current_user.customer_id)


# -------------------------------------------------------------
# Standalone Tasks & Agent Queues Endpoints
# -------------------------------------------------------------

@router.get("/my-investigations", response_model=ProblemListResponse)
def get_my_problem_investigations(
    page: int = Query(1, ge=1),
    page_size: Optional[int] = Query(None, ge=1, le=2000),
    size: Optional[int] = Query(None, ge=1, le=2000),
    created_from: Optional[str] = Query(None),
    created_to: Optional[str] = Query(None),
    date_range: Optional[str] = Query(None),
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db)
):
    """
    Get problems where the logged-in agent is Primary Technical Owner or Assigned Owner (Section 10).
    """
    _check_problem_view_permission(current_user)
    msp_id = _resolve_msp_id(current_user, db)
    effective_size = page_size or size or 50
    return ProblemService.get_my_investigations(
        db=db,
        current_user=current_user,
        msp_id=msp_id,
        customer_id=current_user.customer_id,
        page=page,
        page_size=effective_size,
        created_from=created_from,
        created_to=created_to,
        date_range=date_range,
    )


@router.get("/team-problems", response_model=ProblemListResponse)
def get_team_problems(
    page: int = Query(1, ge=1),
    page_size: Optional[int] = Query(None, ge=1, le=2000),
    size: Optional[int] = Query(None, ge=1, le=2000),
    created_from: Optional[str] = Query(None),
    created_to: Optional[str] = Query(None),
    date_range: Optional[str] = Query(None),
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db)
):
    """
    Get problems assigned to any Problem Assignment Group the current agent belongs to (Section 10).
    """
    _check_problem_view_permission(current_user)
    msp_id = _resolve_msp_id(current_user, db)
    effective_size = page_size or size or 50
    return ProblemService.get_team_problems(
        db=db,
        current_user=current_user,
        msp_id=msp_id,
        customer_id=current_user.customer_id,
        page=page,
        page_size=effective_size,
        created_from=created_from,
        created_to=created_to,
        date_range=date_range,
    )


@router.get("/available-problems", response_model=ProblemListResponse)
def get_available_problems(
    page: int = Query(1, ge=1),
    page_size: Optional[int] = Query(None, ge=1, le=2000),
    size: Optional[int] = Query(None, ge=1, le=2000),
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db)
):
    """
    Get unassigned problems available for pickup within group scope (Section 10).
    """
    _check_problem_view_permission(current_user)
    msp_id = _resolve_msp_id(current_user, db)
    effective_size = page_size or size or 50
    return ProblemService.get_available_problems(
        db=db,
        current_user=current_user,
        msp_id=msp_id,
        customer_id=current_user.customer_id,
        page=page,
        page_size=effective_size
    )


@router.get("/queues/investigation-approvals", response_model=ProblemListResponse)
def get_investigation_approval_queue(
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    sort_field: str = Query("created_at"),
    sort_order: str = Query("desc"),
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db)
):
    """
    Dedicated Problem Manager queue for problems awaiting Investigation Approval.
    """
    _check_problem_governance_permission(current_user)
    msp_id = _resolve_msp_id(current_user, db)
    return ProblemService.get_investigation_approval_queue(
        db=db,
        msp_id=msp_id,
        customer_id=current_user.customer_id,
        current_user=current_user,
        page=page,
        page_size=page_size,
        sort_field=sort_field,
        sort_order=sort_order
    )


@router.get("/queues/rca-approvals", response_model=ProblemListResponse)
def get_rca_approval_queue(
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    sort_field: str = Query("created_at"),
    sort_order: str = Query("desc"),
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db)
):
    """
    Dedicated Problem Manager queue for problems awaiting Root Cause Analysis (RCA) Approval.
    """
    _check_problem_governance_permission(current_user)
    msp_id = _resolve_msp_id(current_user, db)
    return ProblemService.get_rca_approval_queue(
        db=db,
        msp_id=msp_id,
        customer_id=current_user.customer_id,
        current_user=current_user,
        page=page,
        page_size=page_size,
        sort_field=sort_field,
        sort_order=sort_order
    )


@router.get("/queues/workaround-approvals", response_model=ProblemListResponse)
def get_workaround_approval_queue(
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    sort_field: str = Query("created_at"),
    sort_order: str = Query("desc"),
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db)
):
    """
    Dedicated Problem Manager queue for workarounds awaiting review and publishing.
    """
    _check_problem_governance_permission(current_user)
    msp_id = _resolve_msp_id(current_user, db)
    return ProblemService.get_workaround_approval_queue(
        db=db,
        msp_id=msp_id,
        customer_id=current_user.customer_id,
        current_user=current_user,
        page=page,
        page_size=page_size,
        sort_field=sort_field,
        sort_order=sort_order
    )


@router.post("/{problem_id}/claim", response_model=ProblemResponse)
def claim_problem(
    problem_id: UUID,
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db)
):
    """
    Problem Agent claims an unassigned problem in their Problem Assignment Group.
    Sets primary_technical_owner_id = current_user.id and assigned_to_id = current_user.id.
    """
    _check_problem_view_permission(current_user)
    msp_id = _resolve_msp_id(current_user, db)
    return ProblemService.claim_problem(
        db=db,
        problem_id=problem_id,
        current_user=current_user,
        msp_id=msp_id
    )


@router.get("/tasks/my", response_model=List[ProblemTaskResponse])
@router.get("/my-tasks", response_model=List[ProblemTaskResponse])
def get_my_problem_tasks(
    status: Optional[str] = Query(None, description="Filter by status (New, Accepted, In Progress, Pending Review, Rework Required, Completed, or all)"),
    page: int = Query(1, ge=1),
    page_size: Optional[int] = Query(None, ge=1, le=2000),
    size: Optional[int] = Query(None, ge=1, le=2000),
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db)
):
    """
    Get problem tasks individually assigned to the authenticated agent (Section 10).
    """
    _check_problem_view_permission(current_user)
    msp_id = _resolve_msp_id(current_user, db)
    effective_size = page_size or size or 50
    return ProblemService.get_my_problem_tasks(
        db=db,
        current_user=current_user,
        msp_id=msp_id,
        customer_id=current_user.customer_id,
        status_filter=status,
        page=page,
        page_size=effective_size
    )


@router.get("/tasks/team", response_model=List[ProblemTaskResponse])
@router.get("/team-tasks", response_model=List[ProblemTaskResponse])
def get_team_problem_tasks(
    group_id: Optional[str] = Query(None),
    status: Optional[str] = Query(None),
    page: int = Query(1, ge=1),
    page_size: Optional[int] = Query(None, ge=1, le=2000),
    size: Optional[int] = Query(None, ge=1, le=2000),
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db)
):
    """
    Get group-assigned and team-visible problem tasks (Section 10).
    """
    _check_problem_view_permission(current_user)
    msp_id = _resolve_msp_id(current_user, db)
    effective_size = page_size or size or 50
    return ProblemService.get_team_problem_tasks(
        db=db,
        current_user=current_user,
        msp_id=msp_id,
        customer_id=current_user.customer_id,
        group_id=_safe_uuid(group_id),
        status_filter=status,
        page=page,
        page_size=effective_size
    )


@router.post("/tasks/{task_id}/accept", response_model=ProblemTaskResponse)
def accept_problem_task(
    task_id: UUID,
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db)
):
    """
    Accept / claim a problem task (New -> Accepted) (Section 8).
    """
    _check_problem_manage_permission(current_user)
    msp_id = _resolve_msp_id(current_user, db)
    return ProblemService.accept_problem_task(
        db=db,
        task_id=task_id,
        current_user=current_user,
        msp_id=msp_id
    )


@router.post("/tasks/{task_id}/start", response_model=ProblemTaskResponse)
def start_problem_task(
    task_id: UUID,
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db)
):
    """
    Start work on an accepted or reworked task (Accepted / Rework Required -> In Progress) (Section 8).
    """
    _check_problem_manage_permission(current_user)
    msp_id = _resolve_msp_id(current_user, db)
    return ProblemService.start_problem_task(
        db=db,
        task_id=task_id,
        current_user=current_user,
        msp_id=msp_id
    )


@router.post("/tasks/{task_id}/submit-review", response_model=ProblemTaskResponse)
def submit_problem_task_for_review(
    task_id: UUID,
    data: ProblemTaskSubmitReviewRequest,
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db)
):
    """
    Submit completed task findings & evidence for review (In Progress -> Pending Review) (Section 8).
    """
    _check_problem_manage_permission(current_user)
    msp_id = _resolve_msp_id(current_user, db)
    return ProblemService.submit_problem_task_for_review(
        db=db,
        task_id=task_id,
        data=data,
        current_user=current_user,
        msp_id=msp_id
    )


@router.post("/tasks/{task_id}/review", response_model=ProblemTaskResponse)
def review_problem_task(
    task_id: UUID,
    data: ProblemTaskReviewActionRequest,
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db)
):
    """
    Problem Manager or Primary Technical Owner reviews task:
    Approve -> Completed, or Reject -> Rework Required (Section 8).
    """
    _check_problem_manage_permission(current_user)
    msp_id = _resolve_msp_id(current_user, db)
    return ProblemService.review_problem_task(
        db=db,
        task_id=task_id,
        data=data,
        current_user=current_user,
        msp_id=msp_id
    )


@router.get("/tasks/{task_id}", response_model=ProblemTaskResponse)
def get_problem_task_detail(
    task_id: UUID,
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db)
):
    """
    Get detailed information for a single problem task.
    """
    _check_problem_view_permission(current_user)
    msp_id = _resolve_msp_id(current_user, db)

    return ProblemService.get_problem_task_detail(
        db=db,
        task_id=task_id,
        current_user=current_user,
        msp_id=msp_id
    )


@router.put("/tasks/{task_id}", response_model=ProblemTaskResponse)
def update_problem_task(
    task_id: UUID,
    data: ProblemTaskUpdate,
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db)
):
    """
    Update problem task details, status, group, owner, work notes, or completion notes.
    """
    _check_problem_manage_permission(current_user)
    msp_id = _resolve_msp_id(current_user, db)

    return ProblemService.update_problem_task(
        db=db,
        task_id=task_id,
        data=data,
        current_user=current_user,
        msp_id=msp_id
    )


@router.delete("/tasks/{task_id}")
def delete_problem_task(
    task_id: UUID,
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db)
):
    """
    Soft-delete a problem task.
    """
    _check_problem_manage_permission(current_user)
    msp_id = _resolve_msp_id(current_user, db)

    success = ProblemService.delete_problem_task(
        db=db,
        task_id=task_id,
        current_user=current_user,
        msp_id=msp_id
    )
    return {"success": success, "message": "Problem task deleted successfully."}


@router.post("/incidents/{incident_id}/apply-workaround", response_model=IncidentWorkaroundExecutionResponse)
def apply_workaround_to_incident(
    incident_id: UUID,
    data: IncidentWorkaroundExecutionCreate,
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db)
):
    """
    Apply an approved workaround to an incident ticket, logging execution notes and outcome.
    """
    _check_problem_manage_permission(current_user)
    return ProblemService.apply_workaround_to_incident(db, data, current_user)


@router.get("/incidents/{incident_id}/workarounds", response_model=List[IncidentWorkaroundExecutionResponse])
@router.get("/incidents/{incident_id}/workaround-executions", response_model=List[IncidentWorkaroundExecutionResponse])
def list_incident_workarounds(
    incident_id: UUID,
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db)
):
    """
    List all workaround executions logged on an incident ticket.
    """
    _check_problem_view_permission(current_user)
    return ProblemService.list_incident_workarounds(db, incident_id)


# ═══════════════════════════════════════════════════════════════════════════
#  KEDB – Known Error Database Endpoints
# ═══════════════════════════════════════════════════════════════════════════

@router.post(
    "/{problem_id}/known-errors",
    response_model=KnownErrorResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Create Known Error from Problem",
    tags=["KEDB"],
)
@router.post(
    "/{problem_id}/kedb",
    response_model=KnownErrorResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Create Known Error from Problem (alias)",
    tags=["KEDB"],
)
def create_known_error(
    problem_id: UUID,
    data: KnownErrorCreate,
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db),
):
    """
    Create a Known Error (KEDB entry) linked to a Problem.
    Requires the Problem RCA to be in Approved status.
    Only Problem Managers can perform this action.
    """
    return KEDBService.create_known_error(db, problem_id, data, current_user)


@router.get(
    "/known-errors",
    response_model=KnownErrorListResponse,
    summary="List / search Known Errors",
    tags=["KEDB"],
)
@router.get(
    "/kedb",
    response_model=KnownErrorListResponse,
    summary="List / search Known Errors (alias)",
    tags=["KEDB"],
)
def list_known_errors(
    page: int = Query(1, ge=1),
    size: int = Query(25, ge=1, le=200),
    search: Optional[str] = Query(None),
    status: Optional[str] = Query(None, alias="status"),
    customer_id: Optional[UUID] = Query(None),
    category: Optional[str] = Query(None),
    subcategory: Optional[str] = Query(None),
    affected_service: Optional[str] = Query(None),
    configuration_item: Optional[str] = Query(None),
    priority: Optional[str] = Query(None),
    workaround_status: Optional[str] = Query(None),
    fix_status: Optional[str] = Query(None),
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db),
):
    """
    Paginated list of Known Errors with full filter support and dashboard metrics.
    """
    return KEDBService.list_known_errors(
        db=db,
        current_user=current_user,
        page=page,
        size=size,
        search=search,
        status_filter=status,
        customer_id=customer_id,
        category=category,
        subcategory=subcategory,
        affected_service=affected_service,
        configuration_item=configuration_item,
        priority=priority,
        workaround_status=workaround_status,
        fix_status=fix_status,
    )


@router.get(
    "/known-errors/operational-metrics",
    response_model=KEDBOperationalMetricsResponse,
    summary="Get KEDB operational usage and failure rate metrics",
    tags=["KEDB"],
)
@router.get(
    "/kedb/operational-metrics",
    response_model=KEDBOperationalMetricsResponse,
    summary="Get KEDB operational usage and failure rate metrics (alias)",
    tags=["KEDB"],
)
def get_kedb_operational_metrics(
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db),
):
    """
    Incident Manager & Problem Manager operational metrics:
    - Total workaround applications
    - Success / Partial / Failure counts
    - Incidents resolved with workaround
    - Top used Known Errors
    - Workarounds with high failure rate
    """
    return KEDBService.get_operational_metrics(db=db, current_user=current_user)


@router.get(
    "/known-errors/search",
    response_model=List[KEDBSearchResult],
    summary="Search KEDB for Incident resolution",
    tags=["KEDB"],
)
@router.get(
    "/kedb/search-for-incident",
    response_model=List[KEDBSearchResult],
    summary="Search KEDB for Incident resolution (alias)",
    tags=["KEDB"],
)
def search_kedb_for_incident(
    q: Optional[str] = Query(None, description="Free-text search across title, symptoms, root_cause, error_messages, problem #"),
    category: Optional[str] = Query(None),
    subcategory: Optional[str] = Query(None),
    affected_service: Optional[str] = Query(None),
    configuration_item: Optional[str] = Query(None),
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db),
):
    """
    Incident-agent–facing search endpoint. Returns only Active KEDBs with
    Approved or Published workarounds (max 20).
    """
    _check_problem_view_permission(current_user)
    return KEDBService.search_kedb_for_incident(
        db=db,
        current_user=current_user,
        query=q,
        category=category,
        subcategory=subcategory,
        affected_service=affected_service,
        configuration_item=configuration_item,
    )


@router.post(
    "/known-errors/apply-workaround",
    response_model=KEDBWorkaroundExecutionResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Apply a KEDB workaround to an Incident",
    tags=["KEDB"],
)
@router.post(
    "/incidents/{incident_id}/apply-kedb-workaround",
    response_model=KEDBWorkaroundExecutionResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Apply a KEDB workaround to an Incident (alias)",
    tags=["KEDB"],
)
def apply_kedb_workaround_to_incident(
    data: ApplyKEDBWorkaroundRequest,
    incident_id: Optional[UUID] = None,
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db),
):
    """
    Record the application of a KEDB workaround against an Incident.
    Optionally links the incident to the Problem.
    Does NOT auto-resolve the incident.
    """
    if incident_id:
        data.incident_id = incident_id
    return KEDBService.apply_kedb_workaround_to_incident(db, data, current_user)


@router.get(
    "/known-errors/{kedb_id}",
    response_model=KnownErrorResponse,
    summary="Get Known Error detail",
    tags=["KEDB"],
)
@router.get(
    "/kedb/{kedb_id}",
    response_model=KnownErrorResponse,
    summary="Get Known Error detail (alias)",
    tags=["KEDB"],
)
def get_known_error(
    kedb_id: UUID,
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db),
):
    """Retrieve a single Known Error by its ID."""
    return KEDBService.get_known_error(db, kedb_id, current_user)


@router.patch(
    "/known-errors/{kedb_id}",
    response_model=KnownErrorResponse,
    summary="Update Known Error metadata",
    tags=["KEDB"],
)
@router.put(
    "/known-errors/{kedb_id}",
    response_model=KnownErrorResponse,
    summary="Update Known Error metadata (alias)",
    tags=["KEDB"],
)
@router.patch(
    "/kedb/{kedb_id}",
    response_model=KnownErrorResponse,
    summary="Update Known Error metadata (alias)",
    tags=["KEDB"],
)
@router.put(
    "/kedb/{kedb_id}",
    response_model=KnownErrorResponse,
    summary="Update Known Error metadata (alias)",
    tags=["KEDB"],
)
def update_known_error(
    kedb_id: UUID,
    data: KnownErrorUpdate,
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db),
):
    """Update editable fields of a Known Error (partial update)."""
    return KEDBService.update_known_error(db, kedb_id, data, current_user)


@router.post(
    "/known-errors/{kedb_id}/workaround-review",
    response_model=KnownErrorResponse,
    summary="Approve / publish / reject / withdraw a KEDB workaround",
    tags=["KEDB"],
)
@router.post(
    "/kedb/{kedb_id}/workaround/review",
    response_model=KnownErrorResponse,
    summary="Approve / publish / reject / withdraw a KEDB workaround (alias)",
    tags=["KEDB"],
)
def review_kedb_workaround(
    kedb_id: UUID,
    data: KnownErrorWorkaroundReview,
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db),
):
    """
    Governance action on a KEDB workaround.
    Actions: approve | publish | reject | withdraw. Only Problem Managers.
    """
    return KEDBService.review_kedb_workaround(db, kedb_id, data, current_user)


@router.patch(
    "/known-errors/{kedb_id}/permanent-fix",
    response_model=KnownErrorResponse,
    summary="Update permanent fix lifecycle",
    tags=["KEDB"],
)
@router.put(
    "/known-errors/{kedb_id}/permanent-fix",
    response_model=KnownErrorResponse,
    summary="Update permanent fix lifecycle (alias)",
    tags=["KEDB"],
)
@router.patch(
    "/kedb/{kedb_id}/permanent-fix",
    response_model=KnownErrorResponse,
    summary="Update permanent fix lifecycle (alias)",
    tags=["KEDB"],
)
@router.put(
    "/kedb/{kedb_id}/permanent-fix",
    response_model=KnownErrorResponse,
    summary="Update permanent fix lifecycle (alias)",
    tags=["KEDB"],
)
def update_kedb_permanent_fix(
    kedb_id: UUID,
    data: KnownErrorPermanentFixUpdate,
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db),
):
    """
    Update permanent fix status, owner, target date, evidence, and optionally
    mark the fix as verified (requires Problem Manager role).
    """
    return KEDBService.update_kedb_permanent_fix(db, kedb_id, data, current_user)


@router.post(
    "/known-errors/{kedb_id}/retire",
    response_model=KnownErrorResponse,
    summary="Retire a Known Error",
    tags=["KEDB"],
)
@router.post(
    "/kedb/{kedb_id}/retire",
    response_model=KnownErrorResponse,
    summary="Retire a Known Error (alias)",
    tags=["KEDB"],
)
def retire_known_error(
    kedb_id: UUID,
    data: KnownErrorRetireRequest,
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db),
):
    """
    Retire a Known Error with a mandatory reason.
    Only Problem Managers can retire KEDBs.
    """
    return KEDBService.retire_known_error(db, kedb_id, data, current_user)


@router.post(
    "/known-errors/{kedb_id}/reactivate",
    response_model=KnownErrorResponse,
    summary="Reactivate a retired Known Error",
    tags=["KEDB"],
)
@router.post(
    "/kedb/{kedb_id}/reactivate",
    response_model=KnownErrorResponse,
    summary="Reactivate a retired Known Error (alias)",
    tags=["KEDB"],
)
def reactivate_known_error(
    kedb_id: UUID,
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db),
):
    """
    Reactivate a previously retired Known Error.
    Only Problem Managers can reactivate KEDBs.
    """
    return KEDBService.reactivate_known_error(db, kedb_id, current_user)


@router.get(
    "/known-errors/{kedb_id}/workaround-executions",
    response_model=List[KEDBWorkaroundExecutionResponse],
    summary="List workaround execution history for a KEDB entry",
    tags=["KEDB"],
)
@router.get(
    "/kedb/{kedb_id}/workaround-executions",
    response_model=List[KEDBWorkaroundExecutionResponse],
    summary="List workaround execution history for a KEDB entry (alias)",
    tags=["KEDB"],
)
def get_kedb_workaround_executions(
    kedb_id: UUID,
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db),
):
    """
    Retrieve all workaround execution records (linked incidents)
    for a given Known Error.
    """
    return KEDBService.get_kedb_workaround_executions(db, kedb_id, current_user)


# ─── Workaround Management Endpoints ──────────────────────────────────────────

@router.get("/workarounds", response_model=ProblemWorkaroundListResponse, tags=["Workarounds"])
def list_workarounds(
    status: Optional[str] = Query(None),
    tab: Optional[str] = Query(None),
    search: Optional[str] = Query(None),
    problem_id: Optional[UUID] = Query(None),
    page: int = Query(1, ge=1),
    size: int = Query(50, ge=1, le=100),
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db)
):
    """
    List workaround records with tab filtering, search, and tenant isolation.
    """
    _check_problem_view_permission(current_user)
    return WorkaroundService.list_workarounds(
        db=db,
        current_user=current_user,
        status_filter=status,
        tab=tab,
        search=search,
        problem_id=problem_id,
        page=page,
        size=size
    )


@router.get("/workarounds/published", response_model=ProblemWorkaroundListResponse, tags=["Workarounds"])
def list_published_workarounds(
    search: Optional[str] = Query(None),
    problem_id: Optional[UUID] = Query(None),
    page: int = Query(1, ge=1),
    size: int = Query(50, ge=1, le=100),
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db)
):
    """
    List published workarounds available to Incident Agents.
    """
    _check_problem_view_permission(current_user)
    return WorkaroundService.list_workarounds(
        db=db,
        current_user=current_user,
        status_filter="Published",
        tab="published",
        search=search,
        problem_id=problem_id,
        page=page,
        size=size
    )


@router.post("/workarounds", response_model=ProblemWorkaroundResponse, status_code=status.HTTP_201_CREATED, tags=["Workarounds"])
def create_workaround(
    data: ProblemWorkaroundCreateRequest,
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db)
):
    """
    Problem Agent or Manager creates a workaround with step-by-step instructions,
    prerequisites, impact, rollback, and verification steps.
    """
    _check_problem_manage_permission(current_user)
    return WorkaroundService.create_workaround(db, data, current_user)


@router.get("/workarounds/{workaround_id}", response_model=ProblemWorkaroundResponse, tags=["Workarounds"])
def get_workaround(
    workaround_id: UUID,
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db)
):
    """
    Get detailed workaround record including rollback, prerequisites, and audit trail.
    """
    _check_problem_view_permission(current_user)
    return WorkaroundService.get_workaround(db, workaround_id, current_user)


@router.put("/workarounds/{workaround_id}", response_model=ProblemWorkaroundResponse, tags=["Workarounds"])
def update_workaround(
    workaround_id: UUID,
    data: ProblemWorkaroundUpdateRequest,
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db)
):
    """
    Update workaround technical contents or submit for review.
    """
    _check_problem_manage_permission(current_user)
    return WorkaroundService.update_workaround(db, workaround_id, data, current_user)


@router.post("/workarounds/{workaround_id}/review", response_model=ProblemWorkaroundResponse, tags=["Workarounds"])
def review_workaround(
    workaround_id: UUID,
    data: ProblemWorkaroundReviewRequest,
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db)
):
    """
    Problem Manager reviews workaround: approve, publish, request_changes, or reject.
    """
    _check_problem_governance_permission(current_user)
    return WorkaroundService.review_workaround(db, workaround_id, data, current_user)


@router.post("/workarounds/{workaround_id}/retire", response_model=ProblemWorkaroundResponse, tags=["Workarounds"])
def retire_workaround(
    workaround_id: UUID,
    data: ProblemWorkaroundRetireRequest,
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db)
):
    """
    Problem Manager retires a workaround with mandatory retirement reason.
    """
    _check_problem_governance_permission(current_user)
    return WorkaroundService.retire_workaround(db, workaround_id, data, current_user)


@router.get("/workarounds/{workaround_id}/executions", response_model=List[IncidentWorkaroundExecutionResponse], tags=["Workarounds"])
def get_workaround_executions(
    workaround_id: UUID,
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db)
):
    """
    Get incident usage and execution history for a workaround.
    """
    _check_problem_view_permission(current_user)
    return WorkaroundService.get_workaround_executions(db, workaround_id, current_user)


@router.post("/workarounds/{workaround_id}/apply-to-incident", response_model=IncidentWorkaroundExecutionResponse, tags=["Workarounds"])
def apply_workaround_to_incident(
    workaround_id: UUID,
    data: ProblemWorkaroundApplyRequest,
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db)
):
    """
    Incident Agent or Problem Agent applies an approved/published workaround to an incident.
    """
    return WorkaroundService.apply_workaround_to_incident(db, workaround_id, data, current_user)



@router.get("/{problem_id}", response_model=ProblemResponse)
def get_problem(
    problem_id: UUID,
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db)
):
    """
    Get full details for a problem record including linked incidents and timeline.
    """
    _check_problem_view_permission(current_user)
    msp_id = _resolve_msp_id(current_user, db)

    return ProblemService.get_problem_detail(
        db=db,
        problem_id=problem_id,
        msp_id=msp_id,
        customer_id=current_user.customer_id,
        current_user=current_user
    )


@router.put("/{problem_id}", response_model=ProblemResponse)
def update_problem(
    problem_id: UUID,
    data: ProblemUpdate,
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db)
):
    """
    Update problem metadata, priority, assignment, or status.
    """
    _check_problem_manage_permission(current_user)
    msp_id = _resolve_msp_id(current_user, db)

    return ProblemService.update_problem(
        db=db,
        problem_id=problem_id,
        data=data,
        current_user=current_user,
        msp_id=msp_id
    )


@router.put("/{problem_id}/investigation", response_model=ProblemResponse)
def update_investigation(
    problem_id: UUID,
    data: ProblemInvestigationUpdate,
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db)
):
    """
    Update investigation findings, suspected cause, confirmed root cause, contributing factors, or evidence.
    """
    _check_problem_manage_permission(current_user)
    msp_id = _resolve_msp_id(current_user, db)

    return ProblemService.update_investigation(
        db=db,
        problem_id=problem_id,
        data=data,
        current_user=current_user,
        msp_id=msp_id
    )


@router.put("/{problem_id}/workaround", response_model=ProblemResponse)
def update_workaround(
    problem_id: UUID,
    data: ProblemWorkaroundUpdate,
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db)
):
    """
    Update workaround details, operational instructions, status, or Known Error flag.
    """
    _check_problem_manage_permission(current_user)
    msp_id = _resolve_msp_id(current_user, db)

    return ProblemService.update_workaround(
        db=db,
        problem_id=problem_id,
        data=data,
        current_user=current_user,
        msp_id=msp_id
    )


@router.post("/{problem_id}/resolve", response_model=ProblemResponse)
def resolve_problem(
    problem_id: UUID,
    data: ProblemResolveRequest,
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db)
):
    """
    Resolve a problem with permanent resolution details and resolution code.
    """
    _check_problem_manage_permission(current_user)
    msp_id = _resolve_msp_id(current_user, db)

    return ProblemService.resolve_problem(
        db=db,
        problem_id=problem_id,
        data=data,
        current_user=current_user,
        msp_id=msp_id
    )


@router.post("/{problem_id}/close", response_model=ProblemResponse)
def close_problem(
    problem_id: UUID,
    data: ProblemCloseRequest,
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db)
):
    """
    Close a problem record. Problem must be in 'Resolved' or 'Known Error' status.
    Requires closure_reason and closure_notes.
    """
    _check_problem_manage_permission(current_user)
    msp_id = _resolve_msp_id(current_user, db)

    return ProblemService.close_problem(
        db=db,
        problem_id=problem_id,
        data=data,
        current_user=current_user,
        msp_id=msp_id
    )


@router.post("/{problem_id}/reopen", response_model=ProblemResponse)
def reopen_problem(
    problem_id: UUID,
    data: ProblemReopenRequest,
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db)
):
    """
    Reopen a previously resolved, closed, or cancelled problem.
    """
    _check_problem_manage_permission(current_user)
    msp_id = _resolve_msp_id(current_user, db)

    return ProblemService.reopen_problem(
        db=db,
        problem_id=problem_id,
        data=data,
        current_user=current_user,
        msp_id=msp_id
    )


@router.post("/{problem_id}/cancel", response_model=ProblemResponse)
def cancel_problem(
    problem_id: UUID,
    data: ProblemCancelRequest,
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db)
):
    """
    Cancel an active problem record with a recorded reason.
    """
    _check_problem_manage_permission(current_user)
    msp_id = _resolve_msp_id(current_user, db)

    return ProblemService.cancel_problem(
        db=db,
        problem_id=problem_id,
        data=data,
        current_user=current_user,
        msp_id=msp_id
    )


@router.post("/{problem_id}/transition", response_model=ProblemResponse)
def transition_problem_status(
    problem_id: UUID,
    data: ProblemTransitionRequest,
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db)
):
    """
    Transition a problem following the standard lifecycle:
    New -> Assess -> RCA -> Fix in Progress -> Resolved -> Closed
    """
    _check_problem_manage_permission(current_user)
    msp_id = _resolve_msp_id(current_user, db)

    return ProblemService.transition_status(
        db=db,
        problem_id=problem_id,
        req=data,
        current_user=current_user,
        msp_id=msp_id
    )


@router.post("/{problem_id}/work-notes", response_model=ProblemWorkNoteResponse, status_code=status.HTTP_201_CREATED)
def add_work_note(
    problem_id: UUID,
    data: ProblemWorkNoteCreate,
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db)
):
    """
    Append an immutable work note to the problem record. Author and timestamp are permanently recorded.
    """
    _check_problem_manage_permission(current_user)
    msp_id = _resolve_msp_id(current_user, db)

    return ProblemService.add_work_note(
        db=db,
        problem_id=problem_id,
        content=data.content,
        current_user=current_user,
        msp_id=msp_id
    )


@router.get("/{problem_id}/work-notes", response_model=List[ProblemWorkNoteResponse])
def get_work_notes(
    problem_id: UUID,
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db)
):
    """
    Retrieve all work notes for a problem ordered chronologically descending.
    """
    _check_problem_view_permission(current_user)
    return ProblemRepository.get_work_notes(db, problem_id)


@router.post("/{problem_id}/sla/pause", response_model=ProblemResponse)
def pause_problem_sla(
    problem_id: UUID,
    data: ProblemSLAPauseRequest,
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db)
):
    """
    Pause Problem SLA countdown with a recorded pause reason.
    """
    _check_problem_manage_permission(current_user)
    msp_id = _resolve_msp_id(current_user, db)

    return ProblemService.pause_sla(
        db=db,
        problem_id=problem_id,
        pause_reason=data.pause_reason,
        current_user=current_user,
        msp_id=msp_id
    )


@router.post("/{problem_id}/sla/resume", response_model=ProblemResponse)
def resume_problem_sla(
    problem_id: UUID,
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db)
):
    """
    Resume Problem SLA countdown, adjusting deadlines for elapsed paused duration.
    """
    _check_problem_manage_permission(current_user)
    msp_id = _resolve_msp_id(current_user, db)

    return ProblemService.resume_sla(
        db=db,
        problem_id=problem_id,
        current_user=current_user,
        msp_id=msp_id
    )


@router.post("/{problem_id}/incidents", response_model=ProblemIncidentResponse)
def link_incident(
    problem_id: UUID,
    data: ProblemIncidentLinkCreate,
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db)
):
    """
    Link an incident to a problem. Strictly restricted to Problem Managers and Admins.
    """
    _check_problem_governance_permission(current_user)
    msp_id = _resolve_msp_id(current_user, db)

    return ProblemService.link_incident(
        db=db,
        problem_id=problem_id,
        incident_id=data.incident_id,
        current_user=current_user,
        msp_id=msp_id
    )


@router.post("/{problem_id}/incidents/batch", response_model=List[ProblemIncidentResponse])
def link_incidents_batch(
    problem_id: UUID,
    data: ProblemBatchIncidentLink,
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db)
):
    """
    Link multiple incidents to an existing problem in batch. Strictly restricted to Problem Managers and Admins.
    """
    _check_problem_governance_permission(current_user)
    msp_id = _resolve_msp_id(current_user, db)

    return ProblemService.link_incidents_batch(
        db=db,
        problem_id=problem_id,
        incident_ids=data.incident_ids,
        current_user=current_user,
        msp_id=msp_id,
        link_reason=data.link_reason
    )


@router.delete("/{problem_id}/incidents/{incident_id}")
def unlink_incident(
    problem_id: UUID,
    incident_id: UUID,
    reason: Optional[str] = Query(None, description="Reason for unlinking the incident"),
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db)
):
    """
    Unlink an incident from a problem with audit reason logging.
    """
    _check_problem_manage_permission(current_user)
    msp_id = _resolve_msp_id(current_user, db)

    success = ProblemService.unlink_incident(
        db=db,
        problem_id=problem_id,
        incident_id=incident_id,
        current_user=current_user,
        msp_id=msp_id,
        reason=reason
    )
    return {"success": success, "message": "Incident unlinked successfully."}


@router.post("/{problem_id}/incidents/resolve-all", response_model=ProblemResponse)
def resolve_all_linked_incidents(
    problem_id: UUID,
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db)
):
    """
    Resolve all active linked incidents for a resolved problem record.
    """
    _check_problem_manage_permission(current_user)
    msp_id = _resolve_msp_id(current_user, db)

    return ProblemService.resolve_all_linked_incidents(
        db=db,
        problem_id=problem_id,
        current_user=current_user,
        msp_id=msp_id
    )


@router.put("/{problem_id}/change", response_model=ProblemResponse)
def update_change_reference(
    problem_id: UUID,
    data: ProblemChangeUpdate,
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db)
):
    """
    Update related Change Management RFC reference on a problem.
    """
    _check_problem_manage_permission(current_user)
    msp_id = _resolve_msp_id(current_user, db)

    return ProblemService.update_change_reference(
        db=db,
        problem_id=problem_id,
        data=data,
        current_user=current_user,
        msp_id=msp_id
    )


@router.post("/{problem_id}/findings", response_model=ProblemResponse)
def add_investigation_finding(
    problem_id: UUID,
    data: ProblemFindingCreate,
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db)
):
    """
    Log an incremental investigation finding with author and timestamp.
    """
    _check_problem_manage_permission(current_user)
    msp_id = _resolve_msp_id(current_user, db)

    return ProblemService.add_investigation_finding(
        db=db,
        problem_id=problem_id,
        finding_text=data.finding,
        current_user=current_user,
        msp_id=msp_id
    )


@router.get("/{problem_id}/incidents", response_model=List[ProblemIncidentResponse])
def get_linked_incidents(
    problem_id: UUID,
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db)
):
    """
    Retrieve all linked incidents for a problem.
    """
    _check_problem_view_permission(current_user)
    msp_id = _resolve_msp_id(current_user, db)
    detail = ProblemService.get_problem_detail(db, problem_id, msp_id, current_user.customer_id)
    return detail.linked_incidents or []


@router.get("/{problem_id}/activity", response_model=List[ProblemTimelineResponse])
@router.get("/{problem_id}/timeline", response_model=List[ProblemTimelineResponse])
def get_timeline(
    problem_id: UUID,
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db)
):
    """
    Retrieve problem activity timeline.
    """
    _check_problem_view_permission(current_user)
    msp_id = _resolve_msp_id(current_user, db)

    return ProblemService.get_timeline(
        db=db,
        problem_id=problem_id,
        msp_id=msp_id
    )


@router.get("/{problem_id}/children", response_model=List[ProblemChildSummary])
def get_child_problems(
    problem_id: UUID,
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db)
):
    """
    Retrieve all child problems linked to this parent problem.
    Enforces customer isolation (children from other customers filtered for customer users).
    """
    _check_problem_view_permission(current_user)
    msp_id = _resolve_msp_id(current_user, db)
    detail = ProblemService.get_problem_detail(db, problem_id, msp_id, current_user.customer_id)
    return detail.child_problems or []


@router.post("/{problem_id}/children", response_model=ProblemResponse)
def link_child_problems(
    problem_id: UUID,
    data: LinkChildProblemRequest,
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db)
):
    """
    Link one or more child problems to a parent problem.
    Validates circular hierarchy, customer isolation, and recalculates parent priority.
    """
    _check_problem_manage_permission(current_user)
    msp_id = _resolve_msp_id(current_user, db)

    return ProblemService.link_children(
        db=db,
        parent_id=problem_id,
        data=data,
        current_user=current_user,
        msp_id=msp_id
    )


@router.delete("/{problem_id}/children/{child_id}", response_model=ProblemResponse)
def unlink_child_problem(
    problem_id: UUID,
    child_id: UUID,
    reason: Optional[str] = Query(None, description="Reason for unlinking the child problem"),
    data: Optional[UnlinkChildProblemRequest] = None,
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db)
):
    """
    Unlink a child problem from its parent with audited reason.
    Recalculates parent priority or demotes parent flag if no children remain.
    """
    _check_problem_manage_permission(current_user)
    msp_id = _resolve_msp_id(current_user, db)
    effective_reason = (data.unlink_reason if data and data.unlink_reason else reason) or "Child problem unlinked"

    return ProblemService.unlink_child(
        db=db,
        parent_id=problem_id,
        child_id=child_id,
        unlink_reason=effective_reason,
        current_user=current_user,
        msp_id=msp_id
    )


# ── Child Problem Verification ──────────────────────────────────────────────

@router.post("/{problem_id}/verify", response_model=ProblemResponse)
def verify_child_problem(
    problem_id: UUID,
    data: ProblemVerifyRequest,
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db)
):
    """
    Verify parent problem fix in the child customer-specific environment.
    If 'Verified', child problem transitions to Resolved with audited verification notes.
    """
    _check_problem_manage_permission(current_user)
    msp_id = _resolve_msp_id(current_user, db)

    return ProblemService.verify_child_problem(
        db=db,
        problem_id=problem_id,
        data=data,
        current_user=current_user,
        msp_id=msp_id
    )


# ── Problem Tasks Endpoints ──────────────────────────────────────────────────

@router.post("/{problem_id}/tasks", response_model=ProblemTaskResponse, status_code=status.HTTP_201_CREATED)
def create_problem_task(
    problem_id: UUID,
    data: ProblemTaskCreate,
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db)
):
    """
    Create a new delegated problem investigation or implementation task (TASK000001).
    """
    _check_problem_manage_permission(current_user)
    msp_id = _resolve_msp_id(current_user, db)

    return ProblemService.create_problem_task(
        db=db,
        problem_id=problem_id,
        data=data,
        current_user=current_user,
        msp_id=msp_id
    )


@router.get("/{problem_id}/tasks", response_model=List[ProblemTaskResponse])
def get_problem_tasks(
    problem_id: UUID,
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db)
):
    """
    Retrieve all delegated tasks associated with a problem.
    """
    _check_problem_view_permission(current_user)
    msp_id = _resolve_msp_id(current_user, db)

    return ProblemService.get_problem_tasks(
        db=db,
        problem_id=problem_id,
        current_user=current_user,
        msp_id=msp_id
    )


# -------------------------------------------------------------
# Mandatory Investigation, RCA & Workaround Approval Endpoints
# -------------------------------------------------------------

@router.post("/{problem_id}/investigation/submit", response_model=ProblemResponse)
def submit_problem_investigation(
    problem_id: UUID,
    data: ProblemInvestigationSubmitRequest,
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db)
):
    """
    Problem Agent submits technical investigation findings and checklist for Problem Manager approval (or saves draft).
    """
    _check_problem_manage_permission(current_user)
    return ProblemService.submit_investigation(db, problem_id, data, current_user)


@router.post("/{problem_id}/investigation/review", response_model=ProblemResponse)
def review_problem_investigation(
    problem_id: UUID,
    data: ProblemInvestigationReviewRequest,
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db)
):
    """
    Problem Manager reviews submitted investigation: approve to progress to RCA, or return for rework.
    """
    _check_problem_governance_permission(current_user)
    return ProblemService.review_investigation(db, problem_id, data, current_user)


@router.post("/{problem_id}/rca/submit", response_model=ProblemResponse)
def submit_problem_rca(
    problem_id: UUID,
    data: ProblemRCASubmitRequest,
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db)
):
    """
    Problem Agent submits Root Cause Analysis for Problem Manager approval (or saves draft). Requires approved investigation.
    """
    _check_problem_manage_permission(current_user)
    return ProblemService.submit_rca(db, problem_id, data, current_user)


@router.post("/{problem_id}/rca/stage-review", response_model=ProblemResponse)
def review_problem_rca_stage(
    problem_id: UUID,
    data: ProblemRCAReviewRequest,
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db)
):
    """
    Problem Manager reviews submitted RCA: approve to progress to Fix in Progress, or return for rework.
    """
    _check_problem_governance_permission(current_user)
    return ProblemService.review_rca_stage(db, problem_id, data, current_user)


@router.post("/{problem_id}/workaround/submit", response_model=ProblemResponse)
def submit_problem_workaround(
    problem_id: UUID,
    data: ProblemWorkaroundSubmitRequest,
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db)
):
    """
    Problem Agent submits workaround for Problem Manager approval (or saves draft).
    """
    _check_problem_manage_permission(current_user)
    return ProblemService.submit_workaround(db, problem_id, data, current_user)


@router.post("/{problem_id}/workaround/review", response_model=ProblemResponse)
def review_problem_workaround(
    problem_id: UUID,
    data: ProblemWorkaroundReviewRequest,
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db)
):
    """
    Problem Manager reviews workaround: approve, publish, reject or withdraw.
    """
    _check_problem_governance_permission(current_user)
    return ProblemService.review_workaround(db, problem_id, data, current_user)


@router.get("/{problem_id}/approval-history", response_model=List[ProblemApprovalHistoryResponse])
def get_problem_approval_history(
    problem_id: UUID,
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db)
):
    """
    Get immutable approval audit history for Investigation, RCA, and Workaround stages.
    """
    _check_problem_view_permission(current_user)
    return ProblemService.get_approval_history(db, problem_id, current_user)


# -------------------------------------------------------------
# RCA & Known Error Governance Endpoints
# -------------------------------------------------------------

@router.post("/{problem_id}/rca", response_model=ProblemResponse)
def update_root_cause_analysis(
    problem_id: UUID,
    data: RCAUpdateRequest,
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db)
):
    """
    Document or update Root Cause Analysis (RCA), contributing factors, and findings.
    Optionally submit to Problem Manager for formal review.
    """
    _check_problem_manage_permission(current_user)
    return ProblemService.update_rca(db, problem_id, data, current_user)


@router.post("/{problem_id}/rca/review", response_model=ProblemResponse)
def review_root_cause_analysis(
    problem_id: UUID,
    data: ProblemRCAReviewRequest,
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db)
):
    """
    Approve or reject Root Cause Analysis (Problem Manager / Admin only).
    """
    _check_problem_governance_permission(current_user)
    return ProblemService.review_rca_stage(db, problem_id, data, current_user)


@router.post("/{problem_id}/known-error/review", response_model=ProblemResponse)
def review_known_error(
    problem_id: UUID,
    data: KnownErrorActionRequest,
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db)
):
    """
    Approve or reject Known Error designation (Problem Manager / Admin only).
    Requires documented RCA.
    """
    _check_problem_governance_permission(current_user)
    return ProblemService.review_known_error(db, problem_id, data.action, data.known_error_details, data.rejection_reason, current_user)


@router.post("/{problem_id}/permanent-fix", response_model=ProblemResponse)
def update_permanent_fix(
    problem_id: UUID,
    data: PermanentFixUpdateRequest,
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db)
):
    """
    Update permanent fix plan, schedule, target completion, and change request linkage.
    """
    _check_problem_manage_permission(current_user)
    return ProblemService.update_permanent_fix(db, problem_id, data, current_user)


# -------------------------------------------------------------
# Problem Manager Ownership Transfer & Controlled Relationships
# -------------------------------------------------------------

@router.post("/{problem_id}/transfer-ownership", response_model=ProblemResponse)
def transfer_problem_ownership(
    problem_id: UUID,
    data: ProblemOwnershipTransferRequest,
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db)
):
    """
    Controlled ownership transfer from one Problem Manager to another, recording full audit history.
    """
    _check_problem_governance_permission(current_user)
    return ProblemService.transfer_problem_ownership(db, problem_id, data, current_user)


@router.post("/{problem_id}/transfer", response_model=ProblemResponse)
def transfer_problem(
    problem_id: UUID,
    data: ProblemTransferRequest,
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db)
):
    """
    Cross-group problem transfer with authorization, ownership update, and history preservation (Requirements 5, 6, 7, 8, 9).
    """
    _check_problem_governance_permission(current_user)
    return ProblemService.transfer_problem(db, problem_id, data, current_user)


@router.get("/{problem_id}/relationships", response_model=List[ProblemRelationshipResponse])
def list_problem_relationships(
    problem_id: UUID,
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db)
):
    """
    List controlled relationships (Duplicate, Related, Parent/Child) for a problem record.
    """
    _check_problem_view_permission(current_user)
    msp_id = _resolve_msp_id(current_user, db)
    return ProblemService.list_problem_relationships(db, problem_id, msp_id)


@router.post("/{problem_id}/relationships", response_model=ProblemRelationshipResponse, status_code=status.HTTP_201_CREATED)
def create_problem_relationship(
    problem_id: UUID,
    data: ProblemRelationshipCreate,
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db)
):
    """
    Establish controlled relationships without automatic merging or destructive deletes.
    """
    _check_problem_manage_permission(current_user)
    return ProblemService.create_problem_relationship(db, problem_id, data, current_user)


@router.delete("/{problem_id}/relationships/{relationship_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_problem_relationship(
    problem_id: UUID,
    relationship_id: UUID,
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db)
):
    """
    Remove a controlled relationship between problems.
    """
    _check_problem_manage_permission(current_user)
    ProblemService.delete_problem_relationship(db, problem_id, relationship_id, current_user)
    return Response(status_code=status.HTTP_204_NO_CONTENT)





