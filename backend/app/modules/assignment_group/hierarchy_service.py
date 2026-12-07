from typing import List, Optional, Dict, Any, Tuple
from uuid import UUID
from datetime import datetime, date, timedelta
from sqlalchemy.orm import Session
from sqlalchemy import func, or_, and_
from fastapi import HTTPException, status

from app.models.user import User
from app.models.ticket import Ticket
from app.models.assignment_group import AssignmentGroup, GroupMember, GroupManager
from app.models.audit_log import AuditLog
from app.modules.assignment_group.hierarchy_schemas import (
    TeamMemberNode, ManagerHierarchyGroup, GroupHierarchyResponse,
    ManagerDashboardMetrics, EngineerWorkload, ManagedGroupOption, TeamBreakdownItem
)

class HierarchyService:
    def _user_to_node(self, db: Session, user: User, cache: Optional[dict] = None) -> TeamMemberNode:
        ticket_counts = cache.get("ticket_counts", {}) if cache else {}
        mgr_name_map = cache.get("mgr_name_map", {}) if cache else {}
        group_map = cache.get("group_map", {}) if cache else {}

        # Count open active tickets assigned to user
        if user.id in ticket_counts:
            open_count = ticket_counts[user.id]
        else:
            open_count = db.query(func.count(Ticket.id)).filter(
                Ticket.assigned_to_id == user.id,
                Ticket.is_deleted == False,
                ~Ticket.status.in_(["Closed", "Cancelled"])
            ).scalar() or 0

        mgr_name = None
        if user.reports_to_user_id:
            if user.reports_to_user_id in mgr_name_map:
                mgr_name = mgr_name_map[user.reports_to_user_id]
            else:
                mgr = db.query(User).filter(User.id == user.reports_to_user_id).first()
                if mgr:
                    mgr_name = mgr.full_name or mgr.email
                    if cache is not None:
                        cache.setdefault("mgr_name_map", {})[user.reports_to_user_id] = mgr_name

        group_name = None
        if user.assignment_group_id:
            if user.assignment_group_id in group_map:
                group_name = group_map[user.assignment_group_id]
            else:
                grp = db.query(AssignmentGroup).filter(AssignmentGroup.id == user.assignment_group_id).first()
                if grp:
                    group_name = grp.name
                    if cache is not None:
                        cache.setdefault("group_map", {})[user.assignment_group_id] = group_name
        else:
            gm = db.query(GroupMember).filter(GroupMember.user_id == user.id).first()
            if gm and gm.group:
                group_name = gm.group.name
                user.assignment_group_id = gm.group.id

        return TeamMemberNode(
            id=user.id,
            email=user.email,
            full_name=user.full_name or user.email,
            role=user.role,
            employee_id=user.employee_id,
            department=user.department,
            reports_to_user_id=user.reports_to_user_id,
            reports_to_name=mgr_name,
            assignment_group_id=user.assignment_group_id,
            assignment_group_name=group_name,
            active_tickets_count=open_count,
            is_active=user.is_active
        )

    def _build_batch_cache(self, db: Session, users: List[User]) -> dict:
        """Batch preload ticket counts, manager names, and groups for a list of users."""
        if not users:
            return {}
        u_ids = [u.id for u in users]
        counts = dict(
            db.query(Ticket.assigned_to_id, func.count(Ticket.id))
            .filter(
                Ticket.assigned_to_id.in_(u_ids),
                Ticket.is_deleted == False,
                ~Ticket.status.in_(["Closed", "Cancelled"])
            )
            .group_by(Ticket.assigned_to_id)
            .all()
        )

        reports_to_ids = [u.reports_to_user_id for u in users if u.reports_to_user_id]
        mgr_name_map = {}
        if reports_to_ids:
            mgr_rows = db.query(User.id, User.full_name, User.email).filter(User.id.in_(reports_to_ids)).all()
            mgr_name_map = {r[0]: (r[1] or r[2]) for r in mgr_rows}

        grp_ids = [u.assignment_group_id for u in users if u.assignment_group_id]
        group_map = {}
        if grp_ids:
            grp_rows = db.query(AssignmentGroup.id, AssignmentGroup.name).filter(AssignmentGroup.id.in_(grp_ids)).all()
            group_map = {g[0]: g[1] for g in grp_rows}

        return {
            "ticket_counts": counts,
            "mgr_name_map": mgr_name_map,
            "group_map": group_map
        }

    def get_managers_list(self, db: Session, msp_id: Optional[UUID] = None, customer_id: Optional[UUID] = None) -> List[TeamMemberNode]:
        """Return list of all users who have manager role or report-to candidates within tenant scope."""
        MANAGER_ROLES = ["manager", "msp_manager", "admin", "customer_admin", "msp_admin", "administrator"]
        query = db.query(User).filter(
            User.is_active == True,
            User.is_deleted == False,
            User.role.in_(MANAGER_ROLES)
        )
        if customer_id:
            query = query.filter(User.customer_id == customer_id)
            if msp_id:
                query = query.filter(User.msp_id == msp_id)
        elif msp_id:
            query = query.filter(
                User.msp_id == msp_id,
                User.customer_id.is_(None),
                User.user_type != "customer",
                ~User.role.in_(["customer_admin", "customer_agent", "requester", "deleted_customer_user"])
            )
        else:
            query = query.filter(
                User.customer_id.is_(None),
                User.user_type != "customer",
                ~User.role.in_(["customer_admin", "customer_agent", "requester", "deleted_customer_user"])
            )

        managers = query.order_by(User.full_name).all()
        cache = self._build_batch_cache(db, managers)
        return [self._user_to_node(db, m, cache=cache) for m in managers]

    def get_manager_team(self, db: Session, manager_id: UUID) -> List[TeamMemberNode]:
        """Get direct report engineers for a manager."""
        engineers = db.query(User).filter(
            User.reports_to_user_id == manager_id,
            User.is_active == True
        ).order_by(User.full_name).all()
        cache = self._build_batch_cache(db, engineers)
        return [self._user_to_node(db, e, cache=cache) for e in engineers]

    def get_group_hierarchy(self, db: Session, group_id: UUID) -> GroupHierarchyResponse:
        """Build hierarchy tree for an assignment group."""
        group = db.query(AssignmentGroup).filter(AssignmentGroup.id == group_id).first()
        if not group:
            raise HTTPException(status_code=404, detail="Assignment group not found")

        # Find all users in this group via assignment_group_id or group_memberships
        member_ids = db.query(GroupMember.user_id).filter(
            GroupMember.group_id == group_id,
            GroupMember.is_deleted == False
        ).all()
        user_ids = [m[0] for m in member_ids]
        
        user_q = db.query(User).filter(
            User.is_active == True,
            User.is_deleted == False,
            or_(
                User.assignment_group_id == group_id,
                User.id.in_(user_ids) if user_ids else False
            )
        )
        if group.customer_id:
            user_q = user_q.filter(User.customer_id == group.customer_id)
        elif group.msp_id:
            user_q = user_q.filter(User.msp_id == group.msp_id)

        users_in_group = user_q.all()

        # Identify all managers belonging to this group
        group_managers = [u for u in users_in_group if u.role.lower() in ["manager", "admin"]]

        # Group by manager
        manager_map: Dict[UUID, List[User]] = {mgr.id: [] for mgr in group_managers}
        unassigned: List[User] = []

        for u in users_in_group:
            if u.role.lower() in ["manager", "admin"]:
                continue
            if u.reports_to_user_id:
                if u.reports_to_user_id not in manager_map:
                    manager_map[u.reports_to_user_id] = []
                manager_map[u.reports_to_user_id].append(u)
            else:
                unassigned.append(u)

        managers_response: List[ManagerHierarchyGroup] = []
        for mgr_id, members in manager_map.items():
            # Skip empty manager nodes (e.g., Administrators/Managers with 0 direct reports in this group)
            if not members:
                continue
            mgr_user = db.query(User).filter(User.id == mgr_id).first()
            if mgr_user:
                managers_response.append(ManagerHierarchyGroup(
                    manager_id=mgr_user.id,
                    manager_name=mgr_user.full_name or mgr_user.email,
                    manager_email=mgr_user.email,
                    manager_role=mgr_user.role,
                    members=[self._user_to_node(db, mem) for mem in members]
                ))

        unassigned_nodes = [self._user_to_node(db, mem) for mem in unassigned]

        return GroupHierarchyResponse(
            assignment_group_id=group.id,
            assignment_group_name=group.name,
            managers=managers_response,
            unassigned_members=unassigned_nodes
        )

    def get_managed_assignment_groups(self, db: Session, manager_id: UUID) -> List[AssignmentGroup]:
        """
        Shared backend service to load all Assignment Groups managed by a Manager.
        Reused across Manager Dashboard, Work Queue, Incident Management, Reports, and Engineer Workload.
        """
        manager = db.query(User).filter(User.id == manager_id).first()
        if not manager:
            return []

        # Admins see all active groups in their tenant
        is_admin = (
            (manager.role or "").lower() in ["admin", "msp_admin", "customer_admin", "administrator"]
        )
        if is_admin:
            query = db.query(AssignmentGroup).filter(
                AssignmentGroup.is_active == True,
                AssignmentGroup.is_deleted == False
            )
            if getattr(manager, "customer_id", None):
                query = query.filter(
                    AssignmentGroup.owner_type == "CUSTOMER",
                    AssignmentGroup.customer_id == manager.customer_id
                )
            else:
                query = query.filter(
                    AssignmentGroup.owner_type == "MSP",
                    AssignmentGroup.customer_id.is_(None)
                )
                if getattr(manager, "msp_id", None):
                    query = query.filter(AssignmentGroup.msp_id == manager.msp_id)
            return query.order_by(AssignmentGroup.name).all()

        # Managers can only see groups explicitly assigned to them via GroupManager.
        # Do not consider agent-group membership (GroupMember) or direct reports as manager-group assignment.
        gm_group_ids = [
            g[0] for g in db.query(GroupManager.group_id).filter(
                GroupManager.manager_id == manager_id,
                GroupManager.is_deleted == False
            ).all()
        ]

        all_group_ids = list(set(gm_group_ids))

        # If manager does not explicitly manage any groups, return empty list!
        if not all_group_ids:
            return []

        query = db.query(AssignmentGroup).filter(
            AssignmentGroup.id.in_(all_group_ids),
            AssignmentGroup.is_active == True,
            AssignmentGroup.is_deleted == False
        )

        # Apply Strict Tenant Isolation Scope: NEVER MIX MSP GROUPS AND CUSTOMER GROUPS!
        if getattr(manager, "customer_id", None):
            query = query.filter(
                AssignmentGroup.owner_type == "CUSTOMER",
                AssignmentGroup.customer_id == manager.customer_id
            )
        else:
            query = query.filter(
                AssignmentGroup.owner_type == "MSP",
                AssignmentGroup.customer_id.is_(None)
            )
            if getattr(manager, "msp_id", None):
                query = query.filter(AssignmentGroup.msp_id == manager.msp_id)

        return query.order_by(AssignmentGroup.name).all()

    def get_managed_assignment_group_ids(self, db: Session, manager_id: UUID) -> List[UUID]:
        groups = self.get_managed_assignment_groups(db, manager_id)
        return [g.id for g in groups]

    def get_managed_group_member_ids(self, db: Session, group_ids: List[UUID]) -> List[UUID]:
        """Return distinct active, non-deleted User IDs belonging to the given AssignmentGroup IDs."""
        if not group_ids:
            return []
        gm_subq = db.query(GroupMember.user_id).filter(
            GroupMember.group_id.in_(group_ids),
            GroupMember.is_deleted == False
        )
        users = db.query(User.id).filter(
            User.is_active == True,
            User.is_deleted == False,
            or_(
                User.assignment_group_id.in_(group_ids),
                User.id.in_(gm_subq)
            )
        ).all()
        return [u[0] if isinstance(u, tuple) else getattr(u, "id", None) for u in users if (u[0] if isinstance(u, tuple) else getattr(u, "id", None))]

    def get_manager_scope_data(self, db: Session, manager_id: UUID) -> Tuple[List[UUID], List[str], List[UUID]]:
        """
        Returns (managed_group_ids, managed_group_names, manager_team_user_ids).
        Team user IDs strictly include active, non-deleted members of managed groups (plus the manager).
        """
        groups = self.get_managed_assignment_groups(db, manager_id)
        group_ids = [g.id for g in groups]
        group_names = [g.name for g in groups if g and g.name]

        team_user_ids = {manager_id}
        for uid in self.get_managed_group_member_ids(db, group_ids):
            if uid:
                team_user_ids.add(uid)

        return group_ids, group_names, list(team_user_ids)

    def build_manager_ticket_filter(self, db: Session, manager_id: UUID):
        group_ids, group_names, team_user_ids = self.get_manager_scope_data(db, manager_id)
        
        conds = []
        if group_ids:
            conds.append(Ticket.assignment_group_id.in_(group_ids))
        if group_names:
            conds.append(Ticket.assigned_group.in_(group_names))
        if team_user_ids:
            conds.append(Ticket.assigned_to_id.in_(team_user_ids))
            conds.append(Ticket.created_by_user_id.in_(team_user_ids))
            conds.append(Ticket.created_by.in_(team_user_ids))
            conds.append(Ticket.requester_id.in_(team_user_ids))
            conds.append(Ticket.requested_for_user_id.in_(team_user_ids))

        if not conds:
            return Ticket.id == None
        return or_(*conds)

    def get_all_hierarchies(self, db: Session, customer_id: Optional[UUID] = None, msp_id: Optional[UUID] = None) -> List[GroupHierarchyResponse]:
        query = db.query(AssignmentGroup).filter(AssignmentGroup.is_deleted == False)
        if customer_id:
            query = query.filter(AssignmentGroup.customer_id == customer_id, AssignmentGroup.owner_type == "CUSTOMER")
            if msp_id:
                query = query.filter(AssignmentGroup.msp_id == msp_id)
        elif msp_id:
            query = query.filter(AssignmentGroup.msp_id == msp_id, AssignmentGroup.customer_id.is_(None))
        else:
            return []
        groups = query.all()
        return [self.get_group_hierarchy(db, g.id) for g in groups]

    def get_manager_dashboard(
        self,
        db: Session,
        manager_id: UUID,
        group_id: Optional[str] = "all",
        date_range: Optional[str] = None,
        start_date: Optional[str] = None,
        end_date: Optional[str] = None,
    ) -> ManagerDashboardMetrics:
        """
        Manager Dashboard metrics supporting multi-team rollup, single-team filtering, and date range filtering.
        """
        from app.modules.reports.api import get_date_bounds, _build_trend_buckets

        start_dt, end_dt = get_date_bounds(date_range, start_date, end_date)
        manager = db.query(User).filter(User.id == manager_id).first()
        if not manager:
            raise HTTPException(status_code=404, detail="Manager user not found")

        # 1. Identify all managed groups using the shared service
        user_role = (manager.role or "").lower()
        is_admin = manager.is_superuser or user_role in ["admin", "administrator", "msp_admin", "customer_admin", "super_admin"]

        all_managed_groups = self.get_managed_assignment_groups(db, manager_id)
        if not all_managed_groups:
            if is_admin:
                query = db.query(AssignmentGroup).filter(AssignmentGroup.is_deleted == False)
                if manager.customer_id:
                    query = query.filter(AssignmentGroup.customer_id == manager.customer_id)
                elif manager.msp_id and not manager.is_superuser:
                    query = query.filter(AssignmentGroup.msp_id == manager.msp_id)
                all_managed_groups = query.all()
            else:
                # Fallback for staff / agents / engineers: include assignment groups the user belongs to
                from app.modules.assignment_group.repository import assignment_group_repo
                user_groups = assignment_group_repo.get_user_groups(db, manager_id)
                if getattr(manager, "assignment_group_id", None):
                    direct_ag = db.query(AssignmentGroup).filter(AssignmentGroup.id == manager.assignment_group_id, AssignmentGroup.is_deleted == False).first()
                    if direct_ag and direct_ag.id not in [g.id for g in user_groups]:
                        user_groups.append(direct_ag)
                all_managed_groups = user_groups

        managed_group_ids = [g.id for g in all_managed_groups]

        # 2. Build Team Options List & Team Breakdown Items
        now_utc = datetime.utcnow()
        today_start = datetime.combine(date.today(), datetime.min.time())

        managed_teams_options: List[ManagedGroupOption] = []
        teams_breakdown_list: List[TeamBreakdownItem] = []

        NON_ENGINEER_ROLES = {"admin", "msp_admin", "customer_admin", "manager", "msp_manager", "administrator", "user", "end_user", "employee"}

        def _is_resp_breached(t: Ticket) -> bool:
            if t.status in ["In Progress", "Work In Progress", "Waiting for Customer", "Pending Customer", "Pending Vendor", "On Hold", "Resolved", "Closed", "Cancelled"]:
                return False
            if t.assigned_to_id:
                return False
            if t.response_breached:
                return True

            raw_ack = t.accepted_at or t.acknowledged_at
            if raw_ack:
                if t.response_sla_due:
                    return raw_ack > t.response_sla_due
                return False

            if t.response_sla_due:
                return t.response_sla_due <= now_utc

            return False

        def _is_res_breached(t: Ticket) -> bool:
            if t.status in ["Resolved", "Closed", "Cancelled"]:
                return bool(t.resolution_breached)
            if t.resolution_breached:
                return True

            if t.resolution_sla_due:
                return t.resolution_sla_due <= now_utc

            return False

        def _check_near_sla(t: Ticket) -> bool:
            if t.status in ["Resolved", "Closed", "Cancelled", "On Hold", "Waiting for Customer", "Pending Customer", "Pending Vendor"]:
                return False
            resp_due = t.response_sla_due
            res_due = t.resolution_sla_due
            
            is_resp_near = bool(resp_due and not t.acknowledged_at and not t.accepted_at and 0 < (resp_due - now_utc).total_seconds() <= 900)
            is_res_near = bool(res_due and 0 < (res_due - now_utc).total_seconds() <= 1800)
            return is_resp_near or is_res_near

        for grp in all_managed_groups:
            # Engineers in this group (excluding managers/admins/end-users)
            grp_users = db.query(User).filter(
                or_(
                    User.assignment_group_id == grp.id,
                    User.id.in_(db.query(GroupMember.user_id).filter(GroupMember.group_id == grp.id, GroupMember.is_deleted == False))
                ),
                User.is_active == True,
                User.is_deleted == False
            ).all()
            grp_engineers = [u for u in grp_users if (u.role or "").lower() not in NON_ENGINEER_ROLES]
            eng_count = len(grp_engineers) if grp_engineers else len(grp_users)

            # Group Tickets with strict team assignment & tenant/ownership filtering
            # A ticket strictly belongs to this group if Ticket.assignment_group_id == grp.id
            # or (for legacy rows without group ID link) Ticket.assigned_group matches grp.name within the same tenant scope
            grp_match_conditions = [
                Ticket.assignment_group_id == grp.id,
                and_(
                    Ticket.assignment_group_id.is_(None),
                    func.lower(Ticket.assigned_group) == func.lower(grp.name),
                    Ticket.customer_id == grp.customer_id if grp.customer_id else Ticket.customer_id.is_(None)
                )
            ]

            grp_tickets_query = db.query(Ticket).filter(
                Ticket.is_deleted == False,
                or_(*grp_match_conditions)
            )

            # Tenant isolation
            if manager.customer_id:
                grp_tickets_query = grp_tickets_query.filter(Ticket.customer_id == manager.customer_id)
            elif manager.msp_id:
                grp_tickets_query = grp_tickets_query.filter(Ticket.msp_id == manager.msp_id)
            else:
                grp_tickets_query = grp_tickets_query.filter(Ticket.id == None)

            # MSP vs Customer Ownership Gate
            _cust_id = getattr(manager, "customer_id", None)
            is_msp_staff = not bool(_cust_id) and bool(getattr(manager, "msp_id", None))

            if grp.owner_type == "MSP" or grp.customer_id is None:
                # MSP-owned group: all tickets assigned to this MSP team are in its workload
                pass
            elif is_msp_staff:
                # MSP staff viewing a customer-owned group only see escalated tickets
                grp_tickets_query = grp_tickets_query.filter(
                    or_(
                        Ticket.customer_id.is_(None),
                        Ticket.waiting_for_msp == True,
                        Ticket.status == "Pending MSP",
                        Ticket.assigned_group == "Pending MSP"
                    )
                )
            else:
                # Customer staff see ONLY unescalated tickets belonging to their customer organization
                grp_tickets_query = grp_tickets_query.filter(
                    Ticket.customer_id == manager.customer_id,
                    Ticket.status != "Pending MSP",
                    Ticket.assigned_group != "Pending MSP",
                    or_(Ticket.waiting_for_msp == False, Ticket.waiting_for_msp.is_(None))
                )

            if start_dt is not None:
                grp_tickets_query = grp_tickets_query.filter(Ticket.created_at >= start_dt)
            if end_dt is not None:
                grp_tickets_query = grp_tickets_query.filter(Ticket.created_at <= end_dt)

            grp_tickets = grp_tickets_query.all()

            # Rule: Closed and Cancelled tickets must NEVER be counted in active or SLA breached counts for operational queues
            active_grp_tickets = [t for t in grp_tickets if t.status not in ["Closed", "Cancelled"]]
            grp_open = len(active_grp_tickets)
            grp_unassigned = sum(1 for t in active_grp_tickets if not t.assigned_to_id)
            grp_breached = sum(1 for t in active_grp_tickets if _is_res_breached(t))
            grp_resp_breached = sum(1 for t in active_grp_tickets if _is_resp_breached(t))
            grp_near_sla = sum(1 for t in active_grp_tickets if _check_near_sla(t))

            # MTTR
            resolved_durations = [(t.resolved_at - t.created_at).total_seconds() / 60.0 for t in grp_tickets if t.status in ["Resolved", "Closed"] and t.resolved_at and t.created_at]
            grp_mttr = round(sum(resolved_durations) / len(resolved_durations), 1) if resolved_durations else 0.0

            managed_teams_options.append(ManagedGroupOption(
                id=grp.id,
                name=grp.name,
                support_level=grp.support_level or "L1",
                open_tickets_count=grp_open,
                engineers_count=eng_count
            ))

            grp_max_cap = grp.max_active_tickets if (grp.max_active_tickets and grp.max_active_tickets > 0) else 50
            total_team_cap = grp_max_cap * eng_count if eng_count > 0 else grp_max_cap
            team_util = round((grp_open / total_team_cap) * 100.0, 2) if total_team_cap > 0 else 0.0

            teams_breakdown_list.append(TeamBreakdownItem(
                group_id=grp.id,
                group_name=grp.name,
                support_level=grp.support_level or "L1",
                open_tickets=grp_open,
                sla_breached=grp_breached,
                response_sla_breached=grp_resp_breached,
                near_sla_count=grp_near_sla,
                avg_mttr_minutes=grp_mttr,
                engineers_count=eng_count,
                unassigned_count=grp_unassigned,
                max_active_tickets=grp_max_cap,
                utilization_percentage=team_util
            ))

        # 3. Apply Group Filter (Single Group vs Combined All Teams)
        active_group_ids = managed_group_ids
        if group_id and group_id != "all":
            try:
                target_uuid = UUID(group_id)
                if target_uuid in managed_group_ids:
                    active_group_ids = [target_uuid]
            except ValueError:
                active_group_ids = managed_group_ids

        if not active_group_ids:
            return ManagerDashboardMetrics(
                manager_id=manager.id,
                manager_name=manager.full_name or manager.email,
                total_team_members=0,
                open_tickets_count=0,
                unassigned_queue_count=0,
                in_progress_count=0,
                assigned_tickets_count=0,
                pending_customer_count=0,
                on_hold_count=0,
                resolved_today_count=0,
                closed_today_count=0,
                near_sla_breach_count=0,
                response_sla_breached_count=0,
                sla_breached_count=0,
                avg_resolution_time_minutes=0.0,
                selected_group_id=group_id or "all",
                managed_teams=[],
                teams_breakdown=[],
                engineer_workload=[],
                team_tickets=[],
                sparklines={k: [0.0] * 7 for k in ["active_incidents", "available_queue", "in_progress", "on_hold", "resolved"]}
            )


        # Fetch engineers in selected scope (strictly members of active_group_ids)
        scoped_engineers = db.query(User).filter(
            or_(
                User.assignment_group_id.in_(active_group_ids),
                User.id.in_(db.query(GroupMember.user_id).filter(GroupMember.group_id.in_(active_group_ids), GroupMember.is_deleted == False))
            ),
            User.is_active == True,
            User.is_deleted == False
        ).all()

        team_engineers = [u for u in list({u.id: u for u in scoped_engineers}.values()) if (u.role or "").lower() not in NON_ENGINEER_ROLES]
        engineer_ids = [e.id for e in team_engineers]

        # Fetch tickets for selected scope (strictly tickets belonging to active_group_ids)
        scoped_group_names = [g.name for g in all_managed_groups if g.id in active_group_ids]
        scope_conditions = [
            Ticket.assignment_group_id.in_(active_group_ids)
        ]
        if scoped_group_names:
            scope_conditions.append(
                and_(
                    Ticket.assignment_group_id.is_(None),
                    Ticket.assigned_group.in_(scoped_group_names)
                )
            )

        scoped_tickets_query = db.query(Ticket).filter(
            Ticket.is_deleted == False,
            or_(*scope_conditions)
        )

        if manager.customer_id:
            scoped_tickets_query = scoped_tickets_query.filter(Ticket.customer_id == manager.customer_id)
        elif manager.msp_id:
            scoped_tickets_query = scoped_tickets_query.filter(Ticket.msp_id == manager.msp_id)
        else:
            scoped_tickets_query = scoped_tickets_query.filter(Ticket.id == None)

        if is_msp_staff:
            msp_active_groups = db.query(AssignmentGroup.id).filter(
                or_(AssignmentGroup.owner_type == "MSP", AssignmentGroup.customer_id.is_(None)),
                AssignmentGroup.id.in_(active_group_ids)
            ).all()
            msp_active_ids = [g[0] for g in msp_active_groups]
            scoped_tickets_query = scoped_tickets_query.filter(
                or_(
                    Ticket.assignment_group_id.in_(msp_active_ids) if msp_active_ids else False,
                    Ticket.customer_id.is_(None),
                    Ticket.waiting_for_msp == True,
                    Ticket.status == "Pending MSP",
                    Ticket.assigned_group == "Pending MSP"
                )
            )
        else:
            scoped_tickets_query = scoped_tickets_query.filter(
                Ticket.customer_id == manager.customer_id,
                Ticket.status != "Pending MSP",
                Ticket.assigned_group != "Pending MSP",
                or_(Ticket.waiting_for_msp == False, Ticket.waiting_for_msp.is_(None))
            )

        if start_dt is not None:
            scoped_tickets_query = scoped_tickets_query.filter(Ticket.created_at >= start_dt)
        if end_dt is not None:
            scoped_tickets_query = scoped_tickets_query.filter(Ticket.created_at <= end_dt)

        scoped_tickets = scoped_tickets_query.all()

        # Group-specific ticket subset for status-specific counts
        group_tickets = [
            t for t in scoped_tickets
            if (t.assignment_group_id in active_group_ids)
            or (t.assignment_group_id is None and t.assigned_group and any(t.assigned_group.lower() == g.name.lower() for g in all_managed_groups if g.id in active_group_ids))
        ]

        # Scope teams breakdown items
        scoped_breakdown = [tb for tb in teams_breakdown_list if tb.group_id in active_group_ids]

        # SINGLE SOURCE OF TRUTH: Rollup top-level metrics from team breakdown items
        open_count = sum(tb.open_tickets for tb in scoped_breakdown)
        unassigned_count = sum(tb.unassigned_count for tb in scoped_breakdown)
        response_sla_breached_count = sum(tb.response_sla_breached or 0 for tb in scoped_breakdown)
        sla_breached_count = sum(tb.sla_breached for tb in scoped_breakdown)
        near_breach_count = sum(tb.near_sla_count or 0 for tb in scoped_breakdown)

        in_progress_count = sum(1 for t in group_tickets if t.status in ["In Progress", "Work In Progress", "Assigned", "Acknowledged"])
        assigned_count = sum(1 for t in group_tickets if t.status in ["Assigned", "In Progress", "Work In Progress"])
        pending_cust_count = 0
        on_hold_count = sum(1 for t in group_tickets if t.status == "On Hold")
        resolved_today = sum(1 for t in group_tickets if t.status == "Resolved" and t.resolved_at and t.resolved_at >= today_start)
        closed_today = sum(1 for t in group_tickets if t.status == "Closed" and t.closed_at and t.closed_at >= today_start)

        resolved_durations = [(t.resolved_at - t.created_at).total_seconds() / 60.0 for t in group_tickets if t.resolved_at and t.created_at and t.status in ["Resolved", "Closed"]]
        avg_res_time = round(sum(resolved_durations) / len(resolved_durations), 1) if resolved_durations else 0.0

        # Engineer Workload with Team Name and Last Assigned date
        workload_list: List[EngineerWorkload] = []
        for eng in team_engineers:
            eng_tickets = [t for t in scoped_tickets if t.assigned_to_id == eng.id]
            eng_open = sum(1 for t in eng_tickets if t.status not in ["Closed", "Cancelled"])
            eng_res_today = sum(1 for t in eng_tickets if t.status == "Resolved" and t.resolved_at and t.resolved_at >= today_start)
            eng_breached = sum(1 for t in eng_tickets if (t.resolution_breached or (t.resolution_sla_due and t.resolution_sla_due <= now_utc)) and t.status not in ["Resolved", "Closed", "Cancelled"])
            eng_resp_breached = sum(1 for t in eng_tickets if _is_resp_breached(t))
            eng_near_sla = sum(1 for t in eng_tickets if _check_near_sla(t))

            team_name_str = eng.assignment_group.name if eng.assignment_group else "General Team"

            # Last assigned timestamp
            sorted_eng_tickets = sorted(eng_tickets, key=lambda x: x.created_at or datetime.min, reverse=True)
            last_assigned_str = sorted_eng_tickets[0].created_at.isoformat() if sorted_eng_tickets and sorted_eng_tickets[0].created_at else None

            # Configured workload capacity limit (e.g. 10000)
            eng_grp = eng.assignment_group
            cap_limit = eng_grp.max_active_tickets if (eng_grp and eng_grp.max_active_tickets and eng_grp.max_active_tickets > 0) else 50
            eng_util = round((eng_open / cap_limit) * 100.0, 2) if cap_limit > 0 else 0.0

            workload_list.append(EngineerWorkload(
                engineer_id=eng.id,
                engineer_name=eng.full_name or eng.email,
                team_name=team_name_str,
                group_id=eng.assignment_group_id,
                open_tickets=eng_open,
                resolved_today=eng_res_today,
                sla_breached=eng_breached,
                response_sla_breached=eng_resp_breached,
                near_sla_count=eng_near_sla,
                last_assigned=last_assigned_str,
                capacity_limit=cap_limit,
                max_active_tickets=cap_limit,
                utilization_percentage=eng_util
            ))

        # Rank engineers by utilization percentage first, then active tickets, then name
        workload_list.sort(key=lambda w: (w.utilization_percentage or 0.0, w.open_tickets or 0, w.engineer_name or ""), reverse=True)

        # Recent Critical Incidents (P1, P2, Near SLA, SLA Breached - Max 10)
        critical_tickets = []
        for t in scoped_tickets:
            if t.status in ["Closed", "Cancelled"]:
                continue
            is_critical = (
                t.priority in ["P1 - Critical", "P2 - High"] or
                t.resolution_breached or
                t.response_breached or
                (t.resolution_sla_due and 0 < (t.resolution_sla_due - now_utc).total_seconds() <= 1800)
            )
            if is_critical:
                critical_tickets.append(t)

        critical_tickets.sort(key=lambda x: x.created_at or datetime.min, reverse=True)
        recent_critical = critical_tickets[:10]

        ticket_dicts = []
        for t in recent_critical:
            assigned_user = next((e for e in team_engineers if e.id == t.assigned_to_id), None)
            ticket_dicts.append({
                "id": str(t.id),
                "ticket_number": t.ticket_number,
                "title": t.title,
                "status": t.status,
                "priority": t.priority,
                "team_name": t.assigned_group or "General IT",
                "assigned_to_name": assigned_user.full_name if assigned_user else "Unassigned",
                "created_at": t.created_at.isoformat() if t.created_at else None,
                "resolution_sla_due": t.resolution_sla_due.isoformat() if t.resolution_sla_due else None,
                "resolution_breached": t.resolution_breached,
                "response_breached": t.response_breached,
            })

        # Ensure summary SLA breach metrics perfectly match teams breakdown sums
        matching_breakdown = [tb for tb in teams_breakdown_list if not group_id or group_id == "all" or str(tb.group_id) == group_id]
        final_resp_breached_count = sum(tb.response_sla_breached for tb in matching_breakdown)
        final_sla_breached_count = sum(tb.sla_breached for tb in matching_breakdown)

        # Compute bucketed dynamic sparklines for Manager Dashboard matching selected range
        trend_buckets = _build_trend_buckets(date_range, start_dt, end_dt, now_utc)
        mgr_day_ends = [b_end for _, _, _, b_end in trend_buckets]
        last_mgr_idx = max(0, len(mgr_day_ends) - 1)

        active_spark = []
        unassigned_spark = []
        in_progress_spark = []
        on_hold_spark = []
        resolved_spark = []

        for d_idx, d_end in enumerate(mgr_day_ends):
            def _is_active_mgr(t, target_end=d_end):
                if not t.created_at or t.created_at > target_end:
                    return False
                if t.status in ("Cancelled",):
                    return False
                if t.status in ("Closed",) and t.closed_at and t.closed_at <= target_end:
                    return False
                if target_end == now_utc and t.status in ("Closed",):
                    return False
                return True

            active_at_d = [t for t in group_tickets if _is_active_mgr(t, d_end)]
            active_spark.append(float(len(active_at_d)))

            if d_idx == last_mgr_idx:
                unassigned_spark.append(float(unassigned_count))
                in_progress_spark.append(float(in_progress_count))
                on_hold_spark.append(float(on_hold_count))
                resolved_spark.append(float(sum(1 for t in group_tickets if t.status == "Resolved")))
            else:
                def _was_unassigned_mgr(t, target_end=d_end):
                    if not t.assigned_to_id:
                        return True
                    ass_time = t.accepted_at or t.acknowledged_at or t.updated_at or t.created_at
                    return bool(ass_time and ass_time > target_end)

                def _was_in_progress_mgr(t, target_end=d_end):
                    if t.status not in ["In Progress", "Work In Progress", "Assigned", "Acknowledged"]:
                        return False
                    prog_time = t.accepted_at or t.updated_at or t.created_at
                    return bool(prog_time and prog_time <= target_end)

                def _was_on_hold_mgr(t, target_end=d_end):
                    if t.status not in ["On Hold", "Waiting for Customer", "Pending Customer", "Pending Vendor", "Pending"]:
                        return False
                    hold_time = t.updated_at or t.created_at
                    return bool(hold_time and hold_time <= target_end)

                unassigned_spark.append(float(sum(1 for t in active_at_d if _was_unassigned_mgr(t, d_end))))
                in_progress_spark.append(float(sum(1 for t in active_at_d if _was_in_progress_mgr(t, d_end))))
                on_hold_spark.append(float(sum(1 for t in active_at_d if _was_on_hold_mgr(t, d_end))))
                res_at_d = sum(
                    1 for t in group_tickets
                    if t.status == "Resolved" and (
                        (t.resolved_at and t.resolved_at <= d_end) or
                        (t.updated_at and t.updated_at <= d_end)
                    )
                )
                resolved_spark.append(float(res_at_d))

        mgr_sparklines = {
            "active_incidents": active_spark,
            "available_queue": unassigned_spark,
            "in_progress": in_progress_spark,
            "on_hold": on_hold_spark,
            "resolved": resolved_spark,
        }

        return ManagerDashboardMetrics(
            manager_id=manager.id,
            manager_name=manager.full_name or manager.email,
            total_team_members=len(team_engineers),
            open_tickets_count=open_count,
            unassigned_queue_count=unassigned_count,
            in_progress_count=in_progress_count,
            assigned_tickets_count=assigned_count,
            pending_customer_count=pending_cust_count,
            on_hold_count=on_hold_count,
            resolved_today_count=resolved_today,
            closed_today_count=closed_today,
            near_sla_breach_count=near_breach_count,
            response_sla_breached_count=final_resp_breached_count,
            sla_breached_count=final_sla_breached_count,
            avg_resolution_time_minutes=avg_res_time,
            selected_group_id=group_id or "all",
            managed_teams=managed_teams_options,
            teams_breakdown=teams_breakdown_list,
            engineer_workload=workload_list,
            team_tickets=ticket_dicts,
            avg_team_utilization=round(sum(w.utilization_percentage for w in workload_list) / len(workload_list), 2) if workload_list else 0.0,
            sparklines=mgr_sparklines
        )


    def assign_user_manager(
        self, db: Session, user_id: UUID, manager_id: Optional[UUID], assignment_group_id: Optional[UUID] = None, actor: User = None
    ) -> User:
        user = db.query(User).filter(User.id == user_id).first()
        if not user:
            raise HTTPException(status_code=404, detail="User not found")

        old_mgr_id = user.reports_to_user_id
        old_group_id = user.assignment_group_id

        if manager_id:
            mgr = db.query(User).filter(User.id == manager_id).first()
            if not mgr:
                raise HTTPException(status_code=404, detail="Reporting manager user not found")
            user.reports_to_user_id = manager_id
            user.manager_id = manager_id
        else:
            user.reports_to_user_id = None

        if assignment_group_id:
            grp = db.query(AssignmentGroup).filter(AssignmentGroup.id == assignment_group_id).first()
            if grp:
                user.assignment_group_id = assignment_group_id
                # Sync GroupMember table
                existing_gm = db.query(GroupMember).filter(GroupMember.user_id == user.id).first()
                if existing_gm:
                    existing_gm.group_id = assignment_group_id
                    db.add(existing_gm)
                else:
                    new_gm = GroupMember(user_id=user.id, group_id=assignment_group_id)
                    db.add(new_gm)

        db.add(user)

        # Audit Logging
        details_list = []
        if old_mgr_id != user.reports_to_user_id:
            new_mgr_name = mgr.full_name if manager_id and mgr else "None"
            details_list.append(f"Reporting Manager changed to {new_mgr_name}")
            db.add(AuditLog(
                action="MANAGER_CHANGED",
                entity_type="User",
                entity_id=user.id,
                actor_id=actor.id if actor else None,
                actor_email=actor.email if actor else "System",
                details=f"Assigned user {user.full_name or user.email} to Manager {new_mgr_name}."
            ))

        if old_group_id != user.assignment_group_id:
            new_grp_name = grp.name if assignment_group_id and grp else "None"
            details_list.append(f"Assignment Group changed to {new_grp_name}")
            db.add(AuditLog(
                action="ASSIGNMENT_GROUP_CHANGED",
                entity_type="User",
                entity_id=user.id,
                actor_id=actor.id if actor else None,
                actor_email=actor.email if actor else "System",
                details=f"Moved engineer {user.full_name or user.email} to group {new_grp_name}."
            ))

        db.commit()
        db.refresh(user)
        return user

hierarchy_service = HierarchyService()
