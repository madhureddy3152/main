from fastapi import APIRouter, Depends, HTTPException, status, UploadFile, File, Form, Query, Header, Request
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session
from typing import List, Optional, Dict, Any
from pydantic import BaseModel
from uuid import UUID
import os
import mimetypes
from app.api.deps import get_db, get_current_active_user, get_current_user_with_token_param, get_current_user_optional
from app.models.user import User
from app.models.organization import Organization
from app.models.site import Site
from app.models.ticket import Ticket, CustomerComment, WorkNote
from app.models.attachment import TicketAttachment
from app.models.assignment_group import AssignmentGroup, GroupManager
import math
from datetime import datetime, timedelta
from app.modules.incident.schemas import (
    IncidentCreate, IncidentUpdate, IncidentResponse, PaginatedIncidentResponse, RequesterInfoResponse,
    WorkNoteCreate, WorkNoteResponse, TicketAssignRequest, TicketEscalateRequest,
    TicketTransferRequest, TicketRequestInfoRequest, TicketHoldRequest,
    TicketResolveRequest, TicketCloseRequest, TicketCommentCreate, TicketCommentResponse,
    TicketAttachmentResponse, TicketTimelineResponse, BulkTicketAssignRequest, TicketReopenRequest,
    SLADetailResponse
)
from app.modules.incident.service import (
    incident_service, is_msp_user, is_customer_admin_of_ticket,
    is_ticket_msp_escalated, is_ticket_requester_or_creator
)
from app.modules.incident.repository import incident_repo
from app.modules.integration.service import integration_service
from app.modules.integration.schemas import (
    IncidentStatusResponse, ExternalIncidentUpdateRequest, ExternalCommentCreateRequest
)
router = APIRouter()

def _format_hhmmss(seconds: int) -> str:
    abs_sec = abs(seconds)
    h = abs_sec // 3600
    m = (abs_sec % 3600) // 60
    s = abs_sec % 60
    return f"{h:02d}:{m:02d}:{s:02d}"

def _format_completed_mins(minutes: int) -> str:
    h = minutes // 60
    m = minutes % 60
    if h > 0:
        return f"{h}h {m}m" if m > 0 else f"{h}h"
    return f"{m}m"

def _calculate_ticket_slas(incident, db: Optional[Session] = None, cache: Optional[dict] = None):
    now_utc = datetime.utcnow()
    
    # SLA state is governed strictly by the incident's own persisted SLA targets (created/escalated at runtime).
    # Configuration changes take effect only for next incidents; existing incidents are never retroactively modified.

    is_escalated_to_msp = bool(
        incident.customer_id is not None and (
            getattr(incident, "waiting_for_msp", False) or 
            getattr(incident, "status", None) in ["Pending MSP", "Escalated to MSP", "Escalated"] or
            str(getattr(incident, "current_owner", "") or "").startswith("MSP") or
            not getattr(incident, "support_team_available", True) or
            getattr(incident, "assigned_group", None) == "Pending MSP"
        )
    )
    
    resp_sla_start = getattr(incident, "response_sla_start", None) or (getattr(incident, "escalated_at", None) if is_escalated_to_msp else None) or incident.created_at or now_utc
    res_sla_start = getattr(incident, "resolution_sla_start", None) or (getattr(incident, "escalated_at", None) if is_escalated_to_msp else None) or getattr(incident, "response_sla_start", None) or incident.created_at or now_utc
    sla_start = resp_sla_start

    resp_due = getattr(incident, "response_sla_due", None)
    res_due = getattr(incident, "resolution_sla_due", None)

    # If the incident does not have SLA due dates (e.g. MSP internal ticket with no SLA, or created without SLA),
    # it has NO active SLA timer. Existing/old incidents must NEVER be modified retroactively or backfilled.
    if not resp_due and not res_due:
        return None, None, None, sla_start, 0

    sla_policy = None
    sla_by_id = cache.setdefault("sla_by_id", {}) if cache is not None else {}

    inc_sla_id = getattr(incident, "sla_id", None)
    if inc_sla_id and db is not None:
        if inc_sla_id in sla_by_id:
            sla_policy = sla_by_id[inc_sla_id]
        else:
            from app.models.sla import SLA
            sla_policy = db.query(SLA).filter(SLA.id == inc_sla_id).first()
            sla_by_id[inc_sla_id] = sla_policy

    paused_sec = getattr(incident, "total_paused_seconds", 0) or 0
    is_on_hold = bool(
        getattr(incident, "sla_paused", False)
        or incident.status in ["On Hold", "Waiting for Customer", "Pending Customer", "Pending Vendor"]
    )

    # 1. INITIAL RESPONSE SLA
    response_sla = None
    if resp_due and sla_start:
        resp_target_sec = max(1, int((resp_due - sla_start).total_seconds()))
        ack_time = getattr(incident, "accepted_at", None) or getattr(incident, "acknowledged_at", None)
        has_agent_assigned = bool(getattr(incident, "assigned_to_id", None) or getattr(incident, "assigned_to_name", None))
        is_in_progress_or_beyond = incident.status in [
            "Assigned", "In Progress", "Work In Progress", "Waiting for Customer",
            "Pending Customer", "Pending Vendor", "On Hold", "Resolved", "Closed"
        ]

        if is_escalated_to_msp:
            if ack_time and sla_start and ack_time <= sla_start:
                ack_time = None

        is_breached_flag = getattr(incident, "response_breached", False)
        is_responded = bool(ack_time or has_agent_assigned or is_in_progress_or_beyond)
        if is_breached_flag:
            if is_responded:
                effective_time = (
                    ack_time
                    or getattr(incident, "resolved_at", None)
                    or getattr(incident, "closed_at", None)
                    or getattr(incident, "group_assigned_at", None)
                    or getattr(incident, "updated_at", None)
                    or now_utc
                )
            else:
                effective_time = now_utc
            dur_sec = max(0, int((effective_time - sla_start).total_seconds()) - paused_sec)
            breached_sec = max(1, dur_sec - resp_target_sec)
            response_sla = SLADetailResponse(
                status="breached",
                breached_by_seconds=breached_sec,
                breached_by_formatted=f"+{_format_hhmmss(breached_sec)}",
                due_at=resp_due
            )
        elif is_responded:
            effective_time = (
                ack_time
                or getattr(incident, "resolved_at", None)
                or getattr(incident, "closed_at", None)
                or getattr(incident, "group_assigned_at", None)
                or getattr(incident, "updated_at", None)
                or sla_start
            )
            dur_sec = max(0, int((effective_time - sla_start).total_seconds()) - paused_sec)
            dur_min = math.ceil(dur_sec / 60.0)
            if dur_sec <= resp_target_sec:
                response_sla = SLADetailResponse(
                    status="met",
                    completed_in_minutes=dur_min,
                    completed_in_formatted=f"Response SLA Met ({_format_completed_mins(dur_min)})",
                    due_at=resp_due
                )
            else:
                breached_sec = dur_sec - resp_target_sec
                response_sla = SLADetailResponse(
                    status="breached",
                    breached_by_seconds=breached_sec,
                    breached_by_formatted=f"+{_format_hhmmss(breached_sec)}",
                    due_at=resp_due
                )
        else:
            if is_on_hold:
                response_sla = SLADetailResponse(status="paused", due_at=resp_due)
            else:
                elapsed_sec = max(0, int((now_utc - sla_start).total_seconds()) - paused_sec)
                rem_sec = resp_target_sec - elapsed_sec
                if rem_sec < 0:
                    breached_sec = abs(rem_sec)
                    response_sla = SLADetailResponse(
                        status="breached",
                        breached_by_seconds=breached_sec,
                        breached_by_formatted=f"+{_format_hhmmss(breached_sec)}",
                        due_at=resp_due
                    )
                elif rem_sec <= 900:
                    response_sla = SLADetailResponse(
                        status="near_breach",
                        remaining_seconds=rem_sec,
                        remaining_formatted=_format_hhmmss(rem_sec),
                        due_at=resp_due
                    )
                else:
                    response_sla = SLADetailResponse(
                        status="running",
                        remaining_seconds=rem_sec,
                        remaining_formatted=_format_hhmmss(rem_sec),
                        due_at=resp_due
                    )

    # 2. RESOLUTION SLA
    resolution_sla = None
    if res_due and res_sla_start:
        res_target_sec = max(1, int((res_due - res_sla_start).total_seconds()))
        resolved_time = getattr(incident, "resolved_at", None) or getattr(incident, "closed_at", None)
        if resolved_time or incident.status in ["Resolved", "Closed"]:
            res_end = resolved_time or now_utc
            if getattr(incident, "time_spent", 0) and incident.time_spent > 0:
                dur_min = incident.time_spent
                dur_sec = dur_min * 60
            else:
                from app.services.sla_calculator import calculate_business_minutes_elapsed
                dur_min = calculate_business_minutes_elapsed(
                    start_utc=res_sla_start,
                    end_utc=res_end,
                    business_hours_mode=getattr(sla_policy, "business_hours_mode", "24x7") if sla_policy else "24x7",
                    business_hours_text=getattr(sla_policy, "business_hours_text", None) if sla_policy else None,
                    business_days=getattr(sla_policy, "business_days", None) if sla_policy else None,
                    business_hours_start=getattr(sla_policy, "business_hours_start", None) if sla_policy else None,
                    business_hours_end=getattr(sla_policy, "business_hours_end", None) if sla_policy else None,
                    timezone_str=getattr(sla_policy, "timezone", None) if sla_policy else None,
                    paused_seconds=paused_sec,
                )
                dur_sec = dur_min * 60

            if dur_sec <= res_target_sec:
                resolution_sla = SLADetailResponse(
                    status="met",
                    completed_in_minutes=dur_min,
                    completed_in_formatted=_format_completed_mins(dur_min),
                    due_at=res_due
                )
            else:
                breached_sec = max(0, dur_sec - res_target_sec)
                resolution_sla = SLADetailResponse(
                    status="breached",
                    breached_by_seconds=breached_sec,
                    breached_by_formatted=f"+{_format_hhmmss(breached_sec)}",
                    due_at=res_due
                )
        else:
            if is_on_hold:
                resolution_sla = SLADetailResponse(status="paused", due_at=res_due)
            else:
                elapsed_sec = max(0, int((now_utc - res_sla_start).total_seconds()) - paused_sec)
                rem_sec = res_target_sec - elapsed_sec
                if rem_sec < 0:
                    breached_sec = abs(rem_sec)
                    resolution_sla = SLADetailResponse(
                        status="breached",
                        breached_by_seconds=breached_sec,
                        breached_by_formatted=f"+{_format_hhmmss(breached_sec)}",
                        due_at=res_due
                    )
                elif rem_sec <= 1800 or (res_target_sec > 0 and (rem_sec / res_target_sec) <= 0.30):
                    resolution_sla = SLADetailResponse(
                        status="near_breach",
                        remaining_seconds=rem_sec,
                        remaining_formatted=_format_hhmmss(rem_sec),
                        due_at=res_due
                    )
                else:
                    resolution_sla = SLADetailResponse(
                        status="running",
                        remaining_seconds=rem_sec,
                        remaining_formatted=_format_hhmmss(rem_sec),
                        due_at=res_due
                    )

    return response_sla, resolution_sla, sla_policy, res_sla_start or sla_start, paused_sec

def _build_incident_response(db: Session, incident, current_user: User, cache: Optional[dict] = None) -> IncidentResponse:
    now_utc = datetime.utcnow()
    if cache is None:
        cache = {}
    users_cache = cache.setdefault("users", {})
    orgs_cache = cache.setdefault("orgs", {})
    sites_cache = cache.setdefault("sites", {})

    def get_user(u_id):
        if not u_id:
            return None
        if u_id not in users_cache:
            users_cache[u_id] = db.query(User).filter(User.id == u_id).first()
        return users_cache[u_id]

    def get_org(o_id):
        if not o_id:
            return None
        if o_id not in orgs_cache:
            orgs_cache[o_id] = db.query(Organization).filter(Organization.id == o_id).first()
        return orgs_cache[o_id]

    def get_site(s_id):
        if not s_id:
            return None
        if s_id not in sites_cache:
            sites_cache[s_id] = db.query(Site).filter(Site.id == s_id).first()
        return sites_cache[s_id]

    STAFF_AND_ADMIN_ROLES = {
        "admin", "administrator", "customer_admin", "msp_admin",
        "manager", "agent", "customer_agent", "l1_agent", "l2_engineer", "l3_engineer",
        "support_agent", "technician", "engineer", "l1", "l2", "l3"
    }
    caller_role = (getattr(current_user, "role", "") or "").lower()
    is_staff = caller_role in STAFF_AND_ADMIN_ROLES

    def build_user_dto(u):
        if not u:
            return None
        org = get_org(u.organization_id)
        site = get_site(u.site_id)
        manager = get_user(u.manager_id)

        # Allow full visibility if staff/admin, own profile, or same customer organization
        same_customer = bool(
            getattr(current_user, "customer_id", None) and
            getattr(u, "customer_id", None) and
            current_user.customer_id == u.customer_id
        )
        can_view_details = is_staff or u.id == current_user.id or same_customer

        return RequesterInfoResponse(
            id=u.id,
            full_name=u.full_name,
            email=u.email if can_view_details else "***@***.***",
            employee_id=u.employee_id if can_view_details else None,
            phone_number=u.phone_number if can_view_details else None,
            department=u.department,
            organization_name=org.name if org else None,
            site_name=site.name if site else None,
            job_title=u.job_title,
            manager_name=manager.full_name if manager else None,
            created_at=u.created_at,
            last_login=u.last_login
        )

    # 1. Created By User
    created_by_u = get_user(getattr(incident, "created_by_user_id", None) or getattr(incident, "created_by", None))
    created_by_dto = build_user_dto(created_by_u)

    # 2. Requested For User (Affected Customer)
    requested_for_u = get_user(getattr(incident, "requested_for_user_id", None) or incident.requester_id)
    cust_fields = getattr(incident, "custom_fields", None) or {}
    phone_val = getattr(incident, "on_behalf_of_phone", None) or cust_fields.get("phono") or cust_fields.get("phone") or cust_fields.get("phone_number")
    if incident.on_behalf_of_name or incident.on_behalf_of_email:
        requested_for_dto = RequesterInfoResponse(
            id=incident.id,
            full_name=incident.on_behalf_of_name or "External Customer",
            email=incident.on_behalf_of_email or "N/A",
            phone_number=phone_val,
            department=incident.department or "External Customer",
            created_at=incident.created_at,
            custom_fields=cust_fields
        )
        requested_for_name = incident.on_behalf_of_name or "External Customer"
    else:
        if requested_for_u:
            requested_for_dto = build_user_dto(requested_for_u)
            if requested_for_dto:
                requested_for_dto.custom_fields = cust_fields
            requested_for_name = requested_for_u.full_name
        else:
            requested_for_u = created_by_u
            requested_for_dto = created_by_dto
            if requested_for_dto:
                requested_for_dto.custom_fields = cust_fields
            requested_for_name = created_by_u.full_name if created_by_u else None

    # 3. Assigned Engineer
    assigned_user = get_user(incident.assigned_to_id)
    assigned_to_dto = build_user_dto(assigned_user)

    resolved_user = get_user(incident.resolved_by)
    closed_user = get_user(incident.closed_by)

    response_sla, resolution_sla, sla_policy, sla_start, paused_sec = _calculate_ticket_slas(incident, db=db, cache=cache)

    if getattr(incident, "time_spent", 0) and incident.time_spent > 0 and incident.status in ["Resolved", "Closed"]:
        elapsed_business_mins = incident.time_spent
    else:
        from app.services.sla_calculator import calculate_business_minutes_elapsed
        end_time = getattr(incident, "resolved_at", None) or getattr(incident, "closed_at", None) or now_utc
        elapsed_business_mins = calculate_business_minutes_elapsed(
            start_utc=sla_start or getattr(incident, "created_at", None) or now_utc,
            end_utc=end_time,
            business_hours_mode=getattr(sla_policy, "business_hours_mode", "24x7") if sla_policy else "24x7",
            business_hours_text=getattr(sla_policy, "business_hours_text", None) if sla_policy else None,
            business_days=getattr(sla_policy, "business_days", None) if sla_policy else None,
            business_hours_start=getattr(sla_policy, "business_hours_start", None) if sla_policy else None,
            business_hours_end=getattr(sla_policy, "business_hours_end", None) if sla_policy else None,
            timezone_str=getattr(sla_policy, "timezone", None) if sla_policy else None,
            paused_seconds=paused_sec,
        )

    res = IncidentResponse.model_validate(incident)
    res.custom_fields = cust_fields
    res.on_behalf_of_phone = phone_val
    res.requester = requested_for_dto or created_by_dto
    res.assigned_to_user = assigned_to_dto
    res.elapsed_business_minutes = elapsed_business_mins
    if sla_policy:
        res.business_hours_text = getattr(sla_policy, "business_hours_text", None)
        res.business_hours_mode = getattr(sla_policy, "business_hours_mode", "24x7")

    res.created_by_user = created_by_dto
    res.requested_for_user = requested_for_dto

    res.created_by_name = created_by_u.full_name if created_by_u else None
    res.requested_for_name = requested_for_name
    res.assigned_to_name = assigned_user.full_name if assigned_user else None
    res.resolved_by_name = resolved_user.full_name if resolved_user else None
    res.closed_by_name = closed_user.full_name if closed_user else None
    res.response_sla = response_sla
    res.resolution_sla = resolution_sla

    if response_sla and response_sla.due_at:
        res.response_sla_due = response_sla.due_at
    else:
        res.response_sla_due = None

    if resolution_sla and resolution_sla.due_at:
        res.resolution_sla_due = resolution_sla.due_at
    else:
        res.resolution_sla_due = None

    if response_sla is None and resolution_sla is None:
        res.response_sla_start = None
        res.resolution_sla_start = None
        res.sla_id = None
        res.response_sla_due = None
        res.resolution_sla_due = None
    else:
        if not res.response_sla_start:
            res.response_sla_start = getattr(incident, "response_sla_start", None) or getattr(incident, "created_at", None)
        if not res.resolution_sla_start:
            res.resolution_sla_start = getattr(incident, "resolution_sla_start", None) or getattr(incident, "created_at", None)

    # Derive Customer ID & Name accurately from Requester, Creator, or Ticket Customer record
    cust_id = None
    if requested_for_u and getattr(requested_for_u, "customer_id", None):
        cust_id = requested_for_u.customer_id
    elif created_by_u and getattr(created_by_u, "customer_id", None):
        cust_id = created_by_u.customer_id
    else:
        cust_id = getattr(incident, "customer_id", None)

    cust_name = None
    if cust_id:
        if cache is not None:
            customers_cache = cache.setdefault("customers", {})
            if cust_id not in customers_cache:
                from app.models.customer import Customer
                c_obj = db.query(Customer).filter(Customer.id == cust_id).first()
                customers_cache[cust_id] = c_obj.name if c_obj else None
            cust_name = customers_cache[cust_id]
        else:
            from app.models.customer import Customer
            c_obj = db.query(Customer).filter(Customer.id == cust_id).first()
            cust_name = c_obj.name if c_obj else None

    if not cust_name:
        cust_name = getattr(incident, "customer_name", None)

    if not cust_id:
        if not cust_name or str(cust_name).strip().lower().endswith("(internal)"):
            t_msp_id = getattr(incident, "msp_id", None) or getattr(current_user, "msp_id", None)
            if t_msp_id:
                msp_cache = cache.setdefault("msps", {})
                if t_msp_id not in msp_cache:
                    from app.models.msp import MSP
                    msp_cache[t_msp_id] = db.query(MSP).filter(MSP.id == t_msp_id).first()
                t_msp = msp_cache.get(t_msp_id)
                if t_msp and getattr(t_msp, "name", None):
                    cust_name = f"{t_msp.name} (Internal)"

    if not cust_name:
        if requested_for_dto and getattr(requested_for_dto, "organization_name", None):
            cust_name = requested_for_dto.organization_name
        elif created_by_dto and getattr(created_by_dto, "organization_name", None):
            cust_name = created_by_dto.organization_name

    res.customer_id = cust_id
    res.customer_name = cust_name

    # For MSP staff/admins viewing tickets in MSP portal, map "Pending MSP" to active queue status.
    # True MSP portal staff: msp_id is set AND customer_id is NOT set (pure MSP-side users).
    # If a user has BOTH customer_id AND msp_id, they are a customer-context agent, not MSP portal staff.
    _msp_id = getattr(current_user, "msp_id", None)
    _cust_id = getattr(current_user, "customer_id", None)
    user_role_str = (getattr(current_user, "role", "") or "").lower()
    is_end_user_caller = user_role_str in ["user", "end_user", "employee"]
    is_msp_viewer = not is_end_user_caller and (
        user_role_str in ["msp_admin"]
        or (bool(_msp_id) and not bool(_cust_id) and user_role_str in ["agent", "l1_agent", "l2_engineer", "l3_engineer", "manager", "admin"])
    )
    if res.status == "Pending MSP":
        res.status = "Assigned" if (res.assigned_to_user or res.assigned_to_name or getattr(incident, "assigned_to_id", None)) else "New"

    if res.assigned_group == "Pending MSP":
        res.assigned_group = "Service Desk"

    # Activity & Comment counts
    c_count = cache.get("comment_counts", {}).get(incident.id, 0)
    c_today = cache.get("comment_today_counts", {}).get(incident.id, 0)
    tl_today = cache.get("timeline_today_counts", {}).get(incident.id, 0)
    wn_today = cache.get("worknote_today_counts", {}).get(incident.id, 0)
    res.comments_count = c_count
    res.comments_today_count = c_today
    res.activity_today_count = c_today + tl_today + wn_today
    res.activity_count = c_count + cache.get("timeline_counts", {}).get(incident.id, 0)

    # Linked Problems
    if cache and "linked_problems" in cache:
        res.linked_problems = cache["linked_problems"].get(incident.id, [])
    else:
        try:
            from app.models.problem import ProblemIncident
            from sqlalchemy.orm import joinedload
            p_links = db.query(ProblemIncident).options(joinedload(ProblemIncident.problem)).filter(
                ProblemIncident.incident_id == incident.id,
                ProblemIncident.is_deleted == False
            ).all()
            res.linked_problems = [
                {
                    "id": str(l.problem.id),
                    "problem_id": str(l.problem.id),
                    "problem_number": l.problem.problem_number,
                    "title": l.problem.title,
                    "problem_title": l.problem.title,
                    "status": l.problem.status,
                    "priority": l.problem.priority,
                }
                for l in p_links if l.problem and not l.problem.is_deleted
            ]
        except Exception:
            res.linked_problems = []

    # Problem Investigation Requests (PIR)
    if cache and "investigation_requests" in cache:
        res.investigation_requests = cache["investigation_requests"].get(incident.id, [])
    else:
        try:
            from app.models.problem import ProblemInvestigationRequest
            from sqlalchemy.orm import joinedload
            pir_rows = db.query(ProblemInvestigationRequest).options(
                joinedload(ProblemInvestigationRequest.reviewed_by),
                joinedload(ProblemInvestigationRequest.linked_problem)
            ).filter(
                ProblemInvestigationRequest.source_incident_id == incident.id,
                ProblemInvestigationRequest.is_deleted == False
            ).order_by(ProblemInvestigationRequest.created_at.desc()).all()
            res.investigation_requests = [
                {
                    "id": str(p.id),
                    "request_number": p.request_number,
                    "title": p.title,
                    "status": p.status,
                    "priority": p.priority,
                    "affected_service": p.affected_service,
                    "category": p.category,
                    "created_at": p.created_at.isoformat() if p.created_at else None,
                    "linked_problem_id": str(p.linked_problem_id) if p.linked_problem_id else None,
                    "linked_problem_number": p.linked_problem.problem_number if p.linked_problem else None,
                    "requested_by_id": str(p.requested_by_id) if p.requested_by_id else None,
                    "assigned_reviewer_id": str(p.assigned_reviewer_id) if p.assigned_reviewer_id else None,
                    "reviewed_by_name": p.reviewed_by.full_name if p.reviewed_by else None,
                    "reviewed_date": p.reviewed_date.isoformat() if p.reviewed_date else None,
                    "target_assignment_group_name": p.target_assignment_group_name,
                    "rejection_reason": p.rejection_reason,
                    "more_info_notes": p.more_info_notes,
                    "manager_comments": p.assessment.get("manager_comments") if p.assessment and isinstance(p.assessment, dict) else None,
                }
                for p in pir_rows
            ]
        except Exception:
            res.investigation_requests = []

    res.data = None
    return res


def _build_incident_responses_list(db: Session, tickets: list, current_user: User) -> List[IncidentResponse]:
    if not tickets:
        return []

    cache = {
        "users": {},
        "orgs": {},
        "sites": {},
        "customers": {},
        "sla_targets": {},
        "sla_by_id": {},
        "sla_by_key": {},
        "pending_commits": []
    }

    # 0. Preload all active SLAs once
    try:
        from app.models.sla import SLA
        for sla in db.query(SLA).all():
            cache["sla_by_id"][sla.id] = sla
    except Exception:
        pass

    # 1. Batch preload all involved users
    user_ids = set()
    cust_ids = set()
    for t in tickets:
        for attr in ("created_by_user_id", "created_by", "requested_for_user_id", "requester_id", "assigned_to_id", "resolved_by", "closed_by"):
            val = getattr(t, attr, None)
            if val:
                user_ids.add(val)
        c_id = getattr(t, "customer_id", None)
        if c_id:
            cust_ids.add(c_id)

    if user_ids:
        users = db.query(User).filter(User.id.in_(list(user_ids))).all()
        for u in users:
            cache["users"][u.id] = u
            if getattr(u, "manager_id", None):
                user_ids.add(u.manager_id)

        # Preload any managers not yet cached
        missing_manager_ids = [uid for uid in user_ids if uid not in cache["users"]]
        if missing_manager_ids:
            for mgr in db.query(User).filter(User.id.in_(missing_manager_ids)).all():
                cache["users"][mgr.id] = mgr

        # Preload orgs and sites from loaded users
        org_ids = {u.organization_id for u in cache["users"].values() if getattr(u, "organization_id", None)}
        site_ids = {u.site_id for u in cache["users"].values() if getattr(u, "site_id", None)}

        if org_ids:
            for o in db.query(Organization).filter(Organization.id.in_(list(org_ids))).all():
                cache["orgs"][o.id] = o

        if site_ids:
            for s in db.query(Site).filter(Site.id.in_(list(site_ids))).all():
                cache["sites"][s.id] = s

        # Also collect customer_id from users
        for u in cache["users"].values():
            if getattr(u, "customer_id", None):
                cust_ids.add(u.customer_id)

    if cust_ids:
        from app.models.customer import Customer
        for c in db.query(Customer).filter(Customer.id.in_(list(cust_ids))).all():
            cache["customers"][c.id] = c.name

    # 2. Batch preload comment and activity counts (total and today)
    ticket_ids = [t.id for t in tickets if t and getattr(t, "id", None)]
    now_utc = datetime.utcnow()
    today_start = now_utc.replace(hour=0, minute=0, second=0, microsecond=0)

    from app.models.ticket_timeline import TicketTimeline
    from sqlalchemy import func, case

    comment_counts = {}
    comment_today_counts = {}
    timeline_counts = {}
    timeline_today_counts = {}
    worknote_today_counts = {}

    if ticket_ids:
        try:
            c_rows = (
                db.query(
                    CustomerComment.ticket_id,
                    func.count(CustomerComment.id),
                    func.sum(case((CustomerComment.created_at >= today_start, 1), else_=0))
                )
                .filter(CustomerComment.ticket_id.in_(ticket_ids))
                .group_by(CustomerComment.ticket_id)
                .all()
            )
            for t_id, total_c, today_c in c_rows:
                comment_counts[t_id] = total_c or 0
                comment_today_counts[t_id] = today_c or 0
        except Exception:
            pass

        try:
            tl_rows = (
                db.query(
                    TicketTimeline.ticket_id,
                    func.count(TicketTimeline.id),
                    func.sum(case((TicketTimeline.created_at >= today_start, 1), else_=0))
                )
                .filter(TicketTimeline.ticket_id.in_(ticket_ids))
                .group_by(TicketTimeline.ticket_id)
                .all()
            )
            for t_id, total_tl, today_tl in tl_rows:
                timeline_counts[t_id] = total_tl or 0
                timeline_today_counts[t_id] = today_tl or 0
        except Exception:
            pass

        try:
            wn_rows = (
                db.query(
                    WorkNote.ticket_id,
                    func.sum(case((WorkNote.created_at >= today_start, 1), else_=0))
                )
                .filter(WorkNote.ticket_id.in_(ticket_ids))
                .group_by(WorkNote.ticket_id)
                .all()
            )
            for t_id, today_wn in wn_rows:
                worknote_today_counts[t_id] = today_wn or 0
        except Exception:
            pass

    cache["comment_counts"] = comment_counts
    cache["comment_today_counts"] = comment_today_counts
    cache["timeline_counts"] = timeline_counts
    cache["timeline_today_counts"] = timeline_today_counts
    cache["worknote_today_counts"] = worknote_today_counts

    # 3. Batch preload linked problems
    linked_problems_by_ticket = {}
    if ticket_ids:
        try:
            from app.models.problem import ProblemIncident
            from sqlalchemy.orm import joinedload
            p_links = (
                db.query(ProblemIncident)
                .options(joinedload(ProblemIncident.problem))
                .filter(
                    ProblemIncident.incident_id.in_(ticket_ids),
                    ProblemIncident.is_deleted == False
                )
                .all()
            )
            for l in p_links:
                if l.problem and not l.problem.is_deleted:
                    linked_problems_by_ticket.setdefault(l.incident_id, []).append({
                        "id": str(l.problem.id),
                        "problem_id": str(l.problem.id),
                        "problem_number": l.problem.problem_number,
                        "title": l.problem.title,
                        "problem_title": l.problem.title,
                        "status": l.problem.status,
                        "priority": l.problem.priority,
                    })
        except Exception:
            pass
    cache["linked_problems"] = linked_problems_by_ticket

    # 4. Batch preload investigation requests
    investigation_requests_by_ticket = {}
    if ticket_ids:
        try:
            from app.models.problem import ProblemInvestigationRequest
            from sqlalchemy.orm import joinedload
            pir_rows = (
                db.query(ProblemInvestigationRequest)
                .options(
                    joinedload(ProblemInvestigationRequest.reviewed_by),
                    joinedload(ProblemInvestigationRequest.linked_problem)
                )
                .filter(
                    ProblemInvestigationRequest.source_incident_id.in_(ticket_ids),
                    ProblemInvestigationRequest.is_deleted == False
                )
                .order_by(ProblemInvestigationRequest.created_at.desc())
                .all()
            )
            for p in pir_rows:
                investigation_requests_by_ticket.setdefault(p.source_incident_id, []).append({
                    "id": str(p.id),
                    "request_number": p.request_number,
                    "title": p.title,
                    "status": p.status,
                    "priority": p.priority,
                    "affected_service": p.affected_service,
                    "category": p.category,
                    "created_at": p.created_at.isoformat() if p.created_at else None,
                    "linked_problem_id": str(p.linked_problem_id) if p.linked_problem_id else None,
                    "linked_problem_number": p.linked_problem.problem_number if p.linked_problem else None,
                    "requested_by_id": str(p.requested_by_id) if p.requested_by_id else None,
                    "assigned_reviewer_id": str(p.assigned_reviewer_id) if p.assigned_reviewer_id else None,
                    "reviewed_by_name": p.reviewed_by.full_name if p.reviewed_by else None,
                    "reviewed_date": p.reviewed_date.isoformat() if p.reviewed_date else None,
                    "target_assignment_group_name": p.target_assignment_group_name,
                    "rejection_reason": p.rejection_reason,
                    "more_info_notes": p.more_info_notes,
                    "manager_comments": p.assessment.get("manager_comments") if p.assessment and isinstance(p.assessment, dict) else None,
                })
        except Exception:
            pass
    cache["investigation_requests"] = investigation_requests_by_ticket

    results = [_build_incident_response(db, t, current_user, cache=cache) for t in tickets]

    if cache.get("pending_commits"):
        try:
            for item in cache["pending_commits"]:
                db.add(item)
            db.commit()
        except Exception:
            db.rollback()

    return results


@router.post("", response_model=IncidentResponse, response_model_exclude_none=True)
@router.post("/", response_model=IncidentResponse, response_model_exclude_none=True)
def create_incident(
    incident_in: IncidentCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    ticket = incident_service.create_incident(db, incident_in, user_id=current_user.id)
    return _build_incident_response(db, ticket, current_user)


@router.get("", response_model=PaginatedIncidentResponse, response_model_exclude_none=True)
@router.get("/paginated", response_model=PaginatedIncidentResponse, response_model_exclude_none=True)
@router.get("/", response_model=PaginatedIncidentResponse, response_model_exclude_none=True)
def read_incidents(
    page: int = 1,
    page_size: int = 10,
    search: Optional[str] = None,
    status: Optional[str] = None,
    priority: Optional[str] = None,
    assigned_group: Optional[str] = None,
    assignment_group_id: Optional[UUID] = None,
    assigned_to_id: Optional[UUID] = None,
    assigned_to_name: Optional[str] = None,
    unassigned_only: bool = False,
    ticket_type: Optional[str] = None,
    created_by_only: bool = False,
    customer_id: Optional[str] = None,
    escalated: Optional[str] = None,
    created_date: Optional[str] = None,
    response_sla: Optional[str] = None,
    resolution_sla: Optional[str] = None,
    sla: Optional[str] = None,
    category: Optional[str] = None,
    category_id: Optional[UUID] = None,
    closed_date: Optional[str] = None,
    resolved_date: Optional[str] = None,
    created_from: Optional[str] = None,
    created_to: Optional[str] = None,
    closed_from: Optional[str] = None,
    closed_to: Optional[str] = None,
    sort_field: str = "created_at",
    sort_order: str = "desc",
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    page_size = max(1, min(page_size, 2000))

    # Reject future dates for date filters
    tz_offset = timedelta(hours=5, minutes=30)
    today_ist = (datetime.utcnow() + tz_offset).date()
    for field_name, d_val in [
        ("created_date", created_date),
        ("created_from", created_from),
        ("created_to", created_to),
        ("closed_date", closed_date),
        ("resolved_date", resolved_date),
    ]:
        if d_val:
            val_clean = str(d_val).strip()
            if len(val_clean) >= 10:
                try:
                    dt = datetime.strptime(val_clean[:10], "%Y-%m-%d").date()
                    if dt > today_ist:
                        raise HTTPException(
                            status_code=400,
                            detail=f"{field_name.replace('_', ' ').capitalize()} cannot be in the future"
                        )
                except ValueError:
                    pass

    # End users or created_by_only filter strictly by user ID
    user_role = (current_user.role or "end_user").lower()
    is_end_user = user_role in ["user", "end_user", "employee"]
    requester_id = current_user.id if (is_end_user or created_by_only) else None
    
    managed_group_ids = None
    managed_group_names = None
    manager_team_user_ids = None
    is_manager_role = not current_user.is_superuser and not is_end_user and (
        "manager" in user_role or
        db.query(GroupManager.id).filter(GroupManager.manager_id == current_user.id, GroupManager.is_deleted == False).first() is not None
    )
    if not (is_end_user or created_by_only) and is_manager_role:
        from app.modules.assignment_group.hierarchy_service import hierarchy_service
        managed_group_ids, managed_group_names, manager_team_user_ids = hierarchy_service.get_manager_scope_data(db, current_user.id)

    # --- TENANT ISOLATION ---
    if (escalated and str(escalated).lower().strip() in ("true", "1")) and (not customer_id or str(customer_id).lower().strip() in ("all", "none", "")):
        customer_id = "customer_escalated"

    from app.api.tenant_scope import resolve_tenant_scope
    scope = resolve_tenant_scope(current_user, customer_id, db=db)

    filter_msp_id = scope.msp_id
    filter_customer_id = scope.customer_id

    # One-Way Escalation Queue Ownership: determine which side of the fence this caller is on
    user_role_lower = (current_user.role or "end_user").lower()
    is_end_user_role = user_role_lower in ["user", "end_user", "employee"]
    _user_msp_id = getattr(current_user, "msp_id", None)
    _user_cust_id = getattr(current_user, "customer_id", None)

    is_msp_staff = bool(
        not is_end_user_role and (
            not bool(_user_cust_id) or
            user_role_lower in ["msp_admin", "super_engineer"]
        )
    )
    is_customer_staff = bool(
        not is_end_user_role and _user_cust_id and not is_msp_staff and (
            user_role_lower.startswith("incident_agent_") or
            user_role_lower.startswith("problem_agent_") or
            any(k in user_role_lower for k in ("admin", "manager", "agent", "engineer", "technician", "support", "lead")) or
            current_user.assignment_group_id is not None
        )
    )
    is_customer_admin = bool(_user_cust_id and user_role_lower.replace("_", "").replace(" ", "") in ["admin", "customeradmin", "administrator"] and not is_msp_staff)
    is_msp_admin = bool(is_msp_staff and user_role_lower in ["msp_admin", "admin"])

    # Visibility Rules for Escalated Incidents:
    # 1. MSP Admins & staff see ONLY MSP tickets (MSP internal, direct-to-MSP, and escalated tickets)
    # 2. Customer Admins see ALL tickets in their customer organization (including escalated to MSP)
    # 3. Remaining customer roles (Agents, Managers, End Users/Employees) CANNOT see tickets escalated to MSP
    queue_filter: Optional[bool] = None
    if is_end_user or created_by_only or requester_id:
        queue_filter = None   # End users viewing their own tickets see all of their raised incidents
    elif is_msp_staff:
        queue_filter = True   # All MSP staff & Admins: see only MSP-owned & escalated tickets
    elif not is_customer_admin:
        queue_filter = False  # Customer non-admin staff roles (Agents, Managers): strictly exclude escalated to MSP tickets
    else:
        queue_filter = None   # Customer Admin sees all tickets in customer tenant

    if assigned_group and not assignment_group_id and assigned_group.lower() not in ("unassigned", "none", "all", "", "assigned", "routed", "all_assigned"):
        from app.models.assignment_group import AssignmentGroup as _AG
        matched_ag = db.query(_AG).filter(
            func.lower(_AG.name) == assigned_group.lower().strip()
        ).first()
        if matched_ag:
            assignment_group_id = matched_ag.id

    agent_group_ids = None
    agent_group_names = None
    is_agent_user = not is_end_user_role and not is_customer_admin and not is_msp_admin and not is_manager_role and (
        user_role_lower.startswith("incident_agent_") or
        user_role_lower.startswith("problem_agent_") or
        any(k in user_role_lower for k in ("agent", "engineer", "technician", "support", "lead")) or
        current_user.assignment_group_id is not None
    )
    if is_agent_user and not assignment_group_id and not managed_group_ids:
        from app.modules.assignment_group.repository import assignment_group_repo
        user_groups = assignment_group_repo.get_user_groups(db, current_user.id)
        agent_group_ids = [g.id for g in user_groups if g and g.id]
        agent_group_names = [g.name for g in user_groups if g and g.name]

    items, total_count, total_pages = incident_repo.get_paginated(
        db,
        page=page,
        page_size=page_size,
        search=search,
        status=status,
        priority=priority,
        assigned_group=assigned_group,
        assignment_group_id=assignment_group_id,
        managed_group_ids=managed_group_ids,
        managed_group_names=managed_group_names,
        manager_team_user_ids=manager_team_user_ids,
        agent_group_ids=agent_group_ids,
        agent_group_names=agent_group_names,
        agent_user_id=current_user.id if is_agent_user else None,
        assigned_to_id=assigned_to_id,
        assigned_to_name=assigned_to_name,
        unassigned_only=unassigned_only,
        requester_id=requester_id,
        ticket_type=ticket_type,
        sort_field=sort_field,
        sort_order=sort_order,
        customer_id=filter_customer_id,
        msp_id=filter_msp_id,
        waiting_for_msp=queue_filter,
        scope_type=scope.scope_type,
        created_date=created_date,
        response_sla=response_sla,
        resolution_sla=resolution_sla,
        sla=sla,
        category=category,
        category_id=category_id,
        closed_date=closed_date,
        resolved_date=resolved_date,
        created_from=created_from,
        created_to=created_to,
        closed_from=closed_from,
        closed_to=closed_to
    )
    
    response_items = _build_incident_responses_list(db, items, current_user)
    
    return PaginatedIncidentResponse(
        items=response_items,
        total_count=total_count,
        total_pages=total_pages,
        current_page=page,
        page_size=page_size
    )

@router.get("/{incident_id}")
def read_incident(
    incident_id: str,
    db: Session = Depends(get_db),
    current_user: Optional[User] = Depends(get_current_user_optional),
    x_api_key: Optional[str] = Header(None, alias="X-API-Key"),
    x_itsm_api_key: Optional[str] = Header(None, alias="X-ITSM-API-Key"),
    authorization: Optional[str] = Header(None, alias="Authorization"),
):
    raw_key = x_api_key or x_itsm_api_key or authorization
    if raw_key and (current_user is None or "scz_" in raw_key):
        return integration_service.get_external_incident(db, incident_id, raw_key)

    if not current_user:
        raise HTTPException(status_code=401, detail="Authentication credentials required.")

    ticket = integration_service.resolve_ticket_by_id_or_number(db, incident_id)
    if not ticket:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Incident not found"
        )

    # Customer Isolation Check: Customer users can NEVER view incidents belonging to another customer
    if current_user.customer_id:
        if ticket.customer_id != current_user.customer_id and not is_ticket_requester_or_creator(current_user, ticket):
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Incident not found"
            )
    elif current_user.msp_id:
        if ticket.msp_id != current_user.msp_id:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Incident not found"
            )

    user_r = (current_user.role or "").lower().replace("_", "").replace(" ", "")
    is_admin = bool(current_user.is_superuser or user_r in ["admin", "mspadmin", "superadmin", "administrator"])
    is_requester_or_creator = is_ticket_requester_or_creator(current_user, ticket)

    # Security Check: MSP Escalated Tickets
    if is_ticket_msp_escalated(ticket):
        # 1. MSP users & Super Admins can view & manage
        # 2. Customer Administrator of the ticket's customer org can view (view-only)
        # 3. Ticket Requester / Creator can view their own ticket
        # 4. Remaining customer roles (Agent, Manager, End User, Employee) who are not requester/creator cannot view
        is_same_customer_admin = bool(
            current_user.customer_id and
            ticket.customer_id and
            str(current_user.customer_id) == str(ticket.customer_id) and
            (user_r in ["admin", "customeradmin", "administrator"] or (getattr(current_user, "role_type", "") == "customer" and "admin" in user_r))
        )
        is_allowed = (
            is_msp_user(current_user) or
            is_same_customer_admin or
            is_customer_admin_of_ticket(current_user, ticket) or
            is_requester_or_creator
        )
        if not is_allowed:
            raise HTTPException(
                status_code=403,
                detail="Access denied: This incident has been escalated to MSP. Only Customer Administrators, ticket requesters, and MSP Support can view this incident."
            )
    else:
        # Case 2: If unescalated customer ticket belongs to a customer with internal support, MSP users cannot view it unless assigned to an MSP group or MSP user, or if they created/requested it
        if is_msp_user(current_user) and ticket.customer_id and getattr(ticket, "support_team_available", False) and not getattr(ticket, "waiting_for_msp", False):
            target_group = None
            if ticket.assignment_group_id:
                target_group = db.query(AssignmentGroup).filter(AssignmentGroup.id == ticket.assignment_group_id).first()
            if not target_group and ticket.assigned_group:
                target_group = db.query(AssignmentGroup).filter(
                    AssignmentGroup.name.ilike(ticket.assigned_group.strip()),
                    AssignmentGroup.is_deleted == False
                ).first()

            is_msp_grp = bool(
                (target_group and (getattr(target_group, "owner_type", None) == "MSP" or not getattr(target_group, "customer_id", None))) or
                (getattr(ticket, "assignment_group", None) and (getattr(ticket.assignment_group, "owner_type", None) == "MSP" or not getattr(ticket.assignment_group, "customer_id", None)))
            )

            is_assigned_to_msp_user = False
            if ticket.assigned_to_id:
                if ticket.assigned_to_id == current_user.id:
                    is_assigned_to_msp_user = True
                else:
                    assigned_agent = db.query(User).filter(User.id == ticket.assigned_to_id, User.is_deleted == False).first()
                    if assigned_agent and (not assigned_agent.customer_id or assigned_agent.msp_id == current_user.msp_id):
                        is_assigned_to_msp_user = True

            is_assigned_to_msp = bool(
                is_admin or
                is_requester_or_creator or
                is_msp_grp or
                is_assigned_to_msp_user or
                (getattr(ticket, "current_owner", "") and "MSP" in str(getattr(ticket, "current_owner", ""))) or
                getattr(ticket, "is_escalated", False)
            )
            if not is_assigned_to_msp:
                raise HTTPException(
                    status_code=status.HTTP_404_NOT_FOUND,
                    detail="Incident not found"
                )
        # Standard security check: End users can only view their own incidents
        if (current_user.role or "").lower() in ["user", "end_user", "employee"]:
            if not is_requester_or_creator:
                raise HTTPException(status_code=403, detail="Access denied to this incident")

    return _build_incident_response(db, ticket, current_user)


@router.get("/{incident_id}/status", response_model=IncidentStatusResponse)
def get_incident_status(
    incident_id: str,
    db: Session = Depends(get_db),
    current_user: Optional[User] = Depends(get_current_user_optional),
    x_api_key: Optional[str] = Header(None, alias="X-API-Key"),
    x_itsm_api_key: Optional[str] = Header(None, alias="X-ITSM-API-Key"),
    authorization: Optional[str] = Header(None, alias="Authorization"),
):
    """Retrieves current incident status, priority, and update timestamp."""
    raw_key = x_api_key or x_itsm_api_key or authorization
    if raw_key and (current_user is None or "scz_" in raw_key):
        return integration_service.get_external_incident_status(db, incident_id, raw_key)

    if not current_user:
        raise HTTPException(status_code=401, detail="Authentication credentials required.")

    ticket = integration_service.resolve_ticket_by_id_or_number(db, incident_id)
    if not ticket:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Incident not found")
    if current_user.customer_id and ticket.customer_id != current_user.customer_id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Incident not found")
    if current_user.msp_id and ticket.msp_id and ticket.msp_id != current_user.msp_id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Incident not found")
    if (current_user.role or "").lower().strip() in ("user", "end_user", "employee", "requester"):
        if not is_ticket_requester_or_creator(current_user, ticket):
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied to this incident")
    return IncidentStatusResponse(
        id=str(ticket.id),
        incident_id=ticket.id,
        ticket_number=ticket.ticket_number or "",
        status=ticket.status or "New",
        priority=ticket.priority or "P3 - Moderate",
        updated_at=ticket.updated_at
    )


@router.patch("/{incident_id}")
def patch_incident(
    incident_id: str,
    update_in: ExternalIncidentUpdateRequest,
    db: Session = Depends(get_db),
    current_user: Optional[User] = Depends(get_current_user_optional),
    x_api_key: Optional[str] = Header(None, alias="X-API-Key"),
    x_itsm_api_key: Optional[str] = Header(None, alias="X-ITSM-API-Key"),
    authorization: Optional[str] = Header(None, alias="Authorization"),
):
    """Allows authorized external clients to update permitted incident fields."""
    raw_key = x_api_key or x_itsm_api_key or authorization
    if raw_key and (current_user is None or "scz_" in raw_key):
        return integration_service.update_external_incident(db, incident_id, update_in, raw_key)

    if not current_user:
        raise HTTPException(status_code=401, detail="Authentication credentials required.")

    ticket = integration_service.resolve_ticket_by_id_or_number(db, incident_id)
    if not ticket:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Incident not found")
    if current_user.customer_id and ticket.customer_id != current_user.customer_id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Incident not found")
    if current_user.msp_id and ticket.msp_id and ticket.msp_id != current_user.msp_id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Incident not found")
    if (current_user.role or "").lower().strip() in ("user", "end_user", "employee", "requester"):
        if not is_ticket_requester_or_creator(current_user, ticket):
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied to this incident")
    incident_service._verify_incident_ownership_for_edit(ticket, current_user)
    incident_in = IncidentUpdate(**update_in.model_dump(exclude_unset=True))
    updated = incident_service.update_incident(db, ticket.id, incident_in, user_id=current_user.id)
    return _build_incident_response(db, updated, current_user)


@router.put("/{incident_id}", response_model=IncidentResponse, response_model_exclude_none=True)
def update_incident(
    incident_id: UUID,
    incident_in: IncidentUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    ticket_for_check = incident_service.get_incident(db, incident_id)
    if current_user.customer_id and ticket_for_check.customer_id != current_user.customer_id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Incident not found")
    if current_user.msp_id and ticket_for_check.msp_id and ticket_for_check.msp_id != current_user.msp_id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Incident not found")

    # Enforce one-way escalation ownership: Customer users cannot edit MSP-owned tickets
    incident_service._verify_incident_ownership_for_edit(ticket_for_check, current_user)
    ticket = incident_service.update_incident(db, incident_id, incident_in, user_id=current_user.id)
    return _build_incident_response(db, ticket, current_user)


@router.post("/{incident_id}/accept", response_model=IncidentResponse, response_model_exclude_none=True)
def accept_ticket(
    incident_id: UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    ticket = incident_service.accept_ticket(db, incident_id, current_user)
    return _build_incident_response(db, ticket, current_user)


@router.post("/{incident_id}/assign", response_model=IncidentResponse, response_model_exclude_none=True)
def assign_ticket(
    incident_id: UUID,
    assign_in: TicketAssignRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    ticket = incident_service.assign_ticket(db, incident_id, assign_in, current_user)
    return _build_incident_response(db, ticket, current_user)


@router.post("/bulk-assign", response_model=List[IncidentResponse], response_model_exclude_none=True)
def bulk_assign_tickets(
    bulk_in: BulkTicketAssignRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    tickets = incident_service.bulk_assign_tickets(db, bulk_in, current_user)
    return [_build_incident_response(db, t, current_user) for t in tickets]


@router.post("/{incident_id}/transfer", response_model=IncidentResponse, response_model_exclude_none=True)
def transfer_ticket(
    incident_id: UUID,
    transfer_in: TicketTransferRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    ticket = incident_service.transfer_ticket(db, incident_id, transfer_in, current_user)
    return _build_incident_response(db, ticket, current_user)


@router.post("/{incident_id}/request-info", response_model=IncidentResponse, response_model_exclude_none=True)
def request_customer_info(
    incident_id: UUID,
    req_in: TicketRequestInfoRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    ticket = incident_service.request_info(db, incident_id, req_in, current_user)
    return _build_incident_response(db, ticket, current_user)


@router.post("/{incident_id}/hold", response_model=IncidentResponse, response_model_exclude_none=True)
def put_on_hold(
    incident_id: UUID,
    hold_in: TicketHoldRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    ticket = incident_service.put_on_hold(db, incident_id, hold_in, current_user)
    return _build_incident_response(db, ticket, current_user)


@router.post("/{incident_id}/resume", response_model=IncidentResponse, response_model_exclude_none=True)
def resume_ticket(
    incident_id: UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    ticket = incident_service.resume_ticket(db, incident_id, current_user)
    return _build_incident_response(db, ticket, current_user)


@router.post("/{incident_id}/acknowledge", response_model=IncidentResponse, response_model_exclude_none=True)
def acknowledge_ticket(
    incident_id: UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    ticket = incident_service.acknowledge_ticket(db, incident_id, current_user)
    return _build_incident_response(db, ticket, current_user)


@router.post("/{incident_id}/reopen", response_model=IncidentResponse, response_model_exclude_none=True)
def reopen_ticket(
    incident_id: UUID,
    reopen_in: TicketReopenRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    ticket = incident_service.reopen_ticket(db, incident_id, reopen_in, current_user)
    return _build_incident_response(db, ticket, current_user)


@router.post("/{incident_id}/escalate", response_model=IncidentResponse, response_model_exclude_none=True)
def escalate_ticket(
    incident_id: UUID,
    escalate_in: TicketEscalateRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    ticket = incident_service.escalate_ticket(db, incident_id, escalate_in, current_user)
    return _build_incident_response(db, ticket, current_user)


@router.post("/{incident_id}/recall-msp", response_model=IncidentResponse, response_model_exclude_none=True)
def recall_ticket_from_msp(
    incident_id: UUID,
    reason: Optional[str] = Query(None, description="Reason for recalling escalation"),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    ticket = incident_service.recall_from_msp(db, incident_id, current_user, reason=reason)
    return _build_incident_response(db, ticket, current_user)


@router.post("/{incident_id}/resolve", response_model=IncidentResponse, response_model_exclude_none=True)
def resolve_ticket(
    incident_id: UUID,
    resolve_in: TicketResolveRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    ticket = incident_service.resolve_ticket(db, incident_id, resolve_in, current_user)
    return _build_incident_response(db, ticket, current_user)


@router.post("/{incident_id}/close", response_model=IncidentResponse, response_model_exclude_none=True)
def close_ticket(
    incident_id: UUID,
    close_in: Optional[TicketCloseRequest] = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    ticket = incident_service.close_ticket(db, incident_id, close_in or TicketCloseRequest(), current_user)
    return _build_incident_response(db, ticket, current_user)


@router.delete("/{incident_id}", response_model=IncidentResponse, response_model_exclude_none=True)
def delete_incident(
    incident_id: UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    ticket = incident_service.delete_incident(db, incident_id, user_id=current_user.id)
    return _build_incident_response(db, ticket, current_user)


def _build_attachment_response(db: Session, att: TicketAttachment) -> TicketAttachmentResponse:
    uploader = db.query(User).filter(User.id == att.uploaded_by_id).first() if att.uploaded_by_id else None
    res = TicketAttachmentResponse.model_validate(att)
    res.uploaded_by_name = uploader.full_name if uploader else "User"
    return res


def _build_comment_response(db: Session, comment: CustomerComment) -> TicketCommentResponse:
    author = db.query(User).filter(User.id == comment.created_by).first() if comment.created_by else None
    comment_attachments = db.query(TicketAttachment).filter(
        TicketAttachment.comment_id == comment.id,
        TicketAttachment.is_deleted == False
    ).order_by(TicketAttachment.created_at).all()

    att_responses = [_build_attachment_response(db, a) for a in comment_attachments]

    res = TicketCommentResponse.model_validate(comment)
    res.author_name = author.full_name if author else "User"
    res.author_role = author.role if author else "user"
    res.attachments = att_responses
    return res


def _build_work_note_response(db: Session, note: WorkNote) -> WorkNoteResponse:
    author = db.query(User).filter(User.id == note.created_by).first() if note.created_by else None
    note_attachments = db.query(TicketAttachment).filter(
        TicketAttachment.work_note_id == note.id,
        TicketAttachment.is_deleted == False
    ).order_by(TicketAttachment.created_at).all()

    att_responses = [_build_attachment_response(db, a) for a in note_attachments]

    res = WorkNoteResponse.model_validate(note)
    res.author_name = author.full_name if author else "Agent"
    res.attachments = att_responses
    return res


# --- Customer Discussion Threads (Visible to User & Staff) ---
@router.post("/{incident_id}/comments", status_code=status.HTTP_201_CREATED)
def add_customer_comment(
    incident_id: str,
    comment_in: ExternalCommentCreateRequest,
    db: Session = Depends(get_db),
    current_user: Optional[User] = Depends(get_current_user_optional),
    x_api_key: Optional[str] = Header(None, alias="X-API-Key"),
    x_itsm_api_key: Optional[str] = Header(None, alias="X-ITSM-API-Key"),
    authorization: Optional[str] = Header(None, alias="Authorization"),
):
    raw_key = x_api_key or x_itsm_api_key or authorization
    if raw_key and (current_user is None or "scz_" in raw_key):
        return integration_service.add_external_comment(db, incident_id, comment_in, raw_key)

    if not current_user:
        raise HTTPException(status_code=401, detail="Authentication credentials required.")

    ticket = integration_service.resolve_ticket_by_id_or_number(db, incident_id)
    if not ticket:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Incident not found")
    ticket_comment_in = TicketCommentCreate(content=comment_in.content)
    comment = incident_service.add_comment(db, ticket.id, ticket_comment_in, current_user)
    return _build_comment_response(db, comment)


@router.get("/{incident_id}/comments", response_model=List[TicketCommentResponse])
def get_customer_comments(
    incident_id: UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    incident_service.get_incident(db, incident_id, current_user=current_user)
    comments = incident_service.get_comments(db, incident_id)
    return [_build_comment_response(db, c) for c in comments]


# --- Internal Work Notes (Staff Only) ---
@router.post("/{incident_id}/work-notes", response_model=WorkNoteResponse)
def add_work_note(
    incident_id: UUID,
    work_note_in: WorkNoteCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    if (current_user.role or "").lower() in ["user", "end_user", "employee"]:
        raise HTTPException(status_code=403, detail="Only IT staff can add internal work notes")
    note = incident_service.add_work_note(db, incident_id, work_note_in, user_id=current_user.id)
    return _build_work_note_response(db, note)


@router.get("/{incident_id}/work-notes", response_model=List[WorkNoteResponse])
def get_work_notes(
    incident_id: UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    incident_service.get_incident(db, incident_id, current_user=current_user)
    if (current_user.role or "").lower() in ["user", "end_user", "employee"]:
        return []
    notes = incident_service.get_work_notes(db, incident_id)
    return [_build_work_note_response(db, n) for n in notes]


# --- Attachments ---
@router.post("/{incident_id}/attachments", response_model=TicketAttachmentResponse)
def upload_attachment(
    incident_id: UUID,
    file: UploadFile = File(...),
    comment_id: Optional[UUID] = Form(None),
    work_note_id: Optional[UUID] = Form(None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    att = incident_service.upload_attachment(
        db, incident_id, file, current_user, comment_id=comment_id, work_note_id=work_note_id
    )
    return _build_attachment_response(db, att)


@router.get("/{incident_id}/attachments", response_model=List[TicketAttachmentResponse])
def list_attachments(
    incident_id: UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    attachments = incident_service.get_attachments(db, incident_id)
    user_role = (current_user.role or "user").lower().strip()
    is_staff = (
        current_user.is_superuser or
        getattr(current_user, "is_primary_admin", False) or
        any(k in user_role for k in ("admin", "manager", "agent", "engineer", "technician", "lead", "servicedesk", "support")) or
        user_role.startswith("incident_agent_") or
        user_role.startswith("problem_agent_") or
        current_user.assignment_group_id is not None
    )

    result = []
    for a in attachments:
        # Internal Work Note attachments are NEVER exposed to end users
        if not is_staff and a.work_note_id is not None:
            continue
        uploader = db.query(User).filter(User.id == a.uploaded_by_id).first()
        res = TicketAttachmentResponse.model_validate(a)
        res.uploaded_by_name = uploader.full_name if uploader else "User"
        result.append(res)
    return result


@router.get("/{incident_id}/attachments/{attachment_id}/view")
def view_attachment(
    incident_id: UUID,
    attachment_id: UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user_with_token_param)
):
    attachments = incident_service.get_attachments(db, incident_id)
    target = next((a for a in attachments if a.id == attachment_id), None)
    if not target or not os.path.exists(target.file_path):
        raise HTTPException(status_code=404, detail="File not found")

    user_role = (current_user.role or "user").lower().strip()
    is_staff = (
        current_user.is_superuser or
        getattr(current_user, "is_primary_admin", False) or
        any(k in user_role for k in ("admin", "manager", "agent", "engineer", "technician", "lead", "servicedesk", "support")) or
        user_role.startswith("incident_agent_") or
        user_role.startswith("problem_agent_") or
        current_user.assignment_group_id is not None
    )

    # Security check: Internal work note attachments are restricted to staff only
    if not is_staff and target.work_note_id is not None:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access denied: Internal work note attachments are restricted to staff."
        )

    guessed_type, _ = mimetypes.guess_type(target.filename)
    media_type = guessed_type or target.content_type or "application/octet-stream"

    return FileResponse(
        target.file_path,
        media_type=media_type,
        headers={"Content-Disposition": f'inline; filename="{target.filename}"'}
    )


@router.get("/{incident_id}/attachments/{attachment_id}/download")
def download_attachment(
    incident_id: UUID,
    attachment_id: UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user_with_token_param)
):
    attachments = incident_service.get_attachments(db, incident_id)
    target = next((a for a in attachments if a.id == attachment_id), None)
    if not target or not os.path.exists(target.file_path):
        raise HTTPException(status_code=404, detail="File not found")

    user_role = (current_user.role or "user").lower().strip()
    is_staff = (
        current_user.is_superuser or
        getattr(current_user, "is_primary_admin", False) or
        any(k in user_role for k in ("admin", "manager", "agent", "engineer", "technician", "lead", "servicedesk", "support")) or
        user_role.startswith("incident_agent_") or
        user_role.startswith("problem_agent_") or
        current_user.assignment_group_id is not None
    )

    # Security check: Internal work note attachments are restricted to staff only
    if not is_staff and target.work_note_id is not None:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access denied: Internal work note attachments are restricted to staff."
        )

    guessed_type, _ = mimetypes.guess_type(target.filename)
    media_type = guessed_type or target.content_type or "application/octet-stream"

    return FileResponse(
        target.file_path,
        filename=target.filename,
        media_type=media_type,
        headers={"Content-Disposition": f'attachment; filename="{target.filename}"'}
    )


@router.delete("/{incident_id}/attachments/{attachment_id}")
def delete_attachment(
    incident_id: UUID,
    attachment_id: UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    return incident_service.delete_attachment(db, incident_id, attachment_id, current_user)


# --- Timeline ---

@router.get("/{incident_id}/timeline", response_model=List[TicketTimelineResponse])
def get_ticket_timeline(
    incident_id: UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    import re
    from datetime import datetime

    caller_role = (getattr(current_user, "role", "") or "").lower().strip()
    is_staff = (
        getattr(current_user, "is_superuser", False)
        or (caller_role not in ["user", "end_user", "employee", "customer_user", "customer_employee"] and not getattr(current_user, "is_end_user", False))
    )

    incident_service.get_incident(db, incident_id, current_user=current_user)
    entries = incident_service.get_timeline(db, incident_id)
    result = []
    for e in entries:
        actor = db.query(User).filter(User.id == e.actor_id).first() if e.actor_id else None
        res = TicketTimelineResponse.model_validate(e)
        if res.description:
            # Strip technical internal markers like [Rule-ID: ...] and [Rule Executed: ...] from UI response
            cleaned_desc = re.sub(r'\s*\[Rule-ID:[^\]]+\]', '', res.description, flags=re.IGNORECASE)
            cleaned_desc = re.sub(r'\s*\[Rule Executed:[^\]]+\]', '', cleaned_desc, flags=re.IGNORECASE)
            cleaned_desc = re.sub(r'\s*\.\s*\.', '.', cleaned_desc)
            cleaned_desc = re.sub(r'\s{2,}', ' ', cleaned_desc).strip()
            res.description = cleaned_desc
        if actor:
            res.actor_name = actor.full_name or actor.email
            res.actor_role = actor.role
            res.actor_email = actor.email
        else:
            res.actor_name = "System Auto-Engine"
            res.actor_role = "System"
        result.append(res)

    if not is_staff:
        # Customers and unauthorized external users must not see internal work notes
        result = [
            r for r in result
            if not (
                "work note" in (r.action_type or "").lower()
                or "internal note" in (r.action_type or "").lower()
                or "support comment" in (r.action_type or "").lower()
            )
        ]
    else:
        # For authorized staff, ensure all existing work notes from WorkNote table are merged into timeline
        existing_notes_content = {
            (r.description or "").strip()
            for r in result
            if "work note" in (r.action_type or "").lower() or "internal note" in (r.action_type or "").lower()
        }
        raw_notes = incident_service.get_work_notes(db, incident_id)
        for wn in raw_notes:
            if wn.content and wn.content.strip() not in existing_notes_content:
                actor = db.query(User).filter(User.id == wn.created_by).first() if wn.created_by else None
                result.append(
                    TicketTimelineResponse(
                        id=wn.id,
                        ticket_id=incident_id,
                        action_type="Work Note",
                        description=wn.content,
                        created_at=wn.created_at,
                        actor_id=wn.created_by,
                        actor_name=actor.full_name or actor.email if actor else "Staff",
                        actor_role=actor.role if actor else "Agent",
                        actor_email=actor.email if actor else None
                    )
                )

        result.sort(key=lambda x: x.created_at or datetime.min, reverse=True)

    return result


@router.post("/{incident_id}/convert-to-kb")
def convert_incident_to_kb_incident_endpoint(
    incident_id: UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    """Convert a resolved ticket summary into a draft KB article."""
    from app.modules.knowledge_base.api import convert_incident_to_kb
    return convert_incident_to_kb(incident_id=incident_id, db=db, current_user=current_user)
