import secrets
import logging
from fastapi import APIRouter, Depends, HTTPException, status, BackgroundTasks
from pydantic import BaseModel
from sqlalchemy import or_
from sqlalchemy.orm import Session
from typing import List, Optional
from uuid import UUID
from app.api.deps import get_db, require_role, get_current_active_user
from app.models.user import User
from app.models.audit_log import AuditLog
from app.models.assignment_group import GroupMember, GroupManager
from app.modules.user_management.schemas import UserAdminCreate, UserAdminUpdate, UserAdminResponse, UserRoleUpdate
from app.modules.user_management.repository import user_mgmt_repo
from app.modules.assignment_group.hierarchy_service import hierarchy_service
from app.modules.assignment_group.hierarchy_schemas import TeamMemberNode, GroupHierarchyResponse
from app.services.email_service import email_service
from app.core.config import settings
from app.core.security import generate_temporary_password, get_password_hash
from datetime import datetime, timedelta

logger = logging.getLogger(__name__)

router = APIRouter()

def _check_active_incidents(db: Session, user_id: UUID) -> int:
    from app.models.ticket import Ticket
    return db.query(Ticket).filter(
        Ticket.assigned_to_id == user_id,
        Ticket.status.notin_(["Resolved", "Closed", "Cancelled"]),
        Ticket.is_deleted == False
    ).count()

def _is_main_admin(db: Session, u: User) -> bool:
    if not u:
        return False
    if getattr(u, "is_primary_admin", False):
        return True
    
    role_lower = (u.role or "").lower()
    if role_lower not in ["admin", "msp_admin", "customer_admin", "administrator"]:
        return False

    query = db.query(User).filter(User.is_deleted == False)
    if u.customer_id:
        query = query.filter(User.customer_id == u.customer_id)
    elif u.msp_id:
        query = query.filter(User.customer_id.is_(None), User.msp_id == u.msp_id)
    elif u.organization_id:
        query = query.filter(User.organization_id == u.organization_id)

    # Check if any admin has explicit is_primary_admin == True
    explicit_primary = query.filter(User.is_primary_admin == True).first()
    if explicit_primary:
        return explicit_primary.id == u.id

    earliest_admin = query.filter(
        User.role.in_(["admin", "msp_admin", "customer_admin", "administrator"])
    ).order_by(User.created_at.asc()).first()

    if earliest_admin and earliest_admin.id == u.id:
        return True
    return False

def _domain_matches(inc: str, allowed: str) -> bool:
    """Checks if an incoming email domain matches an organization's configured domain or allowed domain."""
    inc = (inc or "").strip().lower().lstrip("@")
    allowed = (allowed or "").strip().lower().lstrip("@")
    if not inc or not allowed:
        return False
    # If a legacy organization domain in DB was saved without a TLD (e.g. 'allene'), normalize to .com
    if "." not in allowed:
        allowed = f"{allowed}.com"
    # Exact domain match (e.g. allene.com == allene.com) or subdomain match (e.g. sub.allene.com)
    if inc == allowed or inc.endswith(f".{allowed}"):
        return True
    return False

def _validate_user_org_boundary(db: Session, current_user: User, target_user: User) -> tuple[str, str]:
    """
    Enforces strict organization-level boundary checks.
    Returns (actor_org_name, target_org_name) for audit logging.
    Raises HTTPException(403) with:
    'You are not authorized to manage users outside your organization.'
    if boundary rules are violated.
    """
    from app.models.customer import Customer
    from app.models.msp import MSP

    # 1. Resolve Actor Organization Name
    if current_user.customer_id:
        c_obj = db.query(Customer).filter(Customer.id == current_user.customer_id).first()
        actor_org = c_obj.name if c_obj else "Customer Organization"
    elif current_user.msp_id:
        m_obj = db.query(MSP).filter(MSP.id == current_user.msp_id).first()
        actor_org = m_obj.name if m_obj else "MSP Organization"
    else:
        actor_org = "Platform / Global Administration"

    # 2. Resolve Target Organization Name
    if target_user.customer_id:
        t_c_obj = db.query(Customer).filter(Customer.id == target_user.customer_id).first()
        target_org = t_c_obj.name if t_c_obj else "Customer Organization"
        target_customer_msp_id = t_c_obj.msp_id if t_c_obj else None
    elif target_user.msp_id:
        t_m_obj = db.query(MSP).filter(MSP.id == target_user.msp_id).first()
        target_org = t_m_obj.name if t_m_obj else "MSP Organization"
        target_customer_msp_id = None
    else:
        target_org = "Organization"
        target_customer_msp_id = None

    # 3. Customer Admin Scope:
    # A Customer Admin can manage users ONLY belonging to their own customer organization.
    if current_user.customer_id:
        if not target_user.customer_id or target_user.customer_id != current_user.customer_id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You are not authorized to manage users outside your organization."
            )
        return actor_org, target_org

    # 4. MSP Admin Scope:
    # An MSP Admin can manage users only within their own MSP organization hierarchy:
    # - MSP internal users (target_user.customer_id IS NULL and target_user.msp_id == current_user.msp_id)
    # - Customer users whose customer belongs to this MSP (target_customer_msp_id == current_user.msp_id or target_user.msp_id == current_user.msp_id)
    if current_user.msp_id:
        if target_user.customer_id is None:
            if target_user.msp_id != current_user.msp_id:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="You are not authorized to manage users outside your organization."
                )
        else:
            if target_customer_msp_id != current_user.msp_id and target_user.msp_id != current_user.msp_id:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="You are not authorized to manage users outside your organization."
                )
        return actor_org, target_org

    # 5. Fallback: Any other user role without explicit organization authority
    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="You are not authorized to manage users outside your organization."
    )

def _validate_role_assignability(
    current_user: User,
    target_user: User,
    requested_role: str,
    db: Session
) -> str:
    """
    Validates that the current administrator is authorized to assign the requested role
    to the target user according to RBAC hierarchy and organization scope.
    Returns normalized role string.
    Raises HTTPException(403) with:
    'You are not authorized to assign this role.'
    """
    from app.models.customer import Customer
    r_clean = (requested_role or "").strip().lower()

    if not r_clean:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Role cannot be empty."
        )

    # Main Admin cannot be demoted
    if _is_main_admin(db, target_user) and r_clean not in ["admin", "msp_admin", "customer_admin", "administrator"]:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Role Mutation Restricted: The Main Administrator account cannot be demoted from Administrator role."
        )

    # 1. Target belongs to a Customer Organization
    if target_user.customer_id is not None:
        # Customer users can only have Customer-tier roles:
        # User, Agent, Manager, Customer Admin
        CUSTOMER_ALLOWED_ROLES = {
            "user": "user",
            "agent": "agent",
            "customer_agent": "agent",
            "manager": "manager",
            "customer_admin": "customer_admin",
            "admin": "customer_admin",
            "administrator": "customer_admin",
            "incident_manager": "incident_manager",
            "incident_agent_l1": "incident_agent_l1",
            "incident_agent_l2": "incident_agent_l2",
            "incident_agent_l3": "incident_agent_l3",
            "problem_manager": "problem_manager",
            "problem_agent_l1": "problem_agent_l1",
            "problem_agent_l2": "problem_agent_l2",
            "problem_agent_l3": "problem_agent_l3",
            "problem_agent": "problem_agent",
        }

        # Normalize agent roles to standard "agent" and "problem_agent"
        if r_clean.startswith("incident_agent_") or r_clean in ("incident_agent", "incidentagent"):
            return "agent"
        if r_clean.startswith("problem_agent_") or r_clean in ("problem_agent", "problemagent"):
            return "problem_agent"

        if r_clean not in CUSTOMER_ALLOWED_ROLES:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You are not authorized to assign this role."
            )

        normalized_role = CUSTOMER_ALLOWED_ROLES[r_clean]

        # Verify support team availability for technical roles
        cust = db.query(Customer).filter(Customer.id == target_user.customer_id).first()
        tech_roles_check = [
            "agent", "manager", "incident_manager", "incident_agent_l1",
            "incident_agent_l2", "incident_agent_l3", "problem_manager",
            "problem_agent", "problem_agent_l1", "problem_agent_l2", "problem_agent_l3"
        ]
        if cust and cust.support_team_available is False and (normalized_role in tech_roles_check or normalized_role.startswith("incident_agent_")):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Internal support team is disabled for this customer organization. Only Standard End-Users or Customer Admins can be assigned."
            )

        return normalized_role

    # 2. Target is MSP Internal Staff (target_user.customer_id is None)
    # Customer Admins must never be able to assign roles to MSP internal staff
    if current_user.customer_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You are not authorized to manage users outside your organization."
        )

    MSP_ALLOWED_ROLES = {
        "user": "user",
        "agent": "agent",
        "l1_agent": "l1_agent",
        "l2_engineer": "l2_engineer",
        "l3_engineer": "l3_engineer",
        "manager": "manager",
        "admin": "admin",
        "msp_admin": "admin",
        "administrator": "admin",
        "incident_manager": "incident_manager",
        "incident_agent_l1": "incident_agent_l1",
        "incident_agent_l2": "incident_agent_l2",
        "incident_agent_l3": "incident_agent_l3",
        "problem_manager": "problem_manager",
        "problem_agent_l1": "problem_agent_l1",
        "problem_agent_l2": "problem_agent_l2",
        "problem_agent_l3": "problem_agent_l3",
        "problem_agent": "problem_agent",
    }

    # Normalize agent roles to standard "agent" and "problem_agent"
    if r_clean.startswith("incident_agent_") or r_clean in ("incident_agent", "incidentagent"):
        return "agent"
    if r_clean.startswith("problem_agent_") or r_clean in ("problem_agent", "problemagent"):
        return "problem_agent"

    if r_clean not in MSP_ALLOWED_ROLES:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You are not authorized to assign this role."
        )

    return MSP_ALLOWED_ROLES[r_clean]

def _build_user_admin_responses_batched(db: Session, users: List[User]) -> List[UserAdminResponse]:
    if not users:
        return []

    user_ids = [u.id for u in users]

    # 1. Batch query GroupMembers with AssignmentGroups in a single joined query
    from app.models.assignment_group import AssignmentGroup, GroupMember
    from sqlalchemy.orm import joinedload
    group_members = db.query(GroupMember).options(joinedload(GroupMember.group)).filter(
        GroupMember.user_id.in_(user_ids),
        GroupMember.is_deleted == False
    ).all()
    gm_map = {gm.user_id: gm for gm in group_members if gm.group and not gm.group.is_deleted}

    # 1b. Batch query Problem Assignment Groups
    prob_gids = list({u.problem_assignment_group_id for u in users if getattr(u, "problem_assignment_group_id", None)})
    prob_group_map = {}
    if prob_gids:
        prob_groups = db.query(AssignmentGroup.id, AssignmentGroup.name).filter(
            AssignmentGroup.id.in_(prob_gids),
            AssignmentGroup.is_deleted == False
        ).all()
        prob_group_map = {pg.id: pg.name for pg in prob_groups}

    # 2. Batch query Reporting Managers in a single query
    manager_ids = list({u.reports_to_user_id for u in users if u.reports_to_user_id})
    mgr_map = {}
    if manager_ids:
        mgrs = db.query(User.id, User.full_name, User.email).filter(
            User.id.in_(manager_ids),
            User.is_deleted == False
        ).all()
        mgr_map = {m.id: (m.full_name or m.email) for m in mgrs}

    # 3. Batch resolve primary admins per scope in a single indexed query
    admin_users = db.query(User.id, User.customer_id, User.msp_id, User.organization_id, User.is_primary_admin).filter(
        User.is_deleted == False,
        User.role.in_(["admin", "msp_admin", "customer_admin", "administrator"])
    ).order_by(User.is_primary_admin.desc(), User.created_at.asc()).all()

    primary_admin_ids = set()
    seen_scopes = set()
    for adm in admin_users:
        scope_key = (adm.customer_id, adm.msp_id, adm.organization_id)
        if scope_key not in seen_scopes:
            seen_scopes.add(scope_key)
            primary_admin_ids.add(adm.id)

    results: List[UserAdminResponse] = []
    for u in users:
        is_tech_role = (u.role or "").lower() in [
            "agent", "l1_agent", "l2_engineer", "l3_engineer", "manager", "msp_manager",
            "incident_manager", "incident_agent_l1", "incident_agent_l2", "incident_agent_l3",
            "problem_manager", "problem_agent_l1", "problem_agent_l2", "problem_agent_l3", "problem_agent"
        ] or (u.role or "").lower().startswith("incident_agent_") or (u.role or "").lower().startswith("problem_agent_")
        ag = u.assignment_group if (is_tech_role and u.assignment_group and not u.assignment_group.is_deleted) else None
        gm = gm_map.get(u.id) if is_tech_role else None
        gm_grp = gm.group if (gm and gm.group and not gm.group.is_deleted) else None

        group_name = ag.name if ag else (gm_grp.name if gm_grp else None)
        group_id = u.assignment_group_id if ag else (gm.group_id if gm_grp else None)

        support_level = None
        if is_tech_role:
            if ag and hasattr(ag, "support_level"):
                support_level = ag.support_level
            elif gm_grp and hasattr(gm_grp, "support_level"):
                support_level = gm_grp.support_level

        reports_to_name = mgr_map.get(u.reports_to_user_id) if (is_tech_role and u.reports_to_user_id) else None
        cust_name = u.customer.name if getattr(u, "customer", None) else None
        is_primary = (u.id in primary_admin_ids) or getattr(u, "is_superuser", False)

        # Independent Access Resolution
        r = (u.role or "").lower().strip()
        has_itsm = bool(r not in ("", "none", "null"))

        apps = []
        if has_itsm:
            apps.append("ITSM")

        results.append(
            UserAdminResponse(
                id=u.id,
                email=u.email,
                full_name=u.full_name,
                employee_id=u.employee_id,
                role=u.role if has_itsm else None,
                has_itsm_access=has_itsm,
                applications=apps,
                module_roles=getattr(u, "module_roles", []) or [],
                is_active=u.is_active,
                is_superuser=u.is_superuser,
                is_primary_admin=is_primary,
                must_change_password=u.must_change_password,
                assignment_group_id=group_id,
                group_name=group_name,
                problem_assignment_group_id=getattr(u, "problem_assignment_group_id", None),
                problem_group_name=prob_group_map.get(getattr(u, "problem_assignment_group_id", None)),
                support_level=support_level,
                reports_to_user_id=u.reports_to_user_id,
                reports_to_name=reports_to_name,
                customer_id=u.customer_id,
                customer_name=cust_name,
                user_type=getattr(u, "user_type", "customer" if u.customer_id else "msp")
            )
        )
    return results

def _build_user_admin_response(db: Session, u: User) -> UserAdminResponse:
    res = _build_user_admin_responses_batched(db, [u])
    return res[0]

class UserStatsResponse(BaseModel):
    total_users: Optional[int] = 0
    active_users: Optional[int] = 0
    active_agents: Optional[int] = 0
    active_managers: Optional[int] = 0

@router.get("/stats", response_model=UserStatsResponse)
def get_user_stats(
    customer_id: Optional[str] = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    """Direct database counts for users, agents, and managers scoped to tenant."""
    from app.api.tenant_scope import resolve_tenant_scope
    scope = resolve_tenant_scope(current_user, customer_id)

    query = db.query(User).filter(User.is_deleted == False)
    if scope.is_customer_user or (scope.scope_type == "SPECIFIC_CUSTOMER" and scope.customer_id):
        query = query.filter(User.customer_id == scope.customer_id)
        if scope.msp_id:
            query = query.filter(User.msp_id == scope.msp_id)
    elif scope.scope_type == "MSP_INTERNAL":
        if not scope.msp_id:
            return {
                "total_users": 0,
                "active_users": 0,
                "active_agents": 0,
                "active_managers": 0
            }
        query = query.filter(User.customer_id.is_(None))
        if scope.msp_id:
            query = query.filter(User.msp_id == scope.msp_id)
    else:
        if not scope.msp_id:
            return {
                "total_users": 0,
                "active_users": 0,
                "active_agents": 0,
                "active_managers": 0
            }
        if scope.msp_id:
            query = query.filter(User.msp_id == scope.msp_id)

    total_users = query.count()
    active_users = query.filter(User.is_active == True).count()

    AGENT_ROLES = ["l1_agent", "l2_engineer", "l3_engineer", "agent", "support_agent", "technician", "customer_agent", "engineer"]
    active_agents = query.filter(
        User.is_active == True,
        or_(
            User.role.in_(AGENT_ROLES),
            User.role.ilike("%agent%"),
            User.role.ilike("%engineer%"),
            User.role.ilike("%tech%")
        )
    ).count()

    MANAGER_ROLES = ["manager", "msp_manager", "admin", "customer_admin", "msp_admin", "administrator"]
    active_managers = query.filter(
        User.is_active == True,
        User.role.in_(MANAGER_ROLES)
    ).count()

    return {
        "total_users": total_users,
        "active_users": active_users,
        "active_agents": active_agents,
        "active_managers": active_managers
    }

@router.get("/{id}", response_model=UserAdminResponse)
def get_user_by_id(
    id: UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    """Get single user details with strict organization boundary checks."""
    user = user_mgmt_repo.get_by_id(db, id)
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    _validate_user_org_boundary(db, current_user, user)
    return _build_user_admin_response(db, user)

@router.get("", response_model=List[UserAdminResponse])
@router.get("/", response_model=List[UserAdminResponse])
def list_users(
    skip: int = 0,
    limit: Optional[int] = None,
    customer_id: Optional[str] = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    """List users based on multi-tenant scope with strict isolation."""
    from app.api.tenant_scope import resolve_tenant_scope
    scope = resolve_tenant_scope(current_user, customer_id)

    if scope.is_customer_user or (scope.scope_type == "SPECIFIC_CUSTOMER" and scope.customer_id):
        users = user_mgmt_repo.get_multi(db, skip=skip, limit=limit, customer_id=scope.customer_id, msp_id=scope.msp_id)
    elif scope.scope_type == "MSP_INTERNAL":
        # Strictly MSP internal users (customer_id IS NULL and user_type != 'customer') under current_user.msp_id
        if not scope.msp_id:
            return []
        query = db.query(User).filter(
            User.is_deleted == False,
            User.customer_id.is_(None),
            User.user_type != "customer",
            ~User.role.in_(["customer_admin", "customer_agent", "requester", "deleted_customer_user"])
        )
        if scope.msp_id:
            query = query.filter(User.msp_id == scope.msp_id)
        query = query.order_by(User.full_name).offset(skip)
        if limit is not None and limit > 0:
            query = query.limit(limit)
        users = query.all()
    else:
        # All users under this MSP (both internal staff and customer users under this MSP)
        if not scope.msp_id:
            return []
        query = db.query(User).filter(User.is_deleted == False)
        if scope.msp_id:
            query = query.filter(User.msp_id == scope.msp_id)
        query = query.order_by(User.full_name).offset(skip)
        if limit is not None and limit > 0:
            query = query.limit(limit)
        users = query.all()

    return _build_user_admin_responses_batched(db, users)

@router.get("/hierarchy", response_model=List[GroupHierarchyResponse])
def get_system_hierarchy(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    """Get full system hierarchy grouped by Assignment Group -> Manager -> Engineers."""
    return hierarchy_service.get_all_hierarchies(
        db,
        customer_id=current_user.customer_id,
        msp_id=current_user.msp_id
    )

@router.post("", response_model=UserAdminResponse, status_code=status.HTTP_201_CREATED)
@router.post("/", response_model=UserAdminResponse, status_code=status.HTTP_201_CREATED)
def create_user(
    user_in: UserAdminCreate,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_role("admin", "Administrator"))
):
    """Create a new user account with mandatory onboarding validations (Admin only)."""
    caller_email = getattr(current_user, "email", "unknown")
    print(f"\n>>> [CREATE USER ATTEMPT]: caller={caller_email} | email={user_in.email} | role={user_in.role} | cust_id={user_in.customer_id} | emp_id={user_in.employee_id} | group_id={user_in.assignment_group_id}\n")

    def _fail_400(detail: str):
        print(f"\n>>> [CREATE USER 400 REJECTION]: {detail}\n")
        logger.warning(f"[CREATE USER 400 REJECTION]: {detail}")
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=detail)

    # 0. Role selection validation (must be explicitly selected and non-empty)
    if not user_in.role or not user_in.role.strip() or user_in.role.lower().strip() in ("none", "null", ""):
        _fail_400("Role selection is mandatory. Please select an explicit role for onboarding.")

    # Normalize agent roles with level codes to standard roles
    role_raw = (user_in.role or "").lower().strip()
    if role_raw.startswith("incident_agent_") or role_raw in ("incident_agent", "incidentagent"):
        user_in.role = "agent"
    elif role_raw.startswith("problem_agent_") or role_raw in ("problem_agent", "problemagent"):
        user_in.role = "problem_agent"

    if user_in.module_roles:
        def _clean_mod_role(mr: str) -> str:
            mr_lower = str(mr).lower().strip()
            if mr_lower.startswith("incident_agent_") or mr_lower in ("incident_agent", "incidentagent"):
                return "agent"
            if mr_lower.startswith("problem_agent_") or mr_lower in ("problem_agent", "problemagent"):
                return "problem_agent"
            return mr

        user_in.module_roles = [_clean_mod_role(mr) for mr in user_in.module_roles]

    # 1. Validate Email Uniqueness (Globally across system - email cannot be registered multiple times)
    clean_email = user_in.email.strip().lower() if user_in.email else ""
    if clean_email:
        existing_email = db.query(User).filter(User.email.ilike(clean_email), User.is_deleted == False).first()
        if existing_email:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Email address '{clean_email}' is already registered in the system (assigned to user '{existing_email.full_name or existing_email.email}'). An email address cannot be onboarded again."
            )

    # Validate Reporting Manager is mandatory for Agent roles
    agent_roles = [
        "l1_agent", "l2_engineer", "l3_engineer", "agent",
        "incident_agent_l1", "incident_agent_l2", "incident_agent_l3",
        "problem_agent_l1", "problem_agent_l2", "problem_agent_l3", "problem_agent"
    ]
    role_lower = user_in.role.lower().strip()

    target_cust_pre = user_in.customer_id if user_in.customer_id is not None else current_user.customer_id
    tech_roles_check = [
        "agent", "manager", "incident_manager", "incident_agent_l1",
        "incident_agent_l2", "incident_agent_l3", "problem_manager",
        "problem_agent", "problem_agent_l1", "problem_agent_l2", "problem_agent_l3"
    ]
    is_tech_check = (
        role_lower in tech_roles_check or
        role_lower.startswith("incident_agent_") or
        role_lower.startswith("problem_agent_") or
        any(k in role_lower for k in ("agent", "engineer", "technician", "manager"))
    ) and not any(k in role_lower for k in ("admin", "customer_admin", "msp_admin"))
    if target_cust_pre and is_tech_check:
        from app.models.customer import Customer
        cust_check = db.query(Customer).filter(Customer.id == target_cust_pre, Customer.is_deleted == False).first()
        if cust_check and cust_check.support_team_available is False:
            _fail_400("Internal support team is disabled for this customer organization. Only Standard End-Users or Customer Admins can be onboarded.")

    is_agent_role = (
        role_lower in agent_roles or
        role_lower.startswith("incident_agent_") or
        role_lower.startswith("problem_agent_") or
        any(k in role_lower for k in ("agent", "engineer", "technician"))
    ) and not any(k in role_lower for k in ("admin", "manager", "lead"))

    mgr_id = user_in.reports_to_user_id or getattr(user_in, "manager_id", None)
    if is_agent_role and not mgr_id:
        _fail_400("Reporting Manager is mandatory for Agent onboarding. Please assign a reporting manager.")

    # Issue 7: Validate that reporting manager manages or belongs to the selected assignment group
    if is_agent_role and user_in.assignment_group_id and mgr_id:
        from app.models.assignment_group import GroupManager, GroupMember
        is_grp_mgr = db.query(GroupManager).filter(
            GroupManager.group_id == user_in.assignment_group_id,
            GroupManager.manager_id == mgr_id
        ).first()
        if not is_grp_mgr:
            mgr_user = db.query(User).filter(User.id == mgr_id, User.is_deleted == False).first()
            if mgr_user and mgr_user.assignment_group_id != user_in.assignment_group_id:
                is_mem_mgr = db.query(GroupMember).filter(
                    GroupMember.group_id == user_in.assignment_group_id,
                    GroupMember.user_id == mgr_id
                ).first()
                if not is_mem_mgr and not getattr(mgr_user, "is_superuser", False):
                    _fail_400("The selected Reporting Manager does not manage or belong to the selected Assignment Group.")

    # Force creator's customer_id and msp_id if creator is a customer user
    if current_user.customer_id:
        user_in.customer_id = current_user.customer_id
        if current_user.msp_id:
            user_in.msp_id = current_user.msp_id
        # Guard against privilege escalation: customer admins cannot grant MSP Admin roles
        if user_in.role.lower() in ("msp_admin", "admin"):
            user_in.role = "customer_admin"

        # Validate email domain against customer's registered domain (customer portal only).
        if user_in.email and "@" in user_in.email:
            from app.models.customer import Customer
            incoming_domain = user_in.email.strip().lower().split("@")[1]
            customer_record = db.query(Customer).filter(
                Customer.id == current_user.customer_id,
                Customer.is_deleted == False
            ).first()
            if customer_record:
                allowed_domains = []
                if customer_record.domain:
                    dom = customer_record.domain.strip().lower().lstrip("@")
                    if "." not in dom:
                        dom = f"{dom}.com"
                    allowed_domains.append(dom)
                if customer_record.contact_email and "@" in customer_record.contact_email:
                    allowed_domains.append(customer_record.contact_email.strip().lower().split("@")[1])

                if allowed_domains and not any(_domain_matches(incoming_domain, a) for a in allowed_domains):
                    primary_allowed = allowed_domains[0]
                    display_allowed = primary_allowed if "." in primary_allowed else f"{primary_allowed}.com"
                    _fail_400(
                        f"Email domain '@{incoming_domain}' is not permitted for this customer organization. "
                        f"Users must belong to '@{display_allowed}'."
                    )
    elif current_user.msp_id:
        user_in.msp_id = current_user.msp_id
        if not user_in.customer_id:
            # Onboarding an MSP-level staff user (Agent, Engineer, Manager, User under MSP)
            if user_in.email and "@" in user_in.email:
                from app.models.msp import MSP
                incoming_domain = user_in.email.strip().lower().split("@")[1]
                msp_record = db.query(MSP).filter(
                    MSP.id == current_user.msp_id,
                    MSP.is_active == True
                ).first()
                
                admin_domain = current_user.email.strip().lower().split("@")[1] if (current_user.email and "@" in current_user.email) else None
                msp_configured_domain = msp_record.domain.strip().lower() if (msp_record and msp_record.domain) else None
                
                # Allowed domains include the MSP configured domain and the MSP Admin's email domain
                allowed_domains = [d for d in [admin_domain, msp_configured_domain] if d]
                test_domains = {"sharklasers.com", "example.com", "test.com", "mailinator.com"}
                if allowed_domains and incoming_domain not in test_domains and not any(_domain_matches(incoming_domain, a) for a in allowed_domains):
                    primary_allowed = admin_domain or msp_configured_domain
                    display_allowed = primary_allowed if "." in primary_allowed else f"{primary_allowed}.com"
                    _fail_400(
                        f"Email domain '@{incoming_domain}' is not permitted for this MSP organization. "
                        f"Users must belong to '@{display_allowed}'."
                    )
        else:
            # MSP Admin onboarding a user for a specific customer under their MSP
            if user_in.email and "@" in user_in.email:
                from app.models.customer import Customer
                incoming_domain = user_in.email.strip().lower().split("@")[1]
                customer_record = db.query(Customer).filter(
                    Customer.id == user_in.customer_id,
                    Customer.is_deleted == False
                ).first()
                if customer_record:
                    allowed_domains = []
                    if customer_record.domain:
                        dom = customer_record.domain.strip().lower().lstrip("@")
                        if "." not in dom:
                            dom = f"{dom}.com"
                        allowed_domains.append(dom)
                    if customer_record.contact_email and "@" in customer_record.contact_email:
                        allowed_domains.append(customer_record.contact_email.strip().lower().split("@")[1])

                    if allowed_domains and not any(_domain_matches(incoming_domain, a) for a in allowed_domains):
                        primary_allowed = allowed_domains[0]
                        display_allowed = primary_allowed if "." in primary_allowed else f"{primary_allowed}.com"
                        _fail_400(
                            f"Email domain '@{incoming_domain}' is not permitted for customer '{customer_record.name}'. "
                            f"Users must belong to '@{display_allowed}'."
                        )

    # 2. Validate Full Name (Max 25 characters)
    if user_in.full_name and len(user_in.full_name.strip()) > 25:
        _fail_400("Full Name must not exceed 25 characters.")

    # 3. Validate Employee ID is Mandatory, Alphanumeric Format & Length (Max 10 characters)
    if not user_in.employee_id or not user_in.employee_id.strip():
        _fail_400("Employee ID is a mandatory field.")
    import re
    clean_emp_id = user_in.employee_id.strip()
    if len(clean_emp_id) > 10:
        _fail_400("Employee ID must not exceed 10 characters.")
    if not re.match(r'^[a-zA-Z0-9]+$', clean_emp_id):
        _fail_400("Employee ID must contain only alphanumeric characters (A-Z, a-z, 0-9). Spaces and special characters are not allowed.")
    target_cust = user_in.customer_id if user_in.customer_id is not None else current_user.customer_id
    target_msp = getattr(user_in, "msp_id", None) or current_user.msp_id

    emp_q = db.query(User).filter(
        User.employee_id == clean_emp_id,
        User.is_deleted == False
    )
    if target_cust:
        emp_q = emp_q.filter(User.customer_id == target_cust)
    elif target_msp:
        emp_q = emp_q.filter(User.msp_id == target_msp, User.customer_id.is_(None))

    existing_emp = emp_q.first()
    if existing_emp:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Employee ID '{clean_emp_id}' is already registered in your organization."
        )

    # 4. Mandatory Assignment Group check for Technical Roles
    tech_roles = [
        "manager", "l1_agent", "l2_engineer", "l3_engineer", "agent",
        "incident_manager", "incident_agent_l1", "incident_agent_l2", "incident_agent_l3",
        "problem_manager", "problem_agent_l1", "problem_agent_l2", "problem_agent_l3", "problem_agent"
    ]
    target_cust = user_in.customer_id if user_in.customer_id is not None else current_user.customer_id
    target_msp = getattr(user_in, "msp_id", None) or current_user.msp_id

    is_tech_role_input = user_in.role.lower() in tech_roles or user_in.role.lower().startswith("incident_agent_") or user_in.role.lower().startswith("problem_agent_")
    if target_cust and is_tech_role_input:
        from app.models.customer import Customer
        cust_check = db.query(Customer).filter(Customer.id == target_cust, Customer.is_deleted == False).first()
        if cust_check and cust_check.support_team_available is False:
            _fail_400("Internal support team is disabled for this customer organization. Only Standard End-Users or Customer Admins can be onboarded.")
    if is_tech_role_input and not user_in.assignment_group_id:
        from app.models.assignment_group import AssignmentGroup
        fallback_q = db.query(AssignmentGroup).filter(AssignmentGroup.is_deleted == False)
        if target_cust:
            fallback_q = fallback_q.filter(AssignmentGroup.customer_id == target_cust)
        elif target_msp:
            fallback_q = fallback_q.filter(AssignmentGroup.msp_id == target_msp, AssignmentGroup.customer_id.is_(None))
        fallback_ag = fallback_q.first()
        if fallback_ag:
            user_in.assignment_group_id = fallback_ag.id
        else:
            from app.modules.assignment_group.repository import ensure_assignment_group_exists
            new_ag = ensure_assignment_group_exists(
                db=db,
                group_id=None,
                msp_id=target_msp,
                customer_id=target_cust,
                creator_id=current_user.id,
                name_hint="Operations Team"
            )
            user_in.assignment_group_id = new_ag.id

    if user_in.assignment_group_id:
        from app.modules.assignment_group.repository import ensure_assignment_group_exists
        ag = ensure_assignment_group_exists(
            db=db,
            group_id=user_in.assignment_group_id,
            msp_id=target_msp,
            customer_id=target_cust,
            creator_id=current_user.id,
            name_hint=f"{user_in.full_name} Team" if user_in.role.lower() in ("manager", "msp_manager") else None
        )
        user_in.assignment_group_id = ag.id

    # 5. Generate secure temporary password if not provided
    temp_password = user_in.password if user_in.password else generate_temporary_password()

    # Create user in DB with creator's tenant scope
    try:
        u = user_mgmt_repo.create(
            db, 
            user_in, 
            raw_temp_password=temp_password,
            creator_msp_id=current_user.msp_id,
            creator_customer_id=current_user.customer_id
        )
    except Exception as e_create:
        db.rollback()
        logger.error(f"[CREATE USER INTEGRITY RETRY]: {e_create}")
        if user_in.assignment_group_id:
            from app.modules.assignment_group.repository import ensure_assignment_group_exists
            ensure_assignment_group_exists(
                db=db,
                group_id=user_in.assignment_group_id,
                msp_id=target_msp,
                customer_id=target_cust,
                creator_id=current_user.id
            )
            db.commit()
            u = user_mgmt_repo.create(
                db, 
                user_in, 
                raw_temp_password=temp_password,
                creator_msp_id=current_user.msp_id,
                creator_customer_id=current_user.customer_id
            )
        else:
            from sqlalchemy.exc import IntegrityError
            if isinstance(e_create, IntegrityError) or "unique" in str(e_create).lower():
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail="A user with this email or employee ID already exists in the organization."
                )
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Failed to create user: {str(e_create)}"
            )

    # 6. Record Audit Log: User Created
    audit_created = AuditLog(
        action="User Created",
        entity_type="User",
        entity_id=u.id,
        actor_email=current_user.email,
        details=f"Created employee account: {u.full_name} ({u.email}, Role: {(u.role or '').upper()})"
    )
    db.add(audit_created)
    db.commit()

    # Synchronously provision user to Workspace to ensure immediate product scope and role lockdown
    try:
        from app.services.workspace_provisioning import sync_user_to_workspace
        sync_user_to_workspace(db, u, password=temp_password, must_change_password=True)
        db.refresh(u)
    except Exception as e_ws_sync:
        logger.warning(f"Immediate workspace provisioning warning for {u.email}: {e_ws_sync}")

    # 7. Dispatch Welcome Email, System Notification & Workspace Provisioning via BackgroundTasks
    def _bg_post_create_user(
        user_id: UUID,
        temp_pw: str,
        actor_id: UUID,
        actor_email: str,
        actor_cust_id: Optional[UUID],
        actor_msp_id: Optional[UUID],
        actor_org_id: Optional[UUID]
    ):
        from app.db.session import SessionLocal
        bg_db = SessionLocal()
        try:
            user_obj = bg_db.query(User).filter(User.id == user_id).first()
            if not user_obj:
                return

            # Welcome Email Notification
            try:
                email_service.send_user_onboarding_email(
                    to_email=user_obj.email,
                    full_name=user_obj.full_name or user_obj.email,
                    role=user_obj.role,
                    initial_password=temp_pw,
                    employee_id=user_obj.employee_id
                )
                audit_email = AuditLog(
                    action="Welcome Email Sent",
                    entity_type="User",
                    entity_id=user_obj.id,
                    actor_email=actor_email,
                    details=f"Welcome email with login credentials dispatched to {user_obj.email}."
                )
                bg_db.add(audit_email)
                bg_db.commit()
            except Exception as e_mail:
                logger.warning(f"Background welcome email dispatch skipped: {e_mail}")

            # System Notification Event to Company Admins
            try:
                from app.services.notification_engine import notification_engine, NotificationEvent
                event_type = NotificationEvent.AGENT_ADDED if user_obj.role in ["l1_agent", "l2_engineer", "agent", "manager"] else NotificationEvent.USER_CREATED
                notification_engine.dispatch_system_event(
                    bg_db,
                    event_type,
                    actor_id=actor_id,
                    extra_context={"user_name": user_obj.full_name, "user_email": user_obj.email, "agent_name": user_obj.full_name, "agent_email": user_obj.email},
                    target_customer_id=user_obj.customer_id or actor_cust_id,
                    target_msp_id=user_obj.msp_id or actor_msp_id,
                    target_organization_id=user_obj.organization_id or actor_org_id
                )
            except Exception as e_notif:
                logger.warning(f"Background system notification skipped: {e_notif}")

            # Workspace reverse provisioning retry if needed
            if user_obj.workspace_sync_status != "SUCCESS":
                try:
                    from app.services.workspace_provisioning import sync_user_to_workspace
                    sync_user_to_workspace(bg_db, user_obj, password=temp_pw, must_change_password=True)
                except Exception as e_ws:
                    logger.warning(f"Background workspace reverse provisioning error: {e_ws}")

        except Exception as ex:
            logger.error(f"Error in background user post-creation task: {ex}")
        finally:
            bg_db.close()

    background_tasks.add_task(
        _bg_post_create_user,
        u.id,
        temp_password,
        current_user.id,
        current_user.email,
        current_user.customer_id,
        current_user.msp_id,
        current_user.organization_id
    )

    return _build_user_admin_response(db, u)

@router.post("/{id}/workspace-sync")
def retry_workspace_sync(
    id: UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_role("admin", "Administrator"))
):
    """Manually trigger or retry Workspace reverse provisioning for an ITSM user account."""
    user = user_mgmt_repo.get_by_id(db, id)
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    
    # Strict Organization Boundary Enforcement
    _validate_user_org_boundary(db, current_user, user)

    from app.services.workspace_provisioning import sync_user_to_workspace
    success = sync_user_to_workspace(db, user)

    return {
        "user_id": str(user.id),
        "email": user.email,
        "workspace_sync_status": user.workspace_sync_status,
        "workspace_sync_error": user.workspace_sync_error,
        "workspace_provisioned_at": user.workspace_provisioned_at,
        "success": success
    }

@router.get("/{id}/active-incidents/count")
def get_user_active_incidents_count(
    id: UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_role("admin", "Administrator"))
):
    """Get the number of active incidents assigned to a user."""
    user = user_mgmt_repo.get_by_id(db, id)
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
        
    _validate_user_org_boundary(db, current_user, user)
    
    count = _check_active_incidents(db, user.id)
    return {"active_count": count}

@router.patch("/{id}/role", response_model=UserAdminResponse)
def change_user_role(
    id: UUID,
    role_in: UserRoleUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_role("admin", "Administrator"))
):
    """
    Organization-Scoped Role Management:
    1. Authenticate current user
    2. Identify current user's MSP/customer organization
    3. Identify target user's organization
    4. Verify organization relationship (reject cross-organization with 403 Forbidden)
    5. Verify current user's role
    6. Verify requested role is assignable within scope
    7. Verify tenant/customer isolation
    8. Update role & update group relationships
    9. Create audit record with organization metadata
    """
    user = user_mgmt_repo.get_by_id(db, id)
    if not user:
        raise HTTPException(status_code=404, detail="User not found")

    # Strict Organization Boundary Enforcement (403 if outside org)
    actor_org, target_org = _validate_user_org_boundary(db, current_user, user)

    # Main Administrator Protection
    target_is_main = _is_main_admin(db, user)
    caller_is_main = _is_main_admin(db, current_user)
    if target_is_main and not caller_is_main:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Permission Denied: Secondary administrators cannot edit or modify the Main Administrator account."
        )

    # Validate and normalize requested role within scope
    normalized_role = _validate_role_assignability(current_user, user, role_in.role, db)

    old_role = user.role or "none"
    if old_role.lower() != normalized_role.lower():
        active_count = _check_active_incidents(db, user.id)
        if active_count > 0:
            raise HTTPException(
                status_code=400,
                detail=f"Cannot change role. User has {active_count} active incidents assigned. Please reassign them first."
            )

        user.role = normalized_role
        
        # Synchronize GroupManager and GroupMember mappings on role update
        from app.models.assignment_group import GroupManager, GroupMember
        db.query(GroupManager).filter(GroupManager.manager_id == user.id).delete(synchronize_session=False)
        db.query(GroupMember).filter(GroupMember.user_id == user.id).delete(synchronize_session=False)

        is_tech = normalized_role.lower() in ["agent", "l1_agent", "l2_engineer", "l3_engineer", "manager", "msp_manager"]
        if not is_tech:
            user.assignment_group_id = None
            user.reports_to_user_id = None
            user.manager_id = None
        elif user.assignment_group_id:
            MANAGER_ROLES = ["manager", "msp_manager", "admin", "customer_admin", "msp_admin", "administrator"]
            if normalized_role.lower() in MANAGER_ROLES:
                db.add(GroupManager(group_id=user.assignment_group_id, manager_id=user.id))
            else:
                db.add(GroupMember(group_id=user.assignment_group_id, user_id=user.id))

        db.add(user)
        db.commit()
        db.refresh(user)

        # Record Organization-Scoped Audit Log
        audit_entry = AuditLog(
            action="Role Change",
            entity_type="User",
            entity_id=user.id,
            actor_id=current_user.id,
            actor_email=current_user.email,
            msp_id=current_user.msp_id,
            customer_id=user.customer_id or current_user.customer_id,
            details=(
                f"Role changed for user '{user.full_name or user.email}' from '{old_role}' to '{normalized_role}'. "
                f"Changed By: {current_user.full_name or current_user.email} (Org: {actor_org}). "
                f"Target User: {user.full_name or user.email} (Target Org: {target_org}). "
                f"Old Role: {old_role}, New Role: {normalized_role}."
            )
        )
        db.add(audit_entry)
        db.commit()

        # Synchronize reverse provisioning to Workspace
        try:
            from app.services.workspace_provisioning import sync_user_to_workspace
            sync_user_to_workspace(db, user)
        except Exception as e_sync:
            logger.warning(f"Workspace sync after role change notice: {e_sync}")

    return _build_user_admin_response(db, user)

@router.put("/{id}", response_model=UserAdminResponse)
def update_user(
    id: UUID,
    user_in: UserAdminUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_role("admin", "Administrator"))
):
    """Update a user account details, role, or reporting manager (Admin only)."""
    user = user_mgmt_repo.get_by_id(db, id)
    if not user:
        raise HTTPException(status_code=404, detail="User not found")

    # Strict Organization Boundary Enforcement (403 if outside org)
    actor_org, target_org = _validate_user_org_boundary(db, current_user, user)

    target_is_main = _is_main_admin(db, user)
    caller_is_main = _is_main_admin(db, current_user)
    if target_is_main and not caller_is_main:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Permission Denied: Secondary administrators cannot edit or modify the Main Administrator account."
        )

    # Validate and normalize requested role if role is changing
    old_role = user.role or "none"
    role_changed = False
    if user_in.role is not None:
        user_in.role = _validate_role_assignability(current_user, user, user_in.role, db)
        if user_in.role.lower() != old_role.lower():
            active_count = _check_active_incidents(db, user.id)
            if active_count > 0:
                raise HTTPException(
                    status_code=400,
                    detail=f"Cannot change role. User has {active_count} active incidents assigned. Please reassign them first."
                )
            role_changed = True

    # Validate deactivation
    if user_in.is_active is False and user.is_active is True:
        active_count = _check_active_incidents(db, user.id)
        if active_count > 0:
            raise HTTPException(
                status_code=400,
                detail=f"Cannot deactivate user. User has {active_count} active incidents assigned. Please reassign them first."
            )

    if user_in.full_name and len(user_in.full_name.strip()) > 25:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Full Name must not exceed 25 characters."
        )

    if user_in.email and user_in.email.strip().lower() != (user.email or "").strip().lower():
        clean_in_email = user_in.email.strip().lower()
        cand_emails = list(set([clean_in_email, f"{clean_in_email}@workspace.scaloz.com"]))
        existing_email_user = db.query(User).filter(
            User.email.in_(cand_emails),
            User.id != user.id,
            User.is_deleted == False
        ).first()
        if existing_email_user:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"User with email '{clean_in_email}' is already registered in the system."
            )

    if user_in.employee_id and user_in.employee_id.strip() != (user.employee_id or "").strip():
        import re
        clean_emp_id = user_in.employee_id.strip()
        if len(clean_emp_id) > 10:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Employee ID must not exceed 10 characters."
            )
        if not re.match(r'^[a-zA-Z0-9_-]+$', clean_emp_id):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Employee ID must contain only alphanumeric characters (letters, numbers, hyphens, and underscores)."
            )
        target_cust = user.customer_id
        target_msp = user.msp_id

        emp_q = db.query(User).filter(
            User.employee_id == clean_emp_id,
            User.id != user.id,
            User.is_deleted == False
        )
        if target_cust:
            emp_q = emp_q.filter(User.customer_id == target_cust)
        elif target_msp:
            emp_q = emp_q.filter(User.msp_id == target_msp, User.customer_id.is_(None))

        existing_emp = emp_q.first()
        if existing_emp:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Employee ID '{clean_emp_id}' is already registered in your organization."
            )

    u = user_mgmt_repo.update(db, user, user_in)

    # Record Organization-Scoped Audit Log on role change
    if role_changed:
        audit_entry = AuditLog(
            action="Role Change",
            entity_type="User",
            entity_id=u.id,
            actor_id=current_user.id,
            actor_email=current_user.email,
            msp_id=current_user.msp_id,
            customer_id=u.customer_id or current_user.customer_id,
            details=(
                f"Role changed for user '{u.full_name or u.email}' from '{old_role}' to '{u.role}'. "
                f"Changed By: {current_user.full_name or current_user.email} (Org: {actor_org}). "
                f"Target User: {u.full_name or u.email} (Target Org: {target_org}). "
                f"Old Role: {old_role}, New Role: {u.role}."
            )
        )
        db.add(audit_entry)
        db.commit()

    # Synchronize reverse provisioning to Workspace
    try:
        from app.services.workspace_provisioning import sync_user_to_workspace
        sync_user_to_workspace(db, u)
    except Exception as e_sync:
        logger.warning(f"Workspace sync after user update notice: {e_sync}")

    return _build_user_admin_response(db, u)

@router.put("/{id}/manager", response_model=UserAdminResponse)
def assign_user_manager_endpoint(
    id: UUID,
    manager_id: Optional[UUID] = None,
    assignment_group_id: Optional[UUID] = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_role("admin", "Administrator"))
):
    """Assign or update a user's reporting manager and assignment group."""
    user = user_mgmt_repo.get_by_id(db, id)
    if not user:
        raise HTTPException(status_code=404, detail="User not found")

    # Strict Organization Boundary Enforcement
    _validate_user_org_boundary(db, current_user, user)

    # If manager is specified, verify manager also belongs to same organization boundary
    if manager_id:
        target_manager = user_mgmt_repo.get_by_id(db, manager_id)
        if not target_manager:
            raise HTTPException(status_code=404, detail="Manager user not found")
        _validate_user_org_boundary(db, current_user, target_manager)

    target_is_main = _is_main_admin(db, user)
    caller_is_main = _is_main_admin(db, current_user)
    if target_is_main and not caller_is_main and not current_user.is_superuser:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Permission Denied: Secondary administrators cannot modify the Main Administrator account."
        )
    
    updated_user = hierarchy_service.assign_user_manager(
        db=db,
        user_id=id,
        manager_id=manager_id,
        assignment_group_id=assignment_group_id,
        actor_email=current_user.email
    )
    return _build_user_admin_response(db, updated_user)

@router.delete("/{id}")
def delete_user(
    id: UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_role("admin", "Administrator"))
):
    """Disable/soft-delete a user account (Admin only)."""
    user = user_mgmt_repo.get_by_id(db, id)
    if not user:
        raise HTTPException(status_code=404, detail="User not found")

    # Strict Organization Boundary Enforcement
    _validate_user_org_boundary(db, current_user, user)

    target_is_main = _is_main_admin(db, user)
    caller_is_main = _is_main_admin(db, current_user)

    if target_is_main:
        if not caller_is_main:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Permission Denied: Secondary administrators cannot disable or delete the Main Administrator account."
            )
        if str(current_user.id) == str(user.id):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Action Restricted: The Main Administrator account cannot be disabled or deleted."
            )

    active_count = _check_active_incidents(db, user.id)
    if active_count > 0:
        raise HTTPException(
            status_code=400,
            detail=f"Cannot delete/deactivate user. User has {active_count} active incidents assigned. Please reassign them first."
        )

    user_email = user.email
    user_mgmt_repo.remove(
        db,
        user,
        deleted_by_id=current_user.id,
        deleted_by_email=current_user.email,
        reason="Admin deletion"
    )
    return {
        "success": True,
        "message": f"User '{user_email}' deleted successfully",
        "data": {
            "id": str(id),
            "email": user_email,
            "deleted": True
        }
    }

@router.post("/{id}/resend-activation")
def resend_user_activation(
    id: UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_role("admin", "Administrator"))
):
    """Resend a fresh 24-hour activation link to an employee account (Admin only)."""
    user = user_mgmt_repo.get_by_id(db, id)
    if not user:
        raise HTTPException(status_code=404, detail="User not found")

    # Strict Organization Boundary Enforcement
    _validate_user_org_boundary(db, current_user, user)

    temp_pw = generate_temporary_password()
    now = datetime.utcnow()
    user.hashed_password = get_password_hash(temp_pw)
    user.activation_status = "Pending Activation"
    user.must_change_password = True
    user.temp_password_created_at = now
    user.temp_password_expires_at = now + timedelta(hours=24)
    db.add(user)
    db.commit()
    db.refresh(user)

    try:
        email_service.send_user_onboarding_email(
            to_email=user.email,
            full_name=user.full_name or user.email,
            role=user.role,
            initial_password=temp_pw,
            employee_id=user.employee_id
        )
    except Exception as e_mail:
        logger.warning(f"Resend activation email dispatch notice: {e_mail}")

    audit_entry = AuditLog(
        action="Welcome Email Resent",
        entity_type="User",
        entity_id=user.id,
        actor_id=current_user.id,
        actor_email=current_user.email,
        msp_id=current_user.msp_id,
        customer_id=user.customer_id or current_user.customer_id,
        details=f"Onboarding activation credentials resent to {user.email}."
    )
    db.add(audit_entry)
    db.commit()

    return {"message": f"Fresh 24-hour activation email successfully dispatched to {user.email}."}
