from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session
from typing import List, Optional
from uuid import UUID
from app.api.deps import get_db, get_current_active_user, require_role
from app.models.user import User
from app.models.assignment_group import AssignmentGroup
from app.modules.assignment_group.schemas import (
    AssignmentGroupCreate, AssignmentGroupUpdate, AssignmentGroupResponse,
    GroupMemberAdd, GroupMemberResponse, GroupMemberUserResponse
)
from app.modules.user_management.schemas import UserAdminResponse
from app.modules.assignment_group.service import assignment_group_service
from app.modules.assignment_group.repository import assignment_group_repo
from app.modules.assignment_group.hierarchy_service import hierarchy_service
from app.modules.assignment_group.hierarchy_schemas import (
    TeamMemberNode, GroupHierarchyResponse, ManagerDashboardMetrics
)

router = APIRouter()

# --- MANAGER & HIERARCHY ENDPOINTS ---

@router.get("/hierarchy/{id}", response_model=GroupHierarchyResponse)
def get_assignment_group_hierarchy(
    id: UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    """Get group hierarchy tree breakdown (Manager -> Direct Reports)."""
    grp = db.query(AssignmentGroup).filter(AssignmentGroup.id == id, AssignmentGroup.is_deleted == False).first()
    if not grp:
        raise HTTPException(status_code=404, detail="Assignment group not found")
    if current_user.customer_id and grp.customer_id != current_user.customer_id:
        raise HTTPException(status_code=404, detail="Assignment group not found")
    if current_user.msp_id and not current_user.is_superuser and grp.msp_id and grp.msp_id != current_user.msp_id:
        raise HTTPException(status_code=404, detail="Assignment group not found")
    return hierarchy_service.get_group_hierarchy(db, group_id=id)


def _build_groups_dto_batched(db: Session, groups: List[AssignmentGroup]) -> List[AssignmentGroupResponse]:
    if not groups:
        return []

    from collections import defaultdict
    from app.models.assignment_group import GroupManager, GroupMember
    from app.modules.assignment_group.schemas import GroupMemberUserResponse, GroupMemberResponse
    from app.models.customer import Customer
    from app.models.support_level import SupportLevel

    MANAGER_ROLES = {"manager", "msp_manager", "admin", "msp_admin", "customer_admin", "administrator", "incident_manager", "problem_manager"}

    group_ids = [g.id for g in groups]

    # 1. Batch query GroupManager for all groups
    all_managers = db.query(GroupManager).filter(
        GroupManager.group_id.in_(group_ids),
        GroupManager.is_deleted == False
    ).all()
    explicit_mgr_ids_by_group = defaultdict(set)
    for m in all_managers:
        explicit_mgr_ids_by_group[m.group_id].add(m.manager_id)

    # 2. Batch query GroupMember for all groups
    all_members = db.query(GroupMember).filter(
        GroupMember.group_id.in_(group_ids),
        GroupMember.is_deleted == False
    ).all()
    members_by_group = defaultdict(list)
    for mem in all_members:
        members_by_group[mem.group_id].append(mem)

    # 3. Batch query direct users assigned to any of these groups (both Incident and Problem groups)
    from sqlalchemy import or_
    all_direct_users = db.query(User).filter(
        or_(
            User.assignment_group_id.in_(group_ids),
            User.problem_assignment_group_id.in_(group_ids)
        ),
        User.is_active == True,
        User.is_deleted == False
    ).all()
    direct_users_by_group = defaultdict(list)
    direct_mgr_ids_by_group = defaultdict(set)
    for u in all_direct_users:
        if u.assignment_group_id and u.assignment_group_id in group_ids:
            direct_users_by_group[u.assignment_group_id].append(u)
            if (u.role or "").lower() in MANAGER_ROLES or getattr(u, "is_superuser", False):
                direct_mgr_ids_by_group[u.assignment_group_id].add(u.id)
        if getattr(u, "problem_assignment_group_id", None) and u.problem_assignment_group_id in group_ids:
            direct_users_by_group[u.problem_assignment_group_id].append(u)
            if (u.role or "").lower() in MANAGER_ROLES or getattr(u, "is_superuser", False):
                direct_mgr_ids_by_group[u.problem_assignment_group_id].add(u.id)

    # 4. Collect all required user IDs across all groups
    needed_user_ids = set()
    for g in groups:
        needed_user_ids.update(explicit_mgr_ids_by_group[g.id])
        needed_user_ids.update(direct_mgr_ids_by_group[g.id])
        for mem in members_by_group[g.id]:
            needed_user_ids.add(mem.user_id)
        for u in direct_users_by_group[g.id]:
            needed_user_ids.add(u.id)

    users_map = {}
    if needed_user_ids:
        users = db.query(User).filter(
            User.id.in_(list(needed_user_ids)),
            User.is_active == True,
            User.is_deleted == False
        ).all()
        users_map = {u.id: u for u in users}

    # 5. Batch query Customers for customer_name
    cust_ids = list({g.customer_id for g in groups if g.customer_id})
    cust_map = {}
    if cust_ids:
        customers = db.query(Customer.id, Customer.name).filter(Customer.id.in_(cust_ids)).all()
        cust_map = {c.id: c.name for c in customers}

    # 6. Batch preload SupportLevels
    sl_ids = list({g.support_level_id for g in groups if g.support_level_id})
    sl_map = {}
    if sl_ids:
        support_levels = db.query(SupportLevel).filter(SupportLevel.id.in_(sl_ids)).all()
        sl_map = {s.id: s for s in support_levels}

    # 7. Escalation target group names
    esc_target_ids = list({g.escalation_target_group_id for g in groups if g.escalation_target_group_id})
    esc_target_map = {}
    if esc_target_ids:
        esc_groups = db.query(AssignmentGroup.id, AssignmentGroup.name).filter(AssignmentGroup.id.in_(esc_target_ids)).all()
        esc_target_map = {eg.id: eg.name for eg in esc_groups}

    # Assemble responses in memory with zero further database round-trips
    results = []
    for grp in groups:
        # Managers
        all_mgr_ids = explicit_mgr_ids_by_group[grp.id] | direct_mgr_ids_by_group[grp.id]
        mgr_users = [users_map[uid] for uid in all_mgr_ids if uid in users_map]
        managers_dto = [
            GroupMemberUserResponse(
                id=u.id,
                email=u.email or "",
                full_name=u.full_name or u.email or "Manager",
                employee_id=getattr(u, "employee_id", None) or "",
                role=u.role or "manager",
                module_roles=getattr(u, "module_roles", []) or []
            )
            for u in mgr_users
        ]

        # Members
        seen_member_user_ids = set()
        members_dto = []
        leads_dto = []
        engineers_dto = []

        for mem in members_by_group[grp.id]:
            u = users_map.get(mem.user_id)
            if u:
                if u.id in seen_member_user_ids or u.id in all_mgr_ids:
                    continue
                seen_member_user_ids.add(u.id)
                u_dto = GroupMemberUserResponse(
                    id=u.id,
                    email=u.email or "",
                    full_name=u.full_name or u.email or "Engineer",
                    employee_id=getattr(u, "employee_id", None) or "",
                    role=u.role or "Engineer",
                    module_roles=getattr(u, "module_roles", []) or []
                )
                members_dto.append(GroupMemberResponse(
                    id=mem.id,
                    group_id=mem.group_id,
                    user_id=mem.user_id,
                    member_role=mem.member_role or "Engineer",
                    user=u_dto
                ))
                if mem.member_role in ["Team Lead", "Shift Lead", "Backup Lead"]:
                    leads_dto.append(u_dto)
                else:
                    engineers_dto.append(u_dto)

        for u in direct_users_by_group[grp.id]:
            if u.id not in seen_member_user_ids and u.id not in all_mgr_ids and (u.role or "").lower() not in MANAGER_ROLES:
                seen_member_user_ids.add(u.id)
                u_dto = GroupMemberUserResponse(
                    id=u.id,
                    email=u.email or "",
                    full_name=u.full_name or u.email or "Engineer",
                    employee_id=getattr(u, "employee_id", None) or "",
                    role=u.role or "Engineer",
                    module_roles=getattr(u, "module_roles", []) or []
                )
                members_dto.append(GroupMemberResponse(
                    id=u.id,
                    group_id=grp.id,
                    user_id=u.id,
                    member_role="Engineer",
                    user=u_dto
                ))
                engineers_dto.append(u_dto)

        sl_rel = sl_map.get(grp.support_level_id) if grp.support_level_id else getattr(grp, "support_level_rel", None)
        sl_code = sl_rel.level_code if sl_rel else (grp.support_level or "L1")
        sl_name = sl_rel.level_name if sl_rel else (grp.support_level or "L1")
        badge_color = sl_rel.badge_color if sl_rel else "#3B82F6"

        cust_name = cust_map.get(grp.customer_id) if grp.customer_id else None
        esc_target_name = esc_target_map.get(grp.escalation_target_group_id) if grp.escalation_target_group_id else None

        from datetime import datetime as dt_now
        import logging as _log_ag
        try:
            results.append(AssignmentGroupResponse(
                id=grp.id,
                name=grp.name or "Unnamed Group",
                module_type=grp.module_type or "incident",
                owner_type=getattr(grp, "owner_type", None) or ("CUSTOMER" if grp.customer_id else "MSP"),
                support_level=sl_code,
                support_level_id=grp.support_level_id,
                support_level_code=sl_code,
                support_level_name=sl_name,
                badge_color=badge_color,
                description=grp.description,
                assignment_method=grp.assignment_method or "Manual Claim",
                auto_assign_enabled=grp.auto_assign_enabled if grp.auto_assign_enabled is not None else True,
                max_active_tickets=grp.max_active_tickets or 50,
                business_hours=grp.business_hours or "24x7 Coverage",
                escalation_policy=grp.escalation_policy or "Standard Tiered Escalation",
                queue_policy=grp.queue_policy or "Standard Manual Queue",
                sla_policy=grp.sla_policy or "Default Enterprise SLA",
                is_active=grp.is_active if grp.is_active is not None else True,
                created_at=grp.created_at or dt_now.utcnow(),
                updated_at=grp.updated_at or dt_now.utcnow(),
                organization_id=grp.organization_id,
                customer_id=grp.customer_id,
                customer_name=cust_name,
                escalation_target_group_id=grp.escalation_target_group_id,
                escalation_sla_minutes=grp.escalation_sla_minutes or 240,
                escalation_target_group_name=esc_target_name,
                managers=managers_dto,
                members=members_dto,
                team_leads=leads_dto,
                engineers=engineers_dto
            ))
        except Exception as _dto_err:
            _log_ag.getLogger(__name__).warning(
                f"Skipping group {getattr(grp, 'id', '?')} in DTO build: {_dto_err}"
            )

    return results


def _build_group_dto(db: Session, grp: AssignmentGroup) -> Optional[AssignmentGroupResponse]:
    if not grp:
        return None
    res = _build_groups_dto_batched(db, [grp])
    return res[0] if res else None


# --- REGULAR ASSIGNMENT GROUP ENDPOINTS ---

@router.get("", response_model=List[AssignmentGroupResponse])
@router.get("/", response_model=List[AssignmentGroupResponse])
def get_assignment_groups(
    skip: int = 0,
    limit: int = 100,
    owner_type: Optional[str] = None,
    customer_id: Optional[UUID] = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    from app.api.tenant_scope import resolve_tenant_scope
    scope = resolve_tenant_scope(current_user, str(customer_id) if customer_id else None)

    if scope.is_customer_user:
        effective_customer_id = scope.customer_id
        effective_owner_type = "CUSTOMER"
    elif scope.scope_type == "SPECIFIC_CUSTOMER":
        effective_customer_id = scope.customer_id
        effective_owner_type = "CUSTOMER"
    elif scope.scope_type == "MSP_INTERNAL":
        effective_customer_id = None
        effective_owner_type = "MSP"
    elif owner_type == "CUSTOMER":
        effective_customer_id = customer_id
        effective_owner_type = "CUSTOMER"
    elif owner_type == "MSP":
        effective_customer_id = None
        effective_owner_type = "MSP"
    elif owner_type == "ALL" and (
        current_user.is_superuser
        or not current_user.customer_id
        or (getattr(current_user, "role", "") or "").lower() in ["admin", "administrator", "msp_admin"]
    ):
        effective_customer_id = None
        effective_owner_type = None
    else:
        # Default for MSP users: return strictly MSP groups (never leak customer groups into MSP scope)
        effective_customer_id = None
        effective_owner_type = "MSP"

    groups = assignment_group_service.list_groups(
        db,
        skip=skip,
        limit=limit,
        organization_id=current_user.organization_id,
        msp_id=current_user.msp_id,
        customer_id=effective_customer_id,
        owner_type=effective_owner_type
    )
    import logging
    _log = logging.getLogger(__name__)
    try:
        return _build_groups_dto_batched(db, groups)
    except Exception as e:
        _log.error(f"Error building assignment group DTOs batch: {e}", exc_info=True)
        # Per-group fallback so one bad record doesn't block the entire list
        fallback = []
        from datetime import datetime as _dt
        for g in groups:
            try:
                fallback.append(AssignmentGroupResponse(
                    id=g.id,
                    name=g.name or "Unnamed Group",
                    module_type=g.module_type or "incident",
                    owner_type=getattr(g, "owner_type", None) or "MSP",
                    support_level=g.support_level or "L1",
                    support_level_code=g.support_level or "L1",
                    support_level_name=g.support_level or "L1",
                    badge_color="#3B82F6",
                    description=g.description,
                    assignment_method=g.assignment_method or "Manual Claim",
                    auto_assign_enabled=g.auto_assign_enabled if g.auto_assign_enabled is not None else True,
                    max_active_tickets=g.max_active_tickets or 50,
                    business_hours=g.business_hours or "24x7 Coverage",
                    escalation_policy=g.escalation_policy or "Standard Tiered Escalation",
                    queue_policy=g.queue_policy or "Standard Manual Queue",
                    sla_policy=g.sla_policy or "Default Enterprise SLA",
                    is_active=g.is_active if g.is_active is not None else True,
                    created_at=g.created_at or _dt.utcnow(),
                    updated_at=g.updated_at or _dt.utcnow(),
                    organization_id=g.organization_id,
                    customer_id=g.customer_id,
                    escalation_target_group_id=g.escalation_target_group_id,
                    escalation_sla_minutes=g.escalation_sla_minutes or 240,
                    managers=[],
                    members=[],
                    team_leads=[],
                    engineers=[]
                ))
            except Exception as fe:
                _log.warning(f"Skipping group {getattr(g, 'id', '?')} in fallback: {fe}")
        return fallback


@router.post("", response_model=AssignmentGroupResponse, status_code=status.HTTP_201_CREATED)
@router.post("/", response_model=AssignmentGroupResponse, status_code=status.HTTP_201_CREATED)
def create_assignment_group(
    group_in: AssignmentGroupCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_role("admin", "Administrator"))
):
    """Create a new assignment group (Admin only)."""
    grp = assignment_group_service.create_group(
        db, group_in,
        organization_id=current_user.organization_id,
        msp_id=current_user.msp_id,
        customer_id=current_user.customer_id,
        user_id=current_user.id
    )

    try:
        from app.services.notification_engine import notification_engine, NotificationEvent
        notification_engine.dispatch_system_event(
            db,
            NotificationEvent.GROUP_CONFIG_UPDATED,
            actor_id=current_user.id,
            extra_context={"group_name": grp.name}
        )
    except Exception as e:
        pass

    return _build_group_dto(db, grp)


@router.get("/my-groups", response_model=List[AssignmentGroupResponse])
def get_my_assignment_groups(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    """Get assignment groups that the logged-in user belongs to (as a member or manager)."""
    user_role = (current_user.role or "").lower()
    is_admin = current_user.is_superuser or user_role in ["admin", "administrator", "msp_admin", "customer_admin", "super_admin"]
    if is_admin:
        query = db.query(AssignmentGroup).filter(AssignmentGroup.is_deleted == False)
        if current_user.customer_id:
            query = query.filter(AssignmentGroup.customer_id == current_user.customer_id)
        elif current_user.msp_id and not current_user.is_superuser:
            query = query.filter(AssignmentGroup.msp_id == current_user.msp_id)
        return _build_groups_dto_batched(db, query.all())

    # Managers only see groups they are authorized to manage
    managed_groups = hierarchy_service.get_managed_assignment_groups(db, current_user.id)
    is_manager = bool(managed_groups) or "manager" in user_role
    if is_manager and managed_groups:
        return _build_groups_dto_batched(db, managed_groups)

    # Agents only see groups they belong to and are authorized to access
    member_groups = assignment_group_repo.get_user_groups(db, current_user.id)
    if current_user.assignment_group_id:
        direct_ag = db.query(AssignmentGroup).filter(
            AssignmentGroup.id == current_user.assignment_group_id,
            AssignmentGroup.is_deleted == False
        ).first()
        if direct_ag and direct_ag.id not in [g.id for g in member_groups]:
            member_groups.append(direct_ag)
    combined = {g.id: g for g in member_groups if g and not g.is_deleted}
    if not combined:
        return []
    return _build_groups_dto_batched(db, list(combined.values()))


@router.get("/eligible-managers", response_model=List[GroupMemberUserResponse])
def get_eligible_managers(
    module_type: str = "incident",
    customer_id: Optional[UUID] = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    """List eligible group managers strictly filtered by module type (Incident vs Problem)."""
    from app.api.tenant_scope import resolve_tenant_scope
    scope = resolve_tenant_scope(current_user, str(customer_id) if customer_id else None)

    query = db.query(User).filter(
        User.is_active == True,
        User.is_deleted == False
    )
    if scope.customer_id:
        query = query.filter(User.customer_id == scope.customer_id)
        if scope.msp_id:
            query = query.filter(User.msp_id == scope.msp_id)
    elif not current_user.customer_id:
        if customer_id:
            query = query.filter(User.customer_id == customer_id)
        else:
            query = query.filter(User.customer_id.is_(None))
        if scope.msp_id:
            query = query.filter(User.msp_id == scope.msp_id)

    users = query.all()
    norm_mod = (module_type or "incident").lower().strip()

    eligible = []
    for u in users:
        r = (u.role or "").lower()
        mod_roles = [mr.lower() for mr in (u.module_roles or [])]
        is_eligible = False

        if norm_mod == "problem":
            # Problem groups strictly require Problem Manager role - admins excluded unless they hold problem_manager role
            if r == "problem_manager" or "problem_manager" in mod_roles:
                is_eligible = True
        elif norm_mod == "incident":
            if getattr(u, "is_superuser", False) or r in ("admin", "msp_admin", "administrator"):
                is_eligible = True
            elif r in ("incident_manager", "manager", "msp_manager") or "incident_manager" in mod_roles or "manager" in mod_roles:
                is_eligible = True
        elif norm_mod == "both":
            if r in ("incident_manager", "manager", "problem_manager") or any(m in mod_roles for m in ("incident_manager", "problem_manager")):
                is_eligible = True
            elif getattr(u, "is_superuser", False) or r in ("admin", "msp_admin", "administrator"):
                is_eligible = True

        if is_eligible:
            eligible.append(GroupMemberUserResponse(
                id=u.id,
                email=u.email,
                full_name=u.full_name or u.email,
                employee_id=getattr(u, "employee_id", None) or "",
                role=u.role,
                module_roles=u.module_roles or []
            ))

    return eligible


@router.get("/eligible-members", response_model=List[GroupMemberUserResponse])
def get_eligible_members(
    module_type: str = "incident",
    customer_id: Optional[UUID] = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    """List eligible group members/engineers strictly filtered by module type (Incident vs Problem)."""
    from app.api.tenant_scope import resolve_tenant_scope
    scope = resolve_tenant_scope(current_user, str(customer_id) if customer_id else None)

    query = db.query(User).filter(
        User.is_active == True,
        User.is_deleted == False
    )
    if scope.customer_id:
        query = query.filter(User.customer_id == scope.customer_id)
        if scope.msp_id:
            query = query.filter(User.msp_id == scope.msp_id)
    elif not current_user.customer_id:
        if customer_id:
            query = query.filter(User.customer_id == customer_id)
        else:
            query = query.filter(User.customer_id.is_(None))
        if scope.msp_id:
            query = query.filter(User.msp_id == scope.msp_id)

    users = query.all()
    norm_mod = (module_type or "incident").lower().strip()

    incident_agent_roles = {
        "incident_agent_l1", "incident_agent_l2", "incident_agent_l3",
        "agent", "l1_agent", "l2_engineer", "l3_engineer",
        "incident_manager", "manager"
    }
    problem_agent_roles = {
        "problem_agent_l1", "problem_agent_l2", "problem_agent_l3",
        "problem_agent"
    }

    eligible = []
    for u in users:
        r = (u.role or "").lower()
        mod_roles = {mr.lower() for mr in (u.module_roles or [])}
        is_eligible = False

        is_inc_agent = (
            r in incident_agent_roles or
            r.startswith("incident_agent_") or
            bool(mod_roles & incident_agent_roles) or
            any(mr.startswith("incident_agent_") for mr in mod_roles)
        )
        is_prob_agent = (
            r in problem_agent_roles or
            r.startswith("problem_agent_") or
            bool(mod_roles & problem_agent_roles) or
            any(mr.startswith("problem_agent_") for mr in mod_roles)
        )

        if norm_mod == "incident":
            if getattr(u, "is_superuser", False) or r in ("admin", "msp_admin", "administrator"):
                is_eligible = True
            elif is_inc_agent:
                is_eligible = True
        elif norm_mod == "problem":
            if is_prob_agent:
                is_eligible = True
        elif norm_mod == "both":
            if getattr(u, "is_superuser", False) or r in ("admin", "msp_admin", "administrator"):
                is_eligible = True
            elif is_inc_agent or is_prob_agent:
                is_eligible = True

        if is_eligible:
            eligible.append(GroupMemberUserResponse(
                id=u.id,
                email=u.email,
                full_name=u.full_name or u.email,
                employee_id=getattr(u, "employee_id", None) or "",
                role=u.role,
                module_roles=u.module_roles or []
            ))

    return eligible


@router.get("/{id}/active-work-count")
def get_group_active_work_count(
    id: UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    """Returns active incidents and active problems count for an assignment group."""
    from app.models.ticket import Ticket
    from app.models.problem import Problem
    from sqlalchemy import func

    active_incidents = db.query(Ticket).filter(
        Ticket.assignment_group_id == id,
        func.lower(Ticket.status).notin_(["resolved", "closed", "cancelled"]),
        Ticket.is_deleted == False
    ).count()

    active_problems = db.query(Problem).filter(
        Problem.assignment_group_id == id,
        func.lower(Problem.status).notin_(["resolved", "closed", "cancelled"]),
        Problem.is_deleted == False
    ).count()

    return {
        "active_incidents": active_incidents,
        "active_problems": active_problems
    }


@router.get("/{id}", response_model=AssignmentGroupResponse)
def get_assignment_group(
    id: UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    """Get details of a specific assignment group."""
    grp = assignment_group_service.get_group(
        db, id,
        organization_id=current_user.organization_id,
        msp_id=current_user.msp_id,
        customer_id=current_user.customer_id
    )
    return _build_group_dto(db, grp)


@router.put("/{id}", response_model=AssignmentGroupResponse)
def update_assignment_group(
    id: UUID,
    group_in: AssignmentGroupUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_role("admin", "Administrator"))
):
    """Update an assignment group config (Admin only)."""
    grp = assignment_group_service.update_group(
        db, id, group_in,
        organization_id=current_user.organization_id,
        msp_id=current_user.msp_id,
        customer_id=current_user.customer_id,
        user_id=current_user.id
    )
    return _build_group_dto(db, grp)


@router.delete("/{id}")
def delete_assignment_group(
    id: UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_role("admin", "Administrator"))
):
    """Delete an assignment group (Admin only)."""
    assignment_group_service.delete_group(
        db, id,
        organization_id=current_user.organization_id,
        msp_id=current_user.msp_id,
        customer_id=current_user.customer_id
    )
    return {
        "success": True,
        "message": "Assignment group deleted successfully",
        "data": {
            "id": str(id),
            "deleted": True
        }
    }


@router.get("/{id}/members", response_model=List[GroupMemberResponse])
def get_assignment_group_members(
    id: UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    """Get members of an assignment group."""
    grp = db.query(AssignmentGroup).filter(AssignmentGroup.id == id, AssignmentGroup.is_deleted == False).first()
    if not grp:
        raise HTTPException(status_code=404, detail="Assignment group not found")
    return _build_group_dto(db, grp).members


@router.post("/{id}/members", response_model=GroupMemberResponse, status_code=status.HTTP_201_CREATED)
def add_group_member(
    id: UUID,
    member_in: GroupMemberAdd,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_role("admin", "Administrator"))
):
    """Add a user into an assignment group (Admin only)."""
    return assignment_group_service.add_member(
        db, group_id=id, target_user_id=member_in.user_id, organization_id=current_user.organization_id,
        msp_id=current_user.msp_id, customer_id=current_user.customer_id
    )


@router.delete("/{id}/members/{user_id}")
def remove_group_member(
    id: UUID,
    user_id: UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_role("admin", "Administrator"))
):
    """Remove a user from an assignment group (Admin only)."""
    assignment_group_service.remove_member(
        db, group_id=id, target_user_id=user_id, organization_id=current_user.organization_id,
        msp_id=current_user.msp_id, customer_id=current_user.customer_id
    )
    return {
        "success": True,
        "message": "Group member removed successfully",
        "data": {
            "group_id": str(id),
            "user_id": str(user_id),
            "removed": True
        }
    }


@router.get("/{id}/users", response_model=List[UserAdminResponse])
def get_group_members(
    id: UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    """Get all user members of a specific assignment group."""
    users = assignment_group_service.get_group_members(
        db, id, organization_id=current_user.organization_id, current_user=current_user
    )
    result = []
    for u in users:
        group = assignment_group_repo.get_user_group(db, u.id)
        reports_to_name = None
        if u.reports_to_user_id:
            mgr = db.query(User).filter(User.id == u.reports_to_user_id).first()
            if mgr:
                reports_to_name = mgr.full_name or mgr.email

        result.append(UserAdminResponse(
            id=u.id,
            email=u.email,
            full_name=u.full_name,
            role=u.role,
            is_active=u.is_active,
            is_superuser=u.is_superuser,
            assignment_group_id=group.id if group else None,
            group_name=group.name if group else None,
            reports_to_user_id=u.reports_to_user_id,
            reports_to_name=reports_to_name
        ))
    return result
