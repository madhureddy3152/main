from sqlalchemy.orm import Session
from sqlalchemy import desc, func
from app.models.ticket import Ticket, WorkNote, CustomerComment
from app.models.attachment import TicketAttachment
from app.models.ticket_timeline import TicketTimeline
from app.models.audit_log import AuditLog
from app.models.notification import InAppNotification
from app.models.user import User
from app.modules.incident.schemas import IncidentCreate, IncidentUpdate, WorkNoteCreate, TicketCommentCreate
from uuid import UUID
from datetime import datetime
from typing import List, Optional, Any

class IncidentRepository:
    @staticmethod
    def parse_date_filter_range(val_str: Any):
        if not val_str:
            return None, None
        from datetime import datetime, timedelta
        v = str(val_str).strip().lower()

        # Platform standard timezone is Indian Standard Time (IST / Asia/Kolkata, UTC +05:30)
        tz_offset = timedelta(hours=5, minutes=30)
        now_utc = datetime.utcnow()
        now_ist = now_utc + tz_offset

        if v in ("today",):
            start_ist = datetime(now_ist.year, now_ist.month, now_ist.day, 0, 0, 0)
            end_ist = datetime(now_ist.year, now_ist.month, now_ist.day, 23, 59, 59, 999999)
            return start_ist - tz_offset, end_ist - tz_offset
        elif v in ("yesterday",):
            y_ist = now_ist - timedelta(days=1)
            start_ist = datetime(y_ist.year, y_ist.month, y_ist.day, 0, 0, 0)
            end_ist = datetime(y_ist.year, y_ist.month, y_ist.day, 23, 59, 59, 999999)
            return start_ist - tz_offset, end_ist - tz_offset
        elif v in ("last_7_days", "7_days", "7days"):
            start_ist = (now_ist - timedelta(days=7)).replace(hour=0, minute=0, second=0, microsecond=0)
            end_ist = now_ist.replace(hour=23, minute=59, second=59, microsecond=999999)
            return start_ist - tz_offset, end_ist - tz_offset
        elif v in ("last_30_days", "30_days", "30days"):
            start_ist = (now_ist - timedelta(days=30)).replace(hour=0, minute=0, second=0, microsecond=0)
            end_ist = now_ist.replace(hour=23, minute=59, second=59, microsecond=999999)
            return start_ist - tz_offset, end_ist - tz_offset
        elif v in ("this_week", "week"):
            start_ist = (now_ist - timedelta(days=now_ist.weekday())).replace(hour=0, minute=0, second=0, microsecond=0)
            end_ist = now_ist.replace(hour=23, minute=59, second=59, microsecond=999999)
            return start_ist - tz_offset, end_ist - tz_offset
        elif v in ("this_month", "month"):
            start_ist = datetime(now_ist.year, now_ist.month, 1, 0, 0, 0)
            end_ist = now_ist.replace(hour=23, minute=59, second=59, microsecond=999999)
            return start_ist - tz_offset, end_ist - tz_offset

        sep = ":" if ":" in v else (".." if ".." in v else (" to " if " to " in v else None))
        if sep:
            parts = [p.strip() for p in v.split(sep) if p.strip()]
            if len(parts) >= 2:
                try:
                    d1 = datetime.strptime(parts[0][:10], "%Y-%m-%d")
                    d2 = datetime.strptime(parts[1][:10], "%Y-%m-%d")
                    if d1.date() > now_ist.date():
                        return None, None
                    if d2.date() > now_ist.date():
                        d2 = datetime(now_ist.year, now_ist.month, now_ist.day)
                    start_ist = d1.replace(hour=0, minute=0, second=0)
                    end_ist = d2.replace(hour=23, minute=59, second=59, microsecond=999999)
                    return start_ist - tz_offset, end_ist - tz_offset
                except Exception:
                    pass
        try:
            d = datetime.strptime(v[:10], "%Y-%m-%d")
            if d.date() > now_ist.date():
                return None, None
            start_ist = d.replace(hour=0, minute=0, second=0)
            end_ist = d.replace(hour=23, minute=59, second=59, microsecond=999999)
            return start_ist - tz_offset, end_ist - tz_offset
        except Exception:
            return None, None

    def get(self, db: Session, id: UUID) -> Optional[Ticket]:
        return db.query(Ticket).filter(Ticket.id == id, Ticket.is_deleted == False).first()

    def get_multi(
        self, 
        db: Session, 
        skip: int = 0, 
        limit: int = 100,
        status: Optional[str] = None,
        priority: Optional[str] = None,
        assigned_group: Optional[str] = None,
        assignment_group_id: Optional[UUID] = None,
        managed_group_ids: Optional[List[UUID]] = None,
        managed_group_names: Optional[List[str]] = None,
        manager_team_user_ids: Optional[List[UUID]] = None,
        assigned_to_id: Optional[UUID] = None,
        requester_id: Optional[UUID] = None,
        ticket_type: Optional[str] = None,
        msp_id: Optional[UUID] = None,
        customer_id: Optional[UUID] = None
    ) -> List[Ticket]:
        query = db.query(Ticket).filter(Ticket.is_deleted == False)

        # --- TENANT ISOLATION ---
        if customer_id:
            query = query.filter(Ticket.customer_id == customer_id)
            if msp_id:
                query = query.filter(Ticket.msp_id == msp_id)
        elif msp_id:
            query = query.filter(Ticket.msp_id == msp_id)
        
        if status:
            if status.lower() in ("pending", "unresolved"):
                query = query.filter(
                    Ticket.status.notin_(["Closed", "closed", "Cancelled", "cancelled", "Resolved", "resolved"]),
                    ~func.trim(func.lower(func.coalesce(Ticket.status, ''))).in_(["closed", "resolved", "cancelled"]),
                    ~func.lower(Ticket.status).like('%closed%')
                )
            elif status.lower() == "active":
                query = query.filter(
                    Ticket.status.notin_(["Closed", "closed", "Cancelled", "cancelled"]),
                    ~func.trim(func.lower(func.coalesce(Ticket.status, ''))).in_(["closed", "cancelled"]),
                    ~func.lower(Ticket.status).like('%closed%')
                )
            elif status.lower() in ("on hold", "on_hold", "hold"):
                query = query.filter(func.lower(Ticket.status).in_(["on hold", "waiting for customer", "pending customer", "pending vendor"]))
            elif status.lower() != "all":
                query = query.filter(Ticket.status == status)
        if priority:
            query = query.filter(Ticket.priority == priority)
        if assignment_group_id:
            query = query.filter(Ticket.assignment_group_id == assignment_group_id)
        elif managed_group_ids is not None or manager_team_user_ids is not None:
            mgr_conds = []
            if managed_group_ids:
                mgr_conds.append(Ticket.assignment_group_id.in_(managed_group_ids))
            if managed_group_names:
                mgr_conds.append(Ticket.assigned_group.in_(managed_group_names))
            if manager_team_user_ids:
                mgr_conds.append(Ticket.assigned_to_id.in_(manager_team_user_ids))
                mgr_conds.append(Ticket.created_by_user_id.in_(manager_team_user_ids))
                mgr_conds.append(Ticket.created_by.in_(manager_team_user_ids))
                mgr_conds.append(Ticket.requester_id.in_(manager_team_user_ids))
                mgr_conds.append(Ticket.requested_for_user_id.in_(manager_team_user_ids))

            mgr_conds.append(
                and_(
                    Ticket.assigned_to_id.is_(None),
                    or_(
                        Ticket.assignment_group_id.is_(None),
                        Ticket.assignment_group_id.in_(managed_group_ids) if managed_group_ids else False
                    ),
                    or_(
                        Ticket.assigned_group.is_(None),
                        Ticket.assigned_group.in_(["General", "Available Queue", "Unassigned", ""] + (managed_group_names or []))
                    )
                )
            )
            query = query.filter(or_(*mgr_conds))
        elif assigned_group:
            query = query.filter(Ticket.assigned_group == assigned_group)
        if assigned_to_id:
            query = query.filter(Ticket.assigned_to_id == assigned_to_id)
        if requester_id:
            query = query.filter((Ticket.created_by == requester_id) | (Ticket.requester_id == requester_id))
        if ticket_type:
            query = query.filter(Ticket.ticket_type == ticket_type)
            
        return query.order_by(desc(Ticket.created_at)).offset(skip).limit(limit).all()

    def get_paginated(
        self,
        db: Session,
        page: int = 1,
        page_size: int = 10,
        search: Optional[str] = None,
        status: Optional[str] = None,
        priority: Optional[str] = None,
        assigned_group: Optional[str] = None,
        assignment_group_id: Optional[UUID] = None,
        managed_group_ids: Optional[List[UUID]] = None,
        managed_group_names: Optional[List[str]] = None,
        manager_team_user_ids: Optional[List[UUID]] = None,
        agent_group_ids: Optional[List[UUID]] = None,
        agent_group_names: Optional[List[str]] = None,
        agent_user_id: Optional[UUID] = None,
        assigned_to_id: Optional[UUID] = None,
        requester_id: Optional[UUID] = None,
        customer_id: Optional[Any] = None,
        msp_id: Optional[UUID] = None,
        ticket_type: Optional[str] = None,
        unassigned_only: bool = False,
        sort_field: str = "created_at",
        sort_order: str = "desc",
        waiting_for_msp: Optional[bool] = None,  # None = no filter, True = MSP only, False = Customer only
        scope_type: Optional[str] = None,
        created_date: Optional[str] = None,
        assigned_to_name: Optional[str] = None,
        response_sla: Optional[str] = None,
        resolution_sla: Optional[str] = None,
        sla: Optional[str] = None,
        category: Optional[str] = None,
        category_id: Optional[UUID] = None,
        closed_date: Optional[str] = None,
        resolved_date: Optional[str] = None,
        created_from: Optional[Any] = None,
        created_to: Optional[Any] = None,
        closed_from: Optional[Any] = None,
        closed_to: Optional[Any] = None,
        resolved_from: Optional[Any] = None,
        resolved_to: Optional[Any] = None
    ):
        import math
        import uuid
        from sqlalchemy import asc, desc, or_, and_, func
        from datetime import datetime, timedelta

        parse_date_filter_range = self.parse_date_filter_range

        query = db.query(Ticket).filter(Ticket.is_deleted == False)

        # --- TENANT ISOLATION & CUSTOMER FILTER ---
        if customer_id == "msp_internal" or scope_type == "MSP_INTERNAL":
            query = query.filter(Ticket.customer_id.is_(None))
            if msp_id:
                query = query.filter(Ticket.msp_id == msp_id)
        elif customer_id in ("CUSTOMER_ESCALATED", "customer_escalated", "escalated", "customer_only", "external_customers") or scope_type == "CUSTOMER_ESCALATED":
            query = query.filter(Ticket.customer_id.isnot(None))
            if msp_id:
                query = query.filter(Ticket.msp_id == msp_id)
        elif customer_id and customer_id != "all":
            try:
                c_uuid = uuid.UUID(str(customer_id).strip())
                query = query.filter(Ticket.customer_id == c_uuid)
            except (ValueError, AttributeError):
                from app.models.customer import Customer
                c_str = str(customer_id).strip()
                cust_subq = db.query(Customer.id).filter(Customer.name.ilike(f"%{c_str}%")).scalar_subquery()
                query = query.filter(or_(
                    Ticket.customer_id.in_(cust_subq),
                    Ticket.customer_name.ilike(f"%{c_str}%")
                ))
            if msp_id:
                query = query.filter(Ticket.msp_id == msp_id)
        elif msp_id:
            query = query.filter(Ticket.msp_id == msp_id)

        if search and search.strip():
            s = f"%{search.strip()}%"
            assigned_user_subq = db.query(User.id).filter(
                or_(
                    User.full_name.ilike(s),
                    User.email.ilike(s)
                )
            ).scalar_subquery()
            search_filters = [
                Ticket.ticket_number.ilike(s),
                Ticket.title.ilike(s),
                Ticket.description.ilike(s),
                Ticket.assigned_group.ilike(s),
                Ticket.customer_name.ilike(s),
                Ticket.category.ilike(s),
                Ticket.assigned_to_id.in_(assigned_user_subq)
            ]
            try:
                from app.models.problem import ProblemIncident, Problem
                problem_subq = db.query(ProblemIncident.incident_id).join(
                    Problem, ProblemIncident.problem_id == Problem.id
                ).filter(
                    or_(
                        Problem.problem_number.ilike(s),
                        Problem.title.ilike(s)
                    ),
                    ProblemIncident.is_deleted == False
                ).scalar_subquery()
                search_filters.append(Ticket.id.in_(problem_subq))
            except Exception:
                pass

            query = query.filter(or_(*search_filters))

        if status and status.lower() != "all" and status.lower() != "all_with_resolved":
            if status.lower() in ("pending", "unresolved"):
                query = query.filter(
                    Ticket.status.notin_(["Closed", "closed", "Cancelled", "cancelled", "Resolved", "resolved"]),
                    ~func.trim(func.lower(func.coalesce(Ticket.status, ''))).in_(["closed", "resolved", "cancelled"]),
                    ~func.lower(Ticket.status).like('%closed%')
                )
            elif status.lower() == "active":
                query = query.filter(
                    Ticket.status.notin_(["Closed", "closed", "Cancelled", "cancelled"]),
                    ~func.trim(func.lower(func.coalesce(Ticket.status, ''))).in_(["closed", "cancelled"]),
                    ~func.lower(Ticket.status).like('%closed%')
                )
            elif status.lower() in ("resolved", "resolve"):
                query = query.filter(func.lower(Ticket.status) == "resolved")
            elif status.lower().strip() in ("on hold", "on_hold", "hold"):
                query = query.filter(func.lower(Ticket.status).in_(["on hold", "on_hold"]))
            elif status.lower().strip() in ("waiting for customer", "waiting_for_customer"):
                query = query.filter(func.lower(Ticket.status).in_(["waiting for customer", "waiting_for_customer"]))
            else:
                query = query.filter(func.lower(Ticket.status) == status.lower().strip())
        elif not status or status.strip() == "":
            # Default for active incident queries: never show closed or cancelled incidents
            query = query.filter(
                Ticket.status.notin_(["Closed", "closed", "Cancelled", "cancelled"]),
                ~func.trim(func.lower(func.coalesce(Ticket.status, ''))).in_(["closed", "cancelled"]),
                ~func.lower(Ticket.status).like('%closed%')
            )

        if priority and priority != "all":
            p = priority.strip()
            if p.lower() in ["p1", "critical", "p1 - critical", "1", "1 - critical"]:
                query = query.filter(or_(Ticket.priority.ilike("%P1%"), Ticket.priority.ilike("%Critical%"), Ticket.priority.ilike("%1%")))
            elif p.lower() in ["p2", "high", "p2 - high", "2", "2 - high"]:
                query = query.filter(or_(Ticket.priority.ilike("%P2%"), Ticket.priority.ilike("%High%"), Ticket.priority.ilike("%2%")))
            elif p.lower() in ["p3", "moderate", "medium", "p3 - moderate", "3", "3 - moderate"]:
                query = query.filter(or_(Ticket.priority.ilike("%P3%"), Ticket.priority.ilike("%Moderate%"), Ticket.priority.ilike("%Medium%"), Ticket.priority.ilike("%3%")))
            elif p.lower() in ["p4", "low", "p4 - low", "4", "4 - low"]:
                query = query.filter(or_(Ticket.priority.ilike("%P4%"), Ticket.priority.ilike("%Low%"), Ticket.priority.ilike("%4%")))
            else:
                query = query.filter(func.lower(Ticket.priority) == p.lower())

        if category and category.lower() != "all":
            query = query.filter(func.lower(Ticket.category) == category.lower().strip())
        if category_id:
            from app.models.category import Category as CategoryModel
            cat_subq = db.query(CategoryModel.name).filter(CategoryModel.id == category_id).scalar_subquery()
            query = query.filter(func.lower(Ticket.category) == func.lower(cat_subq))

        # SLA Breach & At Risk Filters matching Reports & Dashboard SLA calculations
        now_utc = datetime.utcnow()
        if sla and sla.lower().strip() in ("breached", "sla_breached", "all_breached", "any_breached"):
            resp_breach = or_(
                Ticket.response_breached == True,
                and_(
                    Ticket.response_sla_due.isnot(None),
                    Ticket.response_sla_due <= now_utc,
                    Ticket.acknowledged_at.is_(None),
                    Ticket.accepted_at.is_(None)
                ),
                and_(
                    Ticket.response_sla_due.isnot(None),
                    func.coalesce(Ticket.acknowledged_at, Ticket.accepted_at) > Ticket.response_sla_due
                )
            )
            res_breach = or_(
                Ticket.resolution_breached == True,
                and_(
                    Ticket.resolution_sla_due.isnot(None),
                    Ticket.resolution_sla_due <= now_utc,
                    ~Ticket.status.in_(["Resolved", "Closed", "Cancelled"])
                ),
                and_(
                    Ticket.resolved_at.isnot(None),
                    Ticket.resolution_sla_due.isnot(None),
                    Ticket.resolved_at > Ticket.resolution_sla_due
                )
            )
            # Strictly active & resolved incidents: NEVER show Closed or Cancelled in breach queue
            query = query.filter(
                Ticket.status.notin_(["Closed", "closed", "Cancelled", "cancelled"]),
                ~func.trim(func.lower(func.coalesce(Ticket.status, ''))).in_(["closed", "cancelled"]),
                ~func.lower(Ticket.status).like('%closed%'),
                or_(resp_breach, res_breach)
            )

        r_sla = (response_sla or (sla if sla and "response" in sla else None) or "").lower().strip()
        if r_sla in ("at_risk", "near_breach"):
            fifteen_mins_ahead = now_utc + timedelta(minutes=15)
            query = query.filter(
                Ticket.response_breached == False,
                Ticket.response_sla_due.isnot(None),
                Ticket.response_sla_due > now_utc,
                Ticket.acknowledged_at.is_(None),
                Ticket.accepted_at.is_(None),
                ~Ticket.status.in_(["Resolved", "Closed", "Cancelled", "On Hold", "Waiting for Customer", "Pending Customer", "Pending Vendor"]),
                or_(
                    Ticket.response_sla_due <= fifteen_mins_ahead,
                    func.extract('epoch', Ticket.response_sla_due - now_utc) <= (
                        0.30 * func.extract('epoch', Ticket.response_sla_due - func.coalesce(Ticket.response_sla_start, Ticket.created_at))
                    )
                )
            )
        elif r_sla == "breached":
            query = query.filter(
                Ticket.status.notin_(["Closed", "closed", "Cancelled", "cancelled"]),
                ~func.trim(func.lower(func.coalesce(Ticket.status, ''))).in_(["closed", "cancelled"]),
                ~func.lower(Ticket.status).like('%closed%'),
                or_(
                    Ticket.response_breached == True,
                    and_(
                        Ticket.response_sla_due.isnot(None),
                        Ticket.response_sla_due <= now_utc,
                        Ticket.acknowledged_at.is_(None),
                        Ticket.accepted_at.is_(None),
                        Ticket.assigned_to_id.is_(None),
                        ~func.lower(func.coalesce(Ticket.status, '')).in_(["in progress", "work in progress", "waiting for customer", "pending customer", "pending vendor", "on hold", "resolved"])
                    ),
                    and_(
                        Ticket.response_sla_due.isnot(None),
                        func.coalesce(Ticket.acknowledged_at, Ticket.accepted_at) > Ticket.response_sla_due
                    )
                )
            )
        elif r_sla == "met":
            query = query.filter(
                Ticket.response_breached == False,
                or_(
                    Ticket.acknowledged_at.isnot(None),
                    Ticket.accepted_at.isnot(None),
                    Ticket.assigned_to_id.isnot(None),
                    Ticket.status.in_(["In Progress", "Work In Progress", "Waiting for Customer", "Pending Customer", "Pending Vendor", "On Hold", "Resolved", "Closed"])
                ),
                or_(
                    Ticket.response_sla_due.is_(None),
                    and_(
                        Ticket.response_sla_due.isnot(None),
                        func.coalesce(Ticket.acknowledged_at, Ticket.accepted_at, Ticket.created_at) <= Ticket.response_sla_due
                    )
                )
            )
        elif r_sla == "paused":
            query = query.filter(
                ~Ticket.status.in_(["Resolved", "Closed", "Cancelled", "In Progress", "New", "Reopened"]),
                Ticket.response_sla_due.isnot(None),
                or_(
                    Ticket.sla_paused == True,
                    Ticket.status.in_(["On Hold", "Paused", "Waiting for Customer", "Pending Customer", "Pending Vendor"])
                )
            )
        elif r_sla == "running":
            fifteen_mins_ahead = now_utc + timedelta(minutes=15)
            query = query.filter(
                Ticket.response_breached == False,
                Ticket.response_sla_due > fifteen_mins_ahead,
                Ticket.acknowledged_at.is_(None),
                Ticket.accepted_at.is_(None),
                Ticket.assigned_to_id.is_(None),
                ~Ticket.status.in_(["Resolved", "Closed", "Cancelled", "On Hold", "Waiting for Customer", "Pending Customer", "Pending Vendor"]),
                or_(Ticket.sla_paused == False, Ticket.sla_paused.is_(None))
            )

        res_sla = (resolution_sla or (sla if sla and ("resolution" in sla or sla == "at_risk") else None) or "").lower().strip()
        if res_sla in ("at_risk", "near_breach"):
            thirty_mins_ahead = now_utc + timedelta(minutes=30)
            query = query.filter(
                Ticket.resolution_breached == False,
                Ticket.resolution_sla_due.isnot(None),
                Ticket.resolution_sla_due > now_utc,
                ~Ticket.status.in_(["Resolved", "Closed", "Cancelled", "On Hold", "Waiting for Customer", "Pending Customer", "Pending Vendor"]),
                or_(
                    Ticket.resolution_sla_due <= thirty_mins_ahead,
                    func.extract('epoch', Ticket.resolution_sla_due - now_utc) <= (
                        0.30 * func.extract('epoch', Ticket.resolution_sla_due - func.coalesce(Ticket.resolution_sla_start, Ticket.created_at))
                    )
                )
            )
        elif res_sla == "breached":
            query = query.filter(
                Ticket.status.notin_(["Closed", "closed", "Cancelled", "cancelled"]),
                ~func.trim(func.lower(func.coalesce(Ticket.status, ''))).in_(["closed", "cancelled"]),
                ~func.lower(Ticket.status).like('%closed%'),
                or_(Ticket.sla_paused == False, Ticket.sla_paused.is_(None)),
                ~func.lower(func.coalesce(Ticket.status, '')).in_(["on hold", "paused", "waiting for customer", "pending customer", "pending vendor"]),
                or_(
                    Ticket.resolution_breached == True,
                    and_(
                        Ticket.resolution_sla_due.isnot(None),
                        Ticket.resolution_sla_due <= now_utc,
                        ~Ticket.status.in_(["Resolved", "Closed", "Cancelled"])
                    ),
                    and_(
                        Ticket.resolved_at.isnot(None),
                        Ticket.resolution_sla_due.isnot(None),
                        Ticket.resolved_at > Ticket.resolution_sla_due
                    )
                )
            )
        elif res_sla == "met":
            query = query.filter(
                Ticket.resolution_breached == False,
                Ticket.status.in_(["Resolved", "Closed"]),
                or_(
                    Ticket.resolution_sla_due.is_(None),
                    func.coalesce(Ticket.resolved_at, Ticket.closed_at) <= Ticket.resolution_sla_due
                )
            )
        elif res_sla == "paused":
            query = query.filter(
                ~Ticket.status.in_(["Resolved", "Closed", "Cancelled", "In Progress", "New", "Reopened"]),
                Ticket.resolution_sla_due.isnot(None),
                or_(
                    Ticket.sla_paused == True,
                    Ticket.status.in_(["On Hold", "Paused", "Waiting for Customer", "Pending Customer", "Pending Vendor"])
                )
            )
        elif res_sla == "running":
            thirty_mins_ahead = now_utc + timedelta(minutes=30)
            query = query.filter(
                Ticket.resolution_breached == False,
                Ticket.resolution_sla_due > thirty_mins_ahead,
                ~Ticket.status.in_(["Resolved", "Closed", "Cancelled", "On Hold", "Waiting for Customer", "Pending Customer", "Pending Vendor"]),
                or_(Ticket.sla_paused == False, Ticket.sla_paused.is_(None))
            )
        if requester_id:
            query = query.filter(
                (Ticket.created_by == requester_id) |
                (Ticket.created_by_user_id == requester_id) |
                (Ticket.requester_id == requester_id) |
                (Ticket.requested_for_user_id == requester_id)
            )
        elif (assignment_group_id or (assigned_group and assigned_group.lower() not in ("all", ""))) and not (managed_group_ids or agent_group_ids):
            pass
        elif managed_group_ids is not None or manager_team_user_ids is not None:
            mgr_conds = []
            if managed_group_ids:
                mgr_conds.append(Ticket.assignment_group_id.in_(managed_group_ids))
            if managed_group_names:
                mgr_conds.append(Ticket.assigned_group.in_(managed_group_names))
            if manager_team_user_ids:
                mgr_conds.append(Ticket.assigned_to_id.in_(manager_team_user_ids))
                mgr_conds.append(Ticket.created_by_user_id.in_(manager_team_user_ids))
                mgr_conds.append(Ticket.created_by.in_(manager_team_user_ids))
                mgr_conds.append(Ticket.requester_id.in_(manager_team_user_ids))
                mgr_conds.append(Ticket.requested_for_user_id.in_(manager_team_user_ids))

            mgr_conds.append(
                and_(
                    Ticket.assigned_to_id.is_(None),
                    or_(
                        Ticket.assignment_group_id.is_(None),
                        Ticket.assignment_group_id.in_(managed_group_ids) if managed_group_ids else False
                    ),
                    or_(
                        Ticket.assigned_group.is_(None),
                        Ticket.assigned_group.in_(["General", "Available Queue", "Unassigned", ""] + (managed_group_names or []))
                    )
                )
            )

            query = query.filter(or_(*mgr_conds))

            # Strict exclusion: NEVER show tickets assigned to another specific group
            query = query.filter(
                or_(
                    Ticket.assignment_group_id.is_(None),
                    Ticket.assignment_group_id.in_(managed_group_ids or []),
                    Ticket.assigned_group.is_(None),
                    Ticket.assigned_group.in_((managed_group_names or []) + ["General", "Available Queue", "Unassigned", "Pending MSP"])
                )
            )
        elif agent_group_ids or agent_group_names:
            allowed_agent_conds = []
            if agent_group_ids:
                allowed_agent_conds.append(Ticket.assignment_group_id.in_(agent_group_ids))
            if agent_group_names:
                allowed_agent_conds.append(Ticket.assigned_group.in_(agent_group_names))
            if agent_user_id:
                allowed_agent_conds.append(Ticket.assigned_to_id == agent_user_id)

            allowed_agent_conds.extend([
                and_(
                    Ticket.assignment_group_id.is_(None),
                    or_(Ticket.assigned_group.is_(None), Ticket.assigned_group.in_(["General", "Available Queue", "Unassigned", ""]))
                ),
                Ticket.assigned_group.in_(["General", "Available Queue", "Unassigned", ""]),
                Ticket.assigned_group.is_(None)
            ])

            query = query.filter(or_(*allowed_agent_conds))

            # Strict exclusion: NEVER show tickets assigned to another specific group
            query = query.filter(
                or_(
                    Ticket.assignment_group_id.is_(None),
                    Ticket.assignment_group_id.in_(agent_group_ids or []),
                    Ticket.assigned_group.is_(None),
                    Ticket.assigned_group.in_((agent_group_names or []) + ["General", "Available Queue", "Unassigned", "Pending MSP"])
                )
            )
            query = query.filter(
                Ticket.status != "Pending MSP",
                Ticket.assigned_group != "Pending MSP",
                or_(Ticket.waiting_for_msp == False, Ticket.waiting_for_msp.is_(None))
            )
        # Explicit user-selected group filter (applies across all roles)
        if assignment_group_id or (assigned_group and assigned_group.lower() not in ("all", "")):
            from app.models.assignment_group import AssignmentGroup
            clean_grp = (assigned_group or "").lower().strip()
            if clean_grp in ("unassigned", "none", "") and not assignment_group_id:
                query = query.filter(
                    or_(
                        Ticket.assigned_group.is_(None),
                        func.lower(Ticket.assigned_group).in_(["unassigned", "general", "available queue", "msp available queue", ""])
                    )
                )
            elif clean_grp in ("assigned", "routed", "all_assigned"):
                query = query.filter(
                    Ticket.assigned_group.isnot(None),
                    ~func.lower(Ticket.assigned_group).in_(["unassigned", "general", "available queue", "msp available queue", ""])
                )
            else:
                ag_conds = []
                if assignment_group_id:
                    ag_conds.append(Ticket.assignment_group_id == assignment_group_id)
                if clean_grp and clean_grp not in ("unassigned", "none"):
                    ag_conds.append(func.lower(Ticket.assigned_group) == clean_grp)
                    ag_conds.append(Ticket.assigned_group.ilike(f"%{clean_grp}%"))
                    ag_subq = db.query(AssignmentGroup.id).filter(
                        or_(
                            func.lower(AssignmentGroup.name) == clean_grp,
                            AssignmentGroup.name.ilike(f"%{clean_grp}%")
                        )
                    ).scalar_subquery()
                    ag_conds.append(Ticket.assignment_group_id.in_(ag_subq))
                    user_subq = db.query(User.id).filter(User.assignment_group_id.in_(ag_subq)).scalar_subquery()
                    ag_conds.append(
                        and_(
                            or_(
                                Ticket.assigned_group.is_(None),
                                func.lower(Ticket.assigned_group).in_(["unassigned", "general", "available queue", "msp available queue", ""])
                            ),
                            Ticket.assigned_to_id.in_(user_subq)
                        )
                    )
                query = query.filter(or_(*ag_conds))

        if assigned_to_id:
            query = query.filter(Ticket.assigned_to_id == assigned_to_id)
        elif assigned_to_name and assigned_to_name != "all" and assigned_to_name != "Unassigned":
            eng_subq = db.query(User.id).filter(
                or_(
                    User.full_name.ilike(f"%{assigned_to_name.strip()}%"),
                    User.email.ilike(f"%{assigned_to_name.strip()}%")
                )
            ).scalar_subquery()
            query = query.filter(Ticket.assigned_to_id.in_(eng_subq))

        if unassigned_only:
            query = query.filter(Ticket.assigned_to_id.is_(None))

        if ticket_type:
            query = query.filter(Ticket.ticket_type == ticket_type)

        # Created Date filter & ranges
        if created_date:
            c_start, c_end = parse_date_filter_range(created_date)
            if c_start and c_end:
                query = query.filter(Ticket.created_at >= c_start, Ticket.created_at <= c_end)
        if created_from:
            cf_start, _ = parse_date_filter_range(created_from)
            query = query.filter(Ticket.created_at >= (cf_start or created_from))
        if created_to:
            _, ct_end = parse_date_filter_range(created_to)
            query = query.filter(Ticket.created_at <= (ct_end or created_to))

        # Closed / Resolved Date filter & ranges
        target_close_date = closed_date or resolved_date
        if target_close_date:
            r_start, r_end = parse_date_filter_range(target_close_date)
            if r_start and r_end:
                close_expr = func.coalesce(Ticket.resolved_at, Ticket.closed_at)
                query = query.filter(close_expr.isnot(None), close_expr >= r_start, close_expr <= r_end)
        target_close_from = closed_from or resolved_from
        if target_close_from:
            clf_start, _ = parse_date_filter_range(target_close_from)
            close_expr = func.coalesce(Ticket.resolved_at, Ticket.closed_at)
            query = query.filter(close_expr.isnot(None), close_expr >= (clf_start or target_close_from))
        target_close_to = closed_to or resolved_to
        if target_close_to:
            _, clt_end = parse_date_filter_range(target_close_to)
            close_expr = func.coalesce(Ticket.resolved_at, Ticket.closed_at)
            query = query.filter(close_expr.isnot(None), close_expr <= (clt_end or target_close_to))

        # One-way escalation queue ownership filter
        if waiting_for_msp is True:
            # MSP staff & MSP Admin: see MSP internal tickets, tickets escalated to MSP, or direct-to-MSP tickets (Case 1)
            from sqlalchemy import or_ as _or, and_ as _and
            from app.models.assignment_group import AssignmentGroup

            msp_group_q = db.query(AssignmentGroup.id).filter(
                _or(AssignmentGroup.customer_id.is_(None), AssignmentGroup.owner_type == "MSP"),
                AssignmentGroup.is_deleted == False
            )
            if msp_id:
                msp_group_q = msp_group_q.filter(AssignmentGroup.msp_id == msp_id)
            msp_group_ids_subquery = msp_group_q

            msp_user_q = db.query(User.id).filter(User.customer_id.is_(None), User.is_deleted == False)
            if msp_id:
                msp_user_q = msp_user_q.filter(User.msp_id == msp_id)
            msp_user_ids_subquery = msp_user_q

            query = query.filter(
                _or(
                    Ticket.waiting_for_msp == True,
                    Ticket.status == "Pending MSP",
                    Ticket.assigned_group == "Pending MSP",
                    Ticket.customer_id.is_(None),
                    Ticket.support_team_available == False,
                    Ticket.assignment_group_id.in_(msp_group_ids_subquery),
                    Ticket.assigned_to_id.in_(msp_user_ids_subquery)
                )
            )
            # Strict boundary: tickets from customers that have an internal support team belong ONLY to the customer unless escalated to MSP
            query = query.filter(
                ~_and(
                    Ticket.customer_id.isnot(None),
                    Ticket.support_team_available == True,
                    _or(Ticket.waiting_for_msp == False, Ticket.waiting_for_msp.is_(None)),
                    Ticket.status != "Pending MSP",
                    ~Ticket.assignment_group_id.in_(msp_group_ids_subquery)
                )
            )
        elif waiting_for_msp is False:
            # Customer non-admin: exclude MSP-owned and escalated to MSP tickets
            query = query.filter(
                Ticket.status.notin_(["Pending MSP", "Escalated to MSP", "Escalated"]),
                Ticket.assigned_group != "Pending MSP",
                or_(Ticket.waiting_for_msp == False, Ticket.waiting_for_msp.is_(None)),
                or_(~Ticket.current_owner.ilike("%MSP%"), Ticket.current_owner.is_(None))
            )
        # None = no filter (Customer Admin sees all, end users or MSP see full scope)

        sort_field_lower = (sort_field or "created_at").lower().strip()
        sort_map = {
            "created_at": Ticket.created_at,
            "updated_at": Ticket.updated_at,
            "ticket_number": Ticket.ticket_number,
            "id": Ticket.ticket_number,
            "title": Ticket.title,
            "status": Ticket.status,
            "priority": Ticket.priority,
            "category": Ticket.category,
            "customer": Ticket.customer_name,
            "customer_name": Ticket.customer_name,
            "assigned_group": Ticket.assigned_group,
            "group": Ticket.assigned_group,
            "response_sla": Ticket.response_sla_due,
            "resolution_sla": Ticket.resolution_sla_due,
            "closed_at": func.coalesce(Ticket.closed_at, Ticket.resolved_at),
            "resolved_at": func.coalesce(Ticket.resolved_at, Ticket.closed_at),
        }
        sort_col = sort_map.get(sort_field_lower, getattr(Ticket, sort_field, Ticket.created_at))
        order_fn = desc if (sort_order or "desc").lower() == "desc" else asc
        paginated_query = query.order_by(order_fn(sort_col), desc(Ticket.created_at))

        skip = max(0, (page - 1) * page_size)
        items = paginated_query.offset(skip).limit(page_size).all()

        # Fast path: if on first page and items returned < page_size, total_count is exact without a separate DB count query
        if page == 1 and len(items) < page_size:
            total_count = len(items)
            total_pages = 1
        else:
            # Query count without order_by clause
            total_count = query.order_by(None).count()
            total_pages = math.ceil(total_count / page_size) if page_size > 0 else 1

        return items, total_count, total_pages

    def create(self, db: Session, obj_in: IncidentCreate, ticket_number: str, created_by: UUID = None) -> Ticket:
        data = obj_in.model_dump(exclude_unset=True) if hasattr(obj_in, "model_dump") else dict(obj_in)
        valid_cols = {c.name for c in Ticket.__table__.columns}
        create_kwargs = {k: v for k, v in data.items() if k in valid_cols}
        db_obj = Ticket(
            ticket_number=ticket_number,
            **create_kwargs,
            created_by=created_by
        )
        db.add(db_obj)
        db.commit()
        db.refresh(db_obj)
        return db_obj

    def update(self, db: Session, db_obj: Ticket, obj_in: IncidentUpdate, updated_by: UUID = None) -> Ticket:
        update_data = obj_in.model_dump(exclude_unset=True) if hasattr(obj_in, "model_dump") else dict(obj_in)
        valid_cols = {c.name for c in Ticket.__table__.columns}
        for field, value in update_data.items():
            if field in valid_cols:
                setattr(db_obj, field, value)
        if db_obj.assigned_to_id and db_obj.status in ["New", "Unassigned", "Pending MSP"]:
            db_obj.status = "In Progress"
        if db_obj.assigned_to_id or db_obj.status in ["In Progress", "Work In Progress", "Resolved", "Closed", "On Hold"]:
            if not db_obj.acknowledged_at:
                now_utc = datetime.utcnow()
                db_obj.acknowledged_at = now_utc
                db_obj.accepted_at = now_utc
                if updated_by and not db_obj.acknowledged_by_id:
                    db_obj.acknowledged_by_id = updated_by
        if db_obj.status == "Resolved" and updated_by:
            if not db_obj.resolved_by:
                db_obj.resolved_by = updated_by
            if not db_obj.resolved_at:
                db_obj.resolved_at = datetime.utcnow()
            if not db_obj.assigned_to_id:
                db_obj.assigned_to_id = updated_by
        if db_obj.status and db_obj.status != "Pending MSP":
            db_obj.waiting_for_msp = False
        if db_obj.status and db_obj.status not in ["Resolved", "Closed"]:
            db_obj.resolved_at = None
            db_obj.resolved_by = None
            db_obj.closed_at = None
            db_obj.closed_by = None
        if updated_by:
            db_obj.updated_by = updated_by
        db.add(db_obj)
        db.commit()
        db.refresh(db_obj)
        return db_obj

    def remove(self, db: Session, id: UUID, deleted_by: UUID = None) -> Optional[Ticket]:
        db_obj = db.query(Ticket).filter(Ticket.id == id).first()
        if db_obj:
            db_obj.is_deleted = True
            db_obj.deleted_at = datetime.utcnow()
            if deleted_by:
                db_obj.updated_by = deleted_by
            db.add(db_obj)
            db.commit()
        return db_obj

    # Work Notes
    def add_work_note(self, db: Session, ticket_id: UUID, obj_in: WorkNoteCreate, created_by: UUID = None, commit: bool = True) -> WorkNote:
        db_obj = WorkNote(
            ticket_id=ticket_id,
            content=obj_in.content,
            is_public=False,
            created_by=created_by
        )
        db.add(db_obj)
        if commit:
            db.commit()
            db.refresh(db_obj)
        else:
            db.flush()
        return db_obj
        
    def get_work_notes(self, db: Session, ticket_id: UUID) -> List[WorkNote]:
        notes = db.query(WorkNote).filter(
            WorkNote.ticket_id == ticket_id,
            WorkNote.is_deleted == False
        ).order_by(desc(WorkNote.created_at)).all()

        auto_audit_prefixes = (
            "⚡ Auto-routing",
            "Auto-routing",
            "Initial Response / Acknowledgement SLA",
            "Response / Acknowledgement SLA",
            "Response SLA",
            "Ticket escalated",
            "Ticket accepted",
            "Ticket assigned",
            "[ESCALATED]",
            "[TRANSFERRED]",
            "Pre-escalation SLA:",
            "Ticket placed ON HOLD",
            "Ticket resumed to IN PROGRESS",
            "Ticket CLOSED by",
            "Requested customer information:"
        )

        return [
            n for n in notes 
            if not any(n.content and n.content.strip().startswith(prefix) for prefix in auto_audit_prefixes)
        ]

    # Customer Comments
    def add_comment(self, db: Session, ticket_id: UUID, obj_in: TicketCommentCreate, created_by: UUID = None) -> CustomerComment:
        db_obj = CustomerComment(
            ticket_id=ticket_id,
            content=obj_in.content,
            created_by=created_by
        )
        db.add(db_obj)
        db.commit()
        db.refresh(db_obj)
        return db_obj

    def get_comments(self, db: Session, ticket_id: UUID) -> List[CustomerComment]:
        return db.query(CustomerComment).filter(
            CustomerComment.ticket_id == ticket_id,
            CustomerComment.is_deleted == False
        ).order_by(desc(CustomerComment.created_at)).all()

    # Attachments
    def add_attachment(self, db: Session, ticket_id: UUID, filename: str, file_path: str, file_size: int, content_type: str, uploaded_by_id: UUID = None, comment_id: UUID = None, work_note_id: UUID = None) -> TicketAttachment:
        att = TicketAttachment(
            ticket_id=ticket_id,
            comment_id=comment_id,
            work_note_id=work_note_id,
            filename=filename,
            file_path=file_path,
            file_size=file_size,
            content_type=content_type,
            uploaded_by_id=uploaded_by_id
        )
        db.add(att)
        db.commit()
        db.refresh(att)
        return att

    def get_attachments(self, db: Session, ticket_id: UUID) -> List[TicketAttachment]:
        return db.query(TicketAttachment).filter(
            TicketAttachment.ticket_id == ticket_id,
            TicketAttachment.is_deleted == False
        ).order_by(desc(TicketAttachment.created_at)).all()

    def delete_attachment(self, db: Session, attachment_id: UUID) -> bool:
        att = db.query(TicketAttachment).filter(
            TicketAttachment.id == attachment_id,
            TicketAttachment.is_deleted == False
        ).first()
        if att:
            att.is_deleted = True
            att.deleted_at = datetime.utcnow()
            db.commit()
            return True
        return False


    # Timeline & Audit Log
    def log_timeline(self, db: Session, ticket_id: UUID, action_type: str, description: str, actor_id: UUID = None, commit: bool = True) -> TicketTimeline:
        timeline = TicketTimeline(
            ticket_id=ticket_id,
            action_type=action_type,
            description=description,
            actor_id=actor_id
        )
        db.add(timeline)
        if commit:
            db.commit()
            db.refresh(timeline)
        else:
            db.flush()
        return timeline

    def get_timeline(self, db: Session, ticket_id: UUID) -> List[TicketTimeline]:
        return db.query(TicketTimeline).filter(
            TicketTimeline.ticket_id == ticket_id,
            TicketTimeline.is_deleted == False
        ).order_by(desc(TicketTimeline.created_at)).all()

    def log_audit(self, db: Session, action: str, entity_type: str, entity_id: UUID, actor: Optional[User] = None, details: str = None, commit: bool = True):
        audit = AuditLog(
            action=action,
            entity_type=entity_type,
            entity_id=entity_id,
            actor_id=actor.id if actor else None,
            actor_email=actor.email if actor else "system",
            details=details,
            organization_id=actor.organization_id if actor else None
        )
        db.add(audit)
        if commit:
            db.commit()
        else:
            db.flush()

    def create_in_app_notification(
        self,
        db: Session,
        user_id: UUID,
        title: str,
        message: str,
        ticket_id: UUID = None,
        ticket_number: str = None,
        notification_type: str = None
    ):
        notif = InAppNotification(
            user_id=user_id,
            title=title,
            message=message,
            ticket_id=ticket_id,
            ticket_number=ticket_number,
            notification_type=notification_type
        )
        db.add(notif)
        db.commit()

incident_repo = IncidentRepository()
