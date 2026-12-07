from typing import List, Optional
from uuid import UUID
import re
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.api.deps import get_db, get_current_active_user
from app.models.user import User
from app.models.support_level import SupportLevel
from app.models.assignment_group import AssignmentGroup
from app.modules.support_level.schemas import (
    SupportLevelCreate, SupportLevelUpdate, SupportLevelResponse, SupportLevelReorderRequest,
    SupportLevelCreateResponse, SupportLevelUpdateResponse,
    validate_support_level_code_value, validate_support_level_name_value
)
from app.modules.support_level.repository import support_level_repo
from app.api.tenant_scope import resolve_tenant_scope

router = APIRouter()

ALLOWED_ADMIN_ROLES = {
    "admin", "customer_admin", "customer admin", "customeradmin",
    "msp_admin", "msp admin", "administrator", "super_admin", "superuser", "it_admin"
}
ALLOWED_DELETE_ROLES = {
    "admin", "customer_admin", "customer admin", "customeradmin",
    "msp_admin", "msp admin", "administrator", "super_admin", "superuser", "it_admin"
}

@router.get("", response_model=List[SupportLevelResponse])
@router.get("/", response_model=List[SupportLevelResponse])
def get_support_levels(
    active_only: bool = False,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    """Fetch all configured support levels ordered by display sequence within authenticated scope."""
    scope = resolve_tenant_scope(current_user)
    levels = support_level_repo.get_all(
        db, active_only=active_only, msp_id=scope.msp_id, customer_id=scope.customer_id
    )
    if not levels:
        return []

    # Batch compute group counts for all levels in 1 query with strict multi-tenant boundary isolation
    ag_query = db.query(AssignmentGroup).filter(AssignmentGroup.is_deleted == False)
    if scope.customer_id:
        ag_query = ag_query.filter(
            AssignmentGroup.owner_type == "CUSTOMER",
            AssignmentGroup.customer_id == scope.customer_id
        )
        if scope.msp_id:
            ag_query = ag_query.filter(AssignmentGroup.msp_id == scope.msp_id)
    elif scope.msp_id:
        ag_query = ag_query.filter(
            AssignmentGroup.owner_type == "MSP",
            AssignmentGroup.customer_id.is_(None),
            AssignmentGroup.msp_id == scope.msp_id
        )
    else:
        ag_query = ag_query.filter(AssignmentGroup.id == None)

    assigned_groups = ag_query.with_entities(AssignmentGroup.support_level_id, AssignmentGroup.support_level).all()
    counts_by_id = {}
    counts_by_unlinked_code = {}
    for gid, scode in assigned_groups:
        if gid:
            counts_by_id[gid] = counts_by_id.get(gid, 0) + 1
        elif scode:
            # Only count by code if the group has NO support_level_id (legacy unlinked group)
            counts_by_unlinked_code[scode.strip().lower()] = counts_by_unlinked_code.get(scode.strip().lower(), 0) + 1

    results = []
    for sl in levels:
        resp = SupportLevelResponse.model_validate(sl)
        # Directly linked groups count + unlinked legacy groups with matching code within tenant
        cnt = counts_by_id.get(sl.id, 0)
        if sl.level_code:
            cnt += counts_by_unlinked_code.get(sl.level_code.strip().lower(), 0)
        resp.assigned_groups_count = cnt
        results.append(resp)
    return results

@router.post("", response_model=SupportLevelCreateResponse, status_code=status.HTTP_200_OK)
@router.post("/", response_model=SupportLevelCreateResponse, status_code=status.HTTP_200_OK)
def create_support_level(
    level_in: SupportLevelCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    """Create a new Support Level configuration (Admin restricted)."""
    user_role = (current_user.role or "").lower().strip()
    if user_role not in ALLOWED_ADMIN_ROLES and not current_user.is_superuser:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only Administrators can configure Support Levels."
        )

    target_customer_id = current_user.customer_id
    target_msp_id = current_user.msp_id

    # Validate level_code and level_name consistently (covers model_construct calls too)
    try:
        clean_code = validate_support_level_code_value(level_in.level_code)
        clean_name = validate_support_level_name_value(level_in.level_name)
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc)
        )

    # Validate code uniqueness within tenant scope
    existing_code = support_level_repo.get_by_code(
        db, clean_code, msp_id=target_msp_id, customer_id=target_customer_id
    )
    if existing_code:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Support Level Code '{clean_code}' already exists."
        )

    # Validate name uniqueness within tenant scope
    existing_name = support_level_repo.get_by_name(
        db, clean_name, msp_id=target_msp_id, customer_id=target_customer_id
    )
    if existing_name:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Support Level Name '{clean_name}' already exists."
        )

    new_level = support_level_repo.create(
        db, level_in, msp_id=target_msp_id, customer_id=target_customer_id
    )
    creator_name = current_user.full_name or current_user.email or "Administrator"
    return SupportLevelCreateResponse(
        id=new_level.id,
        httpCode="200",
        message="support level created successful.",
        level_code=new_level.level_code,
        level_name=new_level.level_name,
        is_active=new_level.is_active,
        createdByName=creator_name,
        assigned_groups_count=0,
        created_at=new_level.created_at,
        updated_at=new_level.updated_at,
        data={
            "id": str(new_level.id),
            "level_code": new_level.level_code,
            "level_name": new_level.level_name,
            "is_active": new_level.is_active,
            "createdByName": creator_name,
            "created_at": new_level.created_at.isoformat() if new_level.created_at else None,
            "updated_at": new_level.updated_at.isoformat() if new_level.updated_at else None,
        }
    )

@router.put("/{level_id}", response_model=SupportLevelUpdateResponse, status_code=status.HTTP_200_OK)
def update_support_level(
    level_id: UUID,
    level_in: SupportLevelUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    """Update existing Support Level configuration with strict tenant boundary checks."""
    user_role = (current_user.role or "").lower().strip()
    if user_role not in ALLOWED_ADMIN_ROLES and not current_user.is_superuser:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only Administrators can update Support Levels."
        )

    db_obj = db.query(SupportLevel).filter(SupportLevel.id == level_id).first()
    if not db_obj:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Support Level not found."
        )

    # Cross-tenant and MSP boundary verification
    if current_user.customer_id:
        if db_obj.customer_id != current_user.customer_id:
            if db_obj.customer_id is None:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Cannot modify global or MSP-level Support Levels. You can only manage your organization's custom Support Levels."
                )
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Support Level not found."
            )
    elif current_user.msp_id and not current_user.is_superuser:
        if db_obj.msp_id != current_user.msp_id or db_obj.customer_id is not None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Support Level not found."
            )

    # Uniqueness and format checks if updating code or name within tenant scope
    target_customer_id = current_user.customer_id
    target_msp_id = current_user.msp_id
    fields_set = getattr(level_in, "model_fields_set", set())
    if "level_code" in fields_set and not (level_in.level_code or "").strip():
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Support Level Code cannot be empty."
        )
    if "level_name" in fields_set and not (level_in.level_name or "").strip():
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Support Level Name cannot be empty."
        )

    if level_in.level_code is not None:
        try:
            clean_code = validate_support_level_code_value(level_in.level_code)
        except ValueError as exc:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=str(exc)
            )
        if clean_code.lower() != db_obj.level_code.lower():
            existing_code = support_level_repo.get_by_code(
                db, clean_code, msp_id=target_msp_id, customer_id=target_customer_id
            )
            if existing_code and existing_code.id != db_obj.id:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f"Support Level Code '{clean_code}' already exists."
                )

    if level_in.level_name is not None:
        try:
            clean_name = validate_support_level_name_value(level_in.level_name)
        except ValueError as exc:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=str(exc)
            )
        if clean_name.lower() != db_obj.level_name.lower():
            existing_name = support_level_repo.get_by_name(
                db, clean_name, msp_id=target_msp_id, customer_id=target_customer_id
            )
            if existing_name and existing_name.id != db_obj.id:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f"Support Level Name '{clean_name}' already exists."
                )

    updated = support_level_repo.update(db, db_obj, level_in)
    assigned_count = support_level_repo.get_assigned_groups_count(
        db, updated.id, msp_id=target_msp_id, customer_id=target_customer_id
    )
    modifier_name = current_user.full_name or current_user.email or "Administrator"
    return SupportLevelUpdateResponse(
        id=updated.id,
        httpCode="200",
        message="support level updated successful.",
        level_code=updated.level_code,
        level_name=updated.level_name,
        is_active=updated.is_active,
        updatedByName=modifier_name,
        assigned_groups_count=assigned_count,
        created_at=updated.created_at,
        updated_at=updated.updated_at,
        data={
            "id": str(updated.id),
            "level_code": updated.level_code,
            "level_name": updated.level_name,
            "is_active": updated.is_active,
            "updatedByName": modifier_name,
            "created_at": updated.created_at.isoformat() if updated.created_at else None,
            "updated_at": updated.updated_at.isoformat() if updated.updated_at else None,
        }
    )

@router.delete("/{level_id}")
def delete_support_level(
    level_id: UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    """Delete a Support Level with strict multi-tenant boundaries."""
    user_role = (current_user.role or "").lower().strip()
    if user_role not in ALLOWED_DELETE_ROLES and not current_user.is_superuser:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only Administrators can delete Support Levels."
        )

    db_obj = db.query(SupportLevel).filter(SupportLevel.id == level_id).first()
    if not db_obj:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Support Level not found."
        )

    if current_user.customer_id:
        if db_obj.customer_id != current_user.customer_id:
            if db_obj.customer_id is None:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Cannot delete global or MSP-level Support Levels. You can only delete your organization's custom Support Levels."
                )
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Support Level not found."
            )
    elif current_user.msp_id and not current_user.is_superuser:
        if db_obj.msp_id != current_user.msp_id or db_obj.customer_id is not None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Support Level not found."
            )

    # Check if any assignment groups or incidents are associated with this support level within tenant
    from app.models.ticket import Ticket
    from sqlalchemy import or_

    ag_q = db.query(AssignmentGroup).filter(
        AssignmentGroup.is_deleted == False,
        or_(
            AssignmentGroup.support_level_id == level_id,
            AssignmentGroup.support_level == db_obj.level_code
        )
    )
    if current_user.customer_id:
        ag_q = ag_q.filter(AssignmentGroup.customer_id == current_user.customer_id)
    elif current_user.msp_id and not current_user.is_superuser:
        ag_q = ag_q.filter(AssignmentGroup.msp_id == current_user.msp_id, AssignmentGroup.customer_id.is_(None))

    associated_groups = ag_q.all()
    if associated_groups:
        group_ids = [g.id for g in associated_groups]
        active_incidents = db.query(Ticket).filter(
            Ticket.is_deleted == False,
            ~Ticket.status.in_(["Closed", "Cancelled", "Resolved"]),
            Ticket.assignment_group_id.in_(group_ids)
        ).count()
        if active_incidents > 0:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Cannot delete support level '{db_obj.level_code}' because {active_incidents} active incident(s) are assigned to groups with this support level. Please reassign the incidents before deleting."
            )
        else:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Cannot delete support level '{db_obj.level_code}' because it is assigned to {len(associated_groups)} assignment group(s). Please change the support level of these groups before deleting."
            )

    lvl_code = db_obj.level_code
    db.delete(db_obj)
    db.commit()
    return {
        "success": True,
        "message": f"Support level '{lvl_code}' deleted successfully",
        "data": {
            "id": str(level_id),
            "level_code": lvl_code,
            "deleted": True
        }
    }

@router.post("/reorder", response_model=List[SupportLevelResponse])
def reorder_support_levels(
    reorder_in: SupportLevelReorderRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    """Reorder Support Level display sequence within authenticated scope."""
    user_role = (current_user.role or "").lower().strip()
    if user_role not in ALLOWED_ADMIN_ROLES and not current_user.is_superuser:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only Administrators can reorder Support Levels."
        )

    for idx, l_id in enumerate(reorder_in.level_ids, start=1):
        sl = db.query(SupportLevel).filter(SupportLevel.id == l_id).first()
        if sl:
            if current_user.customer_id:
                if sl.customer_id != current_user.customer_id:
                    continue
            elif current_user.msp_id and not current_user.is_superuser:
                if sl.msp_id != current_user.msp_id or sl.customer_id is not None:
                    continue
            sl.display_order = idx
    db.commit()

    return get_support_levels(active_only=False, db=db, current_user=current_user)

