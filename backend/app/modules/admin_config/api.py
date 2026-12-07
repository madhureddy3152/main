from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.api.deps import get_db, get_current_active_user
from app.models.user import User
from app.models.admin_config import AdminSystemConfig
from app.modules.admin_config.schemas import AdminSystemConfigResponse, AdminSystemConfigUpdate

router = APIRouter(prefix="/admin/config", tags=["admin-config"])


def _get_scoped_config(db: Session, current_user: User, for_update: bool = False) -> AdminSystemConfig:
    """
    Retrieve or create the admin system config record for the authenticated tenant.
    Scoping: customer_id > msp_id.
    """
    q = db.query(AdminSystemConfig)

    if current_user.customer_id:
        config = q.filter(AdminSystemConfig.customer_id == current_user.customer_id).first()
        if not config and not for_update and current_user.msp_id:
            # Fall back to MSP-level config for read-only view
            config = q.filter(
                AdminSystemConfig.msp_id == current_user.msp_id,
                AdminSystemConfig.customer_id.is_(None)
            ).first()
    elif current_user.msp_id:
        config = q.filter(
            AdminSystemConfig.msp_id == current_user.msp_id,
            AdminSystemConfig.customer_id.is_(None)
        ).first()
    else:
        raise HTTPException(status_code=403, detail="Tenant context required to access configuration.")

    if not config or (for_update and current_user.customer_id and config.customer_id != current_user.customer_id):
        config = AdminSystemConfig(
            reopen_sla_policy="continue",
            reopen_assignment_policy="previous_engineer",
            auto_close_enabled=True,
            auto_close_days=5,
            acknowledgement_sla_enabled=True,
            acknowledgement_target_minutes=15,
            default_business_hours_mode="24x7",
            msp_id=current_user.msp_id,
            customer_id=current_user.customer_id,
        )
        db.add(config)
        db.commit()
        db.refresh(config)
    else:
        # Self-heal missing/None boolean or crucial defaults on legacy records
        needs_commit = False
        if getattr(config, "auto_close_enabled", None) is None:
            config.auto_close_enabled = True
            needs_commit = True
        if getattr(config, "acknowledgement_sla_enabled", None) is None:
            config.acknowledgement_sla_enabled = True
            needs_commit = True
        if getattr(config, "allow_manual_assignment", None) is None:
            config.allow_manual_assignment = True
            needs_commit = True
        if getattr(config, "allow_auto_claim", None) is None:
            config.allow_auto_claim = True
            needs_commit = True

        if needs_commit:
            db.add(config)
            db.commit()
            db.refresh(config)

    return config


@router.get("", response_model=AdminSystemConfigResponse)
def get_admin_config(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    return _get_scoped_config(db, current_user, for_update=False)

@router.put("", response_model=AdminSystemConfigResponse)
def update_admin_config(
    payload: AdminSystemConfigUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    user_role = (current_user.role or "").lower()
    is_admin = user_role in ("admin", "customer_admin", "msp_admin", "administrator")
    if not is_admin:
        raise HTTPException(status_code=403, detail="Admin privileges required to update system configuration.")

    config = _get_scoped_config(db, current_user, for_update=True)

    update_dict = payload.model_dump(exclude_unset=True) if hasattr(payload, "model_dump") else payload.dict(exclude_unset=True)
    for field, val in update_dict.items():
        if hasattr(config, field):
            setattr(config, field, val)

    db.commit()
    db.refresh(config)
    return config

