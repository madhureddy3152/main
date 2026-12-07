from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session
from typing import List
from uuid import UUID
from app.api.deps import get_db, get_current_active_user, require_role
from app.models.user import User
from app.modules.assignment_group.hierarchy_service import hierarchy_service
from app.modules.assignment_group.hierarchy_schemas import (
    TeamMemberNode, ManagerDashboardMetrics, ManagedGroupOption
)
from typing import Optional

router = APIRouter()

@router.get("", response_model=List[TeamMemberNode])
@router.get("/", response_model=List[TeamMemberNode])
def list_managers(
    customer_id: Optional[str] = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    from app.api.tenant_scope import resolve_tenant_scope
    scope = resolve_tenant_scope(current_user, customer_id)
    if scope.is_customer_user or (scope.scope_type == "SPECIFIC_CUSTOMER" and scope.customer_id):
        return hierarchy_service.get_managers_list(db, msp_id=scope.msp_id, customer_id=scope.customer_id)
    else:
        # MSP Internal Scope: strictly managers with customer_id is None under this MSP
        return hierarchy_service.get_managers_list(db, msp_id=scope.msp_id, customer_id=None)

@router.get("/{id}/team", response_model=List[TeamMemberNode])
def get_manager_team_members(
    id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    """Get list of engineers reporting directly to manager with ID {id}."""
    try:
        mgr_uuid = UUID(id)
    except Exception:
        mgr_uuid = current_user.id

    mgr_user = db.query(User).filter(User.id == mgr_uuid, User.is_deleted == False).first()
    if not mgr_user:
        raise HTTPException(status_code=404, detail="Manager not found")
    if not current_user.is_superuser:
        if current_user.customer_id and mgr_user.customer_id != current_user.customer_id:
            raise HTTPException(status_code=403, detail="Manager belongs to another organization.")
        if current_user.msp_id and mgr_user.msp_id and mgr_user.msp_id != current_user.msp_id:
            raise HTTPException(status_code=403, detail="Manager belongs to another organization.")

    return hierarchy_service.get_manager_team(db, manager_id=mgr_uuid)

@router.get("/{id}/dashboard", response_model=ManagerDashboardMetrics)
def get_manager_dashboard_metrics(
    id: str,
    group_id: Optional[str] = "all",
    date_range: Optional[str] = None,
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    """
    Get Manager Dashboard metrics with multi-team support and optional group_id filter.
    """
    clean_group_id = group_id.split(":")[0] if group_id else "all"
    try:
        mgr_uuid = UUID(id)
    except Exception:
        mgr_uuid = current_user.id

    mgr_user = db.query(User).filter(User.id == mgr_uuid, User.is_deleted == False).first()
    if not mgr_user:
        raise HTTPException(status_code=404, detail="Manager not found")
    if not current_user.is_superuser:
        if current_user.customer_id and mgr_user.customer_id != current_user.customer_id:
            raise HTTPException(status_code=403, detail="Manager belongs to another organization.")
        if current_user.msp_id and mgr_user.msp_id and mgr_user.msp_id != current_user.msp_id:
            raise HTTPException(status_code=403, detail="Manager belongs to another organization.")

    return hierarchy_service.get_manager_dashboard(
        db,
        manager_id=mgr_uuid,
        group_id=clean_group_id,
        date_range=date_range,
        start_date=start_date,
        end_date=end_date,
    )
