import csv
import io
import math
from fastapi import APIRouter, Depends, HTTPException, Query, status
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session
from sqlalchemy import or_, and_, desc, asc, func
from typing import List, Optional
from datetime import datetime, timedelta
from uuid import UUID

from app.api.deps import get_db, get_current_active_user
from app.models.user import User
from app.models.ticket import Ticket
from app.models.assignment_group import GroupMember, GroupManager
from app.modules.incident.schemas import IncidentResponse, PaginatedIncidentResponse
from app.modules.incident.api import _build_incident_response, _build_incident_responses_list
from app.modules.assignment_group.hierarchy_service import hierarchy_service
from app.modules.incident.repository import incident_repo

router = APIRouter()

def _apply_role_closed_filter(query, current_user: User, db: Session):
    """Apply strict organizational hierarchy role filters for closed incidents:
    - MSP / Super Admin / Customer Admin: All closed incidents within tenant.
    - Support Manager: Closed incidents for teams under management control / assigned to / created by manager or team members.
    - Agent (L1, L2, L3, Agent): Closed incidents for assigned team(s) / assigned to / created by agent.
    - End User / Employee: Particular closed incidents submitted or requested for him.
    """
    user_role = (current_user.role or "end_user").lower()
    support_level = (getattr(current_user, "support_level", "") or "").lower()

    # True MSP staff: has msp_id with NO customer_id
    _msp_id = getattr(current_user, "msp_id", None)
    _cust_id = getattr(current_user, "customer_id", None)
    is_pure_msp_staff = bool(
        user_role in ["msp_admin"] or
        (bool(_msp_id) and not bool(_cust_id))
    )

    is_admin = (
        getattr(current_user, "is_superuser", False) or
        getattr(current_user, "is_primary_admin", False) or
        "admin" in user_role or
        is_pure_msp_staff
    )
    has_managed_groups = db.query(GroupManager.id).filter(
        GroupManager.manager_id == current_user.id,
        GroupManager.is_deleted == False
    ).first() is not None
    has_direct_reports = db.query(User.id).filter(
        User.reports_to_user_id == current_user.id,
        User.is_deleted == False
    ).first() is not None
    is_manager = not is_admin and (
        "manager" in user_role or
        "lead" in user_role or
        has_managed_groups or
        has_direct_reports
    )
    has_group_membership = (
        bool(current_user.assignment_group_id) or
        bool(getattr(current_user, "problem_assignment_group_id", None)) or
        db.query(GroupMember.id).filter(
            GroupMember.user_id == current_user.id,
            GroupMember.is_deleted == False
        ).first() is not None
    )
    is_agent = not is_admin and not is_manager and (
        has_group_membership or
        user_role.startswith("incident_agent_") or
        user_role.startswith("problem_agent_") or
        any(x in user_role for x in ("agent", "engineer", "technician", "servicedesk", "support", "tier", "l1", "l2", "l3")) or
        any(x in support_level for x in ("l1", "l2", "l3", "agent", "engineer", "technician"))
    )

    # ── CLOSED INCIDENT OWNERSHIP FILTER ──────────────────────────────────────
    # MSP staff MUST NOT see customer-only closed incidents (closed by customer staff, never escalated to MSP).
    # MSP staff see ONLY incidents escalated to MSP or handled/closed by MSP.
    if is_pure_msp_staff:
        from app.models.assignment_group import AssignmentGroup
        from app.models.user import User as UserModel

        msp_group_ids = [g.id for g in db.query(AssignmentGroup.id).filter(AssignmentGroup.owner_type == "MSP", AssignmentGroup.msp_id == current_user.msp_id, AssignmentGroup.is_deleted == False).all()] if current_user.msp_id else [g.id for g in db.query(AssignmentGroup.id).filter(AssignmentGroup.owner_type == "MSP", AssignmentGroup.is_deleted == False).all()]
        msp_user_ids = [u.id for u in db.query(UserModel.id).filter(UserModel.customer_id.is_(None), UserModel.msp_id == current_user.msp_id).all()] if current_user.msp_id else [u.id for u in db.query(UserModel.id).filter(UserModel.customer_id.is_(None)).all()]

        msp_handled_conditions = [
            Ticket.waiting_for_msp == True,
            Ticket.status == "Pending MSP",
        ]
        if msp_group_ids:
            msp_handled_conditions.append(Ticket.assignment_group_id.in_(msp_group_ids))
        if msp_user_ids:
            msp_handled_conditions.append(Ticket.assigned_to_id.in_(msp_user_ids))
            msp_handled_conditions.append(Ticket.closed_by.in_(msp_user_ids))
            msp_handled_conditions.append(Ticket.resolved_by.in_(msp_user_ids))

        query = query.filter(or_(*msp_handled_conditions))

    if is_admin:
        # Admins see closed tickets within their tenant (handled by Tenant Isolation)
        pass
    elif is_manager:
        # Manager sees closed tickets under managed assignment groups OR assigned to/created by team members/manager
        managed_group_ids = hierarchy_service.get_managed_assignment_group_ids(db, current_user.id)
        if current_user.assignment_group_id and current_user.assignment_group_id not in managed_group_ids:
            managed_group_ids.append(current_user.assignment_group_id)

        team_user_ids = {current_user.id}
        if managed_group_ids:
            members = db.query(GroupMember.user_id).filter(GroupMember.group_id.in_(managed_group_ids)).all()
            for m in members:
                uid = m[0] if isinstance(m, tuple) else getattr(m, "user_id", None)
                if uid:
                    team_user_ids.add(uid)

        reports = db.query(User.id).filter(User.reports_to_user_id == current_user.id).all()
        for r in reports:
            uid = r[0] if isinstance(r, tuple) else getattr(r, "id", None)
            if uid:
                team_user_ids.add(uid)

        team_user_ids_list = list(team_user_ids)

        conditions = [
            Ticket.assigned_to_id.in_(team_user_ids_list),
            Ticket.created_by_user_id.in_(team_user_ids_list),
            Ticket.requester_id.in_(team_user_ids_list),
            Ticket.requested_for_user_id.in_(team_user_ids_list)
        ]
        if managed_group_ids:
            conditions.append(Ticket.assignment_group_id.in_(managed_group_ids))

        query = query.filter(or_(*conditions))
    elif is_agent:
        # Agent sees closed tickets for assigned team(s) OR assigned to/created by agent
        agent_group_ids = []
        if current_user.assignment_group_id:
            agent_group_ids.append(current_user.assignment_group_id)

        member_groups = db.query(GroupMember.group_id).filter(GroupMember.user_id == current_user.id).all()
        for mg in member_groups:
            gid = mg[0] if isinstance(mg, tuple) else getattr(mg, "group_id", None)
            if gid and gid not in agent_group_ids:
                agent_group_ids.append(gid)

        conditions = [
            Ticket.assigned_to_id == current_user.id,
            Ticket.created_by_user_id == current_user.id,
            Ticket.requester_id == current_user.id,
            Ticket.requested_for_user_id == current_user.id
        ]
        if agent_group_ids:
            conditions.append(Ticket.assignment_group_id.in_(agent_group_ids))

        query = query.filter(or_(*conditions))
    else:
        # End Users / Employees — show only their own submitted / requested tickets
        query = query.filter(
            or_(
                Ticket.requester_id == current_user.id,
                Ticket.requested_for_user_id == current_user.id,
                Ticket.created_by_user_id == current_user.id,
            )
        )

    return query


@router.get("", response_model=PaginatedIncidentResponse, response_model_exclude_none=True)
@router.get("/", response_model=PaginatedIncidentResponse, response_model_exclude_none=True)
def get_closed_incidents(
    page: int = 1,
    page_size: int = 10,
    search: Optional[str] = None,
    group_id: Optional[str] = None,
    engineer_id: Optional[str] = None,
    category: Optional[str] = None,
    priority: Optional[str] = None,
    sla_status: Optional[str] = None,
    date_range: Optional[str] = None,
    customer_id: Optional[str] = None,
    closed_date: Optional[str] = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    """Retrieve closed incidents module records adhering to strict role-based visibility."""

    query = db.query(Ticket).filter(
        Ticket.is_deleted == False,
        Ticket.status.in_(["Closed", "Cancelled"])
    )

    # --- TENANT ISOLATION ---
    if current_user.customer_id:
        query = query.filter(Ticket.customer_id == current_user.customer_id)
    elif current_user.msp_id:
        query = query.filter(Ticket.msp_id == current_user.msp_id)
    else:
        query = query.filter(Ticket.id == None)

    # Customer Filter (For MSP Admin or filter selection)
    if customer_id and customer_id != "all":
        if customer_id in ("msp_internal", "internal"):
            query = query.filter(Ticket.customer_id.is_(None))
        else:
            try:
                query = query.filter(Ticket.customer_id == UUID(customer_id))
            except ValueError:
                from app.models.customer import Customer
                c_match = db.query(Customer.id).filter(
                    (Customer.name.ilike(customer_id.strip())) | (Customer.code.ilike(customer_id.strip()))
                ).first()
                if c_match:
                    query = query.filter(Ticket.customer_id == c_match[0])
                else:
                    query = query.filter(Ticket.id == None)

    # Apply role scoping
    query = _apply_role_closed_filter(query, current_user, db)

    # Secondary Filters
    if group_id and group_id != "all":
        try:
            query = query.filter(Ticket.assignment_group_id == UUID(group_id))
        except ValueError:
            pass

    if engineer_id and engineer_id != "all":
        try:
            query = query.filter(Ticket.assigned_to_id == UUID(engineer_id))
        except ValueError:
            pass

    if category and category != "all":
        query = query.filter(Ticket.category == category)

    if priority and priority != "all":
        p_clean = priority.split("-")[0].strip()
        query = query.filter(or_(Ticket.priority == priority, Ticket.priority.ilike(f"{p_clean}%"), Ticket.priority.ilike(f"%{priority}%")))

    if sla_status and sla_status != "all":
        if sla_status == "breached":
            query = query.filter(or_(Ticket.resolution_breached == True, Ticket.response_breached == True))
        elif sla_status == "met":
            query = query.filter(and_(Ticket.resolution_breached == False, Ticket.response_breached == False))
        elif sla_status == "response_breached":
            query = query.filter(Ticket.response_breached == True)
        elif sla_status == "resolution_breached":
            query = query.filter(Ticket.resolution_breached == True)

    if closed_date:
        c_start, c_end = incident_repo.parse_date_filter_range(closed_date)
        close_expr = func.coalesce(Ticket.closed_at, Ticket.resolved_at, Ticket.updated_at)
        if c_start and c_end:
            query = query.filter(close_expr >= c_start, close_expr <= c_end)
        else:
            query = query.filter(func.date(close_expr) == closed_date)

    if date_range and date_range != "All":
        now_utc = datetime.utcnow()
        if date_range == "Today":
            start_date = now_utc.replace(hour=0, minute=0, second=0, microsecond=0)
            query = query.filter(Ticket.closed_at >= start_date)
        elif date_range == "This Week":
            start_date = now_utc - timedelta(days=now_utc.weekday())
            start_date = start_date.replace(hour=0, minute=0, second=0, microsecond=0)
            query = query.filter(Ticket.closed_at >= start_date)
        elif date_range == "This Month":
            start_date = now_utc.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
            query = query.filter(Ticket.closed_at >= start_date)

    if search and search.strip():
        search_term = f"%{search.strip()}%"
        assigned_user_subq = db.query(User.id).filter(
            or_(
                User.full_name.ilike(search_term),
                User.email.ilike(search_term)
            )
        ).scalar_subquery()
        query = query.filter(
            or_(
                Ticket.ticket_number.ilike(search_term),
                Ticket.title.ilike(search_term),
                Ticket.description.ilike(search_term),
                Ticket.assigned_group.ilike(search_term),
                Ticket.customer_name.ilike(search_term),
                Ticket.category.ilike(search_term),
                Ticket.assigned_to_id.in_(assigned_user_subq)
            )
        )

    total_count = query.count()
    total_pages = math.ceil(total_count / page_size) if page_size > 0 else 1

    items = query.order_by(desc(Ticket.closed_at)).offset((page - 1) * page_size).limit(page_size).all()
    incidents_list = _build_incident_responses_list(db, items, current_user)

    return PaginatedIncidentResponse(
        items=incidents_list,
        total_count=total_count,
        total_pages=total_pages,
        current_page=page,
        page_size=page_size
    )


@router.get("/export")
def export_closed_incidents(
    search: Optional[str] = None,
    group_id: Optional[str] = None,
    engineer_id: Optional[str] = None,
    category: Optional[str] = None,
    priority: Optional[str] = None,
    sla_status: Optional[str] = None,
    date_range: Optional[str] = None,
    customer_id: Optional[str] = None,
    closed_date: Optional[str] = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    """Export filtered closed incidents as CSV dataset."""
    query = db.query(Ticket).filter(
        Ticket.is_deleted == False,
        Ticket.status.in_(["Closed", "Cancelled"])
    )

    # --- TENANT ISOLATION ---
    if current_user.customer_id:
        query = query.filter(Ticket.customer_id == current_user.customer_id)
    elif current_user.msp_id:
        query = query.filter(Ticket.msp_id == current_user.msp_id)
    else:
        query = query.filter(Ticket.id == None)

    # Customer Filter (For MSP Admin or filter selection)
    if customer_id and customer_id != "all":
        if customer_id in ("msp_internal", "internal"):
            query = query.filter(Ticket.customer_id.is_(None))
        else:
            try:
                query = query.filter(Ticket.customer_id == UUID(customer_id))
            except ValueError:
                from app.models.customer import Customer
                c_match = db.query(Customer.id).filter(
                    (Customer.name.ilike(customer_id.strip())) | (Customer.code.ilike(customer_id.strip()))
                ).first()
                if c_match:
                    query = query.filter(Ticket.customer_id == c_match[0])
                else:
                    query = query.filter(Ticket.id == None)

    query = _apply_role_closed_filter(query, current_user, db)

    if group_id and group_id != "all":
        try:
            query = query.filter(Ticket.assignment_group_id == UUID(group_id))
        except ValueError:
            pass
    if engineer_id and engineer_id != "all":
        try:
            query = query.filter(Ticket.assigned_to_id == UUID(engineer_id))
        except ValueError:
            pass
    if category and category != "all":
        query = query.filter(Ticket.category == category)
    if priority and priority != "all":
        p_clean = priority.split("-")[0].strip()
        query = query.filter(or_(Ticket.priority == priority, Ticket.priority.ilike(f"{p_clean}%"), Ticket.priority.ilike(f"%{priority}%")))
    if sla_status and sla_status != "all":
        if sla_status == "breached":
            query = query.filter(or_(Ticket.resolution_breached == True, Ticket.response_breached == True))
        elif sla_status == "met":
            query = query.filter(and_(Ticket.resolution_breached == False, Ticket.response_breached == False))
        elif sla_status == "response_breached":
            query = query.filter(Ticket.response_breached == True)
        elif sla_status == "resolution_breached":
            query = query.filter(Ticket.resolution_breached == True)
    if closed_date:
        c_start, c_end = incident_repo.parse_date_filter_range(closed_date)
        close_expr = func.coalesce(Ticket.closed_at, Ticket.resolved_at, Ticket.updated_at)
        if c_start and c_end:
            query = query.filter(close_expr >= c_start, close_expr <= c_end)
        else:
            query = query.filter(func.date(close_expr) == closed_date)
    if search and search.strip():
        search_term = f"%{search.strip()}%"
        assigned_user_subq = db.query(User.id).filter(
            or_(
                User.full_name.ilike(search_term),
                User.email.ilike(search_term)
            )
        ).scalar_subquery()
        query = query.filter(
            or_(
                Ticket.ticket_number.ilike(search_term),
                Ticket.title.ilike(search_term),
                Ticket.description.ilike(search_term),
                Ticket.assigned_group.ilike(search_term),
                Ticket.customer_name.ilike(search_term),
                Ticket.category.ilike(search_term),
                Ticket.assigned_to_id.in_(assigned_user_subq)
            )
        )

    tickets = query.order_by(desc(Ticket.closed_at)).all()

    output = io.StringIO()
    writer = csv.writer(output)
    writer.writerow([
        "Incident Number", "Title", "Category", "Priority", "Status",
        "Assigned Group", "Assigned Engineer", "Closed Date", "Resolution Summary", "SLA Status"
    ])

    for t in tickets:
        sla_str = "Met"
        if t.resolution_breached or t.response_breached:
            sla_str = "Breached"

        closed_str = t.closed_at.strftime("%Y-%m-%d %H:%M:%S") if t.closed_at else ""

        writer.writerow([
            t.ticket_number,
            t.title,
            t.category or "",
            t.priority or "",
            t.status,
            t.assigned_group or "",
            t.assigned_to.full_name if t.assigned_to else "",
            closed_str,
            t.resolution_summary or "",
            sla_str
        ])

    output.seek(0)
    filename = f"Closed_Incidents_Report_{datetime.now().strftime('%Y%m%d_%H%M%S')}.csv"
    return StreamingResponse(
        iter([output.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": f"attachment; filename={filename}"}
    )


@router.post("/{ticket_id}/reopen", response_model=IncidentResponse, response_model_exclude_none=True)
def reopen_closed_incident(
    ticket_id: str,
    reopen_reason: Optional[str] = Query(None, description="Reason for reopening ticket"),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    """Reopen a closed incident ticket and return it to active queues."""
    ticket = db.query(Ticket).filter(Ticket.id == ticket_id, Ticket.is_deleted == False).first()
    if not ticket:
        raise HTTPException(status_code=404, detail="Incident ticket not found.")

    if current_user.customer_id and ticket.customer_id != current_user.customer_id:
        raise HTTPException(status_code=404, detail="Incident ticket not found.")
    if current_user.msp_id and ticket.msp_id and ticket.msp_id != current_user.msp_id:
        raise HTTPException(status_code=404, detail="Incident ticket not found.")

    if ticket.status not in ["Closed", "Resolved"]:
        raise HTTPException(status_code=400, detail="Only Closed or Resolved tickets can be reopened.")

    ticket.status = "Reopened"
    ticket.reopened_count = (ticket.reopened_count or 0) + 1
    ticket.reopened_at = datetime.utcnow()
    ticket.reopen_reason = reopen_reason or f"Reopened by {current_user.full_name or current_user.email}"

    db.add(ticket)
    db.commit()
    db.refresh(ticket)

    incident_repo.log_timeline(
        db, 
        ticket.id, 
        "Reopened", 
        f"Ticket reopened by {current_user.full_name or current_user.email}. Reason: {ticket.reopen_reason}",
        actor_id=current_user.id
    )
    incident_repo.log_audit(
        db, 
        "TICKET_REOPENED", 
        "Ticket", 
        ticket.id, 
        actor=current_user, 
        details=f"Reopened from closed module: {ticket.reopen_reason}"
    )

    return _build_incident_response(db, ticket, current_user)
