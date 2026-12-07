from fastapi import APIRouter, Depends, Query, HTTPException, status
from sqlalchemy.orm import Session
from sqlalchemy import func, or_, and_, case, desc, asc
from pydantic import BaseModel
from typing import Dict, Optional, List, Any
from datetime import datetime, timezone, timedelta
from uuid import UUID
import re
from app.api.deps import get_db, require_role, get_current_active_user
from app.models.user import User
from app.models.ticket import Ticket
from app.models.customer import Customer
from app.models.assignment_group import AssignmentGroup, GroupMember, GroupManager
from app.models.category import Category, SubCategory
from app.api.tenant_scope import resolve_tenant_scope

router = APIRouter()

class TrendItem(BaseModel):
    day: str
    date: str
    created: int
    resolved: int

class ReportsSummaryResponse(BaseModel):
    total_tickets: Optional[int] = 0
    open_tickets: Optional[int] = 0
    resolved_tickets: Optional[int] = 0
    sla_compliance_rate: Optional[float] = 0.0
    avg_resolution_hours: Optional[float] = 0.0
    by_priority: Optional[Dict[str, int]] = {}
    by_group: Optional[Dict[str, int]] = {}
    by_status: Optional[Dict[str, int]] = {}
    resp_breached_count: Optional[int] = 0
    res_breached_count: Optional[int] = 0
    at_risk_count: Optional[int] = 0
    resp_compliance_rate: Optional[float] = None
    res_compliance_rate: Optional[float] = None
    total_customers: Optional[int] = None
    active_staff_count: Optional[int] = None
    active_incidents: Optional[int] = None
    critical_p1_count: Optional[int] = None
    trend_7d: Optional[List[TrendItem]] = None
    sparklines: Optional[Dict[str, List[float]]] = None



CANONICAL_PRIORITIES = ["P1 - Critical", "P2 - High", "P3 - Moderate", "P4 - Low"]

def normalize_priority(val: Optional[str]) -> str:
    if not val:
        return "P4 - Low"
    s = str(val).lower().strip()
    if "1" in s or "critical" in s:
        return "P1 - Critical"
    if "2" in s or "high" in s:
        return "P2 - High"
    if "3" in s or "moderate" in s or "medium" in s:
        return "P3 - Moderate"
    if "4" in s or "low" in s:
        return "P4 - Low"
    return "P4 - Low"

def format_utc_iso(dt: Any) -> Optional[str]:
    if not dt:
        return None
    if isinstance(dt, str):
        return dt if dt.endswith("Z") else dt + "Z"
    try:
        iso = dt.isoformat()
        if not getattr(dt, "tzinfo", None) and not iso.endswith("Z"):
            return iso + "Z"
        return iso
    except Exception:
        return str(dt)


_END_USER_ROLES = {"user", "employee", "end_user", "requester", "customer_user", "customer_employee"}


def _resolve_ticket_worker_names(db: Session, tickets: List[Any]) -> Dict[Any, str]:
    """
    Resolve the agent/engineer who actually worked on each incident using:
    1. resolved_by (who actually completed/resolved the incident)
    2. assigned_to_id (currently assigned engineer)
    3. acknowledged_by_id (who acknowledged when unassigned)
    4. Latest internal WorkNote authored by support staff
    5. Latest TicketTimeline action performed by support staff
    6. updated_by (only if support staff, never end-user/requester)
    """
    if not tickets:
        return {}

    from app.models.ticket import WorkNote
    from app.models.ticket_timeline import TicketTimeline

    direct_uid_by_tid: Dict[Any, Any] = {}
    fallback_tid_list: List[Any] = []
    updated_by_by_tid: Dict[Any, Any] = {}

    for t in tickets:
        tid = getattr(t, "id", None)
        if tid is None:
            continue
        res_uid = getattr(t, "resolved_by", None)
        ass_uid = getattr(t, "assigned_to_id", None)
        ack_uid = getattr(t, "acknowledged_by_id", None)
        cand = res_uid or ass_uid or ack_uid
        if cand:
            direct_uid_by_tid[tid] = cand
        else:
            fallback_tid_list.append(tid)
            upd_uid = getattr(t, "updated_by", None)
            if upd_uid:
                updated_by_by_tid[tid] = upd_uid

    if fallback_tid_list:
        wn_rows = (
            db.query(WorkNote.ticket_id, WorkNote.created_by, User.role)
            .join(User, WorkNote.created_by == User.id)
            .filter(
                WorkNote.ticket_id.in_(fallback_tid_list),
                WorkNote.is_deleted == False,
            )
            .order_by(desc(WorkNote.created_at))
            .all()
        )
        for tid, actor_uid, actor_role in wn_rows:
            if tid not in direct_uid_by_tid and actor_uid:
                if (actor_role or "").lower().strip() not in _END_USER_ROLES:
                    direct_uid_by_tid[tid] = actor_uid

        still_missing = [tid for tid in fallback_tid_list if tid not in direct_uid_by_tid]
        if still_missing:
            tl_rows = (
                db.query(TicketTimeline.ticket_id, TicketTimeline.actor_id, User.role)
                .join(User, TicketTimeline.actor_id == User.id)
                .filter(
                    TicketTimeline.ticket_id.in_(still_missing),
                    TicketTimeline.is_deleted == False,
                )
                .order_by(desc(TicketTimeline.created_at))
                .all()
            )
            for tid, actor_uid, actor_role in tl_rows:
                if tid not in direct_uid_by_tid and actor_uid:
                    if (actor_role or "").lower().strip() not in _END_USER_ROLES:
                        direct_uid_by_tid[tid] = actor_uid

        still_missing_upd = [
            (tid, updated_by_by_tid[tid])
            for tid in fallback_tid_list
            if tid not in direct_uid_by_tid and tid in updated_by_by_tid
        ]
        if still_missing_upd:
            upd_uids = list({uid for _, uid in still_missing_upd})
            upd_users = db.query(User.id, User.role).filter(User.id.in_(upd_uids)).all()
            staff_upd_ids = {
                uid for uid, role in upd_users
                if (role or "").lower().strip() not in _END_USER_ROLES
            }
            for tid, uid in still_missing_upd:
                if uid in staff_upd_ids:
                    direct_uid_by_tid[tid] = uid

    needed_uids = list({uid for uid in direct_uid_by_tid.values() if uid})
    user_name_map: Dict[Any, str] = {}
    if needed_uids:
        for uid, full_name, email in db.query(User.id, User.full_name, User.email).filter(User.id.in_(needed_uids)).all():
            user_name_map[uid] = (full_name or email or "").strip()

    return {
        getattr(t, "id", None): (
            user_name_map.get(direct_uid_by_tid.get(getattr(t, "id", None)), "") or "Unassigned"
        )
        for t in tickets
        if getattr(t, "id", None) is not None
    }


def get_scoped_assignment_groups_query(db: Session, current_user: Any, customer_id: Optional[str] = None):
    is_cust_user = bool(getattr(current_user, "customer_id", None))
    scoped_ag_query = db.query(AssignmentGroup).filter(AssignmentGroup.is_deleted == False)
    if is_cust_user:
        scoped_ag_query = scoped_ag_query.filter(AssignmentGroup.customer_id == current_user.customer_id)
    elif getattr(current_user, "msp_id", None):
        scoped_ag_query = scoped_ag_query.filter(AssignmentGroup.msp_id == current_user.msp_id)
        raw_cust = str(customer_id or "").strip()
        if raw_cust and raw_cust.lower() not in ("all", "none", "", "null", "undefined"):
            if raw_cust.lower() in ("msp_internal", "internal", "msp"):
                scoped_ag_query = scoped_ag_query.filter(
                    or_(AssignmentGroup.customer_id.is_(None), AssignmentGroup.owner_type == "MSP")
                )
            else:
                try:
                    c_uuid = UUID(raw_cust)
                    scoped_ag_query = scoped_ag_query.filter(AssignmentGroup.customer_id == c_uuid)
                except (ValueError, TypeError):
                    cust_rec = db.query(Customer).filter(
                        Customer.is_deleted == False,
                        or_(
                            Customer.name.ilike(raw_cust),
                            Customer.slug.ilike(raw_cust),
                            Customer.code.ilike(raw_cust),
                            Customer.name.ilike(f"%{raw_cust}%")
                        )
                    ).first()
                    if cust_rec:
                        scoped_ag_query = scoped_ag_query.filter(AssignmentGroup.customer_id == cust_rec.id)
                    else:
                        scoped_ag_query = scoped_ag_query.join(Customer, AssignmentGroup.customer_id == Customer.id).filter(Customer.name.ilike(f"%{raw_cust}%"))
        else:
            scoped_ag_query = scoped_ag_query.filter(
                or_(AssignmentGroup.customer_id.is_(None), AssignmentGroup.owner_type == "MSP")
            )
    return scoped_ag_query


CANONICAL_STATUSES = [
    "New",
    "In Progress",
    "On Hold",
    "Waiting for Customer",
    "Resolved",
    "Closed",
    "Reopened",
]

def normalize_status(val: Optional[str]) -> str:
    if not val:
        return "New"
    s = str(val).strip()
    s_lower = s.lower()
    if s_lower in ("pending msp", "pending_msp"):
        return "New"
    if s_lower in ("acknowledged", "accepted"):
        return "New"
    if s_lower in ("assigned",):
        return "In Progress"
    if "progress" in s_lower:
        return "In Progress"
    if "waiting" in s_lower or "customer" in s_lower:
        return "Waiting for Customer"
    if "hold" in s_lower:
        return "On Hold"
    if "resolved" in s_lower:
        return "Resolved"
    if "closed" in s_lower:
        return "Closed"
    if "reopen" in s_lower:
        return "Reopened"
    if "new" in s_lower:
        return "New"
    if s in CANONICAL_STATUSES:
        return s
    return "New"


# ─────────────────────────────────────────────────────────────────────────────
# 1. Existing Reports Summary endpoint (PRESERVED for Dashboard compatibility)
# ─────────────────────────────────────────────────────────────────────────────

def _build_trend_buckets(date_range_val: Optional[str], start_dt: Optional[datetime], end_dt: Optional[datetime], now_utc: datetime):
    """Build (label, iso_date, bucket_start_utc, bucket_end_utc) buckets matching the requested range granularity."""
    import calendar
    ist_offset = timedelta(hours=5, minutes=30)
    dr = str(date_range_val or "").lower().strip()

    eff_end = min(end_dt, now_utc) if end_dt else now_utc
    if start_dt and eff_end < start_dt:
        eff_end = end_dt or start_dt

    start_ist = (start_dt or (now_utc - timedelta(days=6)).replace(hour=0, minute=0, second=0, microsecond=0)) + ist_offset
    end_ist = eff_end + ist_offset
    s_date = start_ist.date()
    e_date = end_ist.date()
    span_days = max(1, (e_date - s_date).days + 1)

    buckets = []
    # Monthly buckets for multi-month ranges (>65 days or explicit 3-month preset)
    if dr in ("last_3_months", "last 3 months", "3m", "90d", "last 90 days", "last_90_days") or span_days > 65:
        cur_y, cur_m = s_date.year, s_date.month
        end_ym = (e_date.year, e_date.month)
        while (cur_y, cur_m) <= end_ym:
            last_day = calendar.monthrange(cur_y, cur_m)[1]
            m_start_d = max(s_date, datetime(cur_y, cur_m, 1).date())
            m_end_d = min(e_date, datetime(cur_y, cur_m, last_day).date())
            b_start_utc = datetime.combine(m_start_d, datetime.min.time()) - ist_offset
            b_end_utc = min(eff_end, datetime.combine(m_end_d, datetime.max.time()) - ist_offset)
            lbl = m_start_d.strftime("%b %Y") if s_date.year != e_date.year else m_start_d.strftime("%b")
            buckets.append((lbl, str(m_start_d), b_start_utc, b_end_utc))
            if cur_m == 12:
                cur_y += 1
                cur_m = 1
            else:
                cur_m += 1
        return buckets

    # Weekly buckets for monthly presets (>7 days) or medium ranges (36..65 days)
    if (dr in ("this month", "this_month", "last month", "last_month") and span_days > 7) or span_days > 35:
        cur_d = s_date
        while cur_d <= e_date:
            w_end_d = min(e_date, cur_d + timedelta(days=6))
            b_start_utc = datetime.combine(cur_d, datetime.min.time()) - ist_offset
            b_end_utc = min(eff_end, datetime.combine(w_end_d, datetime.max.time()) - ist_offset)
            lbl = f"{cur_d.strftime('%b')} {cur_d.day}-{w_end_d.day}" if cur_d.month == w_end_d.month else f"{cur_d.strftime('%b %d')}-{w_end_d.strftime('%b %d')}"
            buckets.append((lbl, str(cur_d), b_start_utc, b_end_utc))
            cur_d = w_end_d + timedelta(days=1)
        return buckets

    # Daily buckets (Last 7 Days, Last 30 Days, <=35d custom, or early This Month)
    cur_d = s_date
    while cur_d <= e_date:
        b_start_utc = datetime.combine(cur_d, datetime.min.time()) - ist_offset
        b_end_utc = min(eff_end, datetime.combine(cur_d, datetime.max.time()) - ist_offset)
        lbl = cur_d.strftime("%b %d").replace(" 0", " ")
        buckets.append((lbl, str(cur_d), b_start_utc, b_end_utc))
        cur_d = cur_d + timedelta(days=1)
    return buckets


@router.get("", response_model=ReportsSummaryResponse)
@router.get("/", response_model=ReportsSummaryResponse)
@router.get("/summary", response_model=ReportsSummaryResponse)
def get_reports_summary(
    group: str = "All",
    customer_id: Optional[str] = Query(None),
    date_range: Optional[str] = Query(None),
    start_date: Optional[str] = Query(None),
    end_date: Optional[str] = Query(None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    """Compute real-time ITSM metrics and SLA breach analytics from database records scoped to user role, tenant & date range."""
    date_range_val = _unwrap_val(date_range)
    start_date_val = _unwrap_val(start_date)
    end_date_val = _unwrap_val(end_date)
    start_dt, end_dt = get_date_bounds(date_range_val, start_date_val, end_date_val)
    is_date_filtered = bool(start_dt is not None or end_dt is not None)

    base_query = build_scoped_report_query(
        db=db,
        current_user=current_user,
        date_range=date_range_val,
        start_date=start_date_val,
        end_date=end_date_val,
        customer_id=customer_id,
        group=group,
    )

    # Filter Active Incidents (Exclude Closed and Cancelled)
    active_query = base_query.filter(~Ticket.status.in_(["Closed", "Cancelled"]))

    # Status breakdown (Active Incidents)
    status_rows = active_query.with_entities(Ticket.status, func.count(Ticket.id)).group_by(Ticket.status).all()
    by_status_counts = {s: 0 for s in CANONICAL_STATUSES}
    for r in status_rows:
        by_status_counts[normalize_status(r[0])] += r[1]
    by_status = {s: by_status_counts[s] for s in CANONICAL_STATUSES if by_status_counts[s] > 0}
    total_active = sum(by_status.values())
    resolved_tickets = base_query.filter(Ticket.status.in_(["Resolved"])).count()
    open_tickets = sum(count for st, count in by_status.items() if st not in ("Closed", "Cancelled", "Resolved"))

    # Priority breakdown (Active Incidents) - strictly 4 canonical priorities
    priority_rows = active_query.with_entities(Ticket.priority, func.count(Ticket.id)).group_by(Ticket.priority).all()
    by_priority_counts = {p: 0 for p in CANONICAL_PRIORITIES}
    for r in priority_rows:
        by_priority_counts[normalize_priority(r[0])] += r[1]
    by_priority = {p: by_priority_counts[p] for p in CANONICAL_PRIORITIES if by_priority_counts[p] > 0}

    # Group breakdown (Active Incidents) - always resolve the latest group name from AssignmentGroup
    try:
        # Reconcile any tickets that have an outdated assigned_group string snapshot
        mismatched_tickets = (
            db.query(Ticket, AssignmentGroup.name)
            .join(AssignmentGroup, Ticket.assignment_group_id == AssignmentGroup.id)
            .filter(Ticket.assigned_group != AssignmentGroup.name)
            .all()
        )
        if mismatched_tickets:
            for t_item, real_grp_name in mismatched_tickets:
                t_item.assigned_group = real_grp_name
            db.commit()
    except Exception:
        pass

    group_rows = (
        active_query.outerjoin(AssignmentGroup, Ticket.assignment_group_id == AssignmentGroup.id)
        .with_entities(
            func.coalesce(AssignmentGroup.name, Ticket.assigned_group),
            func.count(Ticket.id)
        )
        .group_by(func.coalesce(AssignmentGroup.name, Ticket.assigned_group))
        .all()
    )
    by_group = {}
    for r in group_rows:
        g_raw = (r[0] or "").strip()
        if not g_raw or g_raw.lower() in ("pending msp", "pending_msp", "unassigned", "null", "none"):
            g_name = "General"
        else:
            g_name = g_raw
        by_group[g_name] = by_group.get(g_name, 0) + r[1]

    # Dynamic Real-Time SLA Compliance calculation via SQL
    now_utc = datetime.utcnow()
    
    resp_breached_condition = or_(
        Ticket.response_breached == True,
        and_(
            Ticket.response_sla_due.isnot(None),
            Ticket.response_sla_due <= now_utc,
            Ticket.acknowledged_at.is_(None),
            Ticket.accepted_at.is_(None),
            Ticket.assigned_to_id.is_(None),
            ~Ticket.status.in_(["In Progress", "Work In Progress", "Waiting for Customer", "Pending Customer", "Pending Vendor", "On Hold", "Resolved", "Closed", "Cancelled"])
        ),
        and_(
            Ticket.response_sla_due.isnot(None),
            func.coalesce(Ticket.acknowledged_at, Ticket.accepted_at) > Ticket.response_sla_due
        )
    )
    resp_breached_q = active_query.filter(resp_breached_condition)
    resp_breached_count = resp_breached_q.count()

    res_breached_q = active_query.filter(
        or_(
            Ticket.resolution_breached == True,
            and_(
                Ticket.resolution_sla_due.isnot(None),
                Ticket.resolution_sla_due <= now_utc,
                ~Ticket.status.in_(["Resolved", "Closed", "Cancelled"])
            )
        )
    )
    res_breached_count = res_breached_q.count()

    # Dynamic SLA At Risk calculation (tickets approaching breach within 30 mins)
    thirty_mins_ahead = now_utc + timedelta(minutes=30)
    at_risk_count = active_query.filter(
        ~Ticket.status.in_(["Resolved", "Closed", "Cancelled"]),
        Ticket.resolution_breached == False,
        Ticket.resolution_sla_due.isnot(None),
        Ticket.resolution_sla_due > now_utc,
        Ticket.resolution_sla_due <= thirty_mins_ahead
    ).count()

    total_eval = base_query.count()
    active_sla_eval = active_query.count()
    sla_breached_count = active_query.filter(
        or_(
            Ticket.resolution_breached == True,
            and_(
                Ticket.resolution_sla_due.isnot(None),
                Ticket.resolution_sla_due <= now_utc,
                ~Ticket.status.in_(["Resolved", "Closed", "Cancelled"])
            ),
            resp_breached_condition
        )
    ).count()
    resp_compliance_rate = round(max(0.0, ((active_sla_eval - resp_breached_count) / active_sla_eval) * 100.0), 1) if active_sla_eval > 0 else 0.0
    res_compliance_rate = round(max(0.0, ((active_sla_eval - res_breached_count) / active_sla_eval) * 100.0), 1) if active_sla_eval > 0 else 0.0
    sla_compliance_rate = round((resp_compliance_rate + res_compliance_rate) / 2.0, 1) if active_sla_eval > 0 else 0.0

    # Dynamic Average Resolution Hours calculation
    avg_minutes = base_query.filter(Ticket.status.in_(["Resolved", "Closed"]), Ticket.time_spent > 0).with_entities(func.avg(Ticket.time_spent)).scalar()
    avg_resolution_hours = round(float(avg_minutes) / 60.0, 1) if avg_minutes else 0.0

    days_of_week = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
    seven_days_ago = (now_utc - timedelta(days=6)).replace(hour=0, minute=0, second=0, microsecond=0)

    if is_date_filtered:
        buckets = _build_trend_buckets(date_range_val, start_dt, end_dt, now_utc)
        day_ends = [(lbl, b_end) for (lbl, _, _, b_end) in buckets]
        ticket_entities = (
            base_query.with_entities(
                Ticket.id,
                Ticket.status,
                Ticket.priority,
                Ticket.created_at,
                Ticket.resolved_at,
                Ticket.updated_at,
                Ticket.closed_at,
                Ticket.reopened_at,
                Ticket.response_breached,
                Ticket.resolution_breached,
                Ticket.response_sla_due,
                Ticket.resolution_sla_due,
                Ticket.acknowledged_at,
                Ticket.accepted_at,
                Ticket.assigned_to_id,
                Ticket.assignment_group_id,
                Ticket.assigned_group,
            ).all()
        )
        trend_7d = []
        for lbl, d_iso, b_start, b_end in buckets:
            c_cnt = 0
            r_cnt = 0
            for t in ticket_entities:
                t_c = _to_naive_utc(t.reopened_at if (t.status or "").lower() == "reopened" and t.reopened_at else t.created_at)
                if t_c and b_start <= t_c <= b_end:
                    c_cnt += 1
                if (t.status or "").lower() == "resolved":
                    t_r = _to_naive_utc(t.resolved_at or t.updated_at)
                    if t_r and b_start <= t_r <= b_end:
                        r_cnt += 1
            trend_7d.append(TrendItem(day=lbl, date=d_iso, created=c_cnt, resolved=r_cnt))
    else:
        # Default unfiltered 7-day trend aggregation
        created_trend_rows = (
            base_query.filter(
                or_(
                    Ticket.created_at >= seven_days_ago,
                    and_(func.lower(Ticket.status) == "reopened", func.coalesce(Ticket.reopened_at, Ticket.updated_at) >= seven_days_ago)
                )
            )
            .with_entities(func.date(func.coalesce(Ticket.reopened_at, Ticket.created_at)), func.count(Ticket.id))
            .group_by(func.date(func.coalesce(Ticket.reopened_at, Ticket.created_at)))
            .all()
        )
        created_map = {str(r[0]): r[1] for r in created_trend_rows}

        resolved_trend_rows = (
            base_query.filter(
                func.lower(Ticket.status) == "resolved",
                func.coalesce(Ticket.resolved_at, Ticket.updated_at) >= seven_days_ago
            )
            .with_entities(func.date(func.coalesce(Ticket.resolved_at, Ticket.updated_at)), func.count(Ticket.id))
            .group_by(func.date(func.coalesce(Ticket.resolved_at, Ticket.updated_at)))
            .all()
        )
        resolved_map = {str(r[0]): r[1] for r in resolved_trend_rows}

        trend_7d = []
        for idx in range(7):
            target_dt = (seven_days_ago + timedelta(days=idx)).date()
            date_str = str(target_dt)
            trend_7d.append(TrendItem(
                day=days_of_week[target_dt.weekday()],
                date=date_str,
                created=created_map.get(date_str, 0),
                resolved=resolved_map.get(date_str, 0)
            ))

        # If the last 7 calendar days had 0 created and 0 resolved, fallback to the 7 most recent active days in the dataset
        if sum(t.created for t in trend_7d) == 0 and sum(t.resolved for t in trend_7d) == 0:
            recent_active_dates = (
                base_query.with_entities(func.date(Ticket.created_at))
                .distinct()
                .order_by(desc(func.date(Ticket.created_at)))
                .limit(7)
                .all()
            )
            if recent_active_dates:
                sorted_dates = sorted([r[0] for r in recent_active_dates])
                min_d = sorted_dates[0]
                c_rows = (
                    base_query.filter(func.date(Ticket.created_at) >= min_d)
                    .with_entities(func.date(Ticket.created_at), func.count(Ticket.id))
                    .group_by(func.date(Ticket.created_at))
                    .all()
                )
                c_m = {str(r[0]): r[1] for r in c_rows}
                r_rows = (
                    base_query.filter(
                        func.lower(Ticket.status) == "resolved",
                        func.date(func.coalesce(Ticket.resolved_at, Ticket.updated_at)) >= min_d
                    )
                    .with_entities(func.date(func.coalesce(Ticket.resolved_at, Ticket.updated_at)), func.count(Ticket.id))
                    .group_by(func.date(func.coalesce(Ticket.resolved_at, Ticket.updated_at)))
                    .all()
                )
                r_m = {str(r[0]): r[1] for r in r_rows}
                trend_7d = [
                    TrendItem(
                        day=days_of_week[d.weekday()],
                        date=str(d),
                        created=c_m.get(str(d), 0),
                        resolved=r_m.get(str(d), 0)
                    )
                    for d in sorted_dates
                ]

        # Compute Real Historical KPI Sparklines (7-Day Dynamic Trend)
        has_recent_creations = base_query.filter(Ticket.created_at >= seven_days_ago).first() is not None
        day_ends = []
        if has_recent_creations:
            for idx in range(7):
                target_d = (seven_days_ago + timedelta(days=idx)).date()
                if idx == 6:
                    day_ends.append((target_d, now_utc))
                else:
                    day_ends.append((target_d, datetime.combine(target_d, datetime.max.time())))
        else:
            thirty_days_ago = (now_utc - timedelta(days=30)).replace(hour=0, minute=0, second=0, microsecond=0)
            for idx in range(7):
                if idx == 6:
                    day_ends.append((now_utc.date(), now_utc))
                else:
                    target_d = (thirty_days_ago + timedelta(days=idx * 5)).date()
                    day_ends.append((target_d, datetime.combine(target_d, datetime.max.time())))

        ticket_entities = (
            base_query.filter(
                or_(
                    ~Ticket.status.in_(["Closed", "Cancelled"]),
                    Ticket.created_at >= seven_days_ago,
                    func.coalesce(Ticket.resolved_at, Ticket.updated_at) >= seven_days_ago,
                )
            )
            .with_entities(
                Ticket.id,
                Ticket.status,
                Ticket.priority,
                Ticket.created_at,
                Ticket.resolved_at,
                Ticket.updated_at,
                Ticket.closed_at,
                Ticket.reopened_at,
                Ticket.response_breached,
                Ticket.resolution_breached,
                Ticket.response_sla_due,
                Ticket.resolution_sla_due,
                Ticket.acknowledged_at,
                Ticket.accepted_at,
                Ticket.assigned_to_id,
                Ticket.assignment_group_id,
                Ticket.assigned_group,
            )
            .all()
        )

    # 1. Total Customers (MSP scoped, filtered by registration date when date filter active)
    if current_user.customer_id:
        total_customers_count = 1
        total_customers_spark = [1.0] * len(day_ends)
    else:
        cust_q = db.query(Customer.created_at).filter(Customer.is_deleted == False, Customer.is_active == True)
        if current_user.msp_id:
            cust_q = cust_q.filter(Customer.msp_id == current_user.msp_id)
        cust_created_dates = [_to_naive_utc(r[0]) for r in cust_q.all() if r[0]]
        if is_date_filtered:
            in_range_cust_dates = [
                c_dt for c_dt in cust_created_dates
                if (start_dt is None or c_dt >= start_dt) and (end_dt is None or c_dt <= end_dt)
            ]
            total_customers_count = len(in_range_cust_dates)
            total_customers_spark = [
                float(sum(1 for c_dt in in_range_cust_dates if c_dt <= d_end))
                for _, d_end in day_ends
            ]
            if total_customers_spark:
                total_customers_spark[-1] = float(total_customers_count)
        else:
            total_customers_count = len(cust_created_dates)
            total_customers_spark = [
                float(sum(1 for c_dt in cust_created_dates if c_dt <= d_end))
                for _, d_end in day_ends
            ]

    # 2. Active Staff (Engineers / Admins for this tenant)
    staff_q = db.query(User.created_at).filter(User.is_active == True, User.is_deleted == False)
    if current_user.customer_id:
        staff_q = staff_q.filter(User.customer_id == current_user.customer_id)
    elif current_user.msp_id:
        staff_q = staff_q.filter(
            User.msp_id == current_user.msp_id,
            User.customer_id.is_(None),
            User.user_type != "customer"
        )
    staff_created_dates = [_to_naive_utc(r[0]) for r in staff_q.all() if r[0]]
    if is_date_filtered and end_dt is not None:
        active_staff_count = sum(1 for u_dt in staff_created_dates if u_dt <= end_dt)
    else:
        active_staff_count = len(staff_created_dates)
    active_staff_spark = [
        float(sum(1 for u_dt in staff_created_dates if u_dt <= d_end))
        for _, d_end in day_ends
    ]
    if active_staff_spark:
        active_staff_spark[-1] = float(active_staff_count)

    # 3. Dynamic Ticket Sparklines matching the filtered buckets
    active_incidents_spark = []
    critical_p1_spark = []
    sla_at_risk_spark = []
    response_sla_spark = []
    resolution_sla_spark = []
    sla_compliant_spark = []
    my_queue_spark = []
    available_queue_spark = []
    in_progress_spark = []
    on_hold_spark = []
    resolved_spark = []
    resolved_by_me_spark = []

    last_idx = max(0, len(day_ends) - 1)
    p1_active_total = by_priority_counts.get("P1 - Critical", 0) + by_priority_counts.get("P1", 0)

    for d_idx, (_, d_end) in enumerate(day_ends):
        is_last = (d_idx == last_idx)

        def is_active_at(t, target_end=d_end):
            t_c = _to_naive_utc(t.created_at)
            if not t_c or t_c > target_end:
                return False
            if t.status in ("Cancelled",):
                return False
            if t.status in ("Closed",):
                close_time = _to_naive_utc(t.closed_at or t.updated_at)
                if close_time and close_time <= target_end:
                    return False
                if target_end == now_utc or (is_last and end_dt and target_end >= end_dt):
                    return False
            return True

        active_at_d = [t for t in ticket_entities if is_active_at(t, d_end)]
        active_cnt = len(active_at_d)
        active_incidents_spark.append(float(total_active if is_last else active_cnt))

        # Critical P1
        p1_cnt = sum(1 for t in active_at_d if normalize_priority(t.priority) == "P1 - Critical")
        critical_p1_spark.append(float(p1_active_total if is_last else p1_cnt))

        # Response SLA breached on/up to d_end
        def is_resp_breached_at(t, target_end=d_end):
            t_c = _to_naive_utc(t.created_at)
            t_due = _to_naive_utc(t.response_sla_due)
            if not t_c or t_c > target_end:
                return False
            if t.response_breached:
                if t_due:
                    return t_due <= target_end
                return True
            if t_due and t_due <= target_end:
                ack = _to_naive_utc(t.acknowledged_at or t.accepted_at)
                if not ack or ack > t_due:
                    return True
            return False

        resp_br_cnt = sum(1 for t in active_at_d if is_resp_breached_at(t, d_end))
        response_sla_spark.append(float(resp_breached_count if is_last else resp_br_cnt))

        # Resolution SLA breached on/up to d_end
        def is_res_breached_at(t, target_end=d_end):
            t_c = _to_naive_utc(t.created_at)
            t_due = _to_naive_utc(t.resolution_sla_due)
            if not t_c or t_c > target_end:
                return False
            if t.resolution_breached:
                if t_due:
                    return t_due <= target_end
                return True
            if t_due and t_due <= target_end:
                t_res = _to_naive_utc(t.resolved_at)
                if not t_res or t_res > t_due:
                    return True
            return False

        res_br_cnt = sum(1 for t in active_at_d if is_res_breached_at(t, d_end))
        resolution_sla_spark.append(float(res_breached_count if is_last else res_br_cnt))

        # SLA At Risk (<30 mins)
        if is_last:
            at_risk_d = at_risk_count
        else:
            thirty_m = d_end + timedelta(minutes=30)
            at_risk_d = sum(
                1 for t in active_at_d
                if t.status not in ("Resolved", "Closed", "Cancelled")
                and not t.resolution_breached
                and t.resolution_sla_due
                and _to_naive_utc(t.resolution_sla_due) > d_end
                and _to_naive_utc(t.resolution_sla_due) <= thirty_m
            )
        sla_at_risk_spark.append(float(at_risk_d))

        # SLA Compliance % (Average of Response SLA and Resolution SLA)
        if is_last:
            comp_rate = sla_compliance_rate
        else:
            total_eval_d = sum(
                1 for t in ticket_entities
                if (_to_naive_utc(t.created_at) and _to_naive_utc(t.created_at) <= d_end)
            )
            resp_br_d = sum(1 for t in active_at_d if is_resp_breached_at(t, d_end))
            res_br_d = sum(1 for t in active_at_d if is_res_breached_at(t, d_end))
            resp_c_d = round(max(0.0, ((total_eval_d - resp_br_d) / total_eval_d) * 100.0), 1) if total_eval_d > 0 else 100.0
            res_c_d = round(max(0.0, ((total_eval_d - res_br_d) / total_eval_d) * 100.0), 1) if total_eval_d > 0 else 100.0
            comp_rate = round((resp_c_d + res_c_d) / 2.0, 1)
        sla_compliant_spark.append(float(comp_rate))

        # Role-specific queue trends with timestamp-aware historical progression
        if is_last:
            my_q = sum(1 for t in ticket_entities if t.assigned_to_id == current_user.id and t.status not in ("Closed", "Cancelled"))
            avail_q = sum(1 for t in active_at_d if not t.assigned_to_id)
            in_prog = sum(1 for t in active_at_d if t.status in ("In Progress", "Assigned", "Acknowledged", "Under Review"))
            on_hld = sum(1 for t in active_at_d if t.status in ("On Hold", "Waiting for Customer", "Pending", "Pending Customer"))
            res_by_me = sum(1 for t in ticket_entities if t.assigned_to_id == current_user.id and t.status in ("Resolved", "Closed"))
            res_all = sum(1 for t in ticket_entities if t.status in ("Resolved", "Closed"))
        else:
            def _was_assigned_to_me(t, target_end=d_end):
                if t.assigned_to_id != current_user.id:
                    return False
                if t.status in ("Cancelled",):
                    return False
                t_closed = _to_naive_utc(t.closed_at)
                if t_closed and t_closed <= target_end:
                    return False
                ass_time = _to_naive_utc(t.accepted_at or t.acknowledged_at or t.updated_at or t.created_at)
                return bool(ass_time and ass_time <= target_end)

            def _was_unassigned(t, target_end=d_end):
                if not t.assigned_to_id:
                    return True
                ass_time = _to_naive_utc(t.accepted_at or t.acknowledged_at or t.updated_at or t.created_at)
                return bool(ass_time and ass_time > target_end)

            def _was_in_progress(t, target_end=d_end):
                if t.status not in ("In Progress", "Assigned", "Acknowledged", "Under Review"):
                    return False
                prog_time = _to_naive_utc(t.accepted_at or t.updated_at or t.created_at)
                return bool(prog_time and prog_time <= target_end)

            def _was_on_hold(t, target_end=d_end):
                if t.status not in ("On Hold", "Waiting for Customer", "Pending", "Pending Customer"):
                    return False
                hold_time = _to_naive_utc(t.updated_at or t.created_at)
                return bool(hold_time and hold_time <= target_end)

            my_q = sum(1 for t in ticket_entities if _was_assigned_to_me(t, d_end))
            avail_q = sum(1 for t in active_at_d if _was_unassigned(t, d_end))
            in_prog = sum(1 for t in active_at_d if _was_in_progress(t, d_end))
            on_hld = sum(1 for t in active_at_d if _was_on_hold(t, d_end))
            res_by_me = sum(
                1 for t in ticket_entities
                if t.assigned_to_id == current_user.id and t.status in ("Resolved", "Closed") and (
                    (_to_naive_utc(t.resolved_at) and _to_naive_utc(t.resolved_at) <= d_end) or
                    (_to_naive_utc(t.updated_at) and _to_naive_utc(t.updated_at) <= d_end)
                )
            )
            res_all = sum(
                1 for t in ticket_entities
                if t.status in ("Resolved", "Closed") and (
                    (_to_naive_utc(t.resolved_at) and _to_naive_utc(t.resolved_at) <= d_end) or
                    (_to_naive_utc(t.updated_at) and _to_naive_utc(t.updated_at) <= d_end)
                )
            )

        my_queue_spark.append(float(my_q))
        available_queue_spark.append(float(avail_q))
        in_progress_spark.append(float(in_prog))
        on_hold_spark.append(float(on_hld))
        resolved_spark.append(float(res_all))
        resolved_by_me_spark.append(float(res_by_me))

    kpi_sparklines = {
        "total_customers": total_customers_spark,
        "active_incidents": active_incidents_spark,
        "sla_at_risk": sla_at_risk_spark,
        "response_sla": response_sla_spark,
        "critical_p1": critical_p1_spark,
        "active_staff": active_staff_spark,
        "sla_compliant": sla_compliant_spark,
        "resolution_sla": resolution_sla_spark,
        "my_queue": my_queue_spark,
        "available_queue": available_queue_spark,
        "in_progress": in_progress_spark,
        "on_hold": on_hold_spark,
        "resolved": resolved_spark,
        "resolved_by_me": resolved_by_me_spark,
    }

    return ReportsSummaryResponse(
        total_tickets=total_eval,
        open_tickets=open_tickets,
        resolved_tickets=resolved_tickets,
        sla_compliance_rate=sla_compliance_rate,
        resp_compliance_rate=resp_compliance_rate,
        res_compliance_rate=res_compliance_rate,
        avg_resolution_hours=avg_resolution_hours,
        by_priority=by_priority,
        by_group=by_group,
        by_status=by_status,
        resp_breached_count=resp_breached_count,
        res_breached_count=res_breached_count,
        at_risk_count=at_risk_count,
        total_customers=total_customers_count,
        active_staff_count=active_staff_count,
        active_incidents=total_active,
        critical_p1_count=p1_active_total,
        trend_7d=trend_7d,
        sparklines=kpi_sparklines,
    )



# ─────────────────────────────────────────────────────────────────────────────
# 2. Helper functions for Enterprise Filtering & Formatting
# ─────────────────────────────────────────────────────────────────────────────

def _unwrap_val(val: Any) -> Any:
    if hasattr(val, "default"):
        return val.default
    return val

def _to_naive_utc(dt: Optional[datetime]) -> Optional[datetime]:
    """Convert timezone-aware datetime to naive UTC (matching DB timestamps)."""
    if dt is None:
        return None
    if getattr(dt, "tzinfo", None):
        return dt.astimezone(timezone.utc).replace(tzinfo=None)
    return dt


def _parse_filter_date_bound(val: Any, is_end: bool = False) -> Optional[datetime]:
    """Parse YYYY-MM-DD (in platform IST +05:30) or ISO datetime into naive UTC."""
    if not val:
        return None
    s = str(val).strip()
    if not s:
        return None
    ist_offset = timedelta(hours=5, minutes=30)
    try:
        # Pure YYYY-MM-DD calendar date: align with incident/repository.py IST day bounds
        if len(s) == 10 and s[4] == "-" and s[7] == "-":
            d = datetime.strptime(s, "%Y-%m-%d")
            if is_end:
                d_ist = d.replace(hour=23, minute=59, second=59, microsecond=999999)
            else:
                d_ist = d.replace(hour=0, minute=0, second=0, microsecond=0)
            return d_ist - ist_offset
        parsed = datetime.fromisoformat(s.replace("Z", "+00:00"))
        parsed_utc = _to_naive_utc(parsed)
        if is_end and parsed.hour == 0 and parsed.minute == 0 and parsed.second == 0:
            parsed_utc = parsed_utc.replace(hour=23, minute=59, second=59, microsecond=999999)
        return parsed_utc
    except Exception:
        return None


def get_date_bounds(date_range: Any, start_date_str: Any, end_date_str: Any):
    """Calculates naive UTC start and end datetimes from date_range keyword or explicit start/end dates."""
    date_range = _unwrap_val(date_range)
    start_date_str = _unwrap_val(start_date_str)
    end_date_str = _unwrap_val(end_date_str)
    dr = str(date_range or "").lower().strip()

    if dr in ("all", "all time", "none"):
        return None, None
    if not dr and not (start_date_str or end_date_str):
        return None, None

    # Honor explicit start_date / end_date whenever supplied (ensures frontend & backend share exact window)
    if start_date_str or end_date_str:
        s_dt = _parse_filter_date_bound(start_date_str, is_end=False)
        e_dt = _parse_filter_date_bound(end_date_str, is_end=True)
        if s_dt or e_dt:
            return s_dt, e_dt
        if dr == "custom":
            return None, None

    ist_offset = timedelta(hours=5, minutes=30)
    now_utc = datetime.utcnow()
    now_ist = now_utc + ist_offset

    if dr == "today":
        start = now_ist.replace(hour=0, minute=0, second=0, microsecond=0) - ist_offset
        return start, now_utc
    elif dr == "yesterday":
        yest = now_ist - timedelta(days=1)
        start = yest.replace(hour=0, minute=0, second=0, microsecond=0) - ist_offset
        end = yest.replace(hour=23, minute=59, second=59, microsecond=999999) - ist_offset
        return start, end
    elif dr in ("7d", "last 7 days", "last_7_days"):
        start = (now_ist - timedelta(days=6)).replace(hour=0, minute=0, second=0, microsecond=0) - ist_offset
        return start, now_utc
    elif dr in ("30d", "last 30 days", "last_30_days"):
        start = (now_ist - timedelta(days=29)).replace(hour=0, minute=0, second=0, microsecond=0) - ist_offset
        return start, now_utc
    elif dr in ("this month", "this_month"):
        start = now_ist.replace(day=1, hour=0, minute=0, second=0, microsecond=0) - ist_offset
        return start, now_utc
    elif dr in ("last month", "last_month"):
        first_of_this_month_ist = now_ist.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
        end_ist = first_of_this_month_ist - timedelta(microseconds=1)
        last_month_any_ist = first_of_this_month_ist - timedelta(days=1)
        start_ist = last_month_any_ist.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
        return start_ist - ist_offset, end_ist - ist_offset
    elif dr in ("last_3_months", "last 3 months", "3m", "90d", "last 90 days", "last_90_days"):
        import calendar
        if dr in ("90d", "last 90 days", "last_90_days"):
            start = (now_ist - timedelta(days=89)).replace(hour=0, minute=0, second=0, microsecond=0) - ist_offset
        else:
            m_idx = (now_ist.year * 12 + (now_ist.month - 1)) - 3
            y3, m3 = divmod(m_idx, 12)
            m3 += 1
            max_d = calendar.monthrange(y3, m3)[1]
            start = now_ist.replace(year=y3, month=m3, day=min(now_ist.day, max_d), hour=0, minute=0, second=0, microsecond=0) - ist_offset
        return start, now_utc
    elif dr in ("this quarter", "this_quarter"):
        curr_q = (now_ist.month - 1) // 3
        q_start_month = curr_q * 3 + 1
        start = now_ist.replace(month=q_start_month, day=1, hour=0, minute=0, second=0, microsecond=0) - ist_offset
        return start, now_utc
    return None, None


def _handled_in_period_condition(period_start: datetime, period_end: datetime):
    """Match incidents created, worked, resolved, closed, or active during [period_start, period_end]."""
    return or_(
        and_(Ticket.created_at >= period_start, Ticket.created_at <= period_end),
        and_(Ticket.resolved_at.isnot(None), Ticket.resolved_at >= period_start, Ticket.resolved_at <= period_end),
        and_(Ticket.closed_at.isnot(None), Ticket.closed_at >= period_start, Ticket.closed_at <= period_end),
        and_(Ticket.acknowledged_at.isnot(None), Ticket.acknowledged_at >= period_start, Ticket.acknowledged_at <= period_end),
        and_(Ticket.accepted_at.isnot(None), Ticket.accepted_at >= period_start, Ticket.accepted_at <= period_end),
        and_(Ticket.group_assigned_at.isnot(None), Ticket.group_assigned_at >= period_start, Ticket.group_assigned_at <= period_end),
        and_(Ticket.updated_at.isnot(None), Ticket.updated_at >= period_start, Ticket.updated_at <= period_end),
        and_(
            Ticket.created_at <= period_end,
            or_(Ticket.resolved_at.is_(None), Ticket.resolved_at >= period_start),
            or_(Ticket.closed_at.is_(None), Ticket.closed_at >= period_start),
            ~func.lower(func.coalesce(Ticket.status, "")).in_(["closed", "cancelled"]),
        ),
    )

def format_duration_str(minutes: Optional[float]) -> str:
    """Formats numeric minutes into human friendly ITSM duration strings like 1h 30m, 45m, or 30s."""
    if minutes is None or minutes <= 0:
        return "0m"
    if minutes < 1.0:
        secs = max(1, int(round(minutes * 60.0)))
        if secs < 60:
            return f"{secs}s"
    total_mins = int(round(minutes))
    hours = total_mins // 60
    mins = total_mins % 60
    if hours > 0 and mins > 0:
        return f"{hours}h {mins}m"
    elif hours > 0:
        return f"{hours}h"
    return f"{mins}m"


def _diff_minutes_expr(end_col, start_col, db: Optional[Session] = None):
    dialect_name = db.bind.dialect.name if (db is not None and getattr(db, "bind", None) is not None) else "postgresql"
    if dialect_name == "sqlite":
        return (func.julianday(end_col) - func.julianday(start_col)) * 1440.0
    return func.extract('epoch', end_col - start_col) / 60.0


def _resolved_duration_minutes_expr(db: Optional[Session] = None):
    """Consistent non-negative resolution duration (in minutes) for Resolved/Closed tickets."""
    resolved_ts = func.coalesce(Ticket.resolved_at, Ticket.closed_at, Ticket.updated_at)
    return case(
        (
            Ticket.status.in_(["Resolved", "Closed"]),
            func.coalesce(
                case((Ticket.time_spent > 0, Ticket.time_spent), else_=None),
                case(
                    (
                        and_(resolved_ts.isnot(None), Ticket.created_at.isnot(None), resolved_ts >= Ticket.created_at),
                        _diff_minutes_expr(resolved_ts, Ticket.created_at, db),
                    ),
                    else_=None,
                ),
            ),
        ),
        else_=None,
    )


def _response_duration_minutes_expr(db: Optional[Session] = None):
    """Consistent non-negative initial response duration (in minutes) for acknowledged/accepted tickets."""
    ack_ts = func.coalesce(Ticket.acknowledged_at, Ticket.accepted_at)
    return case(
        (
            and_(
                or_(Ticket.acknowledged_at.isnot(None), Ticket.accepted_at.isnot(None)),
                Ticket.created_at.isnot(None),
                ack_ts >= Ticket.created_at,
            ),
            _diff_minutes_expr(ack_ts, Ticket.created_at, db),
        ),
        else_=None,
    )


def _get_agent_assignment_groups(db: Session, current_user: User) -> List[AssignmentGroup]:
    """Return active, non-deleted AssignmentGroups the user belongs to within their tenant."""
    gm_gids = [
        r[0] for r in db.query(GroupMember.group_id).filter(
            GroupMember.user_id == current_user.id,
            GroupMember.is_deleted == False
        ).all()
    ]
    if getattr(current_user, "assignment_group_id", None):
        gm_gids.append(current_user.assignment_group_id)
    unique_ids = list(set(gm_gids))
    if not unique_ids:
        return []

    q = db.query(AssignmentGroup).filter(
        AssignmentGroup.id.in_(unique_ids),
        AssignmentGroup.is_active == True,
        AssignmentGroup.is_deleted == False,
    )
    if getattr(current_user, "customer_id", None):
        q = q.filter(
            AssignmentGroup.owner_type == "CUSTOMER",
            AssignmentGroup.customer_id == current_user.customer_id,
        )
    else:
        q = q.filter(
            or_(AssignmentGroup.owner_type == "MSP", AssignmentGroup.customer_id.is_(None))
        )
        if getattr(current_user, "msp_id", None):
            q = q.filter(AssignmentGroup.msp_id == current_user.msp_id)
    return q.order_by(AssignmentGroup.name).all()


def _match_group_from_list(group_val: str, groups: List[AssignmentGroup]) -> List[AssignmentGroup]:
    """Match a group UUID or name (case-insensitive) against an authorized list of AssignmentGroups."""
    raw = str(group_val or "").strip()
    if not raw:
        return []
    try:
        g_uuid = UUID(raw)
        return [g for g in groups if g and g.id == g_uuid]
    except (ValueError, TypeError):
        raw_lower = raw.lower()
        return [g for g in groups if g and g.name and g.name.strip().lower() == raw_lower]


def _build_group_ticket_condition(groups: List[AssignmentGroup]):
    """Match tickets currently belonging to any of the given AssignmentGroups (ID primary, NULL-ID name fallback)."""
    if not groups:
        return Ticket.id == None
    g_ids = [g.id for g in groups if g and g.id]
    g_names_lower = list({g.name.strip().lower() for g in groups if g and g.name})
    conds = []
    if g_ids:
        conds.append(Ticket.assignment_group_id.in_(g_ids))
    if g_names_lower:
        conds.append(
            and_(
                Ticket.assignment_group_id.is_(None),
                func.lower(Ticket.assigned_group).in_(g_names_lower)
            )
        )
    return or_(*conds) if conds else (Ticket.id == None)


def resolve_reporting_role(current_user: User, db: Session) -> str:
    """
    Returns one of: 'msp_admin', 'customer_admin', 'manager', 'agent', 'end_user'.
    Evaluates role string, module_roles, superuser flag, customer association, and active GroupManager relationships.
    Problem Management is hidden: problem-only roles and any unrecognized/issue role resolve to 'end_user'.
    """
    def _is_hidden_problem_role(val: str) -> bool:
        norm = val.replace(" ", "").replace("_", "").replace("-", "")
        return norm == "problem" or norm.startswith("problemmanager") or norm.startswith("problemagent")

    user_role_lower = (current_user.role or "").lower().strip()
    effective_role = "" if _is_hidden_problem_role(user_role_lower) else user_role_lower
    module_roles = [
        str(r).lower().strip()
        for r in (getattr(current_user, "module_roles", None) or [])
        if r and not _is_hidden_problem_role(str(r).lower().strip())
    ]
    is_customer_user = bool(getattr(current_user, "customer_id", None))

    # 1. Superuser or Admin roles
    admin_roles = {
        "super_admin", "superadmin", "admin", "administrator",
        "msp_admin", "mspadmin", "customer_admin", "customer admin", "customeradmin"
    }
    if getattr(current_user, "is_superuser", False) or effective_role in admin_roles:
        if is_customer_user:
            return "customer_admin"
        return "msp_admin"

    # 2. Manager: role/module_role contains 'manager' OR user manages active non-problem AssignmentGroups in GroupManager
    mgr_q = (
        db.query(GroupManager.id)
        .join(AssignmentGroup, GroupManager.group_id == AssignmentGroup.id)
        .filter(
            GroupManager.manager_id == current_user.id,
            GroupManager.is_deleted == False,
            AssignmentGroup.is_deleted == False,
            AssignmentGroup.is_active == True,
            or_(AssignmentGroup.module_type.is_(None), func.lower(AssignmentGroup.module_type) != "problem"),
        )
    )
    if is_customer_user:
        mgr_q = mgr_q.filter(
            AssignmentGroup.owner_type == "CUSTOMER",
            AssignmentGroup.customer_id == current_user.customer_id,
        )
    else:
        mgr_q = mgr_q.filter(
            or_(AssignmentGroup.owner_type == "MSP", AssignmentGroup.customer_id.is_(None))
        )
    has_managed_groups = mgr_q.first() is not None

    if "manager" in effective_role or any("manager" in mr for mr in module_roles) or has_managed_groups:
        return "manager"

    # 3. Agent: role/module_roles operational markers or active non-problem group membership
    agent_keywords = ("agent", "engineer", "technician", "support", "servicedesk", "service_desk", "lead")
    if (
        any(kw in effective_role for kw in agent_keywords)
        or any(any(kw in mr for kw in agent_keywords) for mr in module_roles)
        or bool(getattr(current_user, "assignment_group_id", None))
    ):
        return "agent"

    has_group_membership = (
        db.query(GroupMember.id)
        .join(AssignmentGroup, GroupMember.group_id == AssignmentGroup.id)
        .filter(
            GroupMember.user_id == current_user.id,
            GroupMember.is_deleted == False,
            AssignmentGroup.is_deleted == False,
            AssignmentGroup.is_active == True,
            or_(AssignmentGroup.module_type.is_(None), func.lower(AssignmentGroup.module_type) != "problem"),
        )
        .first()
        is not None
    )
    if has_group_membership:
        return "agent"

    # 4. End User / Requester / Employee / hidden Problem roles / any unrecognized/issue role
    return "end_user"


def build_scoped_report_query(
    db: Session,
    current_user: User,
    date_range: Optional[str] = None,
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
    customer_id: Optional[str] = None,
    group: Optional[str] = None,
    agent_id: Optional[str] = None,
    priority: Optional[str] = None,
    category: Optional[str] = None,
    subcategory: Optional[str] = None,
    status: Optional[str] = None,
):
    """
    Applies multi-tenant isolation, RBAC scoping, and all global filters to Ticket query.
    Enforces strict role-based data isolation:
      - MSP Admin: Full visibility within authorized tenant/MSP scope
      - Customer Admin: Full visibility within authorized customer organization
      - Manager: Strictly assigned assignment groups (and their active team members within those groups)
      - Agent: Strictly individual assigned/handled incidents (no other agents' tickets, no general unassigned queue)
    """
    date_range = _unwrap_val(date_range)
    start_date = _unwrap_val(start_date)
    end_date = _unwrap_val(end_date)
    customer_id = _unwrap_val(customer_id)
    group = _unwrap_val(group)
    agent_id = _unwrap_val(agent_id)
    priority = _unwrap_val(priority)
    category = _unwrap_val(category)
    subcategory = _unwrap_val(subcategory)
    status = _unwrap_val(status)
    base_query = db.query(Ticket).filter(Ticket.is_deleted == False)

    # 1. Server-side authoritative role identification
    reporting_role = resolve_reporting_role(current_user, db)
    is_customer_user = bool(getattr(current_user, "customer_id", None))
    is_msp_admin = reporting_role == "msp_admin"
    is_customer_admin = reporting_role == "customer_admin"
    is_manager = reporting_role == "manager"
    is_agent = reporting_role == "agent"
    is_end_user = reporting_role == "end_user"

    # 2. Multi-tenant Scope Isolation
    if is_customer_user:
        base_query = base_query.filter(Ticket.customer_id == current_user.customer_id)
        if getattr(current_user, "msp_id", None):
            base_query = base_query.filter(Ticket.msp_id == current_user.msp_id)

        # Anti-tampering: Customer users cannot query a different customer_id
        raw_cust = str(customer_id or "").strip()
        if raw_cust and raw_cust.lower() not in ("all", "none", "", "null", "undefined"):
            matches_own_cust = False
            try:
                if UUID(raw_cust) == current_user.customer_id:
                    matches_own_cust = True
            except (ValueError, TypeError):
                cust_rec = db.query(Customer).filter(
                    Customer.id == current_user.customer_id,
                    Customer.is_deleted == False,
                    or_(
                        Customer.name.ilike(raw_cust),
                        Customer.slug.ilike(raw_cust),
                        Customer.code.ilike(raw_cust),
                    )
                ).first()
                if cust_rec:
                    matches_own_cust = True
            if not matches_own_cust:
                base_query = base_query.filter(Ticket.id == None)

        if not is_customer_admin:
            base_query = base_query.filter(
                or_(Ticket.status.is_(None), Ticket.status.notin_(["Pending MSP", "Escalated to MSP", "Escalated"])),
                or_(Ticket.assigned_group.is_(None), Ticket.assigned_group != "Pending MSP"),
                or_(Ticket.waiting_for_msp == False, Ticket.waiting_for_msp.is_(None)),
                or_(~Ticket.current_owner.ilike("%MSP%"), Ticket.current_owner.is_(None))
            )
    elif getattr(current_user, "msp_id", None):
        base_query = base_query.filter(Ticket.msp_id == current_user.msp_id)
        raw_cust = str(customer_id or "").strip()
        if raw_cust and raw_cust.lower() not in ("all", "none", "", "null", "undefined"):
            if raw_cust.lower() in ("msp_internal", "internal", "msp"):
                base_query = base_query.filter(Ticket.customer_id.is_(None))
            else:
                try:
                    c_uuid = UUID(raw_cust)
                    base_query = base_query.filter(Ticket.customer_id == c_uuid)
                except (ValueError, TypeError):
                    cust_record = db.query(Customer).filter(
                        Customer.is_deleted == False,
                        or_(
                            Customer.name.ilike(raw_cust),
                            Customer.slug.ilike(raw_cust),
                            Customer.code.ilike(raw_cust),
                            Customer.name.ilike(f"%{raw_cust}%")
                        )
                    ).first()
                    if cust_record:
                        base_query = base_query.filter(Ticket.customer_id == cust_record.id)
                    else:
                        base_query = base_query.join(Customer, Ticket.customer_id == Customer.id).filter(
                            or_(
                                Customer.name.ilike(f"%{raw_cust}%"),
                                Customer.slug.ilike(f"%{raw_cust}%"),
                                Customer.code.ilike(f"%{raw_cust}%")
                            )
                        )

        # Queue boundary for MSP staff
        msp_group_q = db.query(AssignmentGroup.id).filter(
            or_(AssignmentGroup.customer_id.is_(None), AssignmentGroup.owner_type == "MSP"),
            AssignmentGroup.is_deleted == False
        )
        if current_user.msp_id:
            msp_group_q = msp_group_q.filter(AssignmentGroup.msp_id == current_user.msp_id)

        msp_user_q = db.query(User.id).filter(
            User.customer_id.is_(None),
            User.is_deleted == False
        )
        if current_user.msp_id:
            msp_user_q = msp_user_q.filter(User.msp_id == current_user.msp_id)

        base_query = base_query.filter(
            or_(
                Ticket.waiting_for_msp == True,
                Ticket.status == "Pending MSP",
                Ticket.assigned_group == "Pending MSP",
                Ticket.customer_id.is_(None),
                Ticket.support_team_available == False,
                Ticket.assignment_group_id.in_(msp_group_q),
                Ticket.assigned_to_id.in_(msp_user_q)
            )
        ).filter(
            ~and_(
                Ticket.customer_id.isnot(None),
                Ticket.support_team_available == True,
                or_(Ticket.waiting_for_msp == False, Ticket.waiting_for_msp.is_(None)),
                or_(Ticket.status.is_(None), Ticket.status != "Pending MSP"),
                or_(Ticket.assignment_group_id.is_(None), ~Ticket.assignment_group_id.in_(msp_group_q))
            )
        )
    else:
        base_query = base_query.filter(Ticket.id == None)

    # 3. Role-Based Access Control (RBAC) Scoping
    managed_groups: List[AssignmentGroup] = []
    mgr_group_ids: List[UUID] = []
    mgr_team_user_ids = set()
    agent_groups: List[AssignmentGroup] = []

    if is_msp_admin or is_customer_admin:
        # Full visibility within authorized tenant scope
        pass

    elif is_manager:
        # Manager: incidents belonging to their managed assignment groups, plus escalated
        # incidents originating from those managed groups or handled by their team members.
        from app.modules.assignment_group.hierarchy_service import hierarchy_service
        managed_groups = hierarchy_service.get_managed_assignment_groups(db, current_user.id)
        mgr_group_ids = [g.id for g in managed_groups if g and g.id]
        mgr_team_user_ids = set(hierarchy_service.get_managed_group_member_ids(db, mgr_group_ids))
        if mgr_group_ids:
            mgr_scope_conditions = [
                _build_group_ticket_condition(managed_groups),
                Ticket.previous_assignment_group_id.in_(mgr_group_ids),
            ]
            if mgr_team_user_ids:
                escalated_ticket_cond = or_(
                    Ticket.is_escalated == True,
                    Ticket.escalated_at.isnot(None),
                    Ticket.waiting_for_msp == True,
                    Ticket.status.in_(["Escalated", "Pending MSP", "Escalated to MSP"]),
                )
                mgr_scope_conditions.append(
                    and_(
                        escalated_ticket_cond,
                        or_(
                            Ticket.assigned_to_id.in_(mgr_team_user_ids),
                            Ticket.acknowledged_by_id.in_(mgr_team_user_ids),
                            Ticket.resolved_by.in_(mgr_team_user_ids),
                            Ticket.closed_by.in_(mgr_team_user_ids),
                        ),
                    )
                )
            base_query = base_query.filter(or_(*mgr_scope_conditions))
        else:
            base_query = base_query.filter(Ticket.id == None)

    elif is_agent:
        # Agent: strictly show incidents assigned to or handled by the logged-in agent
        agent_groups = _get_agent_assignment_groups(db, current_user)
        agent_conditions = [
            Ticket.assigned_to_id == current_user.id,
            Ticket.resolved_by == current_user.id,
            Ticket.acknowledged_by_id == current_user.id,
            Ticket.closed_by == current_user.id,
        ]
        base_query = base_query.filter(or_(*agent_conditions))

    elif is_end_user:
        base_query = base_query.filter(
            or_(
                Ticket.created_by == current_user.id,
                Ticket.created_by_user_id == current_user.id,
                Ticket.requester_id == current_user.id,
                Ticket.requested_for_user_id == current_user.id
            )
        )

    # 4. Global Filter Applications & Anti-Tampering Enforcement
    start_dt, end_dt = get_date_bounds(date_range, start_date, end_date)
    dr_lower = str(date_range or "").lower().strip()
    has_group_filter = bool(group and group not in ("All", "all", ""))
    if has_group_filter and dr_lower in ("this month", "this_month", "last month", "last_month") and start_dt and end_dt:
        base_query = base_query.filter(_handled_in_period_condition(start_dt, end_dt))
    else:
        if start_dt:
            base_query = base_query.filter(Ticket.created_at >= start_dt)
        if end_dt:
            base_query = base_query.filter(Ticket.created_at <= end_dt)

    # Assignment Group Filter
    if group and group not in ("All", "all", ""):
        if is_agent:
            matched_agent_grps = _match_group_from_list(group, agent_groups)
            if matched_agent_grps:
                base_query = base_query.filter(_build_group_ticket_condition(matched_agent_grps))
            else:
                # Unauthorized group filter parameter - block data
                base_query = base_query.filter(Ticket.id == None)
        elif is_manager:
            matched_mgr_grps = _match_group_from_list(group, managed_groups)
            if matched_mgr_grps:
                base_query = base_query.filter(_build_group_ticket_condition(matched_mgr_grps))
            else:
                # Unauthorized group filter parameter - block data
                base_query = base_query.filter(Ticket.id == None)
        else:
            scoped_grps = get_scoped_assignment_groups_query(db, current_user, customer_id).all()
            matched_admin_grps = _match_group_from_list(group, scoped_grps)
            if matched_admin_grps:
                base_query = base_query.filter(_build_group_ticket_condition(matched_admin_grps))
            else:
                try:
                    g_uuid = UUID(str(group))
                    base_query = base_query.filter(or_(Ticket.assigned_group == str(group), Ticket.assignment_group_id == g_uuid))
                except (ValueError, TypeError):
                    base_query = base_query.filter(func.lower(Ticket.assigned_group) == str(group).strip().lower())

    # Agent Filter (with server-side anti-tampering)
    if agent_id and agent_id not in ("All", "all", ""):
        if is_agent:
            # Agents cannot inspect another agent's data
            if str(agent_id).lower() != str(current_user.id).lower():
                base_query = base_query.filter(Ticket.id == None)
            else:
                base_query = base_query.filter(or_(Ticket.assigned_to_id == current_user.id, Ticket.resolved_by == current_user.id, Ticket.acknowledged_by_id == current_user.id, Ticket.closed_by == current_user.id))
        elif is_manager:
            try:
                ag_uuid = UUID(str(agent_id))
                if ag_uuid in mgr_team_user_ids:
                    base_query = base_query.filter(or_(Ticket.assigned_to_id == ag_uuid, Ticket.resolved_by == ag_uuid, Ticket.acknowledged_by_id == ag_uuid, Ticket.closed_by == ag_uuid))
                else:
                    base_query = base_query.filter(Ticket.id == None)
            except (ValueError, TypeError):
                base_query = base_query.filter(Ticket.id == None)
        else:
            try:
                ag_uuid = UUID(str(agent_id))
                base_query = base_query.filter(or_(Ticket.assigned_to_id == ag_uuid, Ticket.resolved_by == ag_uuid, Ticket.acknowledged_by_id == ag_uuid, Ticket.closed_by == ag_uuid))
            except (ValueError, TypeError):
                base_query = base_query.filter(Ticket.id == None)

    # Priority Filter
    if priority and priority not in ("All", "all", ""):
        p_flt = priority.strip().lower()
        if "1" in p_flt or "critical" in p_flt:
            base_query = base_query.filter(or_(Ticket.priority.ilike("%1%"), Ticket.priority.ilike("%Critical%"), Ticket.priority.ilike("%P1%")))
        elif "2" in p_flt or "high" in p_flt:
            base_query = base_query.filter(or_(Ticket.priority.ilike("%2%"), Ticket.priority.ilike("%High%"), Ticket.priority.ilike("%P2%")))
        elif "3" in p_flt or "mod" in p_flt or "med" in p_flt:
            base_query = base_query.filter(or_(Ticket.priority.ilike("%3%"), Ticket.priority.ilike("%Mod%"), Ticket.priority.ilike("%Med%"), Ticket.priority.ilike("%P3%")))
        elif "4" in p_flt or "low" in p_flt:
            base_query = base_query.filter(or_(Ticket.priority.ilike("%4%"), Ticket.priority.ilike("%Low%"), Ticket.priority.ilike("%P4%")))
        else:
            base_query = base_query.filter(Ticket.priority.ilike(f"%{priority}%"))

    # Category Filter
    if category and category not in ("All", "all", ""):
        base_query = base_query.filter(Ticket.category == category)

    # Subcategory Filter
    if subcategory and subcategory not in ("All", "all", ""):
        base_query = base_query.filter(Ticket.subcategory == subcategory)

    # Status Filter
    if status and status not in ("All", "all", ""):
        st_flt = status.strip().lower()
        if st_flt == "active":
            base_query = base_query.filter(~Ticket.status.in_(["Closed", "Cancelled"]))
        elif st_flt == "open":
            base_query = base_query.filter(Ticket.status.in_(["New", "In Progress", "Reopened", "Acknowledged"]))
        elif st_flt == "resolved":
            base_query = base_query.filter(Ticket.status == "Resolved")
        elif st_flt == "closed":
            base_query = base_query.filter(Ticket.status == "Closed")
        else:
            base_query = base_query.filter(Ticket.status == status)

    return base_query


# ─────────────────────────────────────────────────────────────────────────────
# 3. Dynamic Filter Metadata endpoint
# ─────────────────────────────────────────────────────────────────────────────

@router.get("/meta")
def get_reports_metadata(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    """
    Returns lists of available filter choices (customers, assignment groups, agents,
    categories, subcategories, priorities, statuses) adhering strictly to RBAC.
    """
    reporting_role = resolve_reporting_role(current_user, db)
    is_customer_user = bool(current_user.customer_id)
    is_msp_staff = not is_customer_user
    _user_cust_id = current_user.customer_id
    is_msp_admin = reporting_role == "msp_admin"
    is_customer_admin = reporting_role == "customer_admin"
    is_manager = reporting_role == "manager"
    is_agent = reporting_role == "agent"

    # 1. Customers
    customers_list = []
    if is_msp_admin or (not is_customer_user and is_manager):
        cust_query = db.query(Customer.id, Customer.name).filter(Customer.is_deleted == False)
        if current_user.msp_id:
            cust_query = cust_query.filter(Customer.msp_id == current_user.msp_id)
        cust_rows = cust_query.order_by(Customer.name).all()
        customers_list.append({"id": "all", "name": "All Customers"})
        customers_list.append({"id": "msp_internal", "name": "MSP Internal"})
        for c in cust_rows:
            customers_list.append({"id": str(c.id), "name": c.name})
    elif current_user.customer_id:
        cust_record = db.query(Customer).filter(Customer.id == current_user.customer_id).first()
        cust_name = cust_record.name if cust_record else "My Organization"
        customers_list.append({"id": str(current_user.customer_id), "name": cust_name})

    # 2. Assignment Groups
    mgr_group_ids: List[UUID] = []
    mgr_member_uids: List[UUID] = []
    if is_manager:
        from app.modules.assignment_group.hierarchy_service import hierarchy_service
        managed_groups = hierarchy_service.get_managed_assignment_groups(db, current_user.id)
        mgr_group_ids = [g.id for g in managed_groups if g and g.id]
        mgr_member_uids = hierarchy_service.get_managed_group_member_ids(db, mgr_group_ids)
        group_rows = managed_groups
    elif is_agent:
        group_rows = _get_agent_assignment_groups(db, current_user)
    else:
        group_query = db.query(AssignmentGroup).filter(
            AssignmentGroup.is_active == True,
            AssignmentGroup.is_deleted == False
        )
        if is_customer_user:
            group_query = group_query.filter(
                AssignmentGroup.owner_type == "CUSTOMER",
                AssignmentGroup.customer_id == current_user.customer_id
            )
        elif current_user.msp_id:
            group_query = group_query.filter(
                AssignmentGroup.msp_id == current_user.msp_id,
                or_(AssignmentGroup.owner_type == "MSP", AssignmentGroup.customer_id.is_(None))
            )
        group_rows = group_query.order_by(AssignmentGroup.name).all()

    seen_groups = set()
    groups = []
    for g in group_rows:
        if g.name and g.name.strip().lower() not in ("pending msp", "none", "null"):
            gk = g.name.strip().lower()
            if gk not in seen_groups:
                seen_groups.add(gk)
                groups.append({"id": str(g.id), "name": g.name})

    # 3. Agents
    agent_query = db.query(User.id, User.full_name).filter(
        User.is_active == True,
        User.is_deleted == False,
        or_(
            func.lower(func.coalesce(User.role, "")).notin_(["", "user", "end_user", "employee", "requester", "viewer"]),
            User.assignment_group_id.isnot(None)
        )
    )
    if is_customer_user:
        agent_query = agent_query.filter(User.customer_id == current_user.customer_id)
    else:
        # Strictly MSP staff: customer_id must be None, user_type must not be customer, role must not be customer_agent
        agent_query = agent_query.filter(
            User.customer_id.is_(None),
            User.user_type != "customer",
            User.role != "customer_agent"
        )
        if current_user.msp_id:
            agent_query = agent_query.filter(User.msp_id == current_user.msp_id)

    if is_manager:
        if mgr_member_uids:
            agent_query = agent_query.filter(User.id.in_(mgr_member_uids))
        else:
            agent_query = agent_query.filter(User.id == None)
    elif is_agent:
        agent_query = agent_query.filter(User.id == current_user.id)
    agents = [{"id": str(a.id), "name": a.full_name or "Agent"} for a in agent_query.order_by(User.full_name).all() if a.full_name]

    # 4. Categories & Subcategories (Synced with Admin Category Taxonomy)
    admin_cats_q = db.query(Category).filter(Category.is_active == True)
    if is_msp_staff and current_user.msp_id:
        admin_cats_q = admin_cats_q.filter(
            Category.customer_id.is_(None),
            or_(Category.msp_id == current_user.msp_id, Category.msp_id.is_(None))
        )
    elif _user_cust_id:
        admin_cats_q = admin_cats_q.filter(Category.customer_id == _user_cust_id)
    admin_cats = admin_cats_q.order_by(Category.display_order, Category.name).all()

    categories_set = set()
    subcategories_map: Dict[str, List[str]] = {}
    if admin_cats:
        for c in admin_cats:
            if c.name:
                categories_set.add(c.name)
                subcategories_map[c.name] = [s.name for s in (c.subcategories or []) if s.is_active and s.name]
    else:
        cat_query = db.query(Ticket.category, Ticket.subcategory).distinct().filter(Ticket.is_deleted == False)
        if is_msp_staff and current_user.msp_id:
            cat_query = cat_query.filter(Ticket.msp_id == current_user.msp_id)
        elif _user_cust_id:
            cat_query = cat_query.filter(Ticket.customer_id == _user_cust_id)
        else:
            cat_query = cat_query.filter(Ticket.id == None)
        cat_rows = cat_query.all()
        for c, sub in cat_rows:
            if c:
                categories_set.add(c)
                if c not in subcategories_map:
                    subcategories_map[c] = []
                if sub and sub not in subcategories_map[c]:
                    subcategories_map[c].append(sub)

    # 5. Static Priorities and Statuses
    priorities = ["P1 - Critical", "P2 - High", "P3 - Moderate", "P4 - Low"]
    statuses = ["New", "In Progress", "On Hold", "Waiting for Customer", "Resolved", "Closed", "Reopened"]

    return {
        "customers": customers_list,
        "assignment_groups": groups,
        "agents": agents,
        "categories": sorted(list(categories_set)),
        "subcategories": subcategories_map,
        "priorities": priorities,
        "statuses": statuses,
        "rbac": {
            "reporting_role": reporting_role,
            "is_msp_admin": is_msp_admin,
            "is_customer_admin": is_customer_admin,
            "is_manager": is_manager,
            "is_agent": is_agent,
            "is_msp_staff": is_msp_staff,
            "customer_id": str(_user_cust_id) if _user_cust_id else None
        }
    }


# ─────────────────────────────────────────────────────────────────────────────
# 4. Tab-specific Data Aggregations (10 Enterprise Report Tabs)
# ─────────────────────────────────────────────────────────────────────────────

def calculate_monthly_lifecycle_report(
    db: Session,
    current_user: User,
    target_year: int,
    target_month: int,
    metric_filter: str = "all",
    customer_id: Optional[str] = None,
    group: Optional[str] = None,
    agent_id: Optional[str] = None,
    priority: Optional[str] = None,
    category: Optional[str] = None,
    subcategory: Optional[str] = None,
    status: Optional[str] = None,
    page: int = 1,
    page_size: int = 10,
) -> Dict[str, Any]:
    """
    Calculates monthly incident lifecycle & SLA compliance across months.
    - Raised incidents counted strictly via created_at
    - Resolved incidents counted strictly via resolved_at
    - SLA breaches counted via actual sla_breached_at / effective breach timestamp
    - Previously breached resolved counted when resolved in target month & breached prior to month
    - Pending incidents represent unresolved / unclosed incidents at month-end boundary
    Enforces multi-tenant data isolation and RBAC.
    """
    # Scoped base query without global created_at restriction
    base_query = build_scoped_report_query(
        db=db,
        current_user=current_user,
        date_range=None,
        start_date=None,
        end_date=None,
        customer_id=customer_id,
        group=group,
        agent_id=agent_id,
        priority=priority,
        category=category,
        subcategory=subcategory,
        status=status,
    )

    def get_month_boundaries(y: int, m: int):
        start = datetime(y, m, 1, 0, 0, 0)
        if m == 12:
            end = datetime(y + 1, 1, 1, 0, 0, 0)
        else:
            end = datetime(y, m + 1, 1, 0, 0, 0)
        return start, end

    now_utc = datetime.utcnow()
    eff_breach_col = func.coalesce(Ticket.sla_breached_at, Ticket.resolution_sla_due, Ticket.response_sla_due)

    def build_metric_conditions(m_start: datetime, m_next: datetime):
        active_eval_boundary = now_utc if m_next > now_utc else m_next
        resp_breach = or_(
            Ticket.response_breached == True,
            and_(
                Ticket.response_sla_due.isnot(None),
                Ticket.response_sla_due <= active_eval_boundary,
                Ticket.acknowledged_at.is_(None),
                Ticket.accepted_at.is_(None),
                Ticket.assigned_to_id.is_(None),
                ~Ticket.status.in_(["In Progress", "Work In Progress", "Waiting for Customer", "Pending Customer", "Pending Vendor", "On Hold", "Resolved", "Closed", "Cancelled"])
            )
        )
        res_breach = or_(
            Ticket.resolution_breached == True,
            and_(
                Ticket.resolution_sla_due.isnot(None),
                Ticket.resolution_sla_due <= active_eval_boundary,
                ~Ticket.status.in_(["Resolved", "Closed", "Cancelled"])
            ),
            and_(
                Ticket.resolved_at.isnot(None),
                Ticket.resolved_at > func.coalesce(Ticket.resolution_sla_due, Ticket.sla_due_at)
            ),
            and_(
                Ticket.resolution_sla_due.isnot(None),
                func.coalesce(Ticket.resolved_at, Ticket.closed_at) > Ticket.resolution_sla_due
            )
        )
        is_breached = or_(
            and_(
                func.lower(func.coalesce(Ticket.status, '')).in_(["resolved", "closed"]),
                or_(
                    Ticket.resolution_breached == True,
                    Ticket.response_breached == True,
                    and_(
                        Ticket.resolved_at.isnot(None),
                        Ticket.resolved_at > func.coalesce(Ticket.resolution_sla_due, Ticket.sla_due_at)
                    ),
                    and_(
                        Ticket.resolution_sla_due.isnot(None),
                        func.coalesce(Ticket.resolved_at, Ticket.closed_at) > Ticket.resolution_sla_due
                    )
                )
            ),
            and_(
                ~func.lower(func.coalesce(Ticket.status, '')).in_(["resolved", "closed", "cancelled"]),
                or_(resp_breach, res_breach)
            )
        )

        active_breach_cond = and_(
            func.lower(func.coalesce(Ticket.status, '')) != "closed",
            ~func.lower(func.coalesce(Ticket.status, '')).in_(["closed", "cancelled"]),
            or_(
                and_(
                    func.lower(func.coalesce(Ticket.status, '')) == "resolved",
                    or_(
                        Ticket.resolution_breached == True,
                        Ticket.response_breached == True,
                        and_(
                            Ticket.resolved_at.isnot(None),
                            Ticket.resolved_at > func.coalesce(Ticket.resolution_sla_due, Ticket.sla_due_at)
                        ),
                        and_(
                            Ticket.resolution_sla_due.isnot(None),
                            func.coalesce(Ticket.resolved_at, Ticket.closed_at) > Ticket.resolution_sla_due
                        )
                    )
                ),
                and_(
                    ~func.lower(func.coalesce(Ticket.status, '')).in_(["resolved", "closed", "cancelled"]),
                    or_(
                        Ticket.response_breached == True,
                        Ticket.resolution_breached == True,
                        and_(
                            Ticket.response_sla_due.isnot(None),
                            Ticket.response_sla_due <= active_eval_boundary,
                            Ticket.acknowledged_at.is_(None),
                            Ticket.accepted_at.is_(None)
                        ),
                        and_(
                            Ticket.resolution_sla_due.isnot(None),
                            Ticket.resolution_sla_due <= active_eval_boundary
                        )
                    )
                )
            )
        )

        raised_cond = and_(Ticket.created_at >= m_start, Ticket.created_at < m_next)
        resolved_cond = or_(
            and_(Ticket.resolved_at >= m_start, Ticket.resolved_at < m_next),
            and_(
                Ticket.resolved_at.is_(None),
                func.lower(func.coalesce(Ticket.status, '')).in_(["resolved", "closed"]),
                Ticket.updated_at >= m_start,
                Ticket.updated_at < m_next
            )
        )
        eff_closed_col = func.coalesce(Ticket.closed_at, Ticket.updated_at)
        closed_cond = and_(
            func.lower(func.coalesce(Ticket.status, '')) == "closed",
            eff_closed_col >= m_start,
            eff_closed_col < m_next
        )
        new_breaches_cond = and_(
            is_breached,
            or_(
                and_(eff_breach_col >= m_start, eff_breach_col < m_next),
                and_(raised_cond, or_(eff_breach_col.is_(None), eff_breach_col >= m_start))
            )
        )
        prev_breached_resolved_cond = and_(
            resolved_cond,
            is_breached,
            eff_breach_col < m_start
        )
        pending_cond = and_(
            Ticket.created_at < m_next,
            or_(Ticket.resolved_at.is_(None), Ticket.resolved_at >= m_next),
            or_(Ticket.closed_at.is_(None), Ticket.closed_at >= m_next),
            or_(
                ~func.lower(func.coalesce(Ticket.status, '')).in_(["closed", "cancelled"]),
                and_(
                    func.lower(func.coalesce(Ticket.status, '')).in_(["closed", "cancelled"]),
                    or_(
                        and_(Ticket.closed_at.isnot(None), Ticket.closed_at >= m_next),
                        Ticket.updated_at >= m_next
                    )
                )
            )
        )
        prior_breached_unresolved_cond = and_(
            pending_cond,
            is_breached,
            eff_breach_col < m_next
        )
        return raised_cond, resolved_cond, closed_cond, new_breaches_cond, prev_breached_resolved_cond, pending_cond, prior_breached_unresolved_cond

    MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]
    MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]

    now_utc = datetime.utcnow()
    metric_key = (metric_filter or "all").lower().strip()
    sel_start, sel_next = get_month_boundaries(target_year, target_month)
    sel_r_cond, sel_res_cond, sel_closed_cond, sel_nb_cond, sel_pbr_cond, sel_pen_cond, sel_pbu_cond = build_metric_conditions(sel_start, sel_next)

    # Ultra-fast export batch bundle: fetches all lifecycle and breach tables in a single DB session & request
    if metric_key == "export_bundle":
        prev_y = target_year if target_month > 1 else target_year - 1
        prev_m = target_month - 1 if target_month > 1 else 12
        prev_start, prev_next = get_month_boundaries(prev_y, prev_m)
        prev_r_cond, prev_res_cond, prev_closed_cond, prev_nb_cond, prev_pbr_cond, prev_pen_cond, prev_pbu_cond = build_metric_conditions(prev_start, prev_next)
        prev_created_resolved_current_cond = and_(Ticket.created_at < sel_start, sel_res_cond)
        active_sel_threshold = now_utc if sel_next > now_utc else sel_next

        def serialize_bundle_item(t, resolved_agent_name: str):
            is_breach_item = False
            status_str = (t.status or "").strip().lower()
            if status_str in ["resolved", "closed"]:
                is_breach_item = bool(
                    t.resolution_breached or t.response_breached or
                    (t.resolved_at and t.resolution_sla_due and t.resolved_at > t.resolution_sla_due) or
                    (t.resolution_sla_due and (t.resolved_at or t.closed_at) and (t.resolved_at or t.closed_at) > t.resolution_sla_due)
                )
            elif status_str not in ["cancelled"]:
                is_breach_item = bool(
                    t.resolution_breached or t.response_breached or
                    (t.resolution_sla_due and t.resolution_sla_due <= active_sel_threshold) or
                    (t.response_sla_due and t.response_sla_due <= active_sel_threshold and not t.acknowledged_at and not t.accepted_at)
                )
            return {
                "id": str(t.id),
                "ticket_number": t.ticket_number or "INC-UNKNOWN",
                "title": t.title or "Untitled Incident",
                "customer": getattr(t, "customer_name", None) or "-",
                "priority": normalize_priority(t.priority),
                "status": t.status or "New",
                "created_at": format_utc_iso(t.created_at),
                "sla_due_at": format_utc_iso(t.sla_due_at or t.resolution_sla_due),
                "sla_breached_at": format_utc_iso(t.sla_breached_at or (t.resolution_sla_due if is_breach_item else None)),
                "resolved_at": format_utc_iso(t.resolved_at),
                "assigned_group": getattr(getattr(t, "assignment_group", None), "name", None) or t.assigned_group or "Unassigned",
                "agent_name": resolved_agent_name or getattr(getattr(t, "assigned_to", None), "full_name", None) or "Unassigned",
                "resolution_breached": is_breach_item
            }

        def fetch_bundle_slice(cond):
            if sel_start > now_utc:
                return []
            q = base_query.filter(cond).order_by(desc(Ticket.created_at)).limit(page_size).all()
            worker_map = _resolve_ticket_worker_names(db, q)
            return [serialize_bundle_item(t, worker_map.get(t.id, "Unassigned")) for t in q]

        return {
            "bundle": {
                "curr_breaches": fetch_bundle_slice(sel_nb_cond),
                "prev_breaches": fetch_bundle_slice(prev_nb_cond),
                "this_raised": fetch_bundle_slice(sel_r_cond),
                "this_resolved": fetch_bundle_slice(sel_res_cond),
                "this_closed": fetch_bundle_slice(sel_closed_cond),
                "prev_breached_res": fetch_bundle_slice(sel_pbr_cond),
                "this_pending": fetch_bundle_slice(sel_pen_cond),
                "prior_breached_unres": fetch_bundle_slice(sel_pbu_cond),
                "prev_resolved": fetch_bundle_slice(prev_res_cond),
                "prev_created_res_curr": fetch_bundle_slice(prev_created_resolved_current_cond),
                "prev_pending": fetch_bundle_slice(prev_pen_cond),
            }
        }

    # 1. 12-Month Summary Breakdown for target_year
    months_summary = []
    for m in range(1, 13):
        m_start, m_next = get_month_boundaries(target_year, m)

        if m_start > now_utc:
            m_raised = 0
            m_resolved = 0
            m_closed = 0
            m_new_breaches = 0
            m_prev_breached_res = 0
            m_prior_breached_unres = 0
            m_pending = 0
        else:
            r_cond, res_cond, closed_cond, nb_cond, pbr_cond, pen_cond, pbu_cond = build_metric_conditions(m_start, m_next)
            m_raised = base_query.filter(r_cond).with_entities(func.count(func.distinct(Ticket.id))).scalar() or 0
            m_resolved = base_query.filter(res_cond).with_entities(func.count(func.distinct(Ticket.id))).scalar() or 0
            m_closed = base_query.filter(closed_cond).with_entities(func.count(func.distinct(Ticket.id))).scalar() or 0
            m_new_breaches = base_query.filter(nb_cond).with_entities(func.count(func.distinct(Ticket.id))).scalar() or 0
            m_prev_breached_res = base_query.filter(pbr_cond).with_entities(func.count(func.distinct(Ticket.id))).scalar() or 0
            m_prior_breached_unres = base_query.filter(pbu_cond).with_entities(func.count(func.distinct(Ticket.id))).scalar() or 0
            m_pending = base_query.filter(pen_cond).with_entities(func.count(func.distinct(Ticket.id))).scalar() or 0

        months_summary.append({
            "year": target_year,
            "month": m,
            "month_str": f"{target_year}-{m:02d}",
            "month_label": f"{MONTH_SHORT[m - 1]} {target_year}",
            "full_label": f"{MONTH_NAMES[m - 1]} {target_year}",
            "raised": m_raised,
            "resolved": m_resolved,
            "closed": m_closed,
            "new_breaches": m_new_breaches,
            "prev_breached_resolved": m_prev_breached_res,
            "prior_breached_unresolved": m_prior_breached_unres,
            "pending": m_pending
        })

    # 2. Selected Month Data (reuse values from months_summary instead of re-running queries)
    if sel_start > now_utc:
        sel_raised = 0
        sel_resolved = 0
        sel_closed = 0
        sel_new_breaches = 0
        sel_prev_breached_res = 0
        sel_prior_breached_unres = 0
        sel_pending = 0
    else:
        target_m_data = months_summary[target_month - 1]
        sel_raised = target_m_data["raised"]
        sel_resolved = target_m_data["resolved"]
        sel_closed = target_m_data["closed"]
        sel_new_breaches = target_m_data["new_breaches"]
        sel_prev_breached_res = target_m_data["prev_breached_resolved"]
        sel_prior_breached_unres = target_m_data["prior_breached_unresolved"]
        sel_pending = target_m_data["pending"]

    # Customer Escalated to MSP metrics (computed for MSP reporting)
    cust_filter = Ticket.customer_id.isnot(None)
    prev_y = target_year if target_month > 1 else target_year - 1
    prev_m = target_month - 1 if target_month > 1 else 12
    prev_start, prev_next = get_month_boundaries(prev_y, prev_m)
    _, _, _, _, _, prev_pen_cond, _ = build_metric_conditions(prev_start, prev_next)

    cust_total = base_query.filter(cust_filter).with_entities(func.count(func.distinct(Ticket.id))).scalar() or 0
    cust_raised_current = base_query.filter(cust_filter, sel_r_cond).with_entities(func.count(func.distinct(Ticket.id))).scalar() or 0 if sel_start <= now_utc else 0
    cust_resolved_current = base_query.filter(cust_filter, sel_res_cond).with_entities(func.count(func.distinct(Ticket.id))).scalar() or 0 if sel_start <= now_utc else 0
    cust_last_month_unresolved = base_query.filter(cust_filter, prev_pen_cond).with_entities(func.count(func.distinct(Ticket.id))).scalar() or 0 if sel_start <= now_utc else 0
    cust_sla_breached = base_query.filter(cust_filter, sel_nb_cond).with_entities(func.count(func.distinct(Ticket.id))).scalar() or 0 if sel_start <= now_utc else 0

    selected_month_data = {
        "year": target_year,
        "month": target_month,
        "month_str": f"{target_year}-{target_month:02d}",
        "month_label": f"{MONTH_NAMES[target_month - 1]} {target_year}",
        "raised": sel_raised,
        "resolved": sel_resolved,
        "closed": sel_closed,
        "new_breaches": sel_new_breaches,
        "prev_breached_resolved": sel_prev_breached_res,
        "prior_breached_unresolved": sel_prior_breached_unres,
        "pending": sel_pending,
        "customer_escalated": {
            "total_incidents": cust_total,
            "raised_current_month": cust_raised_current,
            "resolved_current_month": cust_resolved_current,
            "last_month_unresolved": cust_last_month_unresolved,
            "sla_breached": cust_sla_breached,
        }
    }

    # 3. Drill-down Paginated Incident Table (all metric)
    if sel_start > now_utc:
        drill_query = base_query.filter(Ticket.id == None)
    else:
        if metric_key == "raised":
            drill_query = base_query.filter(sel_r_cond)
        elif metric_key == "resolved":
            drill_query = base_query.filter(sel_res_cond)
        elif metric_key == "closed":
            drill_query = base_query.filter(sel_closed_cond)
        elif metric_key == "new_breaches":
            drill_query = base_query.filter(sel_nb_cond)
        elif metric_key in ("prev_breached_resolved", "previously_breached_resolved"):
            drill_query = base_query.filter(sel_pbr_cond)
        elif metric_key in ("prev_created_resolved_current", "prev_month_resolved_current", "prior_created_resolved", "prev_raised_resolved_current", "prev_resolved_current", "last_month_pending_resolved_current", "prev_pending_resolved_current", "pending_resolved_current"):
            drill_query = base_query.filter(
                and_(
                    Ticket.created_at < sel_start,
                    sel_res_cond
                )
            )
        elif metric_key in ("prior_breached_unresolved", "prev_breached_unresolved", "prior_breached_pending"):
            drill_query = base_query.filter(sel_pbu_cond)
        elif metric_key == "pending":
            drill_query = base_query.filter(sel_pen_cond)
        elif metric_key in ("carried_over", "prev_month_active", "prior_month_active", "last_month_in_current", "prev_in_current"):
            drill_query = base_query.filter(
                and_(
                    Ticket.created_at < sel_start,
                    or_(Ticket.resolved_at.is_(None), Ticket.resolved_at >= sel_start),
                    or_(Ticket.closed_at.is_(None), Ticket.closed_at >= sel_start),
                    or_(
                        ~func.lower(func.coalesce(Ticket.status, '')).in_(["closed", "resolved", "cancelled"]),
                        and_(func.lower(func.coalesce(Ticket.status, '')).in_(["closed", "resolved", "cancelled"]), Ticket.updated_at >= sel_start)
                    )
                )
            )
        else:  # all relevant incidents for this month
            drill_query = base_query.filter(or_(sel_r_cond, sel_res_cond, sel_closed_cond, sel_nb_cond, sel_pbr_cond, sel_pen_cond, sel_pbu_cond))

    total_items = drill_query.count()
    offset = (page - 1) * page_size
    items = (
        drill_query
        .order_by(desc(Ticket.created_at))
        .offset(offset)
        .limit(page_size)
        .all()
    )
    monthly_worker_map = _resolve_ticket_worker_names(db, items)

    table_rows = []
    active_sel_threshold = now_utc if sel_next > now_utc else sel_next
    for t in items:
        is_breach_item = False
        if t.status in ["Resolved", "Closed"]:
            is_breach_item = bool(
                t.resolution_breached or t.response_breached or
                (t.resolved_at and t.resolution_sla_due and t.resolved_at > t.resolution_sla_due) or
                (t.resolution_sla_due and (t.resolved_at or t.closed_at) and (t.resolved_at or t.closed_at) > t.resolution_sla_due)
            )
        elif t.status not in ["Cancelled"]:
            is_breach_item = bool(
                t.resolution_breached or t.response_breached or
                (t.resolution_sla_due and t.resolution_sla_due <= active_sel_threshold) or
                (t.response_sla_due and t.response_sla_due <= active_sel_threshold and not t.acknowledged_at and not t.accepted_at)
            )
        table_rows.append({
            "id": str(t.id),
            "ticket_number": t.ticket_number or "INC-UNKNOWN",
            "title": t.title or "Untitled Incident",
            "customer": getattr(t, "customer_name", None) or "-",
            "priority": normalize_priority(t.priority),
            "status": t.status or "New",
            "created_at": format_utc_iso(t.created_at),
            "sla_due_at": format_utc_iso(t.sla_due_at or t.resolution_sla_due),
            "sla_breached_at": format_utc_iso(t.sla_breached_at or (t.resolution_sla_due if is_breach_item else None)),
            "resolved_at": format_utc_iso(t.resolved_at),
            "assigned_group": getattr(getattr(t, "assignment_group", None), "name", None) or t.assigned_group or "Unassigned",
            "agent_name": monthly_worker_map.get(t.id) or getattr(getattr(t, "assigned_to", None), "full_name", None) or "Unassigned",
            "resolution_breached": is_breach_item
        })

    return {
        "selected_month": selected_month_data,
        "months_summary": months_summary,
        "table": {
            "total": total_items,
            "page": page,
            "page_size": page_size,
            "metric": metric_key,
            "items": table_rows
        }
    }


@router.get("/tab-data")
def get_report_tab_data(
    tab: str = Query("overview"),
    date_range: Optional[str] = Query("all"),
    start_date: Optional[str] = Query(None),
    end_date: Optional[str] = Query(None),
    customer_id: Optional[str] = Query(None),
    group: Optional[str] = Query(None),
    agent_id: Optional[str] = Query(None),
    priority: Optional[str] = Query(None),
    category: Optional[str] = Query(None),
    subcategory: Optional[str] = Query(None),
    status: Optional[str] = Query(None),
    month: Optional[str] = Query(None),
    year: Optional[int] = Query(None),
    metric: Optional[str] = Query("all"),
    page: int = Query(1, ge=1),
    page_size: int = Query(10, ge=1, le=1000),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    """
    Returns aggregated analytics for the specifically requested tab.
    Adheres strictly to database queries, avoids N+1, respects RBAC & customer isolation.
    """
    tab = str(_unwrap_val(tab) or "overview")
    tab_key = tab.lower().strip().replace("-", "_")

    if tab_key in ["monthly", "monthly_lifecycle"]:
        now_dt = datetime.utcnow()
        target_year = now_dt.year
        target_month = now_dt.month
        raw_m = _unwrap_val(month) or _unwrap_val(start_date)
        if raw_m:
            m_clean = str(raw_m).strip()
            m_match = re.search(r"(\d{4})[-/](\d{1,2})", m_clean)
            if m_match:
                target_year = int(m_match.group(1))
                target_month = int(m_match.group(2))
            else:
                for idx, m_name in enumerate(["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"], 1):
                    if m_name in m_clean.lower():
                        target_month = idx
                        y_match = re.search(r"\b(20\d\d)\b", m_clean)
                        if y_match:
                            target_year = int(y_match.group(1))
                        break
        if year:
            try:
                target_year = int(_unwrap_val(year))
            except (ValueError, TypeError):
                pass

        return calculate_monthly_lifecycle_report(
            db=db,
            current_user=current_user,
            target_year=target_year,
            target_month=target_month,
            metric_filter=str(_unwrap_val(metric) or "all"),
            customer_id=customer_id,
            group=group,
            agent_id=agent_id,
            priority=priority,
            category=category,
            subcategory=subcategory,
            status=status,
            page=page,
            page_size=page_size
        )

    page = int(_unwrap_val(page) or 1)
    page_size = int(_unwrap_val(page_size) or 10)
    customer_id = _unwrap_val(customer_id)
    date_range = _unwrap_val(date_range)
    start_date = _unwrap_val(start_date)
    end_date = _unwrap_val(end_date)
    group = _unwrap_val(group)
    agent_id = _unwrap_val(agent_id)
    priority = _unwrap_val(priority)
    category = _unwrap_val(category)
    subcategory = _unwrap_val(subcategory)
    status = _unwrap_val(status)

    # 1. Base scoped query with all filters applied
    query = build_scoped_report_query(
        db=db,
        current_user=current_user,
        date_range=date_range,
        start_date=start_date,
        end_date=end_date,
        customer_id=customer_id,
        group=group,
        agent_id=agent_id,
        priority=priority,
        category=category,
        subcategory=subcategory,
        status=status,
    )

    # Authoritative role resolution for strict RBAC & data isolation
    reporting_role = resolve_reporting_role(current_user, db)
    is_msp_admin = reporting_role == "msp_admin"
    is_customer_admin = reporting_role == "customer_admin"
    is_manager = reporting_role == "manager"
    is_agent_user = reporting_role == "agent"
    is_end_user = reporting_role == "end_user"
    user_role_lower = (current_user.role or "end_user").lower()
    agent_all_groups = _get_agent_assignment_groups(db, current_user)
    agent_all_group_names = [g.name for g in agent_all_groups if g and g.name]
    user_ag_name = (
        ", ".join(agent_all_group_names) if agent_all_group_names else (
            getattr(getattr(current_user, "assignment_group", None), "name", None) or
            getattr(current_user, "department", None) or
            "General"
        )
    )
    current_user_profile = {
        "name": current_user.full_name or "Support Staff",
        "employee_id": current_user.employee_id or "-",
        "email": current_user.email or "-",
        "role": (current_user.role or "Agent").replace("_", " ").title(),
        "department": current_user.department or "-",
        "assignment_group": user_ag_name,
        "assignment_groups": agent_all_group_names or [user_ag_name],
        "is_agent": is_agent_user
    }
    tab_key = tab.lower().strip().replace("-", "_")

    # Backend RBAC tab enforcement (prevent unauthorized tab access via API)
    if is_end_user and tab_key not in ("overview", "incidents", "monthly", "monthly_lifecycle"):
        raise HTTPException(
            status_code=403,
            detail="Access denied: You do not have permission to view this report tab."
        )
    if tab_key == "customers" and (is_agent_user or is_manager or is_end_user):
        raise HTTPException(
            status_code=403,
            detail="Access denied: Customer analytics are restricted to Administrators."
        )
    if tab_key == "assignment_groups" and (is_agent_user or is_end_user):
        raise HTTPException(
            status_code=403,
            detail="Access denied: Assignment Group analytics are restricted to Managers and Administrators."
        )

    # ─────────────────────────────────────────────────────────────────────────
    # TAB 1: OVERVIEW
    # ─────────────────────────────────────────────────────────────────────────
    if tab_key == "overview":
        status_rows = query.with_entities(Ticket.status, func.count(func.distinct(Ticket.id))).group_by(Ticket.status).all()
        by_status_counts = {s: 0 for s in CANONICAL_STATUSES}
        for r in status_rows:
            by_status_counts[normalize_status(r[0])] += r[1]
        by_status = {s: by_status_counts[s] for s in CANONICAL_STATUSES if by_status_counts[s] > 0}
        total_incidents = query.with_entities(func.count(func.distinct(Ticket.id))).scalar() or 0
        resolved_count = by_status.get("Resolved", 0)
        closed_count = by_status.get("Closed", 0)
        in_progress_count = by_status.get("In Progress", 0)
        on_hold_count = by_status.get("On Hold", 0) + by_status.get("Waiting for Customer", 0)
        new_count = by_status.get("New", 0)
        reopened_count = by_status.get("Reopened", 0)
        active_count = sum(c for st, c in by_status.items() if st not in ("Closed", "Cancelled"))

        # SLA Compliance (Overall: both Response and Resolution met)
        now_utc = datetime.utcnow()
        resp_breached_condition = or_(
            Ticket.response_breached == True,
            and_(
                Ticket.response_sla_due.isnot(None),
                Ticket.response_sla_due <= now_utc,
                Ticket.acknowledged_at.is_(None),
                Ticket.accepted_at.is_(None),
                Ticket.assigned_to_id.is_(None),
                ~Ticket.status.in_(["In Progress", "Work In Progress", "Waiting for Customer", "Pending Customer", "Pending Vendor", "On Hold", "Resolved", "Closed", "Cancelled"])
            ),
            and_(
                Ticket.response_sla_due.isnot(None),
                func.coalesce(Ticket.acknowledged_at, Ticket.accepted_at) > Ticket.response_sla_due
            )
        )
        sla_breached_count = query.filter(
            ~Ticket.status.in_(["Resolved", "Closed", "Cancelled"]),
            or_(
                Ticket.resolution_breached == True,
                and_(
                    Ticket.resolution_sla_due.isnot(None),
                    Ticket.resolution_sla_due <= now_utc
                ),
                resp_breached_condition
            )
        ).count()
        active_sla_q = query.filter(~Ticket.status.in_(["Closed", "Cancelled"]))
        total_eval = active_sla_q.count()
        resp_breached_count = active_sla_q.filter(resp_breached_condition).count()
        resp_compliance_rate = round(max(0.0, ((total_eval - resp_breached_count) / total_eval) * 100.0), 1) if total_eval > 0 else 0.0

        res_breached_count = active_sla_q.filter(
            ~Ticket.status.in_(["Resolved", "Closed", "Cancelled"]),
            or_(
                Ticket.resolution_breached == True,
                and_(
                    Ticket.resolution_sla_due.isnot(None),
                    Ticket.resolution_sla_due <= now_utc
                )
            )
        ).count()
        res_compliance_rate = round(max(0.0, ((total_eval - res_breached_count) / total_eval) * 100.0), 1) if total_eval > 0 else 0.0
        sla_compliance_rate = round((resp_compliance_rate + res_compliance_rate) / 2.0, 1) if total_eval > 0 else 0.0

        # Avg Resolution Time
        dur_col = _resolved_duration_minutes_expr(db)
        avg_res_mins = query.with_entities(func.avg(dur_col)).scalar()
        avg_res_hours = round(float(avg_res_mins) / 60.0, 2) if avg_res_mins else 0.0

        # Priority Distribution - strictly 4 canonical priorities: P1, P2, P3, P4 (active incidents only, excluding Closed and Resolved)
        pri_q = query
        if not status or str(status).lower() in ("all", ""):
            pri_q = pri_q.filter(~Ticket.status.in_(["Closed", "Resolved", "Cancelled"]))
        pri_rows = pri_q.with_entities(Ticket.priority, func.count(Ticket.id)).group_by(Ticket.priority).all()
        pri_counts = {p: 0 for p in CANONICAL_PRIORITIES}
        for r in pri_rows:
            pri_counts[normalize_priority(r[0])] += r[1]
        priority_distribution = [{"name": p, "count": pri_counts[p]} for p in CANONICAL_PRIORITIES if pri_counts[p] > 0]

        # Status Distribution - strictly canonical statuses
        status_distribution = [
            {"name": st, "count": by_status_counts[st]}
            for st in CANONICAL_STATUSES
            if by_status_counts[st] > 0
        ]

        # Assignment Group Load - coalesce current AssignmentGroup.name and enforce RBAC scoping
        from app.modules.assignment_group.hierarchy_service import hierarchy_service
        managed_groups = hierarchy_service.get_managed_assignment_groups(db, current_user.id) if is_manager else []
        if is_manager and group and group not in ("All", "all", ""):
            managed_groups = _match_group_from_list(group, managed_groups)

        grp_name_col = func.coalesce(AssignmentGroup.name, Ticket.assigned_group)
        grp_rows = (
            query.outerjoin(AssignmentGroup, Ticket.assignment_group_id == AssignmentGroup.id)
            .with_entities(grp_name_col, func.count(Ticket.id))
            .group_by(grp_name_col)
            .order_by(func.count(Ticket.id).desc())
            .all()
        )
        grp_map = {}
        grp_map_lower = {}
        for r in grp_rows:
            g_name = (r[0] or "").strip()
            if not g_name or g_name.lower() in ("pending msp", "none", "null"):
                continue
            grp_map[g_name] = grp_map.get(g_name, 0) + r[1]
            grp_map_lower[g_name.lower()] = grp_map_lower.get(g_name.lower(), 0) + r[1]

        if is_manager:
            seen_mg = set()
            group_load = []
            for mg in managed_groups:
                if mg and mg.name:
                    k = mg.name.strip()
                    if k.lower() not in seen_mg:
                        seen_mg.add(k.lower())
                        cnt = grp_map_lower.get(k.lower(), 0)
                        if cnt > 0:
                            group_load.append({"name": k, "count": cnt})
        elif is_agent_user:
            # Agent's own handled tickets grouped by assignment group
            group_load = [{"name": g, "count": c} for g, c in sorted(grp_map.items(), key=lambda x: x[1], reverse=True) if c > 0]
        else:
            group_load = [{"name": g, "count": c} for g, c in sorted(grp_map.items(), key=lambda x: x[1], reverse=True) if c > 0]

        # Volume Trend (Last 14 IST calendar dates or grouped over range)
        ist_offset_vt = timedelta(hours=5, minutes=30)
        vt_rows = query.with_entities(Ticket.created_at, Ticket.status).all()
        vt_map: Dict[str, Dict[str, int]] = {}
        for c_dt, st in vt_rows:
            if not c_dt:
                continue
            d_key = (c_dt + ist_offset_vt).strftime("%Y-%m-%d")
            bucket = vt_map.setdefault(d_key, {"created": 0, "resolved": 0})
            bucket["created"] += 1
            if st in ("Resolved", "Closed"):
                bucket["resolved"] += 1
        sorted_vt_dates = sorted(vt_map.keys())[-14:]
        volume_trend = [
            {"date": d, "created": vt_map[d]["created"], "resolved": vt_map[d]["resolved"]}
            for d in sorted_vt_dates
        ]

        # Group Breakdown for Export and In-depth View
        grp_detail_rows = (
            query.outerjoin(AssignmentGroup, Ticket.assignment_group_id == AssignmentGroup.id)
            .with_entities(
                grp_name_col,
                func.count(Ticket.id).label('tot'),
                func.sum(case((~Ticket.status.in_(["Closed", "Cancelled"]), 1), else_=0)).label('open_cnt'),
                func.sum(case((Ticket.status.in_(["In Progress"]), 1), else_=0)).label('in_prog'),
                func.sum(case((Ticket.status.in_(["Resolved", "Closed"]), 1), else_=0)).label('resolved_cnt'),
                func.sum(case((or_(Ticket.resolution_breached == True, Ticket.response_breached == True), 1), else_=0)).label('breached_cnt'),
                func.avg(_resolved_duration_minutes_expr(db)).label('avg_time')
            )
            .group_by(grp_name_col)
            .order_by(func.count(Ticket.id).desc())
            .all()
        )
        group_breakdown = []
        for r in grp_detail_rows:
            raw_g = (r[0] or "").strip()
            if not raw_g or raw_g.lower() in ("pending msp", "none", "null"):
                continue
            tot = r[1]
            op = r[2] or 0
            in_prog = r[3] or 0
            res = r[4] or 0
            br = r[5] or 0
            comp = round(((tot - br) / tot) * 100.0, 1) if tot > 0 else 100.0
            avg_m = float(r[6]) if r[6] else None
            group_breakdown.append({
                "assignment_group": raw_g,
                "total_incidents": tot,
                "open": op,
                "in_progress": in_prog,
                "resolved": res,
                "sla_met": max(0, tot - br),
                "sla_breached": br,
                "compliance_rate": comp,
                "avg_resolution_time": format_duration_str(avg_m)
            })

        if is_manager:
            managed_names_lower = {mg.name.strip().lower(): mg.name for mg in managed_groups if mg and mg.name}
            filtered_gb = [
                gb for gb in group_breakdown
                if gb["assignment_group"].strip().lower() in managed_names_lower
            ]
            existing_names = {gb["assignment_group"].strip().lower() for gb in filtered_gb}
            for mg in managed_groups:
                if mg.name and mg.name.strip().lower() not in existing_names:
                    filtered_gb.append({
                        "assignment_group": mg.name,
                        "total_incidents": 0,
                        "open": 0,
                        "in_progress": 0,
                        "resolved": 0,
                        "sla_met": 0,
                        "sla_breached": 0,
                        "compliance_rate": 100.0,
                        "avg_resolution_time": "0m"
                    })
            group_breakdown = filtered_gb
        elif is_agent_user:
            # Query is already strictly scoped to the logged-in agent's handled tickets
            pass
        else:
            scoped_groups_list = get_scoped_assignment_groups_query(db, current_user, customer_id).all()
            if group and group not in ("All", "all", ""):
                scoped_groups_list = _match_group_from_list(group, scoped_groups_list)
            if scoped_groups_list:
                scoped_names_lower = {sg.name.strip().lower(): sg.name for sg in scoped_groups_list if sg and sg.name}
                filtered_gb = [
                    gb for gb in group_breakdown
                    if gb["assignment_group"].strip().lower() in scoped_names_lower
                ]
                existing_names = {gb["assignment_group"].strip().lower() for gb in filtered_gb}
                for sg in scoped_groups_list:
                    if sg.name and sg.name.strip().lower() not in existing_names:
                        filtered_gb.append({
                            "assignment_group": sg.name,
                            "total_incidents": 0,
                            "open": 0,
                            "in_progress": 0,
                            "resolved": 0,
                            "sla_met": 0,
                            "sla_breached": 0,
                            "compliance_rate": 100.0,
                            "avg_resolution_time": "0m"
                        })
                group_breakdown = sorted(filtered_gb, key=lambda x: x["total_incidents"], reverse=True)
                group_load = [{"name": gb["assignment_group"], "count": gb["total_incidents"]} for gb in group_breakdown]

        # Category Breakdown for Export and In-depth View
        cat_rows = (
            query.with_entities(
                Ticket.category,
                func.count(Ticket.id).label('tot'),
                func.sum(case((~Ticket.status.in_(["Closed", "Cancelled"]), 1), else_=0)).label('open_cnt'),
                func.sum(case((Ticket.status.in_(["Resolved", "Closed"]), 1), else_=0)).label('resolved_cnt'),
                func.sum(case((or_(Ticket.resolution_breached == True, Ticket.response_breached == True), 1), else_=0)).label('breached_cnt'),
                func.avg(_resolved_duration_minutes_expr(db)).label('avg_time')
            )
            .group_by(Ticket.category)
            .order_by(func.count(Ticket.id).desc())
            .all()
        )
        category_breakdown = []
        for r in cat_rows:
            cat_name = (r[0] or "General").strip()
            tot = r[1]
            op = r[2] or 0
            res = r[3] or 0
            br = r[4] or 0
            comp = round(((tot - br) / tot) * 100.0, 1) if tot > 0 else 100.0
            avg_m = float(r[5]) if r[5] else None
            category_breakdown.append({
                "category": cat_name,
                "total_incidents": tot,
                "open": op,
                "resolved": res,
                "sla_met": max(0, tot - br),
                "sla_breached": br,
                "compliance_rate": comp,
                "avg_resolution_time": format_duration_str(avg_m)
            })

        # SLA Breakdown by Priority (SLA Category)
        pri_sla_rows = (
            query.with_entities(
                Ticket.priority,
                func.count(Ticket.id),
                func.sum(case((or_(Ticket.resolution_breached == True, Ticket.response_breached == True), 1), else_=0)),
                func.sum(case((and_(Ticket.resolution_breached == False, Ticket.response_breached == False), 1), else_=0)),
            )
            .group_by(Ticket.priority)
            .all()
        )
        p_agg = {p: {"total": 0, "breached": 0, "met": 0} for p in CANONICAL_PRIORITIES}
        for r in pri_sla_rows:
            norm_p = normalize_priority(r[0])
            p_agg[norm_p]["total"] += r[1] or 0
            p_agg[norm_p]["breached"] += r[2] or 0
            p_agg[norm_p]["met"] += r[3] or 0
        priority_sla_breakdown = []
        for p in CANONICAL_PRIORITIES:
            d = p_agg[p]
            if d["total"] > 0:
                comp = round(((d["total"] - d["breached"]) / d["total"]) * 100.0, 1)
                priority_sla_breakdown.append({
                    "priority": p,
                    "total": d["total"],
                    "sla_met": d["met"],
                    "sla_breached": d["breached"],
                    "compliance_rate": comp
                })

        return {
            "total_incidents": total_incidents,
            "open_incidents": new_count,
            "active_incidents": active_count,
            "in_progress": in_progress_count,
            "on_hold": on_hold_count,
            "resolved": resolved_count,
            "closed": closed_count,
            "reopened": reopened_count,
            "sla_compliance_rate": sla_compliance_rate,
            "resp_compliance_rate": resp_compliance_rate,
            "res_compliance_rate": res_compliance_rate,
            "avg_resolution_hours": avg_res_hours,
            "avg_resolution_formatted": format_duration_str(avg_res_mins),
            "priority_distribution": priority_distribution,
            "status_distribution": status_distribution,
            "group_load": group_load,
            "volume_trend": volume_trend,
            "group_breakdown": group_breakdown,
            "category_breakdown": category_breakdown,
            "priority_sla_breakdown": priority_sla_breakdown,
            "current_user_profile": current_user_profile,
            "is_agent": is_agent_user
        }

    # ─────────────────────────────────────────────────────────────────────────
    # TAB 2: INCIDENTS
    # ─────────────────────────────────────────────────────────────────────────
    elif tab_key == "incidents":
        status_rows = query.with_entities(Ticket.status, func.count(func.distinct(Ticket.id))).group_by(Ticket.status).all()
        by_status_counts = {s: 0 for s in CANONICAL_STATUSES}
        for r in status_rows:
            by_status_counts[normalize_status(r[0])] += r[1]
        by_status = {s: by_status_counts[s] for s in CANONICAL_STATUSES if by_status_counts[s] > 0}
        total_incidents = query.with_entities(func.count(func.distinct(Ticket.id))).scalar() or 0
        resolved_count = by_status.get("Resolved", 0)
        closed_count = by_status.get("Closed", 0)
        reopened_count = query.filter(
            ~Ticket.status.in_(["Closed", "Cancelled"]),
            Ticket.status == "Reopened"
        ).with_entities(func.count(func.distinct(Ticket.id))).scalar() or 0
        unassigned_count = query.filter(
            Ticket.assigned_to_id.is_(None),
            or_(
                Ticket.assignment_group_id.is_(None),
                Ticket.assigned_group.is_(None),
                Ticket.assigned_group.in_(["General", "Available Queue", "Unassigned", ""])
            ),
            ~Ticket.status.in_(["Resolved", "Closed", "Cancelled"])
        ).with_entities(func.count(func.distinct(Ticket.id))).scalar() or 0
        open_count = sum(c for st, c in by_status.items() if st not in ("Closed", "Cancelled"))

        # Status and Priority Distributions - strictly 4 canonical priorities: P1, P2, P3, P4 (active incidents only, excluding Closed and Resolved)
        pri_q = query
        if not status or str(status).lower() in ("all", ""):
            pri_q = pri_q.filter(~Ticket.status.in_(["Closed", "Resolved", "Cancelled"]))
        pri_rows = pri_q.with_entities(Ticket.priority, func.count(Ticket.id)).group_by(Ticket.priority).all()
        pri_counts = {p: 0 for p in CANONICAL_PRIORITIES}
        for r in pri_rows:
            pri_counts[normalize_priority(r[0])] += r[1]
        priority_distribution = [{"name": p, "count": pri_counts[p]} for p in CANONICAL_PRIORITIES if pri_counts[p] > 0]
        status_distribution = [
            {"name": st, "count": by_status_counts[st]}
            for st in CANONICAL_STATUSES
            if by_status_counts[st] > 0
        ]

        # Trends
        created_trend_rows = (
            query.with_entities(func.date(Ticket.created_at), func.count(Ticket.id))
            .group_by(func.date(Ticket.created_at))
            .order_by(func.date(Ticket.created_at).desc())
            .limit(14)
            .all()
        )
        created_trend = [{"date": str(r[0]), "count": r[1]} for r in reversed(created_trend_rows)]

        resolved_trend_rows = (
            query.filter(Ticket.status.in_(["Resolved", "Closed"]))
            .with_entities(func.date(func.coalesce(Ticket.resolved_at, Ticket.closed_at, Ticket.updated_at)), func.count(Ticket.id))
            .group_by(func.date(func.coalesce(Ticket.resolved_at, Ticket.closed_at, Ticket.updated_at)))
            .order_by(func.date(func.coalesce(Ticket.resolved_at, Ticket.closed_at, Ticket.updated_at)).desc())
            .limit(14)
            .all()
        )
        resolved_trend = [{"date": str(r[0]), "count": r[1]} for r in reversed(resolved_trend_rows)]

        created_map = {item["date"]: item["count"] for item in created_trend}
        resolved_map = {item["date"]: item["count"] for item in resolved_trend}
        all_dates = sorted(list(set(created_map.keys()) | set(resolved_map.keys())))
        created_vs_resolved = [
            {"date": d, "created": created_map.get(d, 0), "resolved": resolved_map.get(d, 0)}
            for d in all_dates
        ]

        # Paginated Table with deep-link data
        total_table_count = query.count()
        offset = (page - 1) * page_size
        ticket_items = (
            query.outerjoin(User, Ticket.assigned_to_id == User.id)
            .outerjoin(Customer, Ticket.customer_id == Customer.id)
            .outerjoin(AssignmentGroup, Ticket.assignment_group_id == AssignmentGroup.id)
            .with_entities(
                Ticket.id,
                Ticket.ticket_number,
                Ticket.title,
                func.coalesce(Customer.name, Ticket.customer_name, "MSP Internal").label("customer"),
                Ticket.priority,
                Ticket.status,
                func.coalesce(AssignmentGroup.name, Ticket.assigned_group).label("assigned_group"),
                User.full_name.label("agent_name"),
                Ticket.resolved_by,
                Ticket.assigned_to_id,
                Ticket.acknowledged_by_id,
                Ticket.updated_by,
                Ticket.created_at,
                func.coalesce(Ticket.resolved_at, Ticket.closed_at).label("resolved_at"),
                Ticket.resolution_breached,
                Ticket.response_breached
            )
            .order_by(desc(Ticket.created_at))
            .offset(offset)
            .limit(page_size)
            .all()
        )
        inc_worker_map = _resolve_ticket_worker_names(db, ticket_items)

        table_rows = []
        for t in ticket_items:
            resp_sla = "Breached" if t.response_breached else "Met"
            res_sla = "Breached" if t.resolution_breached else "Met"
            sla_status = "Breached" if (t.resolution_breached or t.response_breached) else "Met"
            table_rows.append({
                "id": str(t.id),
                "ticket_number": t.ticket_number,
                "title": t.title,
                "customer": t.customer,
                "priority": normalize_priority(t.priority),
                "status": t.status or "New",
                "assignment_group": t.assigned_group or "Unassigned",
                "assigned_agent": inc_worker_map.get(t.id) or t.agent_name or "Unassigned",
                "created_date": format_utc_iso(t.created_at),
                "resolved_date": format_utc_iso(t.resolved_at),
                "sla_status": sla_status,
                "response_sla": resp_sla,
                "resolution_sla": res_sla
            })

        return {
            "total_incidents": total_incidents,
            "open": open_count,
            "resolved": resolved_count,
            "closed": closed_count,
            "reopened": reopened_count,
            "unassigned": unassigned_count,
            "created_trend": created_trend,
            "resolved_trend": resolved_trend,
            "created_vs_resolved": created_vs_resolved,
            "status_distribution": status_distribution,
            "priority_distribution": priority_distribution,
            "table": {
                "total": total_table_count,
                "page": page,
                "page_size": page_size,
                "items": table_rows
            }
        }

    # ─────────────────────────────────────────────────────────────────────────
    # TAB 3: SLA
    # ─────────────────────────────────────────────────────────────────────────
    elif tab_key == "sla":
        now_utc = datetime.utcnow()
        # Active queue scoping: exclude closed and cancelled incidents from active SLA milestones
        active_sla_q = query.filter(~func.lower(func.coalesce(Ticket.status, '')).in_(["closed", "cancelled"])) if not status or str(status).lower() in ("all", "") else query
        total_count = active_sla_q.count()

        both_met_condition = and_(
            func.lower(func.coalesce(Ticket.status, '')) == "resolved",
            Ticket.resolution_breached == False,
            or_(
                Ticket.resolution_sla_due.is_(None),
                func.coalesce(Ticket.resolved_at, Ticket.closed_at) <= Ticket.resolution_sla_due
            ),
            or_(
                Ticket.response_breached == False,
                Ticket.response_sla_due.is_(None),
                func.coalesce(Ticket.acknowledged_at, Ticket.accepted_at, Ticket.created_at) <= Ticket.response_sla_due
            )
        )
        sla_met_count = active_sla_q.filter(both_met_condition).count()

        res_breached_condition = or_(
            Ticket.resolution_breached == True,
            and_(
                ~func.lower(func.coalesce(Ticket.status, '')).in_(["resolved", "closed", "cancelled"]),
                Ticket.resolution_sla_due.isnot(None),
                Ticket.resolution_sla_due <= now_utc
            )
        )
        res_breached_count = active_sla_q.filter(res_breached_condition).count()

        resp_breached_condition = or_(
            Ticket.response_breached == True,
            and_(
                Ticket.response_sla_due.isnot(None),
                Ticket.response_sla_due <= now_utc,
                Ticket.acknowledged_at.is_(None),
                Ticket.accepted_at.is_(None),
                Ticket.assigned_to_id.is_(None),
                ~func.lower(func.coalesce(Ticket.status, '')).in_(["in progress", "work in progress", "waiting for customer", "pending customer", "pending vendor", "on hold", "resolved", "closed", "cancelled"])
            ),
            and_(
                Ticket.response_sla_due.isnot(None),
                func.coalesce(Ticket.acknowledged_at, Ticket.accepted_at) > Ticket.response_sla_due
            )
        )
        resp_breached_count = active_sla_q.filter(resp_breached_condition).count()

        sla_breached_count = active_sla_q.filter(or_(res_breached_condition, resp_breached_condition)).count()

        sla_at_risk_count = active_sla_q.filter(
            ~func.lower(func.coalesce(Ticket.status, '')).in_(["resolved", "closed", "cancelled"]),
            Ticket.resolution_breached == False,
            Ticket.resolution_sla_due.isnot(None),
            Ticket.resolution_sla_due > now_utc,
            Ticket.resolution_sla_due <= (now_utc + timedelta(minutes=60))
        ).count()

        compliance_rate = round(max(0.0, ((total_count - sla_breached_count) / total_count) * 100.0), 1) if total_count > 0 else 0.0
        resp_met_count = max(0, total_count - resp_breached_count)
        resp_compliance_rate = round(max(0.0, ((total_count - resp_breached_count) / total_count) * 100.0), 1) if total_count > 0 else 0.0
        res_met_count = max(0, total_count - res_breached_count)
        res_compliance_rate = round(max(0.0, ((total_count - res_breached_count) / total_count) * 100.0), 1) if total_count > 0 else 0.0

        # Avg Times
        avg_res_mins = query.with_entities(func.avg(_resolved_duration_minutes_expr(db))).scalar()
        avg_resp_mins = query.with_entities(func.avg(_response_duration_minutes_expr(db))).scalar()

        # SLA Status Distribution
        status_distribution = [
            {"name": "SLA Met", "count": sla_met_count},
            {"name": "SLA Breached", "count": sla_breached_count},
            {"name": "SLA At Risk", "count": sla_at_risk_count}
        ]

        # SLA Performance by Priority (with Response & Resolution splits)
        pri_sla_rows = (
            active_sla_q.with_entities(
                Ticket.priority,
                func.count(Ticket.id),
                func.sum(case((or_(Ticket.resolution_breached == True, Ticket.response_breached == True), 1), else_=0)),
                func.sum(case((and_(Ticket.resolution_breached == False, Ticket.response_breached == False), 1), else_=0)),
                func.sum(case((Ticket.response_breached == True, 1), else_=0)),
                func.sum(case((Ticket.resolution_breached == True, 1), else_=0))
            )
            .group_by(Ticket.priority)
            .all()
        )
        p_agg = {
            p: {"total": 0, "breached": 0, "met": 0, "resp_br": 0, "res_br": 0}
            for p in CANONICAL_PRIORITIES
        }
        for r in pri_sla_rows:
            norm_p = normalize_priority(r[0])
            p_agg[norm_p]["total"] += r[1] or 0
            p_agg[norm_p]["breached"] += r[2] or 0
            p_agg[norm_p]["met"] += r[3] or 0
            p_agg[norm_p]["resp_br"] += r[4] or 0
            p_agg[norm_p]["res_br"] += r[5] or 0

        priority_performance = []
        for p in CANONICAL_PRIORITIES:
            data_p = p_agg[p]
            p_tot = data_p["total"]
            if p_tot == 0:
                continue
            p_br = data_p["breached"]
            p_met = data_p["met"]
            p_resp_br = data_p["resp_br"]
            p_res_br = data_p["res_br"]
            p_comp = round(((p_tot - p_br) / p_tot) * 100.0, 1) if p_tot > 0 else 100.0
            p_resp_comp = round(((p_tot - p_resp_br) / p_tot) * 100.0, 1) if p_tot > 0 else 100.0
            p_res_comp = round(((p_tot - p_res_br) / p_tot) * 100.0, 1) if p_tot > 0 else 100.0
            priority_performance.append({
                "priority": p,
                "total": p_tot,
                "met": p_met,
                "breached": p_br,
                "compliance": p_comp,
                "response_breached": p_resp_br,
                "response_met": p_tot - p_resp_br,
                "response_compliance": p_resp_comp,
                "resolution_breached": p_res_br,
                "resolution_met": p_tot - p_res_br,
                "resolution_compliance": p_res_comp
            })

        # SLA Performance by Assignment Group (Top 15 - Active incidents only, excluding closed)
        sla_grp_col = func.coalesce(AssignmentGroup.name, Ticket.assigned_group)
        grp_sla_rows = (
            active_sla_q.outerjoin(AssignmentGroup, Ticket.assignment_group_id == AssignmentGroup.id)
            .with_entities(
                sla_grp_col,
                func.count(Ticket.id),
                func.sum(case((or_(Ticket.resolution_breached == True, Ticket.response_breached == True), 1), else_=0)),
                func.sum(case((and_(Ticket.resolution_breached == False, Ticket.response_breached == False), 1), else_=0)),
                func.avg(_resolved_duration_minutes_expr(db)),
                func.sum(case((Ticket.response_breached == True, 1), else_=0)),
                func.sum(case((Ticket.resolution_breached == True, 1), else_=0)),
                func.sum(case((Ticket.status.in_(["Resolved", "Closed"]), 1), else_=0)),
                func.sum(case((and_(Ticket.status.in_(["Resolved", "Closed"]), Ticket.resolution_breached == False), 1), else_=0)),
                func.sum(case((and_(Ticket.status.in_(["Resolved", "Closed"]), Ticket.resolution_breached == True), 1), else_=0)),
                func.sum(case((and_(~Ticket.status.in_(["Resolved", "Closed", "Cancelled"]), Ticket.resolution_breached == True), 1), else_=0)),
                func.avg(_response_duration_minutes_expr(db))
            )
            .group_by(sla_grp_col)
            .order_by(func.count(Ticket.id).desc())
            .limit(15)
            .all()
        )
        from app.modules.assignment_group.hierarchy_service import hierarchy_service
        managed_groups = hierarchy_service.get_managed_assignment_groups(db, current_user.id) if is_manager else []
        if is_manager and group and group not in ("All", "all", ""):
            managed_groups = _match_group_from_list(group, managed_groups)

        grp_stats_map = {}
        for r in grp_sla_rows:
            raw_g = (r[0] or "Unassigned").strip()
            g_tot = r[1]
            g_dur = float(r[4]) if r[4] else None
            g_resp_br = r[5] or 0
            g_res_br = r[6] or 0
            res_cnt = r[7] or 0
            res_met = r[8] or 0
            res_br = r[9] or 0
            act_br = r[10] or 0
            g_resp_dur = float(r[11]) if r[11] else None
            eval_cnt = res_cnt + act_br

            g_comp = round((res_met / eval_cnt) * 100.0, 1) if eval_cnt > 0 else (100.0 if res_br + act_br == 0 and g_tot > 0 else 0.0)
            g_resp_comp = round(((g_tot - g_resp_br) / g_tot) * 100.0, 1) if g_tot > 0 else 100.0
            g_res_comp = g_comp
            g_met = res_met

            grp_stats_map[raw_g.lower()] = {
                "group": raw_g,
                "total": g_tot,
                "met": g_met,
                "breached": res_br + act_br,
                "compliance": g_comp,
                "response_breached": g_resp_br,
                "response_compliance": g_resp_comp,
                "resolution_breached": res_br + act_br,
                "resolution_compliance": g_res_comp,
                "avg_response_time": format_duration_str(g_resp_dur),
                "avg_resolution_time": format_duration_str(g_dur)
            }

        def _append_sla_group_row(s: dict):
            group_performance.append({
                "group": s["group"],
                "total": s["total"],
                "met": s["met"],
                "breached": s["breached"],
                "compliance": s["compliance"],
                "response_breached": s["response_breached"],
                "response_compliance": s["response_compliance"],
                "resolution_breached": s["resolution_breached"],
                "resolution_compliance": s["resolution_compliance"]
            })
            table_rows.append({
                "assignment_group": s["group"],
                "total_incidents": s["total"],
                "sla_met": s["met"],
                "sla_breached": s["breached"],
                "compliance_rate": s["compliance"],
                "response_breached": s["response_breached"],
                "response_compliance": s["response_compliance"],
                "resolution_breached": s["resolution_breached"],
                "resolution_compliance": s["resolution_compliance"],
                "avg_response_time": s["avg_response_time"],
                "avg_resolution_time": s["avg_resolution_time"]
            })

        group_performance = []
        table_rows = []
        processed_keys = set()
        if is_manager:
            for mg in managed_groups:
                g_key = (mg.name or "").strip().lower()
                if not g_key or g_key in processed_keys:
                    continue
                processed_keys.add(g_key)
                s = grp_stats_map.get(g_key) or {
                    "group": mg.name,
                    "total": 0,
                    "met": 0,
                    "breached": 0,
                    "compliance": 100.0,
                    "response_breached": 0,
                    "response_compliance": 100.0,
                    "resolution_breached": 0,
                    "resolution_compliance": 100.0,
                    "avg_response_time": "0m",
                    "avg_resolution_time": "0m"
                }
                _append_sla_group_row(s)
        elif is_agent_user:
            # Agent: strictly show SLA group rows only from the logged-in agent's own handled tickets
            for s in grp_stats_map.values():
                _append_sla_group_row(s)
        else:
            scoped_groups_list = get_scoped_assignment_groups_query(db, current_user, customer_id).all()
            if group and group not in ("All", "all", ""):
                scoped_groups_list = _match_group_from_list(group, scoped_groups_list)
            if scoped_groups_list:
                for sg in scoped_groups_list:
                    sg_name = (sg.name or "").strip()
                    if not sg_name or sg_name.lower() in ("unassigned", "none", "pending msp"):
                        continue
                    g_key = sg_name.lower()
                    if g_key in processed_keys:
                        continue
                    processed_keys.add(g_key)
                    s = grp_stats_map.get(g_key) or {
                        "group": sg_name,
                        "total": 0,
                        "met": 0,
                        "breached": 0,
                        "compliance": 100.0,
                        "response_breached": 0,
                        "response_compliance": 100.0,
                        "resolution_breached": 0,
                        "resolution_compliance": 100.0,
                        "avg_response_time": "0m",
                        "avg_resolution_time": "0m"
                    }
                    _append_sla_group_row(s)
                group_performance.sort(key=lambda x: x["total"], reverse=True)
                table_rows.sort(key=lambda x: x["total_incidents"], reverse=True)
            else:
                for s in grp_stats_map.values():
                    _append_sla_group_row(s)

        # SLA Breach and Compliance Trends (14 days)
        trend_rows = (
            query.with_entities(
                func.date(Ticket.created_at).label('dt'),
                func.count(Ticket.id).label('tot'),
                func.sum(case((or_(Ticket.resolution_breached == True, Ticket.response_breached == True), 1), else_=0)).label('br'),
                func.sum(case((Ticket.response_breached == True, 1), else_=0)).label('resp_br'),
                func.sum(case((Ticket.resolution_breached == True, 1), else_=0)).label('res_br')
            )
            .group_by(func.date(Ticket.created_at))
            .order_by(func.date(Ticket.created_at).desc())
            .limit(14)
            .all()
        )
        compliance_trend = []
        breach_trend = []
        for r in reversed(trend_rows):
            d_str = str(r[0])
            t_cnt = r[1]
            b_cnt = r[2] or 0
            resp_b = r[3] or 0
            res_b = r[4] or 0
            m_cnt = t_cnt - b_cnt
            c_rate = round((m_cnt / t_cnt) * 100.0, 1) if t_cnt > 0 else 100.0
            resp_c_rate = round(((t_cnt - resp_b) / t_cnt) * 100.0, 1) if t_cnt > 0 else 100.0
            res_c_rate = round(((t_cnt - res_b) / t_cnt) * 100.0, 1) if t_cnt > 0 else 100.0
            compliance_trend.append({
                "date": d_str,
                "compliance": c_rate,
                "response_compliance": resp_c_rate,
                "resolution_compliance": res_c_rate
            })
            breach_trend.append({
                "date": d_str,
                "breached": b_cnt,
                "response_breached": resp_b,
                "resolution_breached": res_b,
                "met": m_cnt
            })

        return {
            "total_incidents": total_count,
            "compliance_rate": compliance_rate,
            "sla_met": sla_met_count,
            "sla_breached": sla_breached_count,
            "sla_at_risk": sla_at_risk_count,
            "response_sla": {
                "evaluated": total_count,
                "met": resp_met_count,
                "breached": resp_breached_count,
                "compliance_rate": resp_compliance_rate,
                "avg_time": format_duration_str(avg_resp_mins),
            },
            "resolution_sla": {
                "evaluated": total_count,
                "met": res_met_count,
                "breached": res_breached_count,
                "compliance_rate": res_compliance_rate,
                "avg_time": format_duration_str(avg_res_mins),
            },
            "avg_first_response_time": format_duration_str(avg_resp_mins),
            "avg_resolution_time": format_duration_str(avg_res_mins),
            "compliance_trend": compliance_trend,
            "breach_trend": breach_trend,
            "status_distribution": status_distribution,
            "priority_performance": priority_performance,
            "group_performance": group_performance,
            "table": table_rows
        }

    # ─────────────────────────────────────────────────────────────────────────
    # TAB 4: ASSIGNMENT GROUPS
    # ─────────────────────────────────────────────────────────────────────────
    elif tab_key == "assignment_groups":
        from app.modules.assignment_group.hierarchy_service import hierarchy_service
        managed_groups = hierarchy_service.get_managed_assignment_groups(db, current_user.id) if is_manager else []
        if is_manager and group and group not in ("All", "all", ""):
            managed_groups = _match_group_from_list(group, managed_groups)

        # Group table aggregations (Exclude Cancelled incidents; include Closed for full resolution throughput)
        ag_active_query = query.filter(~func.lower(Ticket.status).in_(["cancelled"]))
        ag_grp_col = func.coalesce(AssignmentGroup.name, Ticket.assigned_group)
        seven_days_ago = datetime.utcnow() - timedelta(days=7)
        grp_rows = (
            ag_active_query.outerjoin(AssignmentGroup, Ticket.assignment_group_id == AssignmentGroup.id)
            .with_entities(
                ag_grp_col,
                func.count(Ticket.id).label('total'),
                func.sum(case((Ticket.status == "New", 1), else_=0)).label('open_cnt'),
                func.sum(case((Ticket.status == "In Progress", 1), else_=0)).label('in_progress_cnt'),
                func.sum(case((Ticket.status == "On Hold", 1), else_=0)).label('on_hold_cnt'),
                func.sum(case((Ticket.status.in_(["Resolved", "Closed"]), 1), else_=0)).label('resolved_cnt'),
                func.sum(case((or_(Ticket.resolution_breached == True, Ticket.response_breached == True), 1), else_=0)).label('breached_cnt'),
                func.avg(_resolved_duration_minutes_expr(db)).label('avg_time'),
                func.sum(case((Ticket.created_at <= seven_days_ago, 1), else_=0)).label('aging_cnt'),
                func.sum(case((and_(Ticket.status.in_(["Resolved", "Closed"]), Ticket.resolution_breached == False), 1), else_=0)).label('resolved_met_cnt'),
                func.sum(case((and_(Ticket.status.in_(["Resolved", "Closed"]), Ticket.resolution_breached == True), 1), else_=0)).label('resolved_breached_cnt'),
                func.sum(case((Ticket.resolution_breached == True, 1), else_=0)).label('active_breached_cnt'),
                func.avg(_response_duration_minutes_expr(db)).label('avg_resp_time'),
                func.sum(case((~func.lower(func.coalesce(Ticket.status, "")).in_(["resolved", "closed", "cancelled"]), 1), else_=0)).label('active_backlog_cnt'),
            )
            .group_by(ag_grp_col)
            .order_by(func.count(Ticket.id).desc())
            .all()
        )

        grp_stats_map = {}
        for r in grp_rows:
            raw_g = (r[0] or "Unassigned").strip()
            tot = r[1]
            res = r[5] or 0
            res_met = r[9] or 0
            res_br = r[10] or 0
            act_br = r[11] or 0
            eval_cnt = res + act_br
            comp = round((res_met / eval_cnt) * 100.0, 1) if eval_cnt > 0 else (100.0 if res_br + act_br == 0 and tot > 0 else 0.0)
            sla_met = res_met
            sla_br = res_br + act_br
            avg_m = float(r[7]) if r[7] is not None else None
            avg_h = round(avg_m / 60.0, 2) if avg_m is not None else 0.0
            avg_mins_rounded = round(avg_m, 1) if avg_m is not None else 0.0
            avg_resp = float(r[12]) if r[12] is not None else None
            active_backlog = int(r[13] or 0)
            grp_stats_map[raw_g.lower()] = {
                "name": raw_g,
                "tot": tot,
                "open": r[2] or 0,
                "in_prog": r[3] or 0,
                "on_hold": r[4] or 0,
                "active_backlog": active_backlog,
                "resolved": res,
                "sla_met": sla_met,
                "sla_breached": sla_br,
                "compliance": comp,
                "avg_response_time": format_duration_str(avg_resp),
                "avg_resolution_time": format_duration_str(avg_m),
                "avg_hours": avg_h,
                "avg_minutes": avg_mins_rounded,
                "aging_incidents": r[8] or 0
            }

        table_rows = []
        group_load_chart = []
        group_sla_chart = []
        group_resolution_chart = []

        def _append_ag_row(s: dict):
            table_rows.append({
                "group_id": str(s["group_id"]) if s.get("group_id") else None,
                "assignment_group": s["name"],
                "managers": s.get("managers", []),
                "manager_name": s.get("manager_name", "Unassigned"),
                "agents": s.get("agents", []),
                "agent_names": s.get("agent_names", ""),
                "agent_count": s.get("agent_count", 0),
                "previous_month_count": s.get("previous_month_count", 0),
                "current_month_count": s.get("current_month_count", 0),
                "total_incidents": s["tot"],
                "open": s["open"],
                "in_progress": s["in_prog"],
                "on_hold": s["on_hold"],
                "active_backlog": s.get("active_backlog", 0),
                "resolved": s["resolved"],
                "sla_met": s["sla_met"],
                "sla_breached": s["sla_breached"],
                "compliance_rate": s["compliance"],
                "avg_response_time": s["avg_response_time"],
                "avg_resolution_time": s["avg_resolution_time"],
                "aging_incidents": s["aging_incidents"]
            })
            group_load_chart.append({"name": s["name"], "count": s["tot"]})
            group_sla_chart.append({"name": s["name"], "compliance": s["compliance"]})
            group_resolution_chart.append({
                "name": s["name"],
                "avg_hours": s["avg_hours"],
                "avg_minutes": s.get("avg_minutes", 0.0),
                "formatted": s["avg_resolution_time"],
            })

        # Resolve authorized group objects for Manager/Agent enrichment & monthly metrics
        scoped_ag_query = get_scoped_assignment_groups_query(db, current_user, customer_id)
        if is_manager:
            authorized_groups = list(managed_groups)
        else:
            authorized_groups = scoped_ag_query.all()
            if group and group not in ("All", "all", ""):
                authorized_groups = _match_group_from_list(group, authorized_groups)

        auth_group_id_by_name = {
            (ag.name or "").strip().lower(): ag.id
            for ag in authorized_groups
            if ag and ag.id and ag.name
        }
        all_auth_gids = [ag.id for ag in authorized_groups if ag and ag.id]

        # Batch-load Managers (GroupManager) & Agents (GroupMember + User.assignment_group_id) per group
        group_managers_map: Dict[UUID, List[dict]] = {gid: [] for gid in all_auth_gids}
        group_agents_map: Dict[UUID, List[dict]] = {gid: [] for gid in all_auth_gids}
        group_manager_uid_set: Dict[UUID, set] = {gid: set() for gid in all_auth_gids}
        group_agent_uid_set: Dict[UUID, set] = {gid: set() for gid in all_auth_gids}

        if all_auth_gids:
            gm_mgr_rows = (
                db.query(GroupManager.group_id, User)
                .join(User, GroupManager.manager_id == User.id)
                .filter(
                    GroupManager.group_id.in_(all_auth_gids),
                    GroupManager.is_deleted == False,
                    User.is_deleted == False,
                    User.is_active == True,
                )
                .order_by(User.full_name)
                .all()
            )
            for gid, u_obj in gm_mgr_rows:
                if u_obj and u_obj.id not in group_manager_uid_set[gid]:
                    group_manager_uid_set[gid].add(u_obj.id)
                    group_managers_map[gid].append({
                        "id": str(u_obj.id),
                        "name": u_obj.full_name or u_obj.email or "Manager",
                        "email": u_obj.email or "",
                        "employee_id": u_obj.employee_id or "",
                        "role": u_obj.role or "manager",
                    })

            gm_mem_rows = (
                db.query(GroupMember.group_id, User)
                .join(User, GroupMember.user_id == User.id)
                .filter(
                    GroupMember.group_id.in_(all_auth_gids),
                    GroupMember.is_deleted == False,
                    User.is_deleted == False,
                    User.is_active == True,
                )
                .order_by(User.full_name)
                .all()
            )
            direct_user_rows = (
                db.query(User.assignment_group_id, User)
                .filter(
                    User.assignment_group_id.in_(all_auth_gids),
                    User.is_deleted == False,
                    User.is_active == True,
                )
                .order_by(User.full_name)
                .all()
            )
            _AGENT_ROLE_HINTS = ("agent", "engineer", "technician", "support", "servicedesk")
            for gid, u_obj in list(gm_mem_rows) + list(direct_user_rows):
                if not gid or not u_obj or gid not in group_agent_uid_set:
                    continue
                role_l = (u_obj.role or "").lower().strip()
                is_pure_mgr = (
                    u_obj.id in group_manager_uid_set[gid]
                    and not any(h in role_l for h in _AGENT_ROLE_HINTS)
                )
                if is_pure_mgr or u_obj.id in group_agent_uid_set[gid]:
                    continue
                group_agent_uid_set[gid].add(u_obj.id)
                group_agents_map[gid].append({
                    "id": str(u_obj.id),
                    "name": u_obj.full_name or u_obj.email or "Agent",
                    "email": u_obj.email or "",
                    "employee_id": u_obj.employee_id or "",
                    "role": u_obj.role or "agent",
                })

        # Monthly incident counts & optional incident lists (Previous Month & Current Month)
        prev_start_utc, prev_end_utc = get_date_bounds("last_month", None, None)
        curr_start_utc, curr_end_utc = get_date_bounds("this_month", None, None)
        ist_offset_ag = timedelta(hours=5, minutes=30)
        now_ist_ag = datetime.utcnow() + ist_offset_ag
        prev_month_dt = (now_ist_ag.replace(day=1) - timedelta(days=1))
        prev_month_label = prev_month_dt.strftime("%B %Y")
        curr_month_label = now_ist_ag.strftime("%B %Y")

        monthly_base_q = build_scoped_report_query(
            db=db,
            current_user=current_user,
            date_range=None,
            start_date=None,
            end_date=None,
            customer_id=customer_id,
            group=group,
            agent_id=agent_id,
            priority=priority,
            category=category,
            subcategory=subcategory,
            status=status,
        )
        if not status or str(status).lower() in ("all", ""):
            monthly_base_q = monthly_base_q.filter(~func.lower(func.coalesce(Ticket.status, "")).in_(["cancelled"]))

        def _count_group_handled(p_start: Optional[datetime], p_end: Optional[datetime]) -> Dict[str, int]:
            if not p_start or not p_end:
                return {}
            grp_col = func.coalesce(AssignmentGroup.name, Ticket.assigned_group)
            rows = (
                monthly_base_q.filter(_handled_in_period_condition(p_start, p_end))
                .outerjoin(AssignmentGroup, Ticket.assignment_group_id == AssignmentGroup.id)
                .with_entities(grp_col, func.count(func.distinct(Ticket.id)))
                .group_by(grp_col)
                .all()
            )
            return {(r[0] or "Unassigned").strip().lower(): int(r[1] or 0) for r in rows if r[0]}

        prev_m_counts = _count_group_handled(prev_start_utc, prev_end_utc)
        curr_m_counts = _count_group_handled(curr_start_utc, curr_end_utc)

        def _enrich_group_stats(raw_s: dict, explicit_gid: Optional[UUID] = None) -> dict:
            g_key_l = (raw_s.get("name") or "").strip().lower()
            gid = explicit_gid or auth_group_id_by_name.get(g_key_l)
            mgrs = group_managers_map.get(gid, []) if gid else []
            ags = group_agents_map.get(gid, []) if gid else []
            raw_s["group_id"] = gid
            raw_s["managers"] = mgrs
            raw_s["manager_name"] = ", ".join(m["name"] for m in mgrs) if mgrs else "Unassigned"
            raw_s["agents"] = ags
            raw_s["agent_names"] = ", ".join(a["name"] for a in ags)
            raw_s["agent_count"] = len(ags)
            raw_s["previous_month_count"] = prev_m_counts.get(g_key_l, 0)
            raw_s["current_month_count"] = curr_m_counts.get(g_key_l, 0)
            return raw_s

        processed_keys = set()
        if is_manager:
            for mg in managed_groups:
                g_key = (mg.name or "").strip().lower()
                if not g_key or g_key in processed_keys:
                    continue
                processed_keys.add(g_key)
                s = grp_stats_map.get(g_key) or {
                    "name": mg.name,
                    "tot": 0,
                    "open": 0,
                    "in_prog": 0,
                    "on_hold": 0,
                    "active_backlog": 0,
                    "resolved": 0,
                    "sla_met": 0,
                    "sla_breached": 0,
                    "compliance": 100.0,
                    "avg_response_time": "0m",
                    "avg_resolution_time": "0m",
                    "avg_hours": 0.0,
                    "avg_minutes": 0.0,
                    "aging_incidents": 0
                }
                _append_ag_row(_enrich_group_stats(dict(s), explicit_gid=mg.id))
        else:
            scoped_groups_list = list(authorized_groups)

            if scoped_groups_list:
                seen_group_names = set()
                for sg in scoped_groups_list:
                    sg_name = (sg.name or "").strip()
                    if not sg_name or sg_name.lower() in ("unassigned", "none", "pending msp"):
                        continue
                    g_key = sg_name.lower()
                    if g_key in seen_group_names:
                        continue
                    seen_group_names.add(g_key)
                    s = grp_stats_map.get(g_key) or {
                        "name": sg_name,
                        "tot": 0,
                        "open": 0,
                        "in_prog": 0,
                        "on_hold": 0,
                        "active_backlog": 0,
                        "resolved": 0,
                        "sla_met": 0,
                        "sla_breached": 0,
                        "compliance": 100.0,
                        "avg_response_time": "0m",
                        "avg_resolution_time": "0m",
                        "avg_hours": 0.0,
                        "avg_minutes": 0.0,
                        "aging_incidents": 0
                    }
                    _append_ag_row(_enrich_group_stats(dict(s), explicit_gid=sg.id))
                table_rows.sort(key=lambda x: x["total_incidents"], reverse=True)
                group_load_chart.sort(key=lambda x: x["count"], reverse=True)
            else:
                for s in grp_stats_map.values():
                    _append_ag_row(_enrich_group_stats(dict(s)))

        # When a specific support group is selected, fetch full Previous & Current Month incident records
        previous_month_incidents: List[dict] = []
        current_month_incidents: List[dict] = []
        selected_group_meta: Optional[dict] = None
        if group and group not in ("All", "all", ""):
            if table_rows:
                first_row = table_rows[0]
                selected_group_meta = {
                    "id": first_row.get("group_id"),
                    "name": first_row.get("assignment_group"),
                    "managers": first_row.get("managers", []),
                    "manager_name": first_row.get("manager_name", "Unassigned"),
                    "agents": first_row.get("agents", []),
                    "agent_names": first_row.get("agent_names", ""),
                    "agent_count": first_row.get("agent_count", 0),
                }

            def _fetch_month_group_incidents(p_start: Optional[datetime], p_end: Optional[datetime]) -> List[dict]:
                if not p_start or not p_end:
                    return []
                rows = (
                    monthly_base_q.filter(_handled_in_period_condition(p_start, p_end))
                    .outerjoin(User, Ticket.assigned_to_id == User.id)
                    .outerjoin(Customer, Ticket.customer_id == Customer.id)
                    .outerjoin(AssignmentGroup, Ticket.assignment_group_id == AssignmentGroup.id)
                    .with_entities(
                        Ticket.id,
                        Ticket.ticket_number,
                        Ticket.title,
                        func.coalesce(Customer.name, Ticket.customer_name, "MSP Internal").label("customer"),
                        Ticket.priority,
                        Ticket.status,
                        func.coalesce(AssignmentGroup.name, Ticket.assigned_group).label("assigned_group"),
                        User.full_name.label("agent_name"),
                        Ticket.resolved_by,
                        Ticket.assigned_to_id,
                        Ticket.acknowledged_by_id,
                        Ticket.updated_by,
                        Ticket.created_at,
                        func.coalesce(Ticket.resolved_at, Ticket.closed_at).label("resolved_at"),
                        Ticket.updated_at,
                        Ticket.resolution_breached,
                        Ticket.response_breached,
                    )
                    .order_by(desc(Ticket.created_at))
                    .all()
                )
                w_map = _resolve_ticket_worker_names(db, rows)
                result_list = []
                for t in rows:
                    resp_sla = "Breached" if t.response_breached else "Met"
                    res_sla = "Breached" if t.resolution_breached else "Met"
                    result_list.append({
                        "id": str(t.id),
                        "ticket_number": t.ticket_number,
                        "title": t.title,
                        "customer": t.customer,
                        "priority": normalize_priority(t.priority),
                        "status": t.status or "New",
                        "assignment_group": t.assigned_group or "Unassigned",
                        "assigned_agent": w_map.get(t.id) or t.agent_name or "Unassigned",
                        "created_date": format_utc_iso(t.created_at),
                        "resolved_date": format_utc_iso(t.resolved_at),
                        "updated_date": format_utc_iso(t.updated_at),
                        "sla_status": "Breached" if (t.resolution_breached or t.response_breached) else "Met",
                        "response_sla": resp_sla,
                        "resolution_sla": res_sla,
                    })
                return result_list

            previous_month_incidents = _fetch_month_group_incidents(prev_start_utc, prev_end_utc)
            current_month_incidents = _fetch_month_group_incidents(curr_start_utc, curr_end_utc)

        # Group Capacity and Staffing Metrics
        active_group_items = [g for g in group_load_chart if g["name"].lower() not in ("unassigned", "none", "general", "available queue")]
        if not active_group_items:
            active_group_items = [g for g in group_load_chart if g["name"].lower() != "unassigned"]

        heaviest_g = max(active_group_items, key=lambda x: x["count"]) if active_group_items else {"name": "None", "count": 0}
        lightest_g = min(active_group_items, key=lambda x: x["count"]) if active_group_items else {"name": "None", "count": 0}

        # Active Backlog per group (all unresolved, non-closed, non-cancelled incidents including Reopened & Waiting for Customer)
        group_backlog_chart = [
            {"name": s["assignment_group"], "count": s.get("active_backlog", 0)}
            for s in table_rows
            if s["assignment_group"].lower() not in ("unassigned", "none") and s.get("active_backlog", 0) > 0
        ]

        if is_manager:
            seen_mg_names = {mg.name.strip().lower() for mg in managed_groups if mg and mg.name}
            total_groups_count = len(seen_mg_names)
            active_groups_count = total_groups_count
            mgr_g_ids = [mg.id for mg in managed_groups if mg and mg.id]
            total_members_count = len(hierarchy_service.get_managed_group_member_ids(db, mgr_g_ids))
            unassigned_count = query.filter(
                Ticket.assigned_to_id.is_(None),
                ~func.lower(Ticket.status).in_(["closed", "cancelled"])
            ).count()
            total_assigned_count = query.filter(
                Ticket.assigned_to_id.isnot(None),
                ~func.lower(Ticket.status).in_(["closed", "cancelled"])
            ).count()
            open_backlog_count = query.filter(~Ticket.status.in_(["Closed", "Cancelled"])).count()
            resolved_count = query.filter(Ticket.status.in_(["Resolved", "Closed"])).count()
        else:
            scoped_groups = scoped_ag_query.all()
            if group and group not in ("All", "all", ""):
                scoped_groups = _match_group_from_list(group, scoped_groups)
            scoped_g_ids = [g.id for g in scoped_groups]
            total_groups_count = len(scoped_groups)
            active_groups_count = sum(1 for g in scoped_groups if g.is_active)
            total_members_count = len(hierarchy_service.get_managed_group_member_ids(db, scoped_g_ids)) if scoped_g_ids else 0

            # Fallback to table rows if no groups found via direct relation
            if total_groups_count == 0:
                valid_group_rows = [r for r in table_rows if r["assignment_group"].lower() not in ("unassigned", "none", "general", "available queue")]
                total_groups_count = len(valid_group_rows) or len(table_rows)
                active_groups_count = total_groups_count

            unassigned_count = query.filter(
                ~func.lower(Ticket.status).in_(["closed", "cancelled"]),
                or_(
                    Ticket.assigned_group.is_(None),
                    Ticket.assigned_group.in_(["Unassigned", "General", "Available Queue"])
                )
            ).count()
            total_assigned_count = query.filter(
                ~func.lower(Ticket.status).in_(["closed", "cancelled"]),
                Ticket.assigned_group.isnot(None),
                ~Ticket.assigned_group.in_(["Unassigned", "General", "Available Queue"])
            ).count()
            open_backlog_count = query.filter(~Ticket.status.in_(["Closed", "Cancelled"])).count()
            resolved_count = query.filter(Ticket.status.in_(["Resolved", "Closed"])).count()

        avg_tickets_per_group = round(total_assigned_count / max(1, total_groups_count), 1)

        return {
            "total_groups": total_groups_count or len(table_rows),
            "active_groups": active_groups_count,
            "total_members": total_members_count,
            "total_assigned": total_assigned_count,
            "unassigned": unassigned_count,
            "open_backlog": open_backlog_count,
            "resolved": resolved_count,
            "heaviest_group": heaviest_g,
            "lightest_group": lightest_g,
            "avg_tickets_per_group": avg_tickets_per_group,
            "group_load": group_load_chart,
            "group_backlog": group_backlog_chart,
            "group_sla": group_sla_chart,
            "group_resolution": group_resolution_chart,
            "previous_month_label": prev_month_label,
            "current_month_label": curr_month_label,
            "selected_group": selected_group_meta,
            "previous_month_incidents": previous_month_incidents,
            "current_month_incidents": current_month_incidents,
            "table": table_rows
        }

    # ─────────────────────────────────────────────────────────────────────────
    # TAB 5: AGENTS
    # ─────────────────────────────────────────────────────────────────────────
    elif tab_key == "agents":
        # Scoped agent performance, respecting RBAC and strict role-based data isolation
        is_customer_user = bool(getattr(current_user, "customer_id", None))

        from app.modules.assignment_group.hierarchy_service import hierarchy_service
        all_managed_groups = hierarchy_service.get_managed_assignment_groups(db, current_user.id) if is_manager else []
        all_mgr_group_ids = [g.id for g in all_managed_groups if g and g.id]
        managed_groups = list(all_managed_groups)
        if is_manager and group and group not in ("All", "all", ""):
            managed_groups = _match_group_from_list(group, managed_groups)
        mgr_group_ids = [g.id for g in managed_groups if g and g.id]
        mgr_member_uids = hierarchy_service.get_managed_group_member_ids(db, mgr_group_ids) if is_manager else []

        scoped_groups_list = []
        scoped_member_uids = []
        if not is_manager and not is_agent_user:
            scoped_groups_list = get_scoped_assignment_groups_query(db, current_user, customer_id).all()
            if group and group not in ("All", "all", ""):
                scoped_groups_list = _match_group_from_list(group, scoped_groups_list)
            scoped_g_ids = [g.id for g in scoped_groups_list if g and g.id]
            scoped_member_uids = hierarchy_service.get_managed_group_member_ids(db, scoped_g_ids) if scoped_g_ids else []

        # Query is already strictly RBAC- & filter-scoped via build_scoped_report_query
        agent_query = query.filter(~func.lower(Ticket.status).in_(["cancelled"]))

        resp_time_expr = func.avg(_response_duration_minutes_expr(db))
        res_time_expr = func.avg(_resolved_duration_minutes_expr(db))

        effective_worker_col = func.coalesce(Ticket.resolved_by, Ticket.assigned_to_id, Ticket.acknowledged_by_id)
        agent_rows_q = (
            agent_query.join(User, effective_worker_col == User.id)
            .outerjoin(AssignmentGroup, Ticket.assignment_group_id == AssignmentGroup.id)
            .with_entities(
                User.id,
                User.full_name,
                func.count(Ticket.id).label('assigned'),
                func.sum(case((Ticket.status == "New", 1), else_=0)).label('new_cnt'),
                func.sum(case((Ticket.status == "In Progress", 1), else_=0)).label('in_prog_cnt'),
                func.sum(case((~Ticket.status.in_(["Resolved", "Closed", "Cancelled"]), 1), else_=0)).label('open_cnt'),
                func.sum(case((Ticket.status.in_(["Resolved", "Closed"]), 1), else_=0)).label('resolved_cnt'),
                func.sum(case((or_(Ticket.resolution_breached == True, Ticket.response_breached == True), 1), else_=0)).label('breached_cnt'),
                func.sum(case((Ticket.reopened_count > 0, 1), else_=0)).label('reopened_cnt'),
                User.email,
                User.employee_id,
                resp_time_expr.label('avg_resp'),
                res_time_expr.label('avg_res'),
                func.max(func.coalesce(AssignmentGroup.name, Ticket.assigned_group)).label('ticket_grp')
            )
        )
        if is_customer_user:
            agent_rows_q = agent_rows_q.filter(User.customer_id == current_user.customer_id)
        else:
            agent_rows_q = agent_rows_q.filter(
                User.customer_id.is_(None),
                User.role != "customer_agent"
            )

        if is_agent_user:
            agent_rows_q = agent_rows_q.filter(User.id == current_user.id)
        elif is_manager:
            if mgr_member_uids:
                mgr_allowed_uids = list(set(mgr_member_uids) | {current_user.id})
                agent_rows_q = agent_rows_q.filter(User.id.in_(mgr_allowed_uids))
            else:
                agent_rows_q = agent_rows_q.filter(User.id == None)
        elif scoped_member_uids:
            agent_rows_q = agent_rows_q.filter(User.id.in_(scoped_member_uids))

        # Strictly group by User.id and User profile attributes to prevent duplicate rows
        agent_rows = (
            agent_rows_q
            .group_by(User.id, User.full_name, User.email, User.employee_id)
            .order_by(func.count(Ticket.id).desc())
            .all()
        )

        # Preload User objects and group memberships
        user_ids_to_resolve = [r[0] for r in agent_rows]
        target_zero_uids = []
        if is_agent_user:
            target_zero_uids = [current_user.id]
        elif is_manager:
            target_zero_uids = list(mgr_member_uids)
        elif scoped_member_uids:
            target_zero_uids = list(scoped_member_uids)

        if agent_id and agent_id not in ("All", "all", ""):
            target_zero_uids = [uid for uid in target_zero_uids if str(uid).lower() == str(agent_id).lower()]

        for uid in target_zero_uids:
            if uid not in user_ids_to_resolve:
                user_ids_to_resolve.append(uid)

        user_map = {}
        user_groups_map: Dict[UUID, List[str]] = {}
        if user_ids_to_resolve:
            users_db = db.query(User).filter(User.id.in_(user_ids_to_resolve)).all()
            user_map = {u.id: u for u in users_db}

            if target_zero_uids:
                if is_customer_user:
                    target_zero_uids = [
                        uid for uid in target_zero_uids
                        if uid in user_map and user_map[uid].customer_id == current_user.customer_id
                    ]
                else:
                    target_zero_uids = [
                        uid for uid in target_zero_uids
                        if uid in user_map and user_map[uid].customer_id is None and user_map[uid].role != "customer_agent"
                    ]

            gm_q = (
                db.query(GroupMember.user_id, AssignmentGroup.id, AssignmentGroup.name)
                .join(AssignmentGroup, GroupMember.group_id == AssignmentGroup.id)
                .filter(
                    GroupMember.user_id.in_(user_ids_to_resolve),
                    GroupMember.is_deleted == False,
                    AssignmentGroup.is_deleted == False,
                    AssignmentGroup.is_active == True,
                )
            )
            if is_manager:
                if all_mgr_group_ids:
                    gm_q = gm_q.filter(GroupMember.group_id.in_(all_mgr_group_ids))
                else:
                    gm_q = gm_q.filter(GroupMember.id == None)
            elif is_customer_user:
                gm_q = gm_q.filter(AssignmentGroup.customer_id == current_user.customer_id)
            elif getattr(current_user, "msp_id", None):
                gm_q = gm_q.filter(
                    AssignmentGroup.msp_id == current_user.msp_id,
                    or_(AssignmentGroup.customer_id.is_(None), AssignmentGroup.owner_type == "MSP"),
                )

            def _add_user_group(target_uid: UUID, grp_name_val: Optional[str]):
                clean_g = (grp_name_val or "").strip()
                if not clean_g:
                    return
                existing_list = user_groups_map.setdefault(target_uid, [])
                if all(g.lower() != clean_g.lower() for g in existing_list):
                    existing_list.append(clean_g)

            for uid, _gid, gname in gm_q.order_by(AssignmentGroup.name).all():
                _add_user_group(uid, gname)

            # Also include primary User.assignment_group if authorized & not already in GroupMember
            for uid, u_obj in user_map.items():
                ag_obj = getattr(u_obj, "assignment_group", None)
                if ag_obj and not getattr(ag_obj, "is_deleted", False) and getattr(ag_obj, "is_active", True):
                    if is_manager and ag_obj.id not in all_mgr_group_ids:
                        continue
                    _add_user_group(uid, ag_obj.name)

        table_rows = []
        processed_uids = set()

        for r in agent_rows:
            a_id = r[0]
            processed_uids.add(a_id)
            a_name = r[1] or "Agent"
            assigned_cnt = r[2] or 0
            new_cnt = r[3] or 0
            in_prog_cnt = r[4] or 0
            open_cnt = r[5] or 0
            res_cnt = r[6] or 0
            br_cnt = r[7] or 0
            reop_cnt = r[8] or 0
            email = r[9] or ""
            emp_id = r[10] or ""
            avg_resp = float(r[11]) if r[11] else None
            avg_res = float(r[12]) if r[12] else None
            ticket_grp = r[13] or ""

            groups_list = list(user_groups_map.get(a_id, []))
            if not groups_list:
                fallback_g = ticket_grp or (managed_groups[0].name if is_manager and managed_groups and managed_groups[0].name else "General")
                groups_list = [fallback_g]
            grp_name = ", ".join(groups_list)

            comp = round(((assigned_cnt - br_cnt) / assigned_cnt) * 100.0, 1) if assigned_cnt > 0 else 100.0

            table_rows.append({
                "agent_id": str(a_id),
                "agent": a_name,
                "email": email,
                "employee_id": emp_id,
                "assignment_group": grp_name,
                "assignment_groups": groups_list,
                "assigned": assigned_cnt,
                "total_incidents": assigned_cnt,
                "open": open_cnt,
                "in_progress": in_prog_cnt,
                "resolved": res_cnt,
                "sla_met": max(0, assigned_cnt - br_cnt),
                "sla_breached": br_cnt,
                "compliance_rate": comp,
                "avg_response_time": format_duration_str(avg_resp),
                "avg_resolution_time": format_duration_str(avg_res),
                "reopened": reop_cnt,
                "current_workload": open_cnt
            })

        # Include authorized team members who have 0 tickets in the period
        if target_zero_uids:
            for uid in target_zero_uids:
                if uid in processed_uids:
                    continue
                u = user_map.get(uid)
                if not u:
                    continue
                # If manager themself has 0 tickets and has team members, omit self from engineer list
                if is_manager and uid == current_user.id and len(target_zero_uids) > 1:
                    continue
                u_name = u.full_name or u.email or "Agent"
                u_groups_list = list(user_groups_map.get(uid, []))
                if not u_groups_list:
                    if is_manager:
                        u_groups_list = [managed_groups[0].name if managed_groups and managed_groups[0].name else "General"]
                    else:
                        u_groups_list = [scoped_groups_list[0].name if scoped_groups_list and scoped_groups_list[0].name else "General"]
                u_grp = ", ".join(u_groups_list)
                table_rows.append({
                    "agent_id": str(uid),
                    "agent": u_name,
                    "email": u.email or "",
                    "employee_id": u.employee_id or "",
                    "assignment_group": u_grp,
                    "assignment_groups": u_groups_list,
                    "assigned": 0,
                    "total_incidents": 0,
                    "open": 0,
                    "in_progress": 0,
                    "resolved": 0,
                    "sla_met": 0,
                    "sla_breached": 0,
                    "compliance_rate": 100.0,
                    "avg_response_time": "0m",
                    "avg_resolution_time": "0m",
                    "reopened": 0,
                    "current_workload": 0
                })

        # Ensure chart labels identify agents distinctly if same names exist
        name_freq = {}
        for row in table_rows:
            nm = row["agent"]
            name_freq[nm] = name_freq.get(nm, 0) + 1

        agent_workload = []
        agent_resolution = []
        agent_sla = []

        for row in table_rows:
            nm = row["agent"]
            if name_freq.get(nm, 1) > 1:
                disambig = row["employee_id"] or (row["email"].split("@")[0] if row["email"] else row["agent_id"][:6])
                chart_label = f"{nm} ({disambig})"
            else:
                chart_label = nm

            agent_workload.append({"name": chart_label, "count": row["current_workload"]})
            agent_resolution.append({"name": chart_label, "count": row["resolved"]})
            agent_sla.append({"name": chart_label, "compliance": row["compliance_rate"]})

        agent_workload.sort(key=lambda x: x["count"], reverse=True)
        agent_resolution.sort(key=lambda x: x["count"], reverse=True)
        agent_sla.sort(key=lambda x: x["compliance"], reverse=True)

        return {
            "table": table_rows,
            "agent_workload": agent_workload,
            "agent_resolution": agent_resolution,
            "agent_sla": agent_sla,
            "current_user_profile": current_user_profile,
            "is_agent": is_agent_user
        }

    # ─────────────────────────────────────────────────────────────────────────
    # TAB 6: CUSTOMERS
    # ─────────────────────────────────────────────────────────────────────────
    elif tab_key == "customers":
        is_msp_internal_filter = bool(customer_id and str(customer_id).lower().strip() in ("msp_internal", "internal", "msp"))

        if is_msp_internal_filter:
            # Explicitly filtered to MSP Internal tickets
            msp_int_stats = (
                query.filter(Ticket.customer_id.is_(None))
                .with_entities(
                    func.count(Ticket.id).label('total'),
                    func.sum(case((~Ticket.status.in_(["Closed", "Cancelled"]), 1), else_=0)).label('open_cnt'),
                    func.sum(case((Ticket.status.in_(["Resolved", "Closed"]), 1), else_=0)).label('resolved_cnt'),
                    func.sum(case((or_(Ticket.resolution_breached == True, Ticket.response_breached == True), 1), else_=0)).label('breached_cnt'),
                    func.avg(case((Ticket.time_spent > 0, Ticket.time_spent), else_=None)).label('avg_time'),
                    func.sum(case((Ticket.priority.in_(["P1 - Critical", "P2 - High", "P1", "P2"]), 1), else_=0)).label('p1_p2_cnt'),
                    func.sum(case((Ticket.priority.ilike("%P1%"), 1), else_=0)).label('p1_cnt')
                )
                .first()
            )
            tot = int(msp_int_stats.total or 0) if msp_int_stats else 0
            br = int(msp_int_stats.breached_cnt or 0) if msp_int_stats else 0
            comp = round(((tot - br) / tot) * 100.0, 1) if tot > 0 else 100.0
            avg_m = float(msp_int_stats.avg_time) if msp_int_stats and msp_int_stats.avg_time else None

            table_rows = [{
                "customer_id": "msp_internal",
                "customer": "MSP Internal",
                "code": "MSP",
                "total_incidents": tot,
                "open": int(msp_int_stats.open_cnt or 0) if msp_int_stats else 0,
                "resolved": int(msp_int_stats.resolved_cnt or 0) if msp_int_stats else 0,
                "compliance_rate": comp,
                "sla_breached": br,
                "avg_resolution_time": format_duration_str(avg_m) if avg_m else "-",
                "p1_p2_incidents": int(msp_int_stats.p1_p2_cnt or 0) if msp_int_stats else 0,
                "p1_incidents": int(msp_int_stats.p1_cnt or 0) if msp_int_stats else 0
            }]
            incidents_by_customer = [{"name": "MSP Internal", "count": tot}] if tot > 0 else []
            sla_by_customer = [{"name": "MSP Internal", "compliance": comp}] if tot > 0 else []
            customer_trend = []
        else:
            # Multi-Tenant Customer Organizations: List all customer accounts scoped to tenant
            if current_user.customer_id:
                cust_list_query = db.query(Customer).filter(
                    Customer.id == current_user.customer_id,
                    Customer.is_deleted == False
                )
            elif customer_id and str(customer_id).lower().strip() not in ("all", "none", "", "null", "undefined"):
                try:
                    c_uuid = UUID(str(customer_id))
                    cust_list_query = db.query(Customer).filter(
                        Customer.id == c_uuid,
                        Customer.is_deleted == False
                    )
                except ValueError:
                    cust_list_query = db.query(Customer).filter(
                        Customer.is_deleted == False,
                        or_(Customer.name.ilike(customer_id), Customer.code.ilike(customer_id))
                    )
            elif current_user.msp_id:
                cust_list_query = db.query(Customer).filter(
                    Customer.msp_id == current_user.msp_id,
                    Customer.is_deleted == False
                )
            else:
                cust_list_query = db.query(Customer).filter(Customer.is_deleted == False)

            _, cust_tab_end_dt = get_date_bounds(date_range, start_date, end_date)
            if cust_tab_end_dt is not None:
                cust_list_query = cust_list_query.filter(
                    or_(Customer.created_at.is_(None), Customer.created_at <= cust_tab_end_dt)
                )

            all_customers = cust_list_query.order_by(Customer.name.asc()).all()

            # Aggregate live ticket stats per customer from active filtered query
            ticket_stats = (
                query.filter(Ticket.customer_id.isnot(None))
                .with_entities(
                    Ticket.customer_id.label('cust_id'),
                    func.count(Ticket.id).label('total'),
                    func.sum(case((~Ticket.status.in_(["Closed", "Cancelled"]), 1), else_=0)).label('open_cnt'),
                    func.sum(case((Ticket.status.in_(["Resolved", "Closed"]), 1), else_=0)).label('resolved_cnt'),
                    func.sum(case((or_(Ticket.resolution_breached == True, Ticket.response_breached == True), 1), else_=0)).label('breached_cnt'),
                    func.avg(case((Ticket.time_spent > 0, Ticket.time_spent), else_=None)).label('avg_time'),
                    func.sum(case((Ticket.priority.in_(["P1 - Critical", "P2 - High", "P1", "P2"]), 1), else_=0)).label('p1_p2_cnt'),
                    func.sum(case((Ticket.priority.ilike("%P1%"), 1), else_=0)).label('p1_cnt')
                )
                .group_by(Ticket.customer_id)
                .all()
            )
            stats_map = {r.cust_id: r for r in ticket_stats}

            table_rows = []
            for c in all_customers:
                c_id = str(c.id)
                st = stats_map.get(c.id)
                if st:
                    tot = int(st.total or 0)
                    br = int(st.breached_cnt or 0)
                    comp = round(((tot - br) / tot) * 100.0, 1) if tot > 0 else 100.0
                    avg_m = float(st.avg_time) if st.avg_time else None
                    table_rows.append({
                        "customer_id": c_id,
                        "customer": c.name,
                        "code": c.code or "CUST",
                        "total_incidents": tot,
                        "open": int(st.open_cnt or 0),
                        "resolved": int(st.resolved_cnt or 0),
                        "compliance_rate": comp,
                        "sla_breached": br,
                        "avg_resolution_time": format_duration_str(avg_m) if avg_m else "-",
                        "p1_p2_incidents": int(st.p1_p2_cnt or 0),
                        "p1_incidents": int(st.p1_cnt or 0)
                    })
                else:
                    table_rows.append({
                        "customer_id": c_id,
                        "customer": c.name,
                        "code": c.code or "CUST",
                        "total_incidents": 0,
                        "open": 0,
                        "resolved": 0,
                        "compliance_rate": 100.0,
                        "sla_breached": 0,
                        "avg_resolution_time": "-",
                        "p1_p2_incidents": 0,
                        "p1_incidents": 0
                    })

            # Sort: highest incident volume first, then customer name ascending
            table_rows.sort(key=lambda r: (-r["total_incidents"], r["customer"].lower()))

            # Top active customers for charts (limit to top 15 to keep charts legible and performant)
            active_customers = [r for r in table_rows if r["total_incidents"] > 0]
            top_active = sorted(active_customers, key=lambda r: r["total_incidents"], reverse=True)[:15]

            incidents_by_customer = [{"name": r["customer"], "count": r["total_incidents"]} for r in top_active]
            sla_by_customer = [{"name": r["customer"], "compliance": r["compliance_rate"]} for r in top_active]

            # Customer trend over time for top active customers
            top_active_ids = [UUID(r["customer_id"]) for r in top_active if r["customer_id"] != "msp_internal"]
            customer_trend = []
            if top_active_ids:
                trend_rows = (
                    query.filter(Ticket.customer_id.in_(top_active_ids))
                    .join(Customer, Ticket.customer_id == Customer.id)
                    .with_entities(
                        func.date(Ticket.created_at),
                        Customer.name,
                        func.count(Ticket.id)
                    )
                    .group_by(func.date(Ticket.created_at), Customer.name)
                    .order_by(func.date(Ticket.created_at).desc())
                    .limit(50)
                    .all()
                )
                date_cust_map: Dict[str, Dict[str, int]] = {}
                for r in trend_rows:
                    d_str = str(r[0])
                    c_n = r[1]
                    if d_str not in date_cust_map:
                        date_cust_map[d_str] = {}
                    date_cust_map[d_str][c_n] = r[2]

                for d_str in sorted(date_cust_map.keys()):
                    entry: Dict[str, Any] = {"date": d_str}
                    entry.update(date_cust_map[d_str])
                    customer_trend.append(entry)

        return {
            "table": table_rows,
            "incidents_by_customer": incidents_by_customer,
            "sla_by_customer": sla_by_customer,
            "customer_trend": customer_trend
        }

    # ─────────────────────────────────────────────────────────────────────────
    # TAB 7: CATEGORIES
    # ─────────────────────────────────────────────────────────────────────────
    elif tab_key == "categories":
        cat_rows = (
            query.with_entities(
                Ticket.category,
                Ticket.subcategory,
                func.count(Ticket.id).label('total'),
                func.sum(case((~Ticket.status.in_(["Closed", "Cancelled"]), 1), else_=0)).label('open_cnt'),
                func.sum(case((Ticket.status.in_(["Resolved", "Closed"]), 1), else_=0)).label('resolved_cnt'),
                func.sum(case((or_(Ticket.resolution_breached == True, Ticket.response_breached == True), 1), else_=0)).label('breached_cnt'),
                func.avg(_resolved_duration_minutes_expr(db)).label('avg_time')
            )
            .group_by(Ticket.category, Ticket.subcategory)
            .order_by(func.count(Ticket.id).desc())
            .all()
        )

        table_rows = []
        category_counts: Dict[str, int] = {}
        subcategory_counts: Dict[str, int] = {}
        category_breaches: Dict[str, int] = {}
        category_times: Dict[str, List[float]] = {}

        for r in cat_rows:
            cat = r[0] or "General"
            sub = r[1] or "General"
            tot = r[2]
            op = r[3] or 0
            res = r[4] or 0
            br = r[5] or 0
            avg_m = float(r[6]) if r[6] else None
            comp = round(((tot - br) / tot) * 100.0, 1) if tot > 0 else 100.0

            table_rows.append({
                "category": cat,
                "subcategory": sub,
                "total_incidents": tot,
                "open": op,
                "resolved": res,
                "compliance_rate": comp,
                "avg_resolution_time": format_duration_str(avg_m)
            })

            category_counts[cat] = category_counts.get(cat, 0) + tot
            category_breaches[cat] = category_breaches.get(cat, 0) + br
            if avg_m is not None:
                category_times.setdefault(cat, []).append(avg_m)
            if sub and sub != "General":
                subcategory_counts[sub] = subcategory_counts.get(sub, 0) + tot

        top_categories = [{"name": c, "count": cnt} for c, cnt in sorted(category_counts.items(), key=lambda x: x[1], reverse=True) if cnt > 0]
        top_subcategories = [{"name": s, "count": cnt} for s, cnt in sorted(subcategory_counts.items(), key=lambda x: x[1], reverse=True) if cnt > 0]

        category_sla_chart = []
        category_resolution_chart = []
        for item in top_categories:
            c_name = item["name"]
            cnt = item["count"]
            br = category_breaches.get(c_name, 0)
            comp = round(((cnt - br) / cnt) * 100.0, 1) if cnt > 0 else 100.0
            category_sla_chart.append({"name": c_name, "compliance": comp})
            t_list = category_times.get(c_name, [])
            avg_m = sum(t_list) / len(t_list) if t_list else 0.0
            category_resolution_chart.append({
                "name": c_name,
                "avg_hours": round(avg_m / 60.0, 2),
                "avg_minutes": round(avg_m, 1),
            })

        return {
            "top_categories": top_categories,
            "top_subcategories": top_subcategories,
            "category_count_chart": top_categories,
            "category_sla_chart": category_sla_chart,
            "category_resolution_chart": category_resolution_chart,
            "table": table_rows
        }

    # ─────────────────────────────────────────────────────────────────────────
    # TAB 8: AGING
    # ─────────────────────────────────────────────────────────────────────────
    elif tab_key == "aging":
        # Strictly unresolved incidents only
        unresolved_query = query.filter(~Ticket.status.in_(["Resolved", "Closed", "Cancelled"]))
        total_unresolved = unresolved_query.count()

        # Aging buckets SQL aggregation
        age_days = func.extract('epoch', func.now() - Ticket.created_at) / 86400.0
        p1_p2_case = case((Ticket.priority.in_(["P1 - Critical", "P2 - High", "P1", "P2"]), 1), else_=0)

        bucket_case = case(
            (age_days <= 1, '0–1 Days'),
            (age_days <= 3, '2–3 Days'),
            (age_days <= 7, '4–7 Days'),
            (age_days <= 15, '8–15 Days'),
            (age_days <= 30, '16–30 Days'),
            else_='30+ Days'
        )

        b_rows = (
            unresolved_query.with_entities(
                bucket_case.label('bucket'),
                func.count(Ticket.id),
                func.sum(p1_p2_case)
            )
            .group_by('bucket')
            .all()
        )

        bucket_order = ["0–1 Days", "2–3 Days", "4–7 Days", "8–15 Days", "16–30 Days", "30+ Days"]
        b_map = {r[0]: {"count": r[1], "p1_p2": r[2] or 0} for r in b_rows}

        buckets_summary = []
        chart_data = []
        for b_name in bucket_order:
            b_info = b_map.get(b_name, {"count": 0, "p1_p2": 0})
            cnt = b_info["count"]
            pct = round((cnt / total_unresolved) * 100.0, 1) if total_unresolved > 0 else 0.0
            p12 = b_info["p1_p2"]
            buckets_summary.append({
                "bucket": b_name,
                "count": cnt,
                "percentage": pct,
                "p1_p2_count": p12
            })
            chart_data.append({
                "bucket": b_name,
                "count": cnt,
                "p1_p2": p12
            })

        # Paginated unresolved aging table
        offset = (page - 1) * page_size
        ticket_items = (
            unresolved_query.outerjoin(User, Ticket.assigned_to_id == User.id)
            .outerjoin(Customer, Ticket.customer_id == Customer.id)
            .with_entities(
                Ticket.id,
                Ticket.ticket_number,
                Ticket.title,
                Ticket.priority,
                func.coalesce(Customer.name, Ticket.customer_name, "MSP Internal").label("customer"),
                Ticket.assigned_group,
                User.full_name.label("agent_name"),
                Ticket.resolved_by,
                Ticket.assigned_to_id,
                Ticket.acknowledged_by_id,
                Ticket.updated_by,
                Ticket.created_at,
                Ticket.resolution_breached,
                Ticket.resolution_sla_due
            )
            .order_by(asc(Ticket.created_at))
            .offset(offset)
            .limit(page_size)
            .all()
        )
        res_worker_map = _resolve_ticket_worker_names(db, ticket_items)

        now_utc = datetime.utcnow()
        table_rows = []
        for t in ticket_items:
            age_sec = (now_utc - t.created_at).total_seconds() if t.created_at else 0
            age_d = int(age_sec // 86400)
            age_h = int((age_sec % 86400) // 3600)
            age_str = f"{age_d}d {age_h}h" if age_d > 0 else f"{age_h}h"

            if t.resolution_breached:
                sla_st = "Breached"
            elif t.resolution_sla_due and t.resolution_sla_due <= now_utc:
                sla_st = "At Risk"
            else:
                sla_st = "Met"

            table_rows.append({
                "id": str(t.id),
                "ticket_number": t.ticket_number,
                "title": t.title,
                "priority": normalize_priority(t.priority),
                "customer": t.customer,
                "assignment_group": t.assigned_group or "Unassigned",
                "assigned_agent": res_worker_map.get(t.id) or t.agent_name or "Unassigned",
                "created_date": format_utc_iso(t.created_at),
                "age": age_str,
                "sla_status": sla_st
            })

        return {
            "total_unresolved": total_unresolved,
            "buckets": buckets_summary,
            "chart": chart_data,
            "table": {
                "total": total_unresolved,
                "page": page,
                "page_size": page_size,
                "items": table_rows
            }
        }

    # ─────────────────────────────────────────────────────────────────────────
    # TAB 9: RESOLUTION
    # ─────────────────────────────────────────────────────────────────────────
    elif tab_key == "resolution":
        resolved_q = query.filter(Ticket.status.in_(["Resolved", "Closed"]))
        total_resolved = resolved_q.count()

        dur_col = _resolved_duration_minutes_expr(db)

        try:
            stats_row = resolved_q.with_entities(
                func.avg(dur_col),
                func.min(dur_col),
                func.max(dur_col),
                func.percentile_cont(0.5).within_group(dur_col)
            ).first()
            avg_m = float(stats_row[0]) if stats_row and stats_row[0] is not None else 0.0
            min_m = float(stats_row[1]) if stats_row and stats_row[1] is not None else 0.0
            max_m = float(stats_row[2]) if stats_row and stats_row[2] is not None else 0.0
            med_m = float(stats_row[3]) if stats_row and stats_row[3] is not None else 0.0
        except Exception:
            stats_row = resolved_q.with_entities(
                func.avg(dur_col),
                func.min(dur_col),
                func.max(dur_col)
            ).first()
            avg_m = float(stats_row[0]) if stats_row and stats_row[0] is not None else 0.0
            min_m = float(stats_row[1]) if stats_row and stats_row[1] is not None else 0.0
            max_m = float(stats_row[2]) if stats_row and stats_row[2] is not None else 0.0
            med_m = avg_m

        # Trend of resolution times
        trend_rows = (
            resolved_q.with_entities(
                func.date(func.coalesce(Ticket.resolved_at, Ticket.closed_at, Ticket.updated_at)),
                func.avg(dur_col)
            )
            .group_by(func.date(func.coalesce(Ticket.resolved_at, Ticket.closed_at, Ticket.updated_at)))
            .order_by(func.date(func.coalesce(Ticket.resolved_at, Ticket.closed_at, Ticket.updated_at)).desc())
            .limit(10)
            .all()
        )
        resolution_trend = [{"date": str(r[0]), "avg_mins": round(float(r[1]), 1) if r[1] else 0} for r in reversed(trend_rows)]

        # Resolution Time by Priority - strictly 4 canonical priorities: P1, P2, P3, P4
        pri_rows = (
            resolved_q.with_entities(Ticket.priority, func.avg(dur_col), func.count(Ticket.id))
            .group_by(Ticket.priority)
            .all()
        )
        p_dur_map: Dict[str, Dict[str, float]] = {p: {"total_mins": 0.0, "total_count": 0} for p in CANONICAL_PRIORITIES}
        for r in pri_rows:
            norm_p = normalize_priority(r[0])
            avg_m = float(r[1]) if r[1] is not None else 0.0
            cnt = int(r[2]) if r[2] is not None else 0
            p_dur_map[norm_p]["total_mins"] += avg_m * cnt
            p_dur_map[norm_p]["total_count"] += cnt

        by_priority = []
        for p in CANONICAL_PRIORITIES:
            t_cnt = p_dur_map[p]["total_count"]
            if t_cnt > 0:
                avg_m = round(p_dur_map[p]["total_mins"] / t_cnt, 1)
                by_priority.append({"priority": p, "avg_mins": avg_m})

        # Resolution Time by Category
        cat_rows = (
            resolved_q.with_entities(Ticket.category, func.avg(dur_col))
            .group_by(Ticket.category)
            .order_by(func.avg(dur_col).desc())
            .all()
        )
        by_category = [{"category": r[0] or "General", "avg_mins": round(float(r[1]), 1) if r[1] else 0} for r in cat_rows]

        # Resolution Time by Assignment Group & Table
        res_grp_col = func.coalesce(AssignmentGroup.name, Ticket.assigned_group)
        try:
            grp_rows = (
                resolved_q.outerjoin(AssignmentGroup, Ticket.assignment_group_id == AssignmentGroup.id)
                .with_entities(
                    res_grp_col,
                    func.count(Ticket.id),
                    func.avg(dur_col),
                    func.percentile_cont(0.5).within_group(dur_col),
                    func.sum(case((Ticket.resolution_breached == True, 1), else_=0))
                )
                .group_by(res_grp_col)
                .order_by(func.count(Ticket.id).desc())
                .all()
            )
        except Exception:
            raw_grp_rows = (
                resolved_q.outerjoin(AssignmentGroup, Ticket.assignment_group_id == AssignmentGroup.id)
                .with_entities(
                    res_grp_col,
                    func.count(Ticket.id),
                    func.avg(dur_col),
                    func.sum(case((Ticket.resolution_breached == True, 1), else_=0))
                )
                .group_by(res_grp_col)
                .order_by(func.count(Ticket.id).desc())
                .all()
            )
            grp_rows = [(r[0], r[1], r[2], r[2], r[3]) for r in raw_grp_rows]

        if is_manager:
            from app.modules.assignment_group.hierarchy_service import hierarchy_service
            managed_groups = hierarchy_service.get_managed_assignment_groups(db, current_user.id)
            if group and group not in ("All", "all", ""):
                managed_groups = _match_group_from_list(group, managed_groups)
            scoped_names_set = {mg.name.strip().lower() for mg in managed_groups if mg and mg.name}
        elif is_agent_user:
            # Query is already strictly scoped to the logged-in agent's handled tickets
            scoped_names_set = None
        else:
            scoped_groups_list = get_scoped_assignment_groups_query(db, current_user, customer_id).all()
            if group and group not in ("All", "all", ""):
                scoped_groups_list = _match_group_from_list(group, scoped_groups_list)
            scoped_names_set = {sg.name.strip().lower() for sg in scoped_groups_list if sg and sg.name} if scoped_groups_list else None

        by_group = []
        table_rows = []
        for r in grp_rows:
            g_name = r[0] or "Unassigned"
            if scoped_names_set is not None and g_name.lower() not in scoped_names_set:
                continue
            cnt = r[1]
            g_avg = float(r[2]) if r[2] is not None else 0.0
            g_med = float(r[3]) if r[3] is not None else 0.0
            br = r[4] or 0
            comp = round(((cnt - br) / cnt) * 100.0, 1) if cnt > 0 else 100.0

            by_group.append({"group": g_name, "avg_mins": round(g_avg, 1)})
            table_rows.append({
                "assignment_group": g_name,
                "resolved": cnt,
                "avg_resolution_time": format_duration_str(g_avg),
                "median_resolution_time": format_duration_str(g_med),
                "compliance_rate": comp
            })

        return {
            "avg_resolution_time": format_duration_str(avg_m),
            "avg_resolution_hours": round(avg_m / 60.0, 1),
            "median_resolution_time": format_duration_str(med_m),
            "median_resolution_hours": round(med_m / 60.0, 1),
            "fastest_resolution": format_duration_str(min_m),
            "longest_resolution": format_duration_str(max_m),
            "total_resolved": total_resolved,
            "resolution_trend": resolution_trend,
            "by_priority": by_priority,
            "by_category": by_category,
            "by_group": by_group,
            "table": table_rows
        }

    # ─────────────────────────────────────────────────────────────────────────
    # TAB 10: REOPENED
    # ─────────────────────────────────────────────────────────────────────────
    elif tab_key == "reopened":
        reopened_q = query.filter(or_(Ticket.reopened_count > 0, Ticket.status == "Reopened"))
        total_reopened = reopened_q.count()
        total_overall = query.count()
        reopen_percentage = round((total_reopened / total_overall) * 100.0, 1) if total_overall > 0 else 0.0

        # Reopened Trend
        trend_rows = (
            reopened_q.with_entities(
                func.date(func.coalesce(Ticket.reopened_at, Ticket.updated_at)),
                func.count(Ticket.id)
            )
            .group_by(func.date(func.coalesce(Ticket.reopened_at, Ticket.updated_at)))
            .order_by(func.date(func.coalesce(Ticket.reopened_at, Ticket.updated_at)).desc())
            .limit(10)
            .all()
        )
        reopened_trend = [{"date": str(r[0]), "count": r[1]} for r in reversed(trend_rows)]

        # Reopened by Category
        cat_rows = (
            reopened_q.with_entities(Ticket.category, func.count(Ticket.id))
            .group_by(Ticket.category)
            .order_by(func.count(Ticket.id).desc())
            .all()
        )
        by_category = [{"name": r[0] or "General", "count": r[1]} for r in cat_rows]

        # Reopened by Assignment Group
        reop_grp_col = func.coalesce(AssignmentGroup.name, Ticket.assigned_group)
        grp_rows = (
            reopened_q.outerjoin(AssignmentGroup, Ticket.assignment_group_id == AssignmentGroup.id)
            .with_entities(reop_grp_col, func.count(Ticket.id))
            .group_by(reop_grp_col)
            .order_by(func.count(Ticket.id).desc())
            .all()
        )
        if is_manager:
            from app.modules.assignment_group.hierarchy_service import hierarchy_service
            managed_groups = hierarchy_service.get_managed_assignment_groups(db, current_user.id)
            if group and group not in ("All", "all", ""):
                managed_groups = _match_group_from_list(group, managed_groups)
            scoped_names_set = {mg.name.strip().lower() for mg in managed_groups if mg and mg.name}
        elif is_agent_user:
            scoped_names_set = None
        else:
            scoped_groups_list = get_scoped_assignment_groups_query(db, current_user, customer_id).all()
            if group and group not in ("All", "all", ""):
                scoped_groups_list = _match_group_from_list(group, scoped_groups_list)
            scoped_names_set = {sg.name.strip().lower() for sg in scoped_groups_list if sg and sg.name} if scoped_groups_list else None
        by_group = [
            {"name": r[0] or "Unassigned", "count": r[1]}
            for r in grp_rows
            if scoped_names_set is None or (r[0] and r[0].strip().lower() in scoped_names_set)
        ]

        # Reopened by Priority - strictly 4 canonical priorities: P1, P2, P3, P4
        pri_rows = (
            reopened_q.with_entities(Ticket.priority, func.count(Ticket.id))
            .group_by(Ticket.priority)
            .all()
        )
        reopen_p_counts = {p: 0 for p in CANONICAL_PRIORITIES}
        for r in pri_rows:
            reopen_p_counts[normalize_priority(r[0])] += r[1]
        by_priority = [{"name": p, "count": reopen_p_counts[p]} for p in CANONICAL_PRIORITIES if reopen_p_counts[p] > 0]

        # Paginated Table
        offset = (page - 1) * page_size
        ticket_items = (
            reopened_q.outerjoin(User, Ticket.assigned_to_id == User.id)
            .outerjoin(Customer, Ticket.customer_id == Customer.id)
            .outerjoin(AssignmentGroup, Ticket.assignment_group_id == AssignmentGroup.id)
            .with_entities(
                Ticket.id,
                Ticket.ticket_number,
                Ticket.title,
                func.coalesce(Customer.name, Ticket.customer_name, "MSP Internal").label("customer"),
                Ticket.priority,
                func.coalesce(AssignmentGroup.name, Ticket.assigned_group).label("assigned_group"),
                User.full_name.label("agent_name"),
                Ticket.resolved_by,
                Ticket.assigned_to_id,
                Ticket.acknowledged_by_id,
                Ticket.updated_by,
                Ticket.resolved_at,
                Ticket.reopened_at,
                Ticket.reopened_count
            )
            .order_by(desc(func.coalesce(Ticket.reopened_at, Ticket.updated_at)))
            .offset(offset)
            .limit(page_size)
            .all()
        )
        reopen_worker_map = _resolve_ticket_worker_names(db, ticket_items)

        table_rows = []
        for t in ticket_items:
            table_rows.append({
                "id": str(t.id),
                "ticket_number": t.ticket_number,
                "title": t.title,
                "customer": t.customer,
                "priority": normalize_priority(t.priority),
                "assignment_group": t.assigned_group or "Unassigned",
                "agent": reopen_worker_map.get(t.id) or t.agent_name or "Unassigned",
                "resolved_at": format_utc_iso(t.resolved_at),
                "reopened_date": format_utc_iso(t.reopened_at),
                "reopen_count": t.reopened_count or 1
            })

        return {
            "total_reopened": total_reopened,
            "reopen_percentage": reopen_percentage,
            "reopened_trend": reopened_trend,
            "by_category": by_category,
            "by_group": by_group,
            "by_priority": by_priority,
            "table": {
                "total": total_reopened,
                "page": page,
                "page_size": page_size,
                "items": table_rows
            }
        }

    else:
        raise HTTPException(
            status_code=400,
            detail=f"Unknown report tab: {tab}"
        )


@router.get("/monthly")
def get_monthly_lifecycle_report(
    month: Optional[str] = Query(None),
    year: Optional[int] = Query(None),
    metric: Optional[str] = Query("all"),
    customer_id: Optional[str] = Query(None),
    group: Optional[str] = Query(None),
    agent_id: Optional[str] = Query(None),
    priority: Optional[str] = Query(None),
    category: Optional[str] = Query(None),
    subcategory: Optional[str] = Query(None),
    status: Optional[str] = Query(None),
    page: int = Query(1, ge=1),
    page_size: int = Query(10, ge=1, le=1000),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    """
    Dedicated endpoint for monthly incident & SLA cross-month lifecycle reporting.
    """
    now_dt = datetime.utcnow()
    target_year = now_dt.year
    target_month = now_dt.month
    raw_m = _unwrap_val(month)
    if raw_m:
        m_clean = str(raw_m).strip()
        m_match = re.search(r"(\d{4})[-/](\d{1,2})", m_clean)
        if m_match:
            target_year = int(m_match.group(1))
            target_month = int(m_match.group(2))
        else:
            for idx, m_name in enumerate(["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"], 1):
                if m_name in m_clean.lower():
                    target_month = idx
                    y_match = re.search(r"\b(20\d\d)\b", m_clean)
                    if y_match:
                        target_year = int(y_match.group(1))
                    break
    if year:
        try:
            target_year = int(_unwrap_val(year))
        except (ValueError, TypeError):
            pass

    return calculate_monthly_lifecycle_report(
        db=db,
        current_user=current_user,
        target_year=target_year,
        target_month=target_month,
        metric_filter=str(_unwrap_val(metric) or "all"),
        customer_id=_unwrap_val(customer_id),
        group=_unwrap_val(group),
        agent_id=_unwrap_val(agent_id),
        priority=_unwrap_val(priority),
        category=_unwrap_val(category),
        subcategory=_unwrap_val(subcategory),
        status=_unwrap_val(status),
        page=int(_unwrap_val(page) or 1),
        page_size=int(_unwrap_val(page_size) or 10)
    )

