from datetime import datetime
from sqlalchemy.orm import Session
from sqlalchemy import func, desc, not_
from typing import List, Optional
from uuid import UUID
from app.models.assignment_group import AssignmentGroup, GroupMember, GroupManager
from app.models.ticket import Ticket
from app.models.user import User
from app.modules.assignment_group.schemas import AssignmentGroupCreate, AssignmentGroupUpdate
 
class AssignmentGroupRepository:
    def get_by_id(self, db: Session, group_id: UUID, organization_id: Optional[UUID] = None, msp_id: Optional[UUID] = None, customer_id: Optional[UUID] = None, owner_type: Optional[str] = None) -> Optional[AssignmentGroup]:
        query = db.query(AssignmentGroup).filter(AssignmentGroup.id == group_id, AssignmentGroup.is_deleted == False)
        if msp_id:
            query = query.filter(AssignmentGroup.msp_id == msp_id)
        elif organization_id:
            query = query.filter(AssignmentGroup.organization_id == organization_id)
        if customer_id:
            query = query.filter(
                AssignmentGroup.owner_type == "CUSTOMER",
                AssignmentGroup.customer_id == customer_id
            )
        elif owner_type == "CUSTOMER":
            query = query.filter(AssignmentGroup.owner_type == "CUSTOMER")
        elif owner_type == "MSP":
            query = query.filter(
                AssignmentGroup.owner_type == "MSP",
                AssignmentGroup.customer_id.is_(None)
            )
        return query.first()
 
    def get_by_name(self, db: Session, name: str, organization_id: Optional[UUID] = None, msp_id: Optional[UUID] = None, customer_id: Optional[UUID] = None, owner_type: Optional[str] = None, exclude_id: Optional[UUID] = None) -> Optional[AssignmentGroup]:
        from sqlalchemy import func
        clean_name = (name or "").strip()
        query = db.query(AssignmentGroup).filter(
            func.lower(func.trim(AssignmentGroup.name)) == func.lower(clean_name),
            AssignmentGroup.is_deleted == False
        )
        if exclude_id:
            query = query.filter(AssignmentGroup.id != exclude_id)
        if msp_id:
            query = query.filter(AssignmentGroup.msp_id == msp_id)
        elif organization_id:
            query = query.filter(AssignmentGroup.organization_id == organization_id)
        if customer_id:
            query = query.filter(
                AssignmentGroup.owner_type == "CUSTOMER",
                AssignmentGroup.customer_id == customer_id
            )
        elif owner_type == "CUSTOMER":
            query = query.filter(AssignmentGroup.owner_type == "CUSTOMER")
        elif owner_type == "MSP":
            query = query.filter(
                AssignmentGroup.owner_type == "MSP",
                AssignmentGroup.customer_id.is_(None)
            )
        return query.first()
 
    def get_multi(self, db: Session, skip: int = 0, limit: int = 100, organization_id: Optional[UUID] = None, msp_id: Optional[UUID] = None, customer_id: Optional[UUID] = None, owner_type: Optional[str] = None) -> List[AssignmentGroup]:
        query = db.query(AssignmentGroup).filter(AssignmentGroup.is_deleted == False)
       
        # Security & Tenant Isolation Enforcement:
        # Every query MUST filter strictly by msp_id when msp_id is present
        if msp_id:
            query = query.filter(AssignmentGroup.msp_id == msp_id)
        elif organization_id:
            query = query.filter(AssignmentGroup.organization_id == organization_id)

        # Customer users see ONLY their own customer assignment groups (owner_type = CUSTOMER, customer_id = LoggedInCustomer)
        # MSP users see ONLY MSP assignment groups (owner_type = MSP, customer_id = NULL)
        if customer_id:
            query = query.filter(
                AssignmentGroup.owner_type == "CUSTOMER",
                AssignmentGroup.customer_id == customer_id
            )
        elif owner_type == "CUSTOMER":
            query = query.filter(
                AssignmentGroup.owner_type == "CUSTOMER"
            )
        elif owner_type == "MSP":
            query = query.filter(
                AssignmentGroup.owner_type == "MSP",
                AssignmentGroup.customer_id.is_(None)
            )
       
        return query.order_by(AssignmentGroup.name).offset(skip).limit(limit).all()
 
    def create(self, db: Session, obj_in: AssignmentGroupCreate, organization_id: Optional[UUID] = None, msp_id: Optional[UUID] = None, customer_id: Optional[UUID] = None, created_by: Optional[UUID] = None) -> AssignmentGroup:
        create_data = obj_in.model_dump(exclude={"manager_ids", "member_assignments"}, exclude_unset=True)
        from app.models.support_level import SupportLevel
        from app.modules.support_level.repository import support_level_repo

        target_customer_id = create_data.get("customer_id") or customer_id
        resolved_owner_type = "CUSTOMER" if target_customer_id else "MSP"
        create_data["owner_type"] = resolved_owner_type
        create_data["customer_id"] = target_customer_id if resolved_owner_type == "CUSTOMER" else None

        # Verify support level linkage strictly within the target tenant
        norm_mod = (create_data.get("module_type") or getattr(obj_in, "module_type", None) or "incident").lower().strip()
        if norm_mod == "problem":
            create_data["support_level"] = "Problem"
            create_data["support_level_id"] = None
        else:
            cand_sl_id = create_data.get("support_level_id") or getattr(obj_in, "support_level_id", None)
            cand_sl_code = create_data.get("support_level") or getattr(obj_in, "support_level", None)
            if cand_sl_id:
                sl = support_level_repo.get_by_id(db, cand_sl_id, msp_id=msp_id, customer_id=target_customer_id)
                if not sl or sl.is_active is False:
                    raise ValueError("Selected Support Level does not exist or is inactive for this organization.")
                create_data["support_level_id"] = sl.id
                create_data["support_level"] = sl.level_code
            elif cand_sl_code:
                sl_by_code = support_level_repo.get_by_code(db, str(cand_sl_code), msp_id=msp_id, customer_id=target_customer_id)
                if not sl_by_code or sl_by_code.is_active is False:
                    raise ValueError(f"Support Level '{cand_sl_code}' does not exist or is inactive for this organization.")
                create_data["support_level_id"] = sl_by_code.id
                create_data["support_level"] = sl_by_code.level_code
            else:
                raise ValueError("Support Level is mandatory for incident assignment groups.")
 
        # Strip schema-only fields not in the AssignmentGroup model to avoid TypeError
        SCHEMA_ONLY_FIELDS = {"group_name", "customer_name", "success", "message", "data"}
        for _sf in SCHEMA_ONLY_FIELDS:
            create_data.pop(_sf, None)

        explicit_id = create_data.pop("id", None) or getattr(obj_in, "id", None)
        # Only pass keys that are actual model columns
        valid_model_cols = {col.name for col in AssignmentGroup.__table__.columns}
        group_kwargs = {
            "organization_id": organization_id,
            "msp_id": msp_id,
            "created_by": created_by,
            "routing_method_updated_at": datetime.utcnow(),
            **{k: v for k, v in create_data.items() if k in valid_model_cols}
        }
        if explicit_id:
            group_kwargs["id"] = explicit_id

        db_obj = AssignmentGroup(**group_kwargs)
        db.add(db_obj)
        db.commit()
        db.refresh(db_obj)
 
        # Sync Group Managers (group_managers)
        if obj_in.manager_ids:
            for mgr_id in obj_in.manager_ids:
                db.add(GroupManager(
                    group_id=db_obj.id,
                    manager_id=mgr_id,
                    organization_id=organization_id,
                    created_by=created_by
                ))
 
        # Sync Group Members with roles (group_members)
        if obj_in.member_assignments:
            for assignment in obj_in.member_assignments:
                db.add(GroupMember(
                    group_id=db_obj.id,
                    user_id=assignment.user_id,
                    member_role=assignment.member_role or "Engineer",
                    organization_id=organization_id
                ))
 
        db.commit()
        db.refresh(db_obj)
        return db_obj
 
    def update(self, db: Session, db_obj: AssignmentGroup, obj_in: AssignmentGroupUpdate, updated_by: Optional[UUID] = None) -> AssignmentGroup:
        update_data = obj_in.model_dump(exclude={"manager_ids", "member_assignments"}, exclude_unset=True)
        from app.models.support_level import SupportLevel
        from app.modules.support_level.repository import support_level_repo

        target_customer_id = db_obj.customer_id
        target_msp_id = db_obj.msp_id

        if (update_data.get("module_type") or db_obj.module_type) == "problem":
            update_data["support_level"] = "Problem"
            update_data["support_level_id"] = None
        elif "support_level_id" in update_data or "support_level" in update_data:
            cand_sl_id = update_data.get("support_level_id")
            cand_sl_code = update_data.get("support_level")
            if cand_sl_id:
                sl = support_level_repo.get_by_id(db, cand_sl_id, msp_id=target_msp_id, customer_id=target_customer_id)
                if not sl or sl.is_active is False:
                    raise ValueError("Selected Support Level does not exist or is inactive for this organization.")
                update_data["support_level_id"] = sl.id
                update_data["support_level"] = sl.level_code
            elif cand_sl_code:
                sl_by_code = support_level_repo.get_by_code(db, str(cand_sl_code), msp_id=target_msp_id, customer_id=target_customer_id)
                if not sl_by_code or sl_by_code.is_active is False:
                    raise ValueError(f"Support Level '{cand_sl_code}' does not exist or is inactive for this organization.")
                update_data["support_level_id"] = sl_by_code.id
                update_data["support_level"] = sl_by_code.level_code

        # If assignment routing/capacity settings changed, timestamp the transition so existing/prior incidents are preserved
        # and only new upcoming incidents use the updated group configuration.
        def _norm_method(val: Optional[str]) -> str:
            return (val or "Manual Claim").replace("-", " ").replace("_", " ").strip().title()

        routing_config_changed = False
        if "assignment_method" in update_data:
            old_method = _norm_method(db_obj.assignment_method)
            new_method = _norm_method(update_data["assignment_method"])
            if old_method != new_method or db_obj.routing_method_updated_at is None:
                routing_config_changed = True
        if "max_active_tickets" in update_data and update_data["max_active_tickets"] != db_obj.max_active_tickets:
            routing_config_changed = True
        if routing_config_changed:
            db_obj.routing_method_updated_at = datetime.utcnow()
 
        for field, value in update_data.items():
            if field == "group_name":
                db_obj.name = value
            elif field == "customer_name":
                continue
            elif hasattr(db_obj, field):
                setattr(db_obj, field, value)
        if updated_by:
            db_obj.updated_by = updated_by
 
        # Sync Group Managers if provided (with strict tenant isolation)
        if obj_in.manager_ids is not None:
            valid_mgr_ids = []
            for m_id in obj_in.manager_ids:
                u = db.query(User).filter(User.id == m_id, User.is_deleted == False).first()
                if not u:
                    continue
                if db_obj.customer_id:
                    if u.customer_id != db_obj.customer_id:
                        continue
                else:
                    if u.customer_id is not None:
                        continue
                valid_mgr_ids.append(m_id)

            prev_mgr_ids = [
                gm.manager_id for gm in db.query(GroupManager).filter(GroupManager.group_id == db_obj.id).all()
            ]
            new_mgr_ids_set = set(valid_mgr_ids)
            removed_mgr_ids = [m_id for m_id in prev_mgr_ids if m_id not in new_mgr_ids_set]

            db.query(GroupManager).filter(GroupManager.group_id == db_obj.id).delete()
            for mgr_id in valid_mgr_ids:
                db.add(GroupManager(
                    group_id=db_obj.id,
                    manager_id=mgr_id,
                    organization_id=db_obj.organization_id,
                    created_by=updated_by
                ))

            for r_id in removed_mgr_ids:
                db.query(GroupMember).filter(
                    GroupMember.group_id == db_obj.id,
                    GroupMember.user_id == r_id
                ).delete()
                u = db.query(User).filter(User.id == r_id).first()
                if u and u.assignment_group_id == db_obj.id:
                    other_mg = db.query(GroupManager).filter(
                        GroupManager.manager_id == r_id,
                        GroupManager.group_id != db_obj.id
                    ).first()
                    u.assignment_group_id = other_mg.group_id if other_mg else None

        # Sync Group Members if provided (with strict tenant isolation)
        if obj_in.member_assignments is not None:
            valid_assignments = []
            for assignment in obj_in.member_assignments:
                u = db.query(User).filter(User.id == assignment.user_id, User.is_deleted == False).first()
                if not u:
                    continue
                if db_obj.customer_id:
                    if u.customer_id != db_obj.customer_id:
                        continue
                else:
                    if u.customer_id is not None:
                        continue
                valid_assignments.append(assignment)

            prev_member_ids = [
                gm.user_id for gm in db.query(GroupMember).filter(GroupMember.group_id == db_obj.id).all()
            ]
            new_member_ids_set = {a.user_id for a in valid_assignments}
            removed_member_ids = [u_id for u_id in prev_member_ids if u_id not in new_member_ids_set]

            db.query(GroupMember).filter(GroupMember.group_id == db_obj.id).delete()
            for assignment in valid_assignments:
                db.add(GroupMember(
                    group_id=db_obj.id,
                    user_id=assignment.user_id,
                    member_role=assignment.member_role or "Engineer",
                    organization_id=db_obj.organization_id
                ))

            for r_id in removed_member_ids:
                u = db.query(User).filter(User.id == r_id).first()
                if u:
                    if u.assignment_group_id == db_obj.id:
                        other_mem = db.query(GroupMember).filter(
                            GroupMember.user_id == r_id,
                            GroupMember.group_id != db_obj.id,
                            GroupMember.is_deleted == False
                        ).first()
                        u.assignment_group_id = other_mem.group_id if other_mem else None
                    if getattr(u, "problem_assignment_group_id", None) == db_obj.id:
                        other_prob = db.query(GroupMember).join(
                            AssignmentGroup, GroupMember.group_id == AssignmentGroup.id
                        ).filter(
                            GroupMember.user_id == r_id,
                            GroupMember.group_id != db_obj.id,
                            GroupMember.is_deleted == False,
                            AssignmentGroup.module_type.in_(["problem", "both"])
                        ).first()
                        u.problem_assignment_group_id = other_prob.group_id if other_prob else None

        db.add(db_obj)
        db.commit()
        db.refresh(db_obj)
        return db_obj
 
    def delete(self, db: Session, group_id: UUID) -> bool:
        group = db.query(AssignmentGroup).filter(AssignmentGroup.id == group_id, AssignmentGroup.is_deleted == False).first()
        if group:
            group.is_deleted = True
            db.add(group)

            # Auto-delete associated assignment routing rules
            from app.models.routing_rule import AssignmentRoutingRule
            from sqlalchemy import or_
            db.query(AssignmentRoutingRule).filter(
                AssignmentRoutingRule.target_assignment_group_id == group_id
            ).update({AssignmentRoutingRule.is_deleted: True}, synchronize_session=False)

            # Auto-delete associated escalation rules
            from app.models.escalation_rule import EscalationRule
            db.query(EscalationRule).filter(
                or_(EscalationRule.source_group_id == group_id, EscalationRule.target_group_id == group_id)
            ).update({EscalationRule.is_deleted: True}, synchronize_session=False)

            # Unset deleted assignment group on users
            db.query(User).filter(
                User.assignment_group_id == group_id
            ).update({User.assignment_group_id: None}, synchronize_session=False)

            # Remove group manager and group member relations
            db.query(GroupManager).filter(GroupManager.group_id == group_id).delete(synchronize_session=False)
            db.query(GroupMember).filter(GroupMember.group_id == group_id).delete(synchronize_session=False)

            # Unset deleted assignment group on customers
            from app.models.customer import Customer
            db.query(Customer).filter(Customer.primary_group_id == group_id).update({Customer.primary_group_id: None}, synchronize_session=False)
            db.query(Customer).filter(Customer.backup_group_id == group_id).update({Customer.backup_group_id: None}, synchronize_session=False)
            db.query(Customer).filter(Customer.escalation_group_id == group_id).update({Customer.escalation_group_id: None}, synchronize_session=False)

            # Unset deleted assignment group on admin system config if configured as default intake
            from app.models.admin_config import AdminSystemConfig
            db.query(AdminSystemConfig).filter(
                AdminSystemConfig.default_intake_group_id == group_id
            ).update({AdminSystemConfig.default_intake_group_id: None}, synchronize_session=False)

            # Note: We retain Ticket.assignment_group_id and previous_assignment_group_id on historical/resolved/closed tickets
            # to maintain complete historical incident records and audit trail without breaking integrity.

            db.commit()
            return True
        return False
 
    def add_member(self, db: Session, group_id: UUID, user_id: UUID, organization_id: Optional[UUID] = None) -> GroupMember:
        existing = db.query(GroupMember).filter(
            GroupMember.group_id == group_id,
            GroupMember.user_id == user_id,
            GroupMember.is_deleted == False
        ).first()
        if existing:
            return existing
 
        db_member = GroupMember(
            group_id=group_id,
            user_id=user_id,
            organization_id=organization_id
        )
        db.add(db_member)
        db.commit()
        db.refresh(db_member)
        return db_member
 
    def remove_member(self, db: Session, group_id: UUID, user_id: UUID) -> bool:
        member = db.query(GroupMember).filter(
            GroupMember.group_id == group_id,
            GroupMember.user_id == user_id,
            GroupMember.is_deleted == False
        ).first()
        if member:
            db.delete(member)
            u = db.query(User).filter(User.id == user_id).first()
            if u:
                if u.assignment_group_id == group_id:
                    other_mem = db.query(GroupMember).filter(
                        GroupMember.user_id == user_id,
                        GroupMember.group_id != group_id,
                        GroupMember.is_deleted == False
                    ).first()
                    u.assignment_group_id = other_mem.group_id if other_mem else None
                if getattr(u, "problem_assignment_group_id", None) == group_id:
                    other_prob = db.query(GroupMember).join(
                        AssignmentGroup, GroupMember.group_id == AssignmentGroup.id
                    ).filter(
                        GroupMember.user_id == user_id,
                        GroupMember.group_id != group_id,
                        GroupMember.is_deleted == False,
                        AssignmentGroup.module_type.in_(["problem", "both"])
                    ).first()
                    u.problem_assignment_group_id = other_prob.group_id if other_prob else None
            db.commit()
            return True
        return False
 
    def get_user_group(self, db: Session, user_id: UUID) -> Optional[AssignmentGroup]:
        membership = db.query(GroupMember).filter(
            GroupMember.user_id == user_id,
            GroupMember.is_deleted == False
        ).first()
        if membership:
            return membership.group
 
        # Fallback by role string mapping if not explicitly in group_members table
        user = db.query(User).filter(User.id == user_id).first()
        if user:
            if user.role in ["l1_agent", "agent"]:
                return self.get_by_name(db, "L1 Service Desk")
            elif user.role in ["l2_engineer", "manager"]:
                return self.get_by_name(db, "L2 Engineering")
        return None
 
    def get_user_groups(self, db: Session, user_id: UUID) -> List[AssignmentGroup]:
        memberships = db.query(GroupMember).filter(
            GroupMember.user_id == user_id,
            GroupMember.is_deleted == False
        ).all()
        if memberships:
            return [m.group for m in memberships if m.group and not m.group.is_deleted]
 
        # Fallback by role string mapping if not explicitly in group_members table
        user = db.query(User).filter(User.id == user_id).first()
        if user:
            if user.role in ["l1_agent", "agent"]:
                g = self.get_by_name(db, "L1 Service Desk")
                return [g] if g else []
            elif user.role in ["l2_engineer", "manager"]:
                g = self.get_by_name(db, "L2 Engineering")
                return [g] if g else []
        return []
 
    def get_group_members(self, db: Session, group_id: UUID) -> List[User]:
        memberships = db.query(GroupMember).filter(
            GroupMember.group_id == group_id,
            GroupMember.is_deleted == False
        ).all()
        user_ids = [m.user_id for m in memberships]
 
        direct_users = db.query(User.id).filter(
            User.assignment_group_id == group_id,
            User.is_active == True
        ).all()
        direct_user_ids = [u[0] for u in direct_users]
 
        all_member_ids = list(set(user_ids + direct_user_ids))
        if not all_member_ids:
            return []
        return db.query(User).filter(User.id.in_(all_member_ids), User.is_active == True).order_by(User.full_name).all()
 
    def get_assignable_engineers(self, db: Session, group_id: UUID) -> List[User]:
        """
        Returns group members eligible for auto-assignment.
        Includes both GroupMember associations and direct User.assignment_group_id members.
        Excludes group managers and users with manager/admin roles where possible, and respects max ticket capacity.
        """
        memberships = db.query(GroupMember).filter(
            GroupMember.group_id == group_id,
            GroupMember.is_deleted == False
        ).all()
        user_ids = [m.user_id for m in memberships if m.user_id and m.member_role != "Manager"]
        
        direct_users = db.query(User.id).filter(
            User.assignment_group_id == group_id,
            User.is_active == True
        ).all()
        direct_user_ids = [u[0] for u in direct_users]

        all_member_ids = list(set(user_ids + direct_user_ids))
        if not all_member_ids:
            # Check all membership user IDs regardless of role
            all_member_ids = list(set([m.user_id for m in memberships if m.user_id] + direct_user_ids))
            if not all_member_ids:
                return []

        # Get manager IDs registered for this group
        group_manager_ids = [
            gm.manager_id for gm in db.query(GroupManager).filter(GroupManager.group_id == group_id).all()
        ]

        # Prioritize dedicated engineers (excluding managers/admins)
        query = db.query(User).filter(
            User.id.in_(all_member_ids),
            User.is_active == True,
            User.is_deleted == False,
            not_(func.lower(func.coalesce(User.role, "")).in_(["manager", "admin", "administrator", "customer_admin", "msp_admin"]))
        )
        if group_manager_ids:
            query = query.filter(not_(User.id.in_(group_manager_ids)))

        candidates = query.all()
        if not candidates:
            # Fallback to all active group members so routing can consider them
            candidates = db.query(User).filter(
                User.id.in_(all_member_ids),
                User.is_active == True,
                User.is_deleted == False
            ).all()
            if not candidates:
                return []

        # Respect max_active_tickets load limit threshold
        grp = self.get_by_id(db, group_id)
        max_cap = grp.max_active_tickets if (grp and grp.max_active_tickets and grp.max_active_tickets > 0) else 50

        eligible = []
        for user in candidates:
            active_count = db.query(func.count(Ticket.id)).filter(
                Ticket.assigned_to_id == user.id,
                not_(Ticket.status.in_(["Resolved", "Closed", "Cancelled"])),
                Ticket.is_deleted == False
            ).scalar() or 0
            if active_count < max_cap:
                eligible.append(user)

        # Only return eligible engineers who have not reached the max workload cap.
        # When all engineers have reached max_cap, return [] so remaining incidents
        # route to the Available Queue unassigned.
        return eligible
 
    def get_next_round_robin_user(self, db: Session, group_id: UUID) -> Optional[User]:
        engineers = self.get_assignable_engineers(db, group_id)
        if not engineers:
            return None

        # Sort deterministically
        engineers = sorted(engineers, key=lambda u: str(u.id))
        if len(engineers) == 1:
            return engineers[0]

        engineer_ids = [e.id for e in engineers]
        last_ticket = db.query(Ticket.assigned_to_id)\
            .filter(
                Ticket.assignment_group_id == group_id,
                Ticket.assigned_to_id.in_(engineer_ids),
                Ticket.is_deleted == False
            )\
            .order_by(desc(Ticket.created_at))\
            .first()

        if not last_ticket or not last_ticket[0]:
            last_ticket = db.query(Ticket.assigned_to_id)\
                .filter(Ticket.assigned_to_id.in_(engineer_ids), Ticket.is_deleted == False)\
                .order_by(desc(Ticket.created_at))\
                .first()

        if not last_ticket or not last_ticket[0]:
            return engineers[0]

        try:
            last_idx = next(i for i, e in enumerate(engineers) if str(e.id) == str(last_ticket[0]))
            next_idx = (last_idx + 1) % len(engineers)
            return engineers[next_idx]
        except StopIteration:
            return engineers[0]
 
    def get_least_loaded_user(self, db: Session, group_id: UUID) -> Optional[User]:
        engineers = self.get_assignable_engineers(db, group_id)
        if not engineers:
            return None

        # Count open tickets for each engineer (status not Resolved / Closed / Cancelled)
        engineer_ticket_counts = []
        for e in engineers:
            count = db.query(func.count(Ticket.id)).filter(
                Ticket.assigned_to_id == e.id,
                not_(Ticket.status.in_(["Resolved", "Closed", "Cancelled"])),
                Ticket.is_deleted == False
            ).scalar() or 0
            engineer_ticket_counts.append((e, count))

        # Sort by active ticket count ascending
        engineer_ticket_counts.sort(key=lambda x: x[1])
        return engineer_ticket_counts[0][0]

assignment_group_repo = AssignmentGroupRepository()


def ensure_assignment_group_exists(
    db: Session,
    group_id: Optional[UUID] = None,
    msp_id: Optional[UUID] = None,
    customer_id: Optional[UUID] = None,
    organization_id: Optional[UUID] = None,
    creator_id: Optional[UUID] = None,
    name_hint: Optional[str] = None
) -> AssignmentGroup:
    """
    Ensures that an AssignmentGroup exists in the database.
    If group_id is provided, looks up by group_id; if missing, creates it with that ID.
    If group_id is not provided, looks up an active group for the tenant or creates a new one.
    Guarantees that foreign key references to assignment_groups.id will never fail.
    """
    from uuid import uuid4
    from datetime import datetime

    if group_id:
        ag = db.query(AssignmentGroup).filter(AssignmentGroup.id == group_id).first()
        if ag:
            if ag.is_deleted:
                ag.is_deleted = False
                db.add(ag)
                db.flush()
            return ag

    # Check if an existing active group can be returned when group_id is None
    if not group_id:
        existing_q = db.query(AssignmentGroup).filter(AssignmentGroup.is_deleted == False)
        if customer_id:
            existing_q = existing_q.filter(AssignmentGroup.customer_id == customer_id)
        elif msp_id:
            existing_q = existing_q.filter(AssignmentGroup.msp_id == msp_id, AssignmentGroup.customer_id.is_(None))
        existing_ag = existing_q.first()
        if existing_ag:
            return existing_ag

    target_id = group_id or uuid4()
    resolved_owner_type = "CUSTOMER" if customer_id else "MSP"

    # Name derivation
    derived_name = name_hint
    if not derived_name:
        if customer_id:
            from app.models.customer import Customer
            c = db.query(Customer).filter(Customer.id == customer_id).first()
            derived_name = f"{c.name} Support Group" if c else f"Customer Support ({str(target_id)[:8]})"
        elif msp_id:
            from app.models.msp import MSP
            m = db.query(MSP).filter(MSP.id == msp_id).first()
            derived_name = f"{m.name} Operations Group" if m else f"Operations Group ({str(target_id)[:8]})"
        else:
            derived_name = f"Operations Group ({str(target_id)[:8]})"

    # Deduplicate name if needed
    name_check = db.query(AssignmentGroup).filter(
        AssignmentGroup.name == derived_name,
        AssignmentGroup.is_deleted == False
    )
    if msp_id:
        name_check = name_check.filter(AssignmentGroup.msp_id == msp_id)
    if name_check.first():
        derived_name = f"{derived_name} ({str(target_id)[:8]})"

    target_org_id = organization_id
    if not target_org_id and msp_id:
        from app.models.msp import MSP
        m = db.query(MSP).filter(MSP.id == msp_id).first()
        if m:
            target_org_id = m.organization_id

    ag = AssignmentGroup(
        id=target_id,
        name=derived_name,
        owner_type=resolved_owner_type,
        msp_id=msp_id,
        customer_id=customer_id,
        organization_id=target_org_id,
        support_level="L1",
        assignment_method="Manual Claim",
        auto_assign_enabled=True,
        max_active_tickets=50,
        business_hours="24x7 Coverage",
        escalation_policy="Standard Tiered Escalation",
        queue_policy="Standard Manual Queue",
        sla_policy="Default Enterprise SLA",
        is_active=True,
        is_deleted=False,
        created_by=creator_id,
        routing_method_updated_at=datetime.utcnow()
    )
    db.add(ag)
    db.flush()
    return ag