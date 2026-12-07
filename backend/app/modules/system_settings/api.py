from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session
from pydantic import BaseModel
from typing import Optional
from app.api.deps import get_db, get_current_active_user
from app.models.user import User
from app.models.admin_config import AdminSystemConfig
from app.models.customer import Customer
from app.models.ticket import Ticket

router = APIRouter()

class PlatformSettings(BaseModel):
    organization_name: Optional[str] = "Enterprise ITSM Portal"
    ticket_prefix: Optional[str] = "INC"
    business_hours_start: Optional[str] = "09:00"
    business_hours_end: Optional[str] = "18:00"
    timezone: Optional[str] = "UTC+05:30"
    auto_escalation_enabled: Optional[bool] = True
    email_notifications_enabled: Optional[bool] = True
    support_team_available: Optional[bool] = True
    msp_support_team_enabled: Optional[bool] = True

SETTINGS_STORE = PlatformSettings()


def _get_tenant_admin_config(db: Session, current_user: User) -> Optional[AdminSystemConfig]:
    """Fetch tenant-scoped AdminSystemConfig (Customer > MSP > Global)."""
    q = db.query(AdminSystemConfig)
    if current_user.is_superuser:
        return q.filter(AdminSystemConfig.msp_id.is_(None), AdminSystemConfig.customer_id.is_(None)).first() or q.first()

    if current_user.customer_id:
        cfg = q.filter(AdminSystemConfig.customer_id == current_user.customer_id).first()
        if cfg:
            return cfg
        if current_user.msp_id:
            return q.filter(AdminSystemConfig.msp_id == current_user.msp_id, AdminSystemConfig.customer_id.is_(None)).first()
        return None

    if current_user.msp_id:
        return q.filter(AdminSystemConfig.msp_id == current_user.msp_id, AdminSystemConfig.customer_id.is_(None)).first()

    return None


@router.get("", response_model=PlatformSettings)
@router.get("/", response_model=PlatformSettings)
def get_settings(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    """Get system platform settings scoped strictly to the authenticated tenant."""
    resp = PlatformSettings()
    
    db_config = _get_tenant_admin_config(db, current_user)
    if db_config:
        resp.support_team_available = db_config.support_team_available if db_config.support_team_available is not None else True
        if db_config.business_hours_start:
            resp.business_hours_start = db_config.business_hours_start
        if db_config.business_hours_end:
            resp.business_hours_end = db_config.business_hours_end
        if db_config.timezone:
            resp.timezone = db_config.timezone

    if current_user.customer_id:
        cust = db.query(Customer).filter(
            Customer.id == current_user.customer_id,
            Customer.is_deleted == False
        ).first()
        if cust:
            resp.organization_name = cust.name
            resp.msp_support_team_enabled = cust.support_team_available if cust.support_team_available is not None else True
            if cust.support_team_available is not None:
                resp.support_team_available = cust.support_team_available
    elif current_user.msp_id:
        from app.models.msp import MSP
        msp = db.query(MSP).filter(MSP.id == current_user.msp_id).first()
        if msp:
            resp.organization_name = msp.name

    return resp


@router.put("", response_model=PlatformSettings)
@router.put("/", response_model=PlatformSettings)
def update_settings(
    settings_in: PlatformSettings,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    """Update system platform settings for authenticated tenant (Admin only)."""
    user_role = (current_user.role or "").lower()
    is_admin_user = user_role in ["admin", "administrator", "msp_admin", "customer_admin"]
    if not is_admin_user:
        raise HTTPException(status_code=403, detail="Only Admins can update system settings")

    # Scoped config upsert
    if current_user.customer_id:
        cust = db.query(Customer).filter(
            Customer.id == current_user.customer_id,
            Customer.is_deleted == False
        ).first()
        if cust and settings_in.support_team_available is not None:
            cust.support_team_available = settings_in.support_team_available
            db.add(cust)

        db_config = db.query(AdminSystemConfig).filter(AdminSystemConfig.customer_id == current_user.customer_id).first()
        if not db_config:
            db_config = AdminSystemConfig(
                support_team_available=settings_in.support_team_available,
                business_hours_start=settings_in.business_hours_start,
                business_hours_end=settings_in.business_hours_end,
                timezone=settings_in.timezone,
                msp_id=current_user.msp_id,
                customer_id=current_user.customer_id
            )
            db.add(db_config)
        else:
            db_config.support_team_available = settings_in.support_team_available
            db_config.business_hours_start = settings_in.business_hours_start
            db_config.business_hours_end = settings_in.business_hours_end
            db_config.timezone = settings_in.timezone
            db.add(db_config)
    elif current_user.msp_id:
        db_config = db.query(AdminSystemConfig).filter(
            AdminSystemConfig.msp_id == current_user.msp_id,
            AdminSystemConfig.customer_id.is_(None)
        ).first()
        if not db_config:
            db_config = AdminSystemConfig(
                support_team_available=settings_in.support_team_available,
                business_hours_start=settings_in.business_hours_start,
                business_hours_end=settings_in.business_hours_end,
                timezone=settings_in.timezone,
                msp_id=current_user.msp_id,
                customer_id=None
            )
            db.add(db_config)
        else:
            db_config.support_team_available = settings_in.support_team_available
            db_config.business_hours_start = settings_in.business_hours_start
            db_config.business_hours_end = settings_in.business_hours_end
            db_config.timezone = settings_in.timezone
            db.add(db_config)
    else:
        db_config = _get_tenant_admin_config(db, current_user)
        if db_config:
            db_config.support_team_available = settings_in.support_team_available
            db_config.business_hours_start = settings_in.business_hours_start
            db_config.business_hours_end = settings_in.business_hours_end
            db_config.timezone = settings_in.timezone
            db.add(db_config)

    # Scoped customer support_team_available update
    if current_user.customer_id:
        db.query(Customer).filter(
            Customer.id == current_user.customer_id,
            Customer.is_deleted == False
        ).update(
            {Customer.support_team_available: settings_in.support_team_available},
            synchronize_session=False
        )
    elif current_user.msp_id:
        db.query(Customer).filter(
            Customer.msp_id == current_user.msp_id,
            Customer.is_deleted == False
        ).update(
            {Customer.support_team_available: settings_in.support_team_available},
            synchronize_session=False
        )

    # When switching to Direct to MSP mode (support_team_available = False),
    # migrate unassigned customer queue tickets to Pending MSP within authenticated tenant scope
    if not settings_in.support_team_available:
        unassigned_query = db.query(Ticket).filter(
            Ticket.is_deleted == False,
            Ticket.assigned_to_id.is_(None),
            Ticket.waiting_for_msp == False,
            ~Ticket.status.in_(["Resolved", "Closed", "Cancelled"])
        )
        if current_user.customer_id:
            unassigned_query = unassigned_query.filter(Ticket.customer_id == current_user.customer_id)
            if current_user.msp_id:
                unassigned_query = unassigned_query.filter(Ticket.msp_id == current_user.msp_id)
        elif current_user.msp_id:
            unassigned_query = unassigned_query.filter(Ticket.msp_id == current_user.msp_id)
        elif not current_user.is_superuser:
            unassigned_query = unassigned_query.filter(Ticket.id == None)

        unassigned_query.update({
            Ticket.status: "Pending MSP",
            Ticket.waiting_for_msp: True,
            Ticket.support_team_available: False,
            Ticket.assignment_group_id: None,
            Ticket.assigned_group: "Pending MSP"
        }, synchronize_session=False)

    db.commit()
    return settings_in
