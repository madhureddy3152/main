import math
from datetime import datetime, timedelta
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session
from sqlalchemy import asc, desc, or_, and_, func
from typing import List, Optional
from uuid import UUID
from app.api.deps import get_db, get_current_active_user
from app.models.user import User
from app.models.ticket import Ticket
from app.modules.incident.schemas import IncidentResponse, PaginatedIncidentResponse
from app.modules.assignment_group.repository import assignment_group_repo
from app.modules.incident.api import _build_incident_response, _build_incident_responses_list

from app.models.assignment_group import AssignmentGroup, GroupManager, GroupMember
from app.models.routing_rule import AssignmentRoutingRule
from app.modules.assignment_group.hierarchy_service import hierarchy_service


router = APIRouter()


def _apply_created_date_filter(query, column, created_from: Optional[str] = None, created_to: Optional[str] = None, date_range: Optional[str] = None):
    """Apply shared IST->naive-UTC date window filtering to a SQLAlchemy query."""
    if not (created_from or created_to or date_range):
        return query
    from app.modules.reports.api import get_date_bounds
    start_dt, end_dt = get_date_bounds(date_range, created_from, created_to)
    if start_dt is not None:
        query = query.filter(column >= start_dt)
    if end_dt is not None:
        query = query.filter(column <= end_dt)
    return query

def _is_queue_authorized(db: Session, current_user: User) -> bool:
    """
    Dynamically determines if a user is operational staff authorized to access queues.
    Replaces brittle hardcoded role sets with dynamic DB-driven checks:
    1. Superusers and Primary Admins are always authorized.
    2. Any user with an administrative role is authorized.
    3. Any user assigned to an Assignment Group (direct or via GroupMember/GroupManager) is operational staff.
    4. Any user whose role or module_roles match dynamic SupportLevel records from the database.
    5. Any user with operational role characteristics (agent, engineer, technician, manager, lead).
    6. Pure unassigned end users (employee/user with no support groups) are denied.
    """
    user_role = (current_user.role or "user").lower().strip()

    if getattr(current_user, "is_superuser", False):
        return True

    # Explicit end-user roles cannot access queues regardless of stale flags
    if user_role in ("user", "end_user", "employee", "requester", "customer_user", "customer_employee"):
        return False

    # 1. Any administrative role
    if "admin" in user_role:
        return True

    # 2. Dynamic DB Assignment Group Membership (part of ANY support group = operational staff)
    if current_user.assignment_group_id or getattr(current_user, "problem_assignment_group_id", None):
        return True

    has_group_membership = db.query(GroupMember.id).filter(
        GroupMember.user_id == current_user.id,
        GroupMember.is_deleted == False
    ).first() is not None
    if has_group_membership:
        return True

    has_managed_group = db.query(GroupManager.id).filter(
        GroupManager.manager_id == current_user.id,
        GroupManager.is_deleted == False
    ).first() is not None
    if has_managed_group:
        return True

    # 3. Dynamic Support Levels from DB (e.g. incident_agent_*, problem_agent_*, or custom level_code)
    if user_role.startswith("incident_agent_") or user_role.startswith("problem_agent_"):
        return True

    from app.models.support_level import SupportLevel
    code_candidates = [user_role]
    if "_" in user_role:
        code_candidates.append(user_role.split("_")[-1])
    is_valid_level = db.query(SupportLevel.id).filter(
        func.lower(SupportLevel.level_code).in_(code_candidates),
        SupportLevel.is_deleted == False
    ).first() is not None
    if is_valid_level:
        return True

    # 4. Check dynamic module roles
    module_roles = getattr(current_user, "module_roles", []) or []
    if any(any(kw in str(mr).lower() for kw in ("agent", "manager", "admin", "engineer", "technician")) for mr in module_roles):
        return True

    # 5. Operational keyword heuristics
    if any(k in user_role for k in ("manager", "agent", "engineer", "technician", "servicedesk", "service_desk", "support", "lead")):
        return True

    # 6. Pure MSP internal staff (has msp_id with no customer_id)
    if getattr(current_user, "msp_id", None) and not getattr(current_user, "customer_id", None):
        if user_role not in ("user", "end_user", "employee", "requester"):
            return True

    return False

def _get_user_assignment_group(db: Session, current_user: User):
    group = assignment_group_repo.get_user_group(db, current_user.id)
    if not group and current_user.is_superuser:
        # Superuser defaults to L1 if no specific group
        group = assignment_group_repo.get_by_name(db, "L1 Service Desk")
    return group

def _build_available_queue_query(
    db: Session,
    current_user: User,
    customer_id: Optional[str] = None,
    assigned_group: Optional[str] = None,
    status: Optional[str] = None,
    status_filter: Optional[str] = None,
    priority: Optional[str] = None,
    search: Optional[str] = None,
    created_from: Optional[str] = None,
    created_to: Optional[str] = None,
    date_range: Optional[str] = None,
):
    if not _is_queue_authorized(db, current_user):
        raise HTTPException(
            status_code=403,
            detail="Access Denied: End Users do not have permission to access support queues."
        )

    query = db.query(Ticket).filter(
        Ticket.is_deleted == False,
        Ticket.assigned_to_id.is_(None),
        ~Ticket.status.in_(["Resolved", "Closed", "Cancelled"])
    )

    # --- TENANT ISOLATION ---
    from app.api.tenant_scope import resolve_tenant_scope
    scope = resolve_tenant_scope(current_user, customer_id, db=db)
    if scope.scope_type == "MSP_INTERNAL":
        query = query.filter(Ticket.customer_id.is_(None))
        if scope.msp_id:
            query = query.filter(Ticket.msp_id == scope.msp_id)
        else:
            query = query.filter(Ticket.id == None)
    elif scope.customer_id:
        query = query.filter(Ticket.customer_id == scope.customer_id)
        if scope.msp_id:
            query = query.filter(Ticket.msp_id == scope.msp_id)
    elif scope.msp_id:
        query = query.filter(Ticket.msp_id == scope.msp_id)
    else:
        query = query.filter(Ticket.id == None)

    if assigned_group and assigned_group != "all":
        query = query.filter(Ticket.assigned_group == assigned_group)

    # True MSP staff: has msp_id and NO customer_id.
    _cust_id = getattr(current_user, "customer_id", None)
    is_msp_staff = not bool(_cust_id) and bool(getattr(current_user, "msp_id", None))

    # ─── OWNERSHIP GATE (must be applied FIRST, before any group or category filters) ───
    # MSP staff see tickets in MSP ownership (waiting_for_msp=True, Pending MSP, MSP internal, or assigned to MSP groups).
    # Customer staff see ONLY tickets in Customer ownership.
    # NULL waiting_for_msp treated as customer-owned (False) to handle legacy rows.
    if is_msp_staff:
        msp_groups_q = db.query(AssignmentGroup).filter(
            or_(
                AssignmentGroup.owner_type == "MSP",
                AssignmentGroup.customer_id.is_(None)
            ),
            AssignmentGroup.is_active == True,
            AssignmentGroup.is_deleted == False
        )
        if current_user.msp_id:
            msp_groups_q = msp_groups_q.filter(AssignmentGroup.msp_id == current_user.msp_id)
        msp_groups = msp_groups_q.all()
        msp_group_ids = [g.id for g in msp_groups]
        msp_group_names = [g.name for g in msp_groups]

        query = query.filter(
            or_(
                Ticket.waiting_for_msp == True,
                Ticket.status == "Pending MSP",
                Ticket.assigned_group == "Pending MSP",
                Ticket.customer_id.is_(None),
                Ticket.support_team_available == False,
                Ticket.assignment_group_id.in_(msp_group_ids) if msp_group_ids else False,
                Ticket.assigned_group.in_(msp_group_names) if msp_group_names else False
            )
        )
        # Strict guarantee: Never show tickets from customers that have an internal support team unless escalated to MSP
        query = query.filter(
            ~and_(
                Ticket.customer_id.isnot(None),
                Ticket.support_team_available == True,
                or_(Ticket.waiting_for_msp == False, Ticket.waiting_for_msp.is_(None)),
                Ticket.status != "Pending MSP",
                ~Ticket.assignment_group_id.in_(msp_group_ids) if msp_group_ids else True
            )
        )
    else:
        # Strict customer queue: exclude anything that is MSP-owned or escalated to MSP.
        query = query.filter(
            Ticket.status.notin_(["Pending MSP", "Escalated to MSP", "Escalated"]),
            Ticket.assigned_group != "Pending MSP",
            or_(Ticket.waiting_for_msp == False, Ticket.waiting_for_msp.is_(None)),
            or_(~Ticket.current_owner.ilike("%MSP%"), Ticket.current_owner.is_(None))
        )

    # 1. Retrieve user's joined and managed assignment groups
    member_groups = assignment_group_repo.get_user_groups(db, current_user.id)
    managed_groups = db.query(AssignmentGroup).join(
        GroupManager, GroupManager.group_id == AssignmentGroup.id
    ).filter(
        GroupManager.manager_id == current_user.id,
        AssignmentGroup.is_deleted == False
    ).all()
    user_groups = list({g.id: g for g in (member_groups + managed_groups)}.values())
    user_group_ids = [g.id for g in user_groups if g and g.id]
    user_group_names = [g.name for g in user_groups if g and g.name]

    is_admin = (
        current_user.is_superuser or
        (current_user.role or "").lower() in ["admin", "msp_admin", "customer_admin", "customeradmin", "administrator", "super_admin"]
    )

    # 2. Apply Group Filtering: Non-admin agents and managers can view unassigned tickets
    # belonging to their assignment groups, plus unrouted/general unassigned tickets.
    if not is_admin:
        group_conds = []
        if user_group_ids:
            group_conds.append(Ticket.assignment_group_id.in_(user_group_ids))
        if user_group_names:
            group_conds.append(Ticket.assigned_group.in_(user_group_names))

        general_conds = [
            and_(Ticket.assignment_group_id.is_(None), Ticket.assigned_group.is_(None)),
            and_(Ticket.assignment_group_id.is_(None), Ticket.assigned_group.in_(["General", "Available Queue", "Unassigned", ""])),
            Ticket.assigned_group.in_(["General", "Available Queue", "Unassigned", ""]),
            Ticket.assigned_group.is_(None)
        ]
        query = query.filter(or_(*(group_conds + general_conds)))

    if search and search.strip():
        s = f"%{search.strip()}%"
        assigned_user_subq = db.query(User.id).filter(
            or_(
                User.full_name.ilike(s),
                User.email.ilike(s)
            )
        ).scalar_subquery()
        query = query.filter(
            or_(
                Ticket.ticket_number.ilike(s),
                Ticket.title.ilike(s),
                Ticket.description.ilike(s),
                Ticket.assigned_group.ilike(s),
                Ticket.customer_name.ilike(s),
                Ticket.category.ilike(s),
                Ticket.assigned_to_id.in_(assigned_user_subq)
            )
        )
    effective_status = status_filter or status
    if effective_status and effective_status != "all":
        query = query.filter(Ticket.status == effective_status)
    if priority:
        query = query.filter(Ticket.priority == priority)
    query = _apply_created_date_filter(query, Ticket.created_at, created_from, created_to, date_range)

    return query


@router.get("/available-count")
@router.get("/count")
def get_available_queue_count(
    customer_id: Optional[str] = None,
    assigned_group: Optional[str] = None,
    status: Optional[str] = None,
    status_filter: Optional[str] = None,
    priority: Optional[str] = None,
    search: Optional[str] = None,
    created_from: Optional[str] = None,
    created_to: Optional[str] = None,
    date_range: Optional[str] = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    query = _build_available_queue_query(
        db=db,
        current_user=current_user,
        customer_id=customer_id,
        assigned_group=assigned_group,
        status=status,
        status_filter=status_filter,
        priority=priority,
        search=search,
        created_from=created_from,
        created_to=created_to,
        date_range=date_range,
    )
    return {"count": query.count()}


@router.get("", response_model=PaginatedIncidentResponse, response_model_exclude_none=True)
@router.get("/", response_model=PaginatedIncidentResponse, response_model_exclude_none=True)
@router.get("/available", response_model=PaginatedIncidentResponse, response_model_exclude_none=True)
def get_available_queue(
    page: int = 1,
    page_size: int = 10,
    search: Optional[str] = None,
    status: Optional[str] = None,
    status_filter: Optional[str] = None,
    priority: Optional[str] = None,
    customer_id: Optional[str] = None,
    assigned_group: Optional[str] = None,
    created_from: Optional[str] = None,
    created_to: Optional[str] = None,
    date_range: Optional[str] = None,
    sort_field: str = "created_at",
    sort_order: str = "desc",
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    query = _build_available_queue_query(
        db=db,
        current_user=current_user,
        customer_id=customer_id,
        assigned_group=assigned_group,
        status=status,
        status_filter=status_filter,
        priority=priority,
        search=search,
        created_from=created_from,
        created_to=created_to,
        date_range=date_range,
    )
    total_count = query.count()
    total_pages = math.ceil(total_count / page_size) if page_size > 0 else 1

    sort_col = getattr(Ticket, sort_field, Ticket.created_at)
    order_fn = desc if sort_order.lower() == "desc" else asc
    query = query.order_by(order_fn(sort_col))

    skip = max(0, (page - 1) * page_size)
    tickets = query.offset(skip).limit(page_size).all()
    response_items = _build_incident_responses_list(db, tickets, current_user)

    return PaginatedIncidentResponse(
        items=response_items,
        total_count=total_count,
        total_pages=total_pages,
        current_page=page,
        page_size=page_size
    )


@router.get("/my", response_model=PaginatedIncidentResponse, response_model_exclude_none=True)
def get_my_queue(
    page: int = 1,
    page_size: int = 10,
    search: Optional[str] = None,
    status: Optional[str] = None,
    priority: Optional[str] = None,
    category: Optional[str] = None,
    sla: Optional[str] = None,
    created_from: Optional[str] = None,
    created_to: Optional[str] = None,
    date_range: Optional[str] = None,
    sort_field: str = "updated_at",
    sort_order: str = "desc",
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    """Get My Work Queue (tickets assigned directly to current user) with pagination."""
    if not _is_queue_authorized(db, current_user):
        raise HTTPException(
            status_code=403,
            detail="Access Denied: End Users do not have permission to access support queues."
        )



    query = db.query(Ticket).filter(
        Ticket.is_deleted == False,
        Ticket.assigned_to_id == current_user.id
    )

    if status and status.lower() in ["closed", "cancelled"]:
        query = query.filter(Ticket.status == status)
    elif status == "all_with_resolved":
        pass
    elif status and status.lower() not in ["all", "active"]:
        query = query.filter(Ticket.status == status)
    else:
        # Default view (All Active Statuses): include Resolved tickets (exclude only Closed & Cancelled)
        query = query.filter(~Ticket.status.in_(["Closed", "Cancelled"]))

    if category and category != "all":
        query = query.filter(Ticket.category == category)
    query = _apply_created_date_filter(query, Ticket.created_at, created_from, created_to, date_range)

    now_utc = datetime.utcnow()
    if sla == "response_breached":
        query = query.filter(
            Ticket.assigned_to_id.is_(None),
            ~Ticket.status.in_(["In Progress", "Work In Progress", "Waiting for Customer", "Pending Customer", "Pending Vendor", "On Hold", "Resolved", "Closed", "Cancelled"]),
            or_(
                and_(
                    Ticket.acknowledged_at.is_(None),
                    Ticket.accepted_at.is_(None),
                    or_(
                        Ticket.response_breached == True,
                        and_(
                            Ticket.response_sla_due.isnot(None),
                            Ticket.response_sla_due <= now_utc
                        ),
                        and_(
                            Ticket.response_sla_due.is_(None),
                            Ticket.created_at <= now_utc - timedelta(minutes=60)
                        )
                    )
                ),
                and_(
                    Ticket.response_sla_due.isnot(None),
                    func.coalesce(Ticket.acknowledged_at, Ticket.accepted_at) > Ticket.response_sla_due
                )
            )
        )
    elif sla in ["resolution_breached", "breached"]:
        query = query.filter(
            ~Ticket.status.in_(["Resolved", "Closed", "Cancelled", "On Hold", "Paused", "Waiting for Customer", "Pending Customer", "Pending Vendor"]),
            or_(Ticket.sla_paused == False, Ticket.sla_paused.is_(None)),
            or_(
                Ticket.resolution_breached == True,
                and_(
                    Ticket.resolution_sla_due.isnot(None),
                    Ticket.resolution_sla_due <= now_utc
                ),
                and_(
                    Ticket.resolution_sla_due.is_(None),
                    Ticket.created_at <= now_utc - timedelta(minutes=120)
                )
            )
        )

    if search and search.strip():
        s = f"%{search.strip()}%"
        assigned_user_subq = db.query(User.id).filter(
            or_(
                User.full_name.ilike(s),
                User.email.ilike(s)
            )
        ).scalar_subquery()
        query = query.filter(
            or_(
                Ticket.ticket_number.ilike(s),
                Ticket.title.ilike(s),
                Ticket.description.ilike(s),
                Ticket.assigned_group.ilike(s),
                Ticket.customer_name.ilike(s),
                Ticket.category.ilike(s),
                Ticket.assigned_to_id.in_(assigned_user_subq)
            )
        )
    if priority and priority != "all":
        pri_clean = priority.strip()
        pri_code = pri_clean.split(" ")[0].upper()
        if pri_code in ["P1", "P2", "P3", "P4"]:
            query = query.filter(or_(Ticket.priority == pri_clean, Ticket.priority.ilike(f"{pri_code}%")))
        else:
            query = query.filter(Ticket.priority.ilike(pri_clean))

    total_count = query.with_entities(func.count(func.distinct(Ticket.id))).scalar() or 0
    total_pages = math.ceil(total_count / page_size) if page_size > 0 else 1

    sort_col = getattr(Ticket, sort_field, Ticket.updated_at)
    order_fn = desc if sort_order.lower() == "desc" else asc
    query = query.order_by(order_fn(sort_col))

    skip = max(0, (page - 1) * page_size)
    tickets = query.offset(skip).limit(page_size).all()
    response_items = _build_incident_responses_list(db, tickets, current_user)

    return PaginatedIncidentResponse(
        items=response_items,
        total_count=total_count,
        total_pages=total_pages,
        current_page=page,
        page_size=page_size
    )


@router.get("/team", response_model=PaginatedIncidentResponse, response_model_exclude_none=True)
def get_team_queue(
    page: int = 1,
    page_size: int = 10,
    search: Optional[str] = None,
    status: Optional[str] = None,
    priority: Optional[str] = None,
    category: Optional[str] = None,
    customer: Optional[str] = None,
    assignment_group_name: Optional[str] = None,
    sla: Optional[str] = None,
    assignment_group_id: Optional[str] = None,
    assigned_to_id: Optional[str] = None,
    unassigned_only: bool = False,
    created_from: Optional[str] = None,
    created_to: Optional[str] = None,
    date_range: Optional[str] = None,
    sort_field: str = "created_at",
    sort_order: str = "desc",
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    """Get Team Queue for the engineer's or manager's Assignment Group(s) with pagination and engineer filtering."""
    if not _is_queue_authorized(db, current_user):
        raise HTTPException(
            status_code=403,
            detail="Access Denied: End Users do not have permission to access support queues."
        )



    query = db.query(Ticket).filter(
        Ticket.is_deleted == False
    )
    query = _apply_created_date_filter(query, Ticket.created_at, created_from, created_to, date_range)

    # --- TENANT ISOLATION ---
    if current_user.customer_id:
        query = query.filter(Ticket.customer_id == current_user.customer_id)
        if current_user.msp_id:
            query = query.filter(Ticket.msp_id == current_user.msp_id)
    elif current_user.msp_id:
        query = query.filter(Ticket.msp_id == current_user.msp_id)
    else:
        query = query.filter(Ticket.id == None)

    if unassigned_only or (status and status.lower() == "unassigned"):
        query = query.filter(
            ~Ticket.status.in_(["Closed", "Cancelled"]),
            Ticket.assigned_to_id.is_(None)
        )
    elif status and status.lower() in ["closed", "cancelled"]:
        query = query.filter(Ticket.status == status)
    elif status == "all_with_resolved":
        pass
    elif status and status.lower() not in ["all", "active"]:
        query = query.filter(Ticket.status == status)
    else:
        # Default active work queue: NEVER show Closed or Cancelled tickets
        query = query.filter(~Ticket.status.in_(["Closed", "Cancelled"]))

    _cust_id = getattr(current_user, "customer_id", None)
    is_msp_staff = not bool(_cust_id) and bool(getattr(current_user, "msp_id", None))

    # ─── GLOBAL OWNERSHIP GATE (MSP Staff vs Customer Staff) ───
    if is_msp_staff:
        msp_groups_q = db.query(AssignmentGroup).filter(
            or_(
                AssignmentGroup.owner_type == "MSP",
                AssignmentGroup.customer_id.is_(None)
            ),
            AssignmentGroup.is_active == True,
            AssignmentGroup.is_deleted == False
        )
        if current_user.msp_id:
            msp_groups_q = msp_groups_q.filter(AssignmentGroup.msp_id == current_user.msp_id)
        msp_groups = msp_groups_q.all()
        msp_group_ids = [g.id for g in msp_groups]
        msp_group_names = [g.name for g in msp_groups]

        query = query.filter(
            or_(
                Ticket.waiting_for_msp == True,
                Ticket.status == "Pending MSP",
                Ticket.assigned_group == "Pending MSP",
                Ticket.customer_id.is_(None),
                Ticket.support_team_available == False,
                Ticket.assignment_group_id.in_(msp_group_ids) if msp_group_ids else False,
                Ticket.assigned_group.in_(msp_group_names) if msp_group_names else False
            )
        )
        # Strict guarantee: Never show tickets from customers that have an internal support team unless escalated to MSP
        query = query.filter(
            ~and_(
                Ticket.customer_id.isnot(None),
                Ticket.support_team_available == True,
                or_(Ticket.waiting_for_msp == False, Ticket.waiting_for_msp.is_(None)),
                Ticket.status != "Pending MSP",
                ~Ticket.assignment_group_id.in_(msp_group_ids) if msp_group_ids else True
            )
        )
    else:
        # Customer staff / admin: exclude tickets escalated to MSP
        query = query.filter(
            Ticket.status.notin_(["Pending MSP", "Escalated to MSP", "Escalated"]),
            Ticket.assigned_group != "Pending MSP",
            or_(Ticket.waiting_for_msp == False, Ticket.waiting_for_msp.is_(None)),
            or_(~Ticket.current_owner.ilike("%MSP%"), Ticket.current_owner.is_(None))
        )

    # ─── TEAM QUEUE GROUP FILTERING & ROLE VISIBILITY ───
    managed_groups = hierarchy_service.get_managed_assignment_groups(db, current_user.id)
    managed_group_ids = [g.id for g in managed_groups]

    agent_groups = assignment_group_repo.get_user_groups(db, current_user.id)
    agent_group_ids = [g.id for g in agent_groups if g and g.id]
    agent_group_names = [g.name for g in agent_groups if g and g.name]
    if current_user.assignment_group_id and current_user.assignment_group_id not in agent_group_ids:
        agent_group_ids.append(current_user.assignment_group_id)
        ag_rec = db.query(AssignmentGroup).filter(AssignmentGroup.id == current_user.assignment_group_id, AssignmentGroup.is_deleted == False).first()
        if ag_rec and ag_rec.name and ag_rec.name not in agent_group_names:
            agent_group_names.append(ag_rec.name)

    user_role = (current_user.role or "").lower()
    support_level = (getattr(current_user, "support_level", "") or "").lower()
    is_admin = (
        current_user.is_superuser or
        user_role in ["admin", "administrator", "msp_admin", "customer_admin", "super_admin", "customeradmin", "mspadmin"]
    )
    # Check if user is genuinely a Manager (role=manager, manager in support_level, listed in GroupManager, or has direct reports)
    has_managed_groups = db.query(GroupManager.id).filter(GroupManager.manager_id == current_user.id).first() is not None
    has_direct_reports = db.query(User.id).filter(User.reports_to_user_id == current_user.id).first() is not None
    is_manager = not is_admin and (
        user_role in ["manager", "incident_manager", "problem_manager", "msp_manager", "incidentmanager", "problemmanager"] or
        "manager" in user_role or
        "manager" in support_level or
        has_managed_groups or
        has_direct_reports
    )

    if assignment_group_id and assignment_group_id != "all":
        # Specific team queue selected: filter directly by assignment group strictly within tenant
        group_q = db.query(AssignmentGroup).filter(
            AssignmentGroup.id == assignment_group_id,
            AssignmentGroup.is_deleted == False
        )
        if current_user.customer_id:
            group_q = group_q.filter(AssignmentGroup.customer_id == current_user.customer_id)
        elif current_user.msp_id and not current_user.is_superuser:
            group_q = group_q.filter(AssignmentGroup.msp_id == current_user.msp_id)
        group_obj = group_q.first()
        if group_obj:
            # RBAC enforcement:
            # Rule 8: Managers should only see groups they are authorized to manage
            if is_manager and not is_admin and group_obj.id not in managed_group_ids:
                query = query.filter(Ticket.id == None)
            # Rule 9: Agents should only see groups they belong to and are authorized to access
            elif not is_manager and not is_admin and group_obj.id not in agent_group_ids:
                query = query.filter(Ticket.id == None)
            else:
                match_conditions = [
                    Ticket.assignment_group_id == group_obj.id,
                    and_(
                        Ticket.assignment_group_id.is_(None),
                        func.lower(Ticket.assigned_group) == func.lower(group_obj.name),
                        Ticket.customer_id == group_obj.customer_id if group_obj.customer_id else Ticket.customer_id.is_(None)
                    )
                ]
                query = query.filter(or_(*match_conditions))
        else:
            query = query.filter(Ticket.id == None)
    else:
        # All Teams Queue view
        if is_manager and not is_admin:
            # Managers must only see groups explicitly assigned to them (do not consider agent-group membership)
            all_group_ids = managed_group_ids
            managed_names = [g.name for g in managed_groups if g and g.name]
            if all_group_ids:
                group_conditions = [
                    Ticket.assignment_group_id.in_(all_group_ids),
                    and_(
                        Ticket.assignment_group_id.is_(None),
                        Ticket.assigned_group.in_(managed_names)
                    )
                ]
                query = query.filter(or_(*group_conditions))
            else:
                query = query.filter(Ticket.id.is_(None))
        elif is_admin:
            pass
        else:
            # Regular agent: view tickets belonging to their agent member groups
            if agent_group_ids:
                group_conditions = [
                    Ticket.assignment_group_id.in_(agent_group_ids),
                    and_(
                        Ticket.assignment_group_id.is_(None),
                        Ticket.assigned_group.in_(agent_group_names)
                    )
                ]
                query = query.filter(or_(*group_conditions))
            else:
                query = query.filter(Ticket.id.is_(None))

    # 3. Engineer filter (Specific Engineer vs Unassigned Only)
    if unassigned_only:
        query = query.filter(Ticket.assigned_to_id.is_(None))
    elif assigned_to_id and assigned_to_id != "all":
        try:
            target_eng_id = UUID(assigned_to_id)
            query = query.filter(Ticket.assigned_to_id == target_eng_id)
        except ValueError:
            pass

    if customer and customer != "all":
        if customer == "msp_internal":
            query = query.filter(Ticket.customer_id.is_(None))
        else:
            query = query.filter(Ticket.customer_name.ilike(f"%{customer}%"))

    if assignment_group_name and assignment_group_name != "all":
        ag_matched = db.query(AssignmentGroup).filter(
            func.lower(AssignmentGroup.name) == func.lower(assignment_group_name),
            AssignmentGroup.is_deleted == False
        )
        if current_user.customer_id:
            ag_matched = ag_matched.filter(AssignmentGroup.customer_id == current_user.customer_id)
        elif current_user.msp_id and not current_user.is_superuser:
            ag_matched = ag_matched.filter(AssignmentGroup.msp_id == current_user.msp_id)
        ag_obj = ag_matched.first()
        if ag_obj:
            if is_manager and not is_admin and ag_obj.id not in managed_group_ids:
                query = query.filter(Ticket.id == None)
            elif not is_manager and not is_admin and ag_obj.id not in agent_group_ids:
                query = query.filter(Ticket.id == None)
            else:
                query = query.filter(
                    or_(
                        Ticket.assignment_group_id == ag_obj.id,
                        and_(
                            Ticket.assignment_group_id.is_(None),
                            func.lower(Ticket.assigned_group) == func.lower(ag_obj.name)
                        )
                    )
                )
        else:
            query = query.filter(Ticket.id == None)

    if category and category != "all":
        query = query.filter(Ticket.category == category)
    query = _apply_created_date_filter(query, Ticket.created_at, created_from, created_to, date_range)

    now_utc = datetime.utcnow()
    if sla == "response_breached":
        query = query.filter(
            ~Ticket.status.in_(["Closed", "Cancelled"]),
            or_(
                Ticket.response_breached == True,
                and_(
                    Ticket.response_sla_due.isnot(None),
                    Ticket.response_sla_due <= now_utc,
                    Ticket.acknowledged_at.is_(None),
                    Ticket.accepted_at.is_(None),
                    Ticket.assigned_to_id.is_(None),
                    ~Ticket.status.in_(["In Progress", "Work In Progress", "Waiting for Customer", "Pending Customer", "Pending Vendor", "On Hold", "Resolved"])
                ),
                and_(
                    Ticket.response_sla_due.isnot(None),
                    func.coalesce(Ticket.acknowledged_at, Ticket.accepted_at) > Ticket.response_sla_due
                )
            )
        )
    elif sla in ["resolution_breached", "breached"]:
        query = query.filter(
            ~Ticket.status.in_(["Resolved", "Closed", "Cancelled", "On Hold", "Paused", "Waiting for Customer", "Pending Customer", "Pending Vendor"]),
            or_(Ticket.sla_paused == False, Ticket.sla_paused.is_(None)),
            or_(
                Ticket.resolution_breached == True,
                and_(
                    Ticket.resolution_sla_due.isnot(None),
                    Ticket.resolution_sla_due <= now_utc
                ),
                and_(
                    Ticket.resolution_sla_due.is_(None),
                    Ticket.created_at <= now_utc - timedelta(minutes=120)
                )
            )
        )

    if search and search.strip():
        s = f"%{search.strip()}%"
        assigned_user_subq = db.query(User.id).filter(
            or_(
                User.full_name.ilike(s),
                User.email.ilike(s)
            )
        ).scalar_subquery()
        query = query.filter(
            or_(
                Ticket.ticket_number.ilike(s),
                Ticket.title.ilike(s),
                Ticket.description.ilike(s),
                Ticket.assigned_group.ilike(s),
                Ticket.customer_name.ilike(s),
                Ticket.category.ilike(s),
                Ticket.assigned_to_id.in_(assigned_user_subq)
            )
        )
    if priority and priority != "all":
        pri_clean = priority.strip()
        pri_code = pri_clean.split(" ")[0].upper()
        if pri_code in ["P1", "P2", "P3", "P4"]:
            query = query.filter(or_(Ticket.priority == pri_clean, Ticket.priority.ilike(f"{pri_code}%")))
        else:
            query = query.filter(Ticket.priority.ilike(pri_clean))

    total_count = query.with_entities(func.count(func.distinct(Ticket.id))).scalar() or 0
    total_pages = math.ceil(total_count / page_size) if page_size > 0 else 1

    sort_col = getattr(Ticket, sort_field, Ticket.created_at)
    order_fn = desc if sort_order.lower() == "desc" else asc
    query = query.order_by(order_fn(sort_col))

    skip = max(0, (page - 1) * page_size)
    tickets = query.offset(skip).limit(page_size).all()
    response_items = _build_incident_responses_list(db, tickets, current_user)

    return PaginatedIncidentResponse(
        items=response_items,
        total_count=total_count,
        total_pages=total_pages,
        current_page=page,
        page_size=page_size
    )
