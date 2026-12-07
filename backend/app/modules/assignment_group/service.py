from sqlalchemy.orm import Session
from typing import List, Optional
from uuid import UUID
from fastapi import HTTPException, status
from app.modules.assignment_group.repository import assignment_group_repo
from app.modules.assignment_group.schemas import AssignmentGroupCreate, AssignmentGroupUpdate, AssignmentGroupResponse
from app.models.assignment_group import AssignmentGroup, GroupMember
from app.models.user import User


def validate_group_managers_and_members(
    db: Session,
    module_type: str,
    manager_ids: Optional[List[UUID]] = None,
    member_assignments: Optional[List] = None,
    group_customer_id: Optional[UUID] = None
):
    norm_mod = (module_type or "incident").lower().strip()
    incident_mgr_roles = {"incident_manager", "manager", "msp_manager"}
    problem_mgr_roles = {"problem_manager"}
    admin_roles = {"admin", "msp_admin", "administrator"}

    incident_agent_roles = {
        "incident_agent_l1", "incident_agent_l2", "incident_agent_l3",
        "agent", "l1_agent", "l2_engineer", "l3_engineer",
        "incident_manager", "manager"
    }
    problem_agent_roles = {
        "problem_agent_l1", "problem_agent_l2", "problem_agent_l3",
        "problem_agent"
    }

    if manager_ids:
        for m_id in manager_ids:
            u = db.query(User).filter(User.id == m_id, User.is_deleted == False).first()
            if not u:
                raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Manager {m_id} not found")
            # Strict organization isolation
            if group_customer_id:
                if u.customer_id != group_customer_id:
                    raise HTTPException(
                        status_code=status.HTTP_403_FORBIDDEN,
                        detail=f"Manager {u.email} belongs to a different organization and cannot be assigned to this group."
                    )
            else:
                if u.customer_id is not None:
                    raise HTTPException(
                        status_code=status.HTTP_403_FORBIDDEN,
                        detail=f"Customer manager {u.email} cannot be assigned to an MSP internal assignment group."
                    )

            if getattr(u, "is_superuser", False) and norm_mod != "problem":
                continue
            r = (u.role or "").lower()
            if r in admin_roles and norm_mod != "problem":
                continue
            mod_roles = {mr.lower() for mr in (u.module_roles or [])}

            if norm_mod == "incident":
                if r not in incident_mgr_roles and not (mod_roles & incident_mgr_roles):
                    raise HTTPException(
                        status_code=status.HTTP_400_BAD_REQUEST,
                        detail=f"User {u.email} does not hold an Incident Manager role and cannot be assigned as manager of an Incident Assignment Group."
                    )
            elif norm_mod == "problem":
                if r not in problem_mgr_roles and not (mod_roles & problem_mgr_roles):
                    raise HTTPException(
                        status_code=status.HTTP_400_BAD_REQUEST,
                        detail=f"User {u.email} does not hold a Problem Manager role and cannot be assigned as manager of a Problem Assignment Group."
                    )

    if member_assignments:
        for assignment in member_assignments:
            uid = getattr(assignment, "user_id", None) or (assignment.get("user_id") if isinstance(assignment, dict) else None)
            if not uid:
                continue
            u = db.query(User).filter(User.id == uid, User.is_deleted == False).first()
            if not u:
                raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Member user {uid} not found")
            # Strict organization isolation
            if group_customer_id:
                if u.customer_id != group_customer_id:
                    raise HTTPException(
                        status_code=status.HTTP_403_FORBIDDEN,
                        detail=f"User {u.email} belongs to a different organization and cannot be added to this group."
                    )
            else:
                if u.customer_id is not None:
                    raise HTTPException(
                        status_code=status.HTTP_403_FORBIDDEN,
                        detail=f"Customer agent {u.email} cannot be added to an MSP internal assignment group."
                    )

            if getattr(u, "is_superuser", False):
                continue
            r = (u.role or "").lower()
            if r in admin_roles:
                continue
            mod_roles = {mr.lower() for mr in (u.module_roles or [])}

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
                if not is_inc_agent:
                    raise HTTPException(
                        status_code=status.HTTP_400_BAD_REQUEST,
                        detail=f"User {u.email} does not hold an Incident Agent role and cannot be added to an Incident Assignment Group."
                    )
            elif norm_mod == "problem":
                if not is_prob_agent:
                    raise HTTPException(
                        status_code=status.HTTP_400_BAD_REQUEST,
                        detail=f"User {u.email} does not hold a Problem Agent role and cannot be added to a Problem Assignment Group."
                    )


def resolve_and_validate_support_level(
    db: Session,
    *,
    module_type: Optional[str],
    support_level_id: Optional[object],
    support_level: Optional[str],
    msp_id: Optional[UUID] = None,
    customer_id: Optional[UUID] = None,
    fields_set: Optional[set] = None,
    require_sl_id: bool = True,
):
    """Ensure non-problem assignment groups reference an active SupportLevel in the target tenant."""
    from app.modules.support_level.repository import support_level_repo

    norm_mod = (module_type or "incident").lower().strip()
    if norm_mod == "problem":
        return "Problem", None

    if fields_set is not None:
        if "support_level" in fields_set and (support_level is None or not str(support_level).strip()):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Support Level cannot be empty or whitespace.",
            )
        if "support_level_id" in fields_set and (support_level_id is None or not str(support_level_id).strip()):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Support Level ID is mandatory for incident assignment groups. Please select an active Support Level.",
            )

    raw_sl_id = support_level_id if (support_level_id is not None and str(support_level_id).strip() != "") else None
    raw_sl_code = support_level.strip() if isinstance(support_level, str) and support_level.strip() else None

    if require_sl_id and raw_sl_id is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Support Level ID is mandatory for incident assignment groups. Please select an active Support Level.",
        )

    if raw_sl_id is not None:
        try:
            parsed_sl_id = raw_sl_id if isinstance(raw_sl_id, UUID) else UUID(str(raw_sl_id).strip())
        except (ValueError, TypeError, AttributeError):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Invalid support_level_id format. Please select a valid active Support Level.",
            )
        sl = support_level_repo.get_by_id(db, parsed_sl_id, msp_id=msp_id, customer_id=customer_id)
        if not sl or sl.is_active is False:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Selected Support Level does not exist or is inactive for your organization. Please select or create an active Support Level first.",
            )
        return sl.level_code, sl.id

    if raw_sl_code is not None:
        sl_by_code = support_level_repo.get_by_code(db, raw_sl_code, msp_id=msp_id, customer_id=customer_id)
        if not sl_by_code or sl_by_code.is_active is False:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Support Level '{raw_sl_code}' does not exist or is inactive for your organization. Please create an active Support Level first.",
            )
        return sl_by_code.level_code, sl_by_code.id

    raise HTTPException(
        status_code=status.HTTP_400_BAD_REQUEST,
        detail="Support Level is mandatory for incident assignment groups. Please select or create an active Support Level first.",
    )


class AssignmentGroupService:
    def get_group(self, db: Session, group_id: UUID, organization_id: Optional[UUID] = None, msp_id: Optional[UUID] = None, customer_id: Optional[UUID] = None, owner_type: Optional[str] = None) -> AssignmentGroup:
        group = assignment_group_repo.get_by_id(db, group_id, organization_id=organization_id, msp_id=msp_id, customer_id=customer_id, owner_type=owner_type)
        if not group:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Assignment Group not found")
        return group

    def list_groups(self, db: Session, skip: int = 0, limit: int = 100, organization_id: Optional[UUID] = None, msp_id: Optional[UUID] = None, customer_id: Optional[UUID] = None, owner_type: Optional[str] = None) -> List[AssignmentGroup]:
        return assignment_group_repo.get_multi(db, skip=skip, limit=limit, organization_id=organization_id, msp_id=msp_id, customer_id=customer_id, owner_type=owner_type)

    def create_group(self, db: Session, group_in: AssignmentGroupCreate, organization_id: Optional[UUID] = None, msp_id: Optional[UUID] = None, customer_id: Optional[UUID] = None, user_id: Optional[UUID] = None) -> AssignmentGroup:
        target_cust_id = customer_id if customer_id else group_in.customer_id
        target_owner_type = "CUSTOMER" if target_cust_id else "MSP"

        effective_mod_type = getattr(group_in, "module_type", "incident") or "incident"
        resolved_sl_code, resolved_sl_id = resolve_and_validate_support_level(
            db,
            module_type=effective_mod_type,
            support_level_id=getattr(group_in, "support_level_id", None),
            support_level=getattr(group_in, "support_level", None),
            msp_id=msp_id,
            customer_id=target_cust_id,
            fields_set=getattr(group_in, "model_fields_set", None),
        )
        group_in.support_level = resolved_sl_code
        group_in.support_level_id = resolved_sl_id

        validate_group_managers_and_members(
            db,
            module_type=effective_mod_type,
            manager_ids=getattr(group_in, "manager_ids", None),
            member_assignments=getattr(group_in, "member_assignments", None),
            group_customer_id=target_cust_id
        )

        # Check by ID first if client provided explicit ID within tenant scope
        if getattr(group_in, "id", None):
            existing_by_id = assignment_group_repo.get_by_id(
                db, group_in.id, organization_id=organization_id, msp_id=msp_id, customer_id=target_cust_id, owner_type=target_owner_type
            )
            if existing_by_id:
                if existing_by_id.is_deleted:
                    existing_by_id.is_deleted = False
                    db.add(existing_by_id)
                    db.commit()
                    db.refresh(existing_by_id)
                return existing_by_id

        # Check by Name within tenant (case-insensitive & trimmed)
        clean_name = (group_in.name or "").strip()
        existing = assignment_group_repo.get_by_name(db, clean_name, organization_id=organization_id, msp_id=msp_id, customer_id=target_cust_id, owner_type=target_owner_type)
        if existing:
            if existing.is_deleted:
                existing.is_deleted = False
                db.add(existing)
                db.commit()
                db.refresh(existing)
                return existing
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="An Assignment Group with this name already exists. Please use a different name."
            )

        return assignment_group_repo.create(db, obj_in=group_in, organization_id=organization_id, msp_id=msp_id, customer_id=target_cust_id, created_by=user_id)

    def update_group(self, db: Session, group_id: UUID, group_in: AssignmentGroupUpdate, organization_id: Optional[UUID] = None, msp_id: Optional[UUID] = None, customer_id: Optional[UUID] = None, user_id: Optional[UUID] = None) -> AssignmentGroup:
        group = self.get_group(db, group_id, organization_id=organization_id, msp_id=msp_id, customer_id=customer_id)
        target_cust_id = customer_id if customer_id else group.customer_id
        target_msp_id = msp_id if msp_id else group.msp_id
        effective_mod_type = getattr(group_in, "module_type", None) or group.module_type or "incident"

        fields_set = getattr(group_in, "model_fields_set", set())
        sl_changed = (
            "support_level_id" in fields_set
            or "support_level" in fields_set
            or (effective_mod_type.lower().strip() != "problem" and (group.module_type or "incident").lower().strip() == "problem")
        )
        if sl_changed:
            if "support_level_id" in fields_set or "support_level" in fields_set:
                cand_sl_id = group_in.support_level_id if "support_level_id" in fields_set else None
                cand_sl_code = group_in.support_level if "support_level" in fields_set else None
            else:
                cand_sl_id = group.support_level_id
                cand_sl_code = group.support_level
            resolved_sl_code, resolved_sl_id = resolve_and_validate_support_level(
                db,
                module_type=effective_mod_type,
                support_level_id=cand_sl_id,
                support_level=cand_sl_code,
                msp_id=target_msp_id,
                customer_id=target_cust_id,
                fields_set=fields_set,
                require_sl_id=("support_level_id" in fields_set or "support_level" not in fields_set),
            )
            group_in.support_level = resolved_sl_code
            group_in.support_level_id = resolved_sl_id

        validate_group_managers_and_members(
            db,
            module_type=effective_mod_type,
            manager_ids=getattr(group_in, "manager_ids", None),
            member_assignments=getattr(group_in, "member_assignments", None),
            group_customer_id=target_cust_id
        )

        # Check active incidents or problems before allowing a group type change
        new_module_type = (getattr(group_in, "module_type", None) or "").lower().strip()
        current_module_type = (group.module_type or "incident").lower().strip()

        if new_module_type and new_module_type != current_module_type:
            from sqlalchemy import func
            # 1. Switching away from incident to problem: Check active incidents
            if current_module_type in ("incident", "both") and new_module_type == "problem":
                from app.models.ticket import Ticket
                active_incidents = db.query(Ticket).filter(
                    Ticket.assignment_group_id == group.id,
                    func.lower(Ticket.status).notin_(["resolved", "closed", "cancelled"]),
                    Ticket.is_deleted == False
                ).count()
                if active_incidents > 0:
                    raise HTTPException(
                        status_code=status.HTTP_400_BAD_REQUEST,
                        detail=f"Cannot change group type to Problem Management: '{group.name}' currently has {active_incidents} active incident(s). Please resolve or reassign all active incidents before changing the group type."
                    )

            # 2. Switching away from problem to incident: Check active problems
            if current_module_type in ("problem", "both") and new_module_type == "incident":
                from app.models.problem import Problem
                active_problems = db.query(Problem).filter(
                    Problem.assignment_group_id == group.id,
                    func.lower(Problem.status).notin_(["resolved", "closed", "cancelled"]),
                    Problem.is_deleted == False
                ).count()
                if active_problems > 0:
                    raise HTTPException(
                        status_code=status.HTTP_400_BAD_REQUEST,
                        detail=f"Cannot change group type to Incident Management: '{group.name}' currently has {active_problems} active problem(s). Please resolve or reassign all active problems before changing the group type."
                    )

        # Check active assigned incidents or problems before allowing an agent to be removed from the group
        if group_in.member_assignments is not None:
            from app.models.ticket import Ticket
            from sqlalchemy import func, or_, and_

            current_members = db.query(GroupMember).filter(
                GroupMember.group_id == group_id,
                GroupMember.is_deleted == False
            ).all()
            new_member_uids = {a.user_id for a in group_in.member_assignments}
            removed_uids = [m.user_id for m in current_members if m.user_id not in new_member_uids]

            for r_uid in removed_uids:
                active_inc = db.query(Ticket).filter(
                    Ticket.is_deleted == False,
                    Ticket.assigned_to_id == r_uid,
                    func.lower(Ticket.status).notin_(["closed", "cancelled"]),
                    or_(
                        Ticket.assignment_group_id == group_id,
                        and_(
                            Ticket.assignment_group_id.is_(None),
                            func.lower(Ticket.assigned_group) == func.lower(group.name)
                        )
                    )
                ).count()
                if active_inc > 0:
                    rem_user = db.query(User).filter(User.id == r_uid).first()
                    u_name = rem_user.full_name or rem_user.email if rem_user else "The agent"
                    raise HTTPException(
                        status_code=status.HTTP_400_BAD_REQUEST,
                        detail=f"Cannot remove agent: {u_name} has {active_inc} active incident(s) assigned to them in '{group.name}'. Please reassign or close these incidents before removing the agent."
                    )

                if (group.module_type or "").lower() in ("problem", "both"):
                    from app.models.problem import Problem
                    active_prob = db.query(Problem).filter(
                        Problem.is_deleted == False,
                        Problem.assigned_to_id == r_uid,
                        func.lower(Problem.status).notin_(["closed", "cancelled", "resolved"]),
                        Problem.assignment_group_id == group_id
                    ).count()
                    if active_prob > 0:
                        rem_user = db.query(User).filter(User.id == r_uid).first()
                        u_name = rem_user.full_name or rem_user.email if rem_user else "The agent"
                        raise HTTPException(
                            status_code=status.HTTP_400_BAD_REQUEST,
                            detail=f"Cannot remove agent: {u_name} has {active_prob} active problem(s) assigned to them in '{group.name}'. Please reassign or close these problems before removing the agent."
                        )

        old_name = group.name

        # If name is changed, check for uniqueness in tenant (case-insensitive & trimmed)
        clean_name = (group_in.name or "").strip()
        if clean_name and clean_name.lower() != (old_name or "").lower():
            target_cust_id = customer_id if customer_id else group.customer_id
            target_owner_type = "CUSTOMER" if target_cust_id else "MSP"
            dup = assignment_group_repo.get_by_name(db, clean_name, organization_id=organization_id, msp_id=msp_id, customer_id=target_cust_id, owner_type=target_owner_type, exclude_id=group_id)
            if dup and dup.id != group_id and not dup.is_deleted:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="An Assignment Group with this name already exists. Please use a different name."
                )

        updated_group = assignment_group_repo.update(db, db_obj=group, obj_in=group_in, updated_by=user_id)
        new_name = updated_group.name

        if old_name and new_name and old_name != new_name:
            from app.models.ticket import Ticket
            from app.models.routing_rule import AssignmentRoutingRule
            from sqlalchemy import or_

            # Synchronize Ticket.assigned_group across all tickets assigned to this group
            db.query(Ticket).filter(
                or_(
                    Ticket.assignment_group_id == updated_group.id,
                    Ticket.assigned_group == old_name
                )
            ).update({"assigned_group": new_name}, synchronize_session=False)

            # Synchronize AssignmentRoutingRule target group name if cached
            try:
                db.query(AssignmentRoutingRule).filter(
                    or_(
                        AssignmentRoutingRule.target_assignment_group_id == updated_group.id,
                        AssignmentRoutingRule.target_assignment_group_name == old_name
                    )
                ).update({"target_assignment_group_name": new_name}, synchronize_session=False)
            except Exception:
                pass

            db.commit()

        # Any assignment group update (routing method, capacity, rules, members) applies
        # prospectively to new upcoming incidents only; never retroactively reassign existing tickets.
        return updated_group

    def delete_group(self, db: Session, group_id: UUID, organization_id: Optional[UUID] = None, msp_id: Optional[UUID] = None, customer_id: Optional[UUID] = None) -> bool:
        group = self.get_group(db, group_id, organization_id=organization_id, msp_id=msp_id, customer_id=customer_id)

        from app.models.ticket import Ticket
        from app.models.problem import Problem
        from sqlalchemy import or_, and_, func

        # Only ACTIVE incidents currently assigned to this group should prevent deletion.
        # Transferred incidents (where assignment_group_id or assigned_group points to another group) or closed/resolved incidents do NOT prevent deletion.
        active_incidents = db.query(Ticket).filter(
            Ticket.is_deleted == False,
            func.lower(Ticket.status).notin_(["closed", "cancelled", "resolved"]),
            or_(
                and_(
                    Ticket.assignment_group_id == group_id,
                    or_(
                        Ticket.assigned_group.is_(None),
                        Ticket.assigned_group == group.name
                    )
                ),
                and_(
                    Ticket.assignment_group_id.is_(None),
                    Ticket.assigned_group == group.name
                )
            )
        ).count()

        if active_incidents > 0:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Cannot delete assignment group '{group.name}' because {active_incidents} active incident(s) are assigned to it. Please transfer all active incidents to another group before deleting this group."
            )

        active_problems = db.query(Problem).filter(
            Problem.is_deleted == False,
            func.lower(Problem.status).notin_(["closed", "cancelled", "resolved"]),
            Problem.assignment_group_id == group_id
        ).count()

        if active_problems > 0:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Cannot delete assignment group '{group.name}' because {active_problems} active problem(s) are assigned to it. Please transfer all active problems to another group before deleting this group."
            )

        return assignment_group_repo.delete(db, group_id)

    def add_member(self, db: Session, group_id: UUID, target_user_id: UUID, organization_id: Optional[UUID] = None, msp_id: Optional[UUID] = None, customer_id: Optional[UUID] = None) -> GroupMember:
        group = self.get_group(db, group_id, organization_id=organization_id, msp_id=msp_id, customer_id=customer_id)
        user = db.query(User).filter(User.id == target_user_id, User.is_deleted == False).first()
        if not user:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found")
        # Strict tenant isolation
        effective_cust_id = customer_id or group.customer_id
        if effective_cust_id:
            if user.customer_id != effective_cust_id:
                raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Cannot add user from another customer to this group.")
        else:
            if user.customer_id is not None:
                raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Cannot add customer agent to an MSP internal assignment group.")

        norm_mod = (group.module_type or "incident").lower().strip()
        incident_agent_roles = {
            "incident_agent_l1", "incident_agent_l2", "incident_agent_l3",
            "agent", "l1_agent", "l2_engineer", "l3_engineer",
            "incident_manager", "manager"
        }
        problem_agent_roles = {
            "problem_agent_l1", "problem_agent_l2", "problem_agent_l3",
            "problem_agent", "problem_manager"
        }
        admin_roles = {"admin", "msp_admin", "administrator"}
        r = (user.role or "").lower()
        mod_roles = {mr.lower() for mr in (user.module_roles or [])}

        if not getattr(user, "is_superuser", False) and r not in admin_roles:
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
            if norm_mod == "incident" and not is_inc_agent:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f"User {user.email} does not hold an Incident Agent role and cannot be added to an Incident Assignment Group."
                )
            elif norm_mod == "problem" and not is_prob_agent:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f"User {user.email} does not hold a Problem Agent role and cannot be added to a Problem Assignment Group."
                )

        return assignment_group_repo.add_member(db, group_id=group_id, user_id=target_user_id, organization_id=organization_id)

    def remove_member(self, db: Session, group_id: UUID, target_user_id: UUID, organization_id: Optional[UUID] = None, msp_id: Optional[UUID] = None, customer_id: Optional[UUID] = None) -> bool:
        group = self.get_group(db, group_id, organization_id=organization_id, msp_id=msp_id, customer_id=customer_id)
        from app.models.ticket import Ticket
        from sqlalchemy import func, or_, and_

        active_inc = db.query(Ticket).filter(
            Ticket.is_deleted == False,
            Ticket.assigned_to_id == target_user_id,
            func.lower(Ticket.status).notin_(["closed", "cancelled"]),
            or_(
                Ticket.assignment_group_id == group_id,
                and_(
                    Ticket.assignment_group_id.is_(None),
                    func.lower(Ticket.assigned_group) == func.lower(group.name)
                )
            )
        ).count()
        if active_inc > 0:
            user = db.query(User).filter(User.id == target_user_id).first()
            u_name = user.full_name or user.email if user else "The agent"
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Cannot remove agent: {u_name} has {active_inc} active incident(s) assigned to them in '{group.name}'. Please reassign or close these incidents before removing the agent."
            )

        if (group.module_type or "").lower() in ("problem", "both"):
            from app.models.problem import Problem
            active_prob = db.query(Problem).filter(
                Problem.is_deleted == False,
                Problem.assigned_to_id == target_user_id,
                func.lower(Problem.status).notin_(["closed", "cancelled", "resolved"]),
                Problem.assignment_group_id == group_id
            ).count()
            if active_prob > 0:
                user = db.query(User).filter(User.id == target_user_id).first()
                u_name = user.full_name or user.email if user else "The agent"
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f"Cannot remove agent: {u_name} has {active_prob} active problem(s) assigned to them in '{group.name}'. Please reassign or close these problems before removing the agent."
                )

        return assignment_group_repo.remove_member(db, group_id=group_id, user_id=target_user_id)

    def get_group_members(
        self, 
        db: Session, 
        group_id: UUID, 
        organization_id: Optional[UUID] = None,
        current_user: Optional[User] = None
    ) -> List[User]:
        group = self.get_group(
            db, group_id,
            organization_id=organization_id,
            msp_id=current_user.msp_id if current_user else None,
            customer_id=current_user.customer_id if current_user else None
        )
        members = assignment_group_repo.get_group_members(db, group_id)

        excluded_roles = ["user", "end_user", "customer_admin", "customer_user", "dept_manager"]

        if members:
            if group.customer_id:
                members = [m for m in members if m.customer_id == group.customer_id]
            else:
                members = [m for m in members if m.customer_id is None and m.role.lower() not in excluded_roles]

        if not members:
            query = db.query(User).filter(
                User.is_active == True,
                User.is_deleted == False,
                User.customer_id.is_(None),
                ~User.role.in_(excluded_roles)
            )

            target_msp_id = group.msp_id or (current_user.msp_id if current_user else None)
            target_org_id = group.organization_id or (current_user.organization_id if current_user else None)

            if target_msp_id:
                query = query.filter(User.msp_id == target_msp_id)
            elif target_org_id:
                query = query.filter(User.organization_id == target_org_id)

            if "L2" in group.name or "Engineering" in group.name:
                query = query.filter(User.role.in_(["l2_engineer", "manager", "admin", "msp_admin"]))
            else:
                query = query.filter(User.role.in_(["l1_agent", "agent", "l2_engineer", "manager", "admin", "msp_admin"]))

            members = query.order_by(User.full_name).all()

        return members

assignment_group_service = AssignmentGroupService()
