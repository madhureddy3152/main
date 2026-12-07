from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session
from typing import List, Optional
from pydantic import BaseModel, UUID4, ConfigDict
from datetime import datetime
from app.api.deps import get_db, require_role, get_current_active_user
from app.models.user import User
from app.models.audit_log import AuditLog

router = APIRouter()

class AuditLogResponse(BaseModel):
    id: Optional[UUID4] = None
    action: Optional[str] = ""
    entity_type: Optional[str] = ""
    entity_id: Optional[UUID4] = None
    actor_email: Optional[str] = None
    details: Optional[str] = None
    ip_address: Optional[str] = None
    created_at: Optional[datetime] = None

    model_config = ConfigDict(from_attributes=True)

@router.get("", response_model=List[AuditLogResponse])
@router.get("/", response_model=List[AuditLogResponse])
def get_audit_logs(

    skip: int = 0,
    limit: int = 100,
    action: Optional[str] = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_role("admin", "administrator", "msp_admin", "customer_admin"))
):
    """Retrieve security audit logs scoped to the authenticated user's tenant."""
    q = db.query(AuditLog)

    # Tenant isolation: filter by authenticated identity
    if current_user.customer_id:
        # Customer users: only see logs within their customer scope
        q = q.filter(AuditLog.customer_id == current_user.customer_id)
    elif current_user.msp_id:
        # MSP users: see logs within their MSP scope
        q = q.filter(AuditLog.msp_id == current_user.msp_id)
    else:
        q = q.filter(AuditLog.id == None)

    if action:
        q = q.filter(AuditLog.action == action)
    return q.order_by(AuditLog.created_at.desc()).offset(skip).limit(limit).all()

