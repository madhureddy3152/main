import secrets
from datetime import datetime, timedelta
from sqlalchemy.orm import Session
from typing import List, Optional
from uuid import UUID
from app.models.user import User
from app.models.assignment_group import GroupMember
from app.core.security import get_password_hash
from app.modules.user_management.schemas import UserAdminCreate, UserAdminUpdate

class UserManagementRepository:
    def get_multi(self, db: Session, skip: int = 0, limit: Optional[int] = None, msp_id: Optional[UUID] = None, customer_id: Optional[UUID] = None) -> List[User]:
        query = db.query(User).filter(User.is_deleted == False)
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
        query = query.order_by(User.full_name).offset(skip)
        if limit is not None and limit > 0:
            query = query.limit(limit)
        return query.all()

    def get_by_id(self, db: Session, user_id: UUID) -> Optional[User]:
        return db.query(User).filter(User.id == user_id, User.is_deleted == False).first()

    def create(
        self, 
        db: Session, 
        obj_in: UserAdminCreate, 
        raw_temp_password: str,
        creator_msp_id: Optional[UUID] = None,
        creator_customer_id: Optional[UUID] = None
    ) -> User:
        # Use manually provided employee_id preserving case
        emp_id = obj_in.employee_id.strip() if obj_in.employee_id else None

        target_customer_id = obj_in.customer_id if getattr(obj_in, "customer_id", None) is not None else creator_customer_id
        target_msp_id = getattr(obj_in, "msp_id", None) if getattr(obj_in, "msp_id", None) is not None else creator_msp_id

        # Purge any stale soft-deleted user records with matching email or employee_id (scoped to tenant)
        clean_in_email = obj_in.email.strip().lower()
        stale_filter = (User.email == clean_in_email) | User.email.ilike(f"%_{clean_in_email}")
        if emp_id:
            if target_customer_id:
                stale_filter = stale_filter | ((User.employee_id == emp_id) & (User.customer_id == target_customer_id))
            elif target_msp_id:
                stale_filter = stale_filter | ((User.employee_id == emp_id) & (User.msp_id == target_msp_id) & (User.customer_id.is_(None)))
            else:
                stale_filter = stale_filter | (User.employee_id == emp_id)

        stale_users = db.query(User).filter(
            stale_filter,
            User.is_deleted == True
        ).all()
        for su in stale_users:
            db.query(GroupMember).filter(GroupMember.user_id == su.id).delete(synchronize_session=False)
            db.delete(su)
        db.flush()

        # Lift deletion restriction in DeletedUserRegistry if this is an explicit authorized re-onboarding
        from app.models.deleted_user_registry import DeletedUserRegistry
        active_tombstones = db.query(DeletedUserRegistry).filter(
            DeletedUserRegistry.email.ilike(clean_in_email),
            DeletedUserRegistry.is_active == True
        )
        if target_msp_id:
            active_tombstones = active_tombstones.filter(DeletedUserRegistry.msp_id == target_msp_id)
        if target_customer_id:
            active_tombstones = active_tombstones.filter(DeletedUserRegistry.customer_id == target_customer_id)
        
        for tomb in active_tombstones.all():
            tomb.is_active = False
            db.add(tomb)

        # ── Domain-based Customer Auto-Assignment & Domain Validation ─────────
        if obj_in.email and "@" in obj_in.email:
            from app.models.customer import Customer
            from sqlalchemy import func
            from fastapi import HTTPException

            email_domain = obj_in.email.strip().split("@")[1].lower()
            matched_customer = db.query(Customer).filter(
                func.lower(Customer.domain) == email_domain,
                Customer.is_deleted == False
            ).first()

            # Auto-assign to matched customer ONLY if user is NOT explicitly created as MSP internal staff
            if matched_customer and obj_in.customer_id is not None:
                target_customer_id = matched_customer.id
                if matched_customer.msp_id:
                    target_msp_id = matched_customer.msp_id
            elif target_customer_id:
                # User assigned to a specific customer ID -> verify email domain matches customer's primary domain
                target_cust_obj = db.query(Customer).filter(Customer.id == target_customer_id, Customer.is_deleted == False).first()
                if target_cust_obj and target_cust_obj.domain:
                    cust_dom = target_cust_obj.domain.strip().lower()
                    if email_domain != cust_dom:
                        raise HTTPException(
                            status_code=400,
                            detail=f"Email domain '@{email_domain}' does not match Customer Organization '{target_cust_obj.name}' primary domain '@{cust_dom}'. Onboarded employees must match the customer's domain."
                        )

        # 1. Check if email already exists anywhere in the system - EMAIL IS STRICTLY GLOBALLY UNIQUE
        clean_in_email = obj_in.email.strip().lower()
        if "@workspace.scaloz.com" in clean_in_email:
            prefix = clean_in_email.split("@workspace.scaloz.com")[0]
            if "@" in prefix:
                clean_in_email = prefix

        cand_emails = list(set([clean_in_email, f"{clean_in_email}@workspace.scaloz.com", obj_in.email.strip().lower()]))
        existing_email_user = db.query(User).filter(
            User.email.in_(cand_emails),
            User.is_deleted == False
        ).first()

        if existing_email_user:
            from fastapi import HTTPException, status
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"User with email '{clean_in_email}' is already registered in the system."
            )

        # 2. Check if employee_id already exists within the SAME tenant/organization (NOT global)
        if emp_id:
            emp_check_q = db.query(User).filter(
                User.employee_id == emp_id,
                User.is_deleted == False
            )
            if target_customer_id:
                emp_check_q = emp_check_q.filter(User.customer_id == target_customer_id)
            elif target_msp_id:
                emp_check_q = emp_check_q.filter(
                    User.msp_id == target_msp_id,
                    User.customer_id.is_(None)
                )

            existing_emp = emp_check_q.first()
            if existing_emp:
                from fastapi import HTTPException, status
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail=f"Employee ID '{emp_id}' is already registered in your organization."
                )

        assigned_group_id = obj_in.assignment_group_id
        if assigned_group_id:
            from app.modules.assignment_group.repository import ensure_assignment_group_exists
            ag = ensure_assignment_group_exists(
                db=db,
                group_id=assigned_group_id,
                msp_id=target_msp_id,
                customer_id=target_customer_id,
                name_hint=f"{obj_in.full_name} Team" if (obj_in.role or "").lower() in ("manager", "msp_manager", "incident_manager") else None
            )
            assigned_group_id = ag.id

        prob_assigned_group_id = getattr(obj_in, "problem_assignment_group_id", None)
        if prob_assigned_group_id:
            from app.modules.assignment_group.repository import ensure_assignment_group_exists
            pag = ensure_assignment_group_exists(
                db=db,
                group_id=prob_assigned_group_id,
                msp_id=target_msp_id,
                customer_id=target_customer_id,
                name_hint=f"{obj_in.full_name} Problem Team" if (obj_in.role or "").lower() in ("problem_manager",) else None
            )
            prob_assigned_group_id = pag.id

        now = datetime.utcnow()
        is_customer = bool(target_customer_id) or (obj_in.role or "").lower() == "customer_admin"
        inferred_user_type = "customer" if is_customer else "msp"

        user = User(
            email=obj_in.email.strip().lower(),
            full_name=obj_in.full_name,
            employee_id=emp_id,
            user_type=inferred_user_type,
            hashed_password=get_password_hash(raw_temp_password),
            role=obj_in.role,
            module_roles=getattr(obj_in, "module_roles", None) or [],
            is_active=obj_in.is_active if obj_in.is_active is not None else True,
            is_superuser=obj_in.is_superuser if obj_in.is_superuser is not None else False,
            must_change_password=False,
            password_changed_at=None,
            temp_password_created_at=now,
            temp_password_expires_at=now + timedelta(hours=24),
            last_login_at=None,
            reports_to_user_id=obj_in.reports_to_user_id,
            manager_id=obj_in.reports_to_user_id,
            assignment_group_id=assigned_group_id,
            problem_assignment_group_id=prob_assigned_group_id,
            msp_id=target_msp_id,
            customer_id=target_customer_id
        )
        db.add(user)
        db.flush()

        from app.models.assignment_group import GroupManager, GroupMember

        MANAGER_ROLES = {
            "manager", "msp_manager", "admin", "msp_admin", "customer_admin", "administrator",
            "incident_manager", "problem_manager"
        }

        if assigned_group_id:
            role_lower = (obj_in.role or "").lower()
            if role_lower in MANAGER_ROLES:
                db.add(GroupManager(group_id=assigned_group_id, manager_id=user.id))
            else:
                db.add(GroupMember(group_id=assigned_group_id, user_id=user.id))

        if prob_assigned_group_id:
            role_lower = (obj_in.role or "").lower()
            mod_roles_lower = [mr.lower() for mr in (getattr(obj_in, "module_roles", []) or [])]
            if role_lower == "problem_manager" or "problem_manager" in mod_roles_lower or role_lower in MANAGER_ROLES:
                db.add(GroupManager(group_id=prob_assigned_group_id, manager_id=user.id))
            else:
                db.add(GroupMember(group_id=prob_assigned_group_id, user_id=user.id))

        db.commit()
        db.refresh(user)
        return user

    def update(self, db: Session, user: User, obj_in: UserAdminUpdate) -> User:
        from app.models.assignment_group import GroupManager, GroupMember

        MANAGER_ROLES = {
            "manager", "msp_manager", "admin", "msp_admin", "customer_admin", "administrator",
            "incident_manager", "problem_manager"
        }

        old_name = user.full_name
        update_data = obj_in.model_dump(exclude_unset=True)
        if "password" in update_data and update_data["password"]:
            user.hashed_password = get_password_hash(update_data.pop("password"))

        if "assignment_group_id" in update_data:
            new_gid = update_data["assignment_group_id"]
            if new_gid:
                from app.modules.assignment_group.repository import ensure_assignment_group_exists
                ag = ensure_assignment_group_exists(
                    db=db,
                    group_id=new_gid,
                    msp_id=user.msp_id,
                    customer_id=user.customer_id
                )
                user.assignment_group_id = ag.id
                update_data["assignment_group_id"] = ag.id
            else:
                user.assignment_group_id = None

        if "problem_assignment_group_id" in update_data:
            new_pgid = update_data["problem_assignment_group_id"]
            if new_pgid:
                from app.modules.assignment_group.repository import ensure_assignment_group_exists
                pag = ensure_assignment_group_exists(
                    db=db,
                    group_id=new_pgid,
                    msp_id=user.msp_id,
                    customer_id=user.customer_id
                )
                user.problem_assignment_group_id = pag.id
                update_data["problem_assignment_group_id"] = pag.id
            else:
                user.problem_assignment_group_id = None

        if "reports_to_user_id" in update_data:
            user.reports_to_user_id = update_data["reports_to_user_id"]
            user.manager_id = update_data["reports_to_user_id"]

        for field, val in update_data.items():
            if field not in ["assignment_group_id", "problem_assignment_group_id", "reports_to_user_id"]:
                setattr(user, field, val)

        target_role = (update_data.get("role", user.role) or "").lower()
        is_tech = target_role in [
            "agent", "l1_agent", "l2_engineer", "l3_engineer", "manager", "msp_manager",
            "incident_manager", "incident_agent_l1", "incident_agent_l2", "incident_agent_l3",
            "problem_manager", "problem_agent_l1", "problem_agent_l2", "problem_agent_l3", "problem_agent"
        ] or target_role.startswith("incident_agent_") or target_role.startswith("problem_agent_") or target_role in MANAGER_ROLES

        # Synchronize GroupManager and GroupMember mappings on group or role update
        if not is_tech and "role" in update_data:
            user.assignment_group_id = None
            user.problem_assignment_group_id = None
            user.reports_to_user_id = None
            user.manager_id = None
            db.query(GroupManager).filter(GroupManager.manager_id == user.id).delete(synchronize_session=False)
            db.query(GroupMember).filter(GroupMember.user_id == user.id).delete(synchronize_session=False)
        else:
            if "assignment_group_id" in update_data or "role" in update_data:
                target_group_id = update_data.get("assignment_group_id", user.assignment_group_id)

                if target_group_id:
                    if target_role in MANAGER_ROLES or getattr(user, "is_superuser", False):
                        existing_mgr = db.query(GroupManager).filter(
                            GroupManager.group_id == target_group_id,
                            GroupManager.manager_id == user.id,
                            GroupManager.is_deleted == False
                        ).first()
                        if not existing_mgr:
                            db.add(GroupManager(group_id=target_group_id, manager_id=user.id))
                    else:
                        existing_mem = db.query(GroupMember).filter(
                            GroupMember.group_id == target_group_id,
                            GroupMember.user_id == user.id,
                            GroupMember.is_deleted == False
                        ).first()
                        if not existing_mem:
                            db.add(GroupMember(group_id=target_group_id, user_id=user.id))

            if "problem_assignment_group_id" in update_data or "role" in update_data or "module_roles" in update_data:
                target_prob_gid = update_data.get("problem_assignment_group_id", user.problem_assignment_group_id)
                if target_prob_gid:
                    mod_roles_lower = [mr.lower() for mr in (user.module_roles or [])]
                    is_prob_mgr = target_role == "problem_manager" or "problem_manager" in mod_roles_lower or target_role in MANAGER_ROLES or getattr(user, "is_superuser", False)
                    if is_prob_mgr:
                        existing_mgr = db.query(GroupManager).filter(
                            GroupManager.group_id == target_prob_gid,
                            GroupManager.manager_id == user.id,
                            GroupManager.is_deleted == False
                        ).first()
                        if not existing_mgr:
                            db.add(GroupManager(group_id=target_prob_gid, manager_id=user.id))
                    else:
                        existing_mem = db.query(GroupMember).filter(
                            GroupMember.group_id == target_prob_gid,
                            GroupMember.user_id == user.id,
                            GroupMember.is_deleted == False
                        ).first()
                        if not existing_mem:
                            db.add(GroupMember(group_id=target_prob_gid, user_id=user.id))

        new_name = user.full_name

        # ── Cascade User Name Update Across Database Records ──────────────────
        if new_name and old_name != new_name:
            try:
                from app.models.customer import Customer
                from app.models.assignment_group import AssignmentGroup

                # Update CSM name in customer table if denormalized string is present
                if hasattr(Customer, "csm_name"):
                    db.query(Customer).filter(Customer.csm_id == user.id).update({"csm_name": new_name}, synchronize_session=False)

                # Update group manager name in assignment_group table if denormalized string is present
                if hasattr(AssignmentGroup, "manager_name"):
                    db.query(AssignmentGroup).filter(AssignmentGroup.manager_id == user.id).update({"manager_name": new_name}, synchronize_session=False)
            except Exception as sync_err:
                import logging
                logging.getLogger("user_management").warning(f"Cascading user name update failed: {sync_err}")

        # Domain-based Customer Auto-Assignment & Validation on update
        # GUARD: Only run when the user belongs to a customer (not MSP-internal users with customer_id=None)
        # AND only when the email is actually being changed in this update.
        email_is_changing = "email" in update_data
        if user.customer_id and email_is_changing and user.email and "@" in user.email:
            from app.models.customer import Customer
            from sqlalchemy import func
            from fastapi import HTTPException

            email_domain = user.email.strip().split("@")[1].lower()
            matched_customer = db.query(Customer).filter(
                func.lower(Customer.domain) == email_domain,
                Customer.is_deleted == False
            ).first()

            if matched_customer and user.customer_id is not None:
                user.customer_id = matched_customer.id
                if matched_customer.msp_id:
                    user.msp_id = matched_customer.msp_id
            elif user.customer_id:
                target_cust_obj = db.query(Customer).filter(Customer.id == user.customer_id, Customer.is_deleted == False).first()
                if target_cust_obj and target_cust_obj.domain:
                    cust_dom = target_cust_obj.domain.strip().lower()
                    if email_domain != cust_dom:
                        # Rollback the in-progress ORM mutations before raising so the session is clean
                        try:
                            db.rollback()
                        except Exception:
                            pass
                        raise HTTPException(
                            status_code=400,
                            detail=f"Email domain '@{email_domain}' does not match Customer Organization '{target_cust_obj.name}' primary domain '@{cust_dom}'. Onboarded employees must match the customer's domain."
                        )

        # Synchronize UserMembership on active status change
        if "is_active" in update_data:
            from app.models.user_membership import UserMembership
            if update_data["is_active"] is False:
                user.is_active = False
                user.activation_status = "Disabled"
                db.query(UserMembership).filter(UserMembership.user_id == user.id).update(
                    {"is_active": False, "status": "INACTIVE"}, synchronize_session=False
                )
            else:
                user.is_active = True
                user.activation_status = "Active"
                db.query(UserMembership).filter(UserMembership.user_id == user.id).update(
                    {"is_active": True, "status": "ACTIVE"}, synchronize_session=False
                )

        db.add(user)
        db.commit()
        db.refresh(user)
        return user


    def remove(
        self,
        db: Session,
        user: User,
        deleted_by_id: Optional[UUID] = None,
        deleted_by_email: Optional[str] = None,
        reason: Optional[str] = "Admin deletion"
    ) -> bool:
        # Extract clean canonical email before any deletion prefix
        raw_email = (user.email or "").strip().lower()
        clean_email = raw_email
        if clean_email.startswith("deleted_"):
            parts = clean_email.split("_", 2)
            clean_email = parts[-1] if len(parts) >= 3 else clean_email

        clean_emp_id = (user.employee_id or "").strip()
        if clean_emp_id.startswith("DEL-"):
            parts = clean_emp_id.split("-", 2)
            clean_emp_id = parts[-1] if len(parts) >= 3 else clean_emp_id

        # 1. Register durable tombstone in DeletedUserRegistry (prevents SSO recreation)
        from app.models.deleted_user_registry import DeletedUserRegistry
        tombstone = db.query(DeletedUserRegistry).filter(
            DeletedUserRegistry.email.ilike(clean_email),
            DeletedUserRegistry.msp_id == user.msp_id,
            DeletedUserRegistry.customer_id == user.customer_id
        ).first()

        now = datetime.utcnow()
        if not tombstone:
            tombstone = DeletedUserRegistry(
                workspace_user_id=user.workspace_user_id,
                email=clean_email,
                msp_id=user.msp_id,
                customer_id=user.customer_id,
                deleted_user_id=user.id,
                deleted_by_id=deleted_by_id,
                deleted_by_email=deleted_by_email,
                deleted_at=now,
                reason=reason or "Admin deletion",
                is_active=True
            )
            db.add(tombstone)
        else:
            tombstone.workspace_user_id = user.workspace_user_id or tombstone.workspace_user_id
            tombstone.deleted_user_id = user.id
            tombstone.deleted_by_id = deleted_by_id
            tombstone.deleted_by_email = deleted_by_email
            tombstone.deleted_at = now
            tombstone.reason = reason or "Admin deletion"
            tombstone.is_active = True
            db.add(tombstone)

        # 2. Soft-delete user account safely without breaking PostgreSQL foreign keys
        user.is_deleted = True
        user.is_active = False
        user.activation_status = "Disabled"
        user.deleted_at = now

        import time
        timestamp = int(time.time())
        if not raw_email.startswith("deleted_"):
            user.email = f"deleted_{timestamp}_{clean_email}"
        if not clean_emp_id.startswith("DEL-") and clean_emp_id:
            user.employee_id = f"DEL-{timestamp}-{clean_emp_id}"

        # 3. Clean up group memberships, manager hierarchies, and user memberships
        from app.models.user_membership import UserMembership
        from app.models.assignment_group import GroupManager, GroupMember
        from app.models.audit_log import AuditLog

        db.query(UserMembership).filter(UserMembership.user_id == user.id).update(
            {"is_active": False, "status": "DELETED"}, synchronize_session=False
        )
        db.query(GroupMember).filter(GroupMember.user_id == user.id).delete(synchronize_session=False)
        db.query(GroupManager).filter(GroupManager.manager_id == user.id).delete(synchronize_session=False)
        db.query(User).filter(User.manager_id == user.id).update({"manager_id": None}, synchronize_session=False)
        db.query(User).filter(User.reports_to_user_id == user.id).update({"reports_to_user_id": None}, synchronize_session=False)

        # 4. Audit Log
        audit_entry = AuditLog(
            action="USER_DELETED",
            entity_type="User",
            entity_id=user.id,
            actor_id=deleted_by_id,
            actor_email=deleted_by_email or "admin",
            msp_id=user.msp_id,
            customer_id=user.customer_id,
            details=f"User '{clean_email}' permanently removed from ITSM tenant membership. Deletion tombstone registered."
        )
        db.add(audit_entry)

        db.commit()
        return True

user_mgmt_repo = UserManagementRepository()
