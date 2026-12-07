import logging
from fastapi import APIRouter, Depends, HTTPException, status, Query
import app.db.base
from sqlalchemy import or_, func
from sqlalchemy.orm import Session
from typing import Any, Dict, List, Optional, Union
from uuid import UUID
from pydantic import BaseModel, UUID4, ConfigDict, model_validator
from app.api.deps import get_db, require_role, get_current_active_user, get_current_active_user_optional
from app.models.user import User
from app.models.sla import SLA
from app.core.schemas import StandardResponseMixin

logger = logging.getLogger(__name__)
router = APIRouter()

def _normalize_num(val):
    if val is None:
        return None
    try:
        f = float(val)
        return int(f) if f.is_integer() else f
    except (ValueError, TypeError):
        return val

class SLAPriorityTarget(BaseModel):
    priority: str
    response_time_minutes: int
    resolution_time_minutes: int

    model_config = ConfigDict(from_attributes=True)

class SLATierFormattedResponse(BaseModel):
    success: bool = True
    message: str = "SLA records retrieved successfully"
    id: Optional[Union[UUID4, str]] = None
    name: str = ""
    data: List[SLAPriorityTarget] = []
    business_hours_only: Optional[bool] = False
    business_hours_mode: Optional[str] = "24x7"
    business_hours_text: Optional[str] = "24x7 Continuous Calendar Hours (365 Days / 24 Hours)"
    business_days: Optional[List[str]] = ["Mon", "Tue", "Wed", "Thu", "Fri"]
    business_hours_start: Optional[str] = "09:00"
    business_hours_end: Optional[str] = "18:00"
    timezone: Optional[str] = "IST (+5:30)"
    reopen_window_hours: Optional[Union[int, float]] = 24
    reopen_window_unit: Optional[str] = "days"
    reopen_timer_behavior: Optional[str] = "resume"
    reopen_assignment_route: Optional[str] = "previous_engineer"
    auto_close_days: Optional[Union[int, float]] = 1
    customer_id: Optional[Union[UUID4, str]] = None
    msp_id: Optional[Union[UUID4, str]] = None

    model_config = ConfigDict(from_attributes=True)

    @property
    def tier_name(self) -> str:
        return self.name

class SLAPriorityItem(BaseModel):
    id: Optional[UUID4] = None
    name: Optional[str] = ""
    priority: Optional[str] = "P3 - Moderate"
    response_time_minutes: Optional[int] = 0
    resolution_time_minutes: Optional[int] = 0

    model_config = ConfigDict(from_attributes=True)

class SLATierGroupResponse(StandardResponseMixin):
    id: Optional[Union[UUID4, str]] = None
    name: Optional[str] = ""
    tier_name: Optional[str] = None
    description: Optional[str] = None
    customer_id: Optional[UUID4] = None
    msp_id: Optional[UUID4] = None
    business_hours_only: Optional[bool] = True
    business_hours_mode: Optional[str] = None
    business_hours_text: Optional[str] = None
    business_days: Optional[List[str]] = None
    business_hours_start: Optional[str] = None
    business_hours_end: Optional[str] = None
    timezone: Optional[str] = None
    reopen_window_hours: Optional[float] = None
    reopen_window_unit: Optional[str] = None
    reopen_timer_behavior: Optional[str] = None
    reopen_assignment_route: Optional[str] = None
    auto_close_days: Optional[float] = None
    priorities: List[SLAPriorityItem] = []

    model_config = ConfigDict(from_attributes=True)

class SLAResponse(StandardResponseMixin):
    id: Optional[UUID4] = None
    name: Optional[str] = ""
    tier_name: Optional[str] = None
    description: Optional[str] = None
    priority: Optional[str] = "P3 - Moderate"
    response_time_minutes: Optional[int] = 0
    resolution_time_minutes: Optional[int] = 0
    business_hours_only: Optional[bool] = None
    business_hours_mode: Optional[str] = None
    business_hours_text: Optional[str] = None
    business_days: Optional[List[str]] = None
    business_hours_start: Optional[str] = None
    business_hours_end: Optional[str] = None
    timezone: Optional[str] = None
    reopen_window_hours: Optional[float] = None
    reopen_window_unit: Optional[str] = None
    reopen_timer_behavior: Optional[str] = None
    reopen_assignment_route: Optional[str] = None
    auto_close_days: Optional[float] = None
    customer_id: Optional[UUID4] = None
    msp_id: Optional[UUID4] = None

    model_config = ConfigDict(from_attributes=True)

class SLATierPriorityTarget(BaseModel):
    respMins: Optional[int] = 0
    resMins: Optional[int] = 0
    reopenMins: Optional[int] = None

class SLATierResponse(BaseModel):
    id: Optional[str] = ""
    name: Optional[str] = ""
    description: Optional[str] = None
    customer_id: Optional[UUID4] = None
    msp_id: Optional[UUID4] = None
    business_hours_mode: Optional[str] = None
    business_hours_text: Optional[str] = None
    business_days: Optional[List[str]] = None
    business_hours_start: Optional[str] = None
    business_hours_end: Optional[str] = None
    timezone: Optional[str] = None
    reopen_window_hours: Optional[float] = None
    reopen_window_unit: Optional[str] = None
    reopen_timer_behavior: Optional[str] = None
    reopen_assignment_route: Optional[str] = None
    auto_close_days: Optional[float] = None
    p1: Optional[SLATierPriorityTarget] = None
    p2: Optional[SLATierPriorityTarget] = None
    p3: Optional[SLATierPriorityTarget] = None
    p4: Optional[SLATierPriorityTarget] = None

    model_config = ConfigDict(from_attributes=True)

class SLAUpdate(BaseModel):
    name: Optional[str] = None
    description: Optional[str] = None
    response_time_minutes: Optional[int] = None
    resolution_time_minutes: Optional[int] = None
    business_hours_only: Optional[bool] = None
    reopen_window_hours: Optional[float] = None
    reopen_window_unit: Optional[str] = None
    auto_close_days: Optional[float] = None
    customer_id: Optional[UUID4] = None

    @model_validator(mode="before")
    @classmethod
    def validate_non_empty_name(cls, data: Any) -> Any:
        if isinstance(data, dict) and "name" in data:
            raw = data.get("name")
            if raw is None or not str(raw).strip():
                raise ValueError("SLA name cannot be empty or whitespace.")
            if str(raw) != str(raw).strip():
                raise ValueError("SLA name must not contain leading or trailing whitespace.")
        return data

def _resolve_customer_uuid(db: Session, customer_id_val: Optional[object], current_user: Optional[User] = None) -> Optional[UUID]:
    if not customer_id_val:
        return None
    val_str = str(customer_id_val).strip().lower()
    if val_str in ("msp_internal", "none", "", "internal", "all"):
        return None
    if isinstance(customer_id_val, UUID):
        return customer_id_val
    try:
        return UUID(str(customer_id_val).strip())
    except (ValueError, AttributeError):
        pass
    from app.models.customer import Customer
    raw_str = str(customer_id_val).strip()
    cust_q = db.query(Customer).filter(
        (Customer.slug.ilike(raw_str)) | (Customer.code.ilike(raw_str)) | (Customer.name.ilike(raw_str)),
        Customer.is_deleted == False
    )
    if current_user and current_user.msp_id and not getattr(current_user, "is_superuser", False):
        cust_q = cust_q.filter(Customer.msp_id == current_user.msp_id)
    cust = cust_q.first()
    return cust.id if cust else None

@router.get("", response_model=Union[SLATierFormattedResponse, List[SLATierFormattedResponse]])
@router.get("/", response_model=Union[SLATierFormattedResponse, List[SLATierFormattedResponse]])
def get_slas(
    customer_id: Optional[UUID] = Query(None),
    tier_name: Optional[str] = Query(None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    """
    Retrieve configured SLA target policies grouped by tier/customer configuration to eliminate redundant data.
    Common settings (MSP, customer, business hours, timezone, reopen, auto-close) are at parent level.
    Priority targets (P1-P4) are nested in the 'data' array.
    """
    from app.api.tenant_scope import resolve_tenant_scope
    from app.services.sla_calculator import parse_schedule_text

    scope = resolve_tenant_scope(current_user, str(customer_id) if customer_id else None)
    effective_cust_id = scope.customer_id

    if effective_cust_id:
        # Include customer-specific SLA rows AND any MSP-level tier assigned via customer.sla_contract
        query = db.query(SLA).filter(SLA.customer_id == effective_cust_id)
        if current_user.msp_id:
            query = query.filter(SLA.msp_id == current_user.msp_id)
        all_slas = query.order_by(SLA.priority).all()

        from app.models.customer import Customer
        cust_obj = db.query(Customer).filter(Customer.id == effective_cust_id, Customer.is_deleted == False).first()
        contract_tier = (getattr(cust_obj, "sla_contract", None) or "").strip() if cust_obj else ""
        if contract_tier and contract_tier.lower() not in ("none", "null", "no sla", "no_sla", ""):
            has_contract_override = any(
                ((s.tier_name or "").strip().lower() == contract_tier.lower())
                or ((s.name or "").strip().lower().startswith(f"{contract_tier.lower()} -"))
                for s in all_slas
            )
            if not has_contract_override:
                target_msp_id = getattr(cust_obj, "msp_id", None) or current_user.msp_id
                msp_q = db.query(SLA).filter(
                    SLA.customer_id.is_(None),
                    or_(
                        func.lower(SLA.tier_name) == contract_tier.lower(),
                        func.lower(SLA.name).like(f"{contract_tier.lower()} - %"),
                        func.lower(SLA.name) == contract_tier.lower(),
                    )
                )
                if target_msp_id:
                    msp_q = msp_q.filter(or_(SLA.msp_id == target_msp_id, SLA.msp_id.is_(None)))
                all_slas = list(all_slas) + msp_q.order_by(SLA.priority).all()
    else:
        query = db.query(SLA).filter(SLA.customer_id.is_(None))
        if current_user.msp_id:
            query = query.filter(SLA.msp_id == current_user.msp_id)
        else:
            # User without an msp_id: return empty list (no tenant context)
            return []
        all_slas = query.order_by(SLA.priority).all()

    if not all_slas:
        return []

    def _resolve_tier_name(sla_obj) -> str:
        if sla_obj.tier_name and sla_obj.tier_name.strip():
            return sla_obj.tier_name.strip()
        name = (sla_obj.name or "").strip()
        for p in [" - P1", " - P2", " - P3", " - P4", " - Critical", " - High", " - Moderate", " - Low"]:
            if p in name:
                name = name.split(p)[0].strip()
        for p in ["P1 Critical", "P2 High", "P3 Moderate", "P4 Low", "P1", "P2", "P3", "P4"]:
            if name.startswith(p):
                name = name[len(p):].strip()
                if name.startswith("-"):
                    name = name.lstrip("-").strip()
        return name or "Standard SLA Policy"

    PRIORITY_ORDER = {"p1": 1, "p2": 2, "p3": 3, "p4": 4}

    def _priority_sort_key(p):
        p_str = (getattr(p, "priority", None) or getattr(p, "name", "") or "").lower()
        for code, order in PRIORITY_ORDER.items():
            if code in p_str:
                return order
        return 99

    tiers_map = {}
    for sla in all_slas:
        t_name = _resolve_tier_name(sla)
        group_key = (str(sla.customer_id or ""), str(sla.msp_id or ""), t_name.lower())

        if group_key not in tiers_map:
            b_days = sla.business_days
            b_start = sla.business_hours_start
            b_end = sla.business_hours_end
            b_tz = sla.timezone

            if (not b_days or len(b_days) == 0) and sla.business_hours_text:
                p_days, p_st, p_et, p_tz = parse_schedule_text(sla.business_hours_text)
                if not b_days:
                    b_days = p_days
                if not b_start:
                    b_start = p_st
                if not b_end:
                    b_end = p_et
                if not b_tz:
                    b_tz = p_tz

            tiers_map[group_key] = {
                "id": sla.id,
                "name": t_name,
                "tier_name": t_name,
                "description": sla.description,
                "customer_id": sla.customer_id,
                "msp_id": sla.msp_id,
                "business_hours_only": sla.business_hours_only if sla.business_hours_only is not None else False,
                "business_hours_mode": sla.business_hours_mode or "24x7",
                "business_hours_text": sla.business_hours_text or "24x7 Continuous Calendar Hours (365 Days / 24 Hours)",
                "business_days": b_days or ["Mon", "Tue", "Wed", "Thu", "Fri"],
                "business_hours_start": b_start or "09:00",
                "business_hours_end": b_end or "18:00",
                "timezone": b_tz or "IST (+5:30)",
                "reopen_window_hours": _normalize_num(sla.reopen_window_hours) if sla.reopen_window_hours is not None else 24,
                "reopen_window_unit": getattr(sla, "reopen_window_unit", None) or "days",
                "reopen_timer_behavior": sla.reopen_timer_behavior or "resume",
                "reopen_assignment_route": sla.reopen_assignment_route or "previous_engineer",
                "auto_close_days": _normalize_num(sla.auto_close_days) if sla.auto_close_days is not None else 1,
                "data": []
            }
        else:
            entry = tiers_map[group_key]
            if not entry["description"] and sla.description:
                entry["description"] = sla.description
            if not entry["business_hours_mode"] and sla.business_hours_mode:
                entry["business_hours_mode"] = sla.business_hours_mode
            if not entry["business_hours_text"] and sla.business_hours_text:
                entry["business_hours_text"] = sla.business_hours_text
            if not entry["business_days"] and sla.business_days:
                entry["business_days"] = sla.business_days
            if not entry["business_hours_start"] and sla.business_hours_start:
                entry["business_hours_start"] = sla.business_hours_start
            if not entry["business_hours_end"] and sla.business_hours_end:
                entry["business_hours_end"] = sla.business_hours_end
            if not entry["timezone"] and sla.timezone:
                entry["timezone"] = sla.timezone
            if entry["reopen_window_hours"] is None and sla.reopen_window_hours is not None:
                entry["reopen_window_hours"] = _normalize_num(sla.reopen_window_hours)
            if not entry.get("reopen_window_unit") and getattr(sla, "reopen_window_unit", None):
                entry["reopen_window_unit"] = sla.reopen_window_unit
            if entry["auto_close_days"] is None and sla.auto_close_days is not None:
                entry["auto_close_days"] = _normalize_num(sla.auto_close_days)
            if not entry["reopen_timer_behavior"] and sla.reopen_timer_behavior:
                entry["reopen_timer_behavior"] = sla.reopen_timer_behavior
            if not entry["reopen_assignment_route"] and sla.reopen_assignment_route:
                entry["reopen_assignment_route"] = sla.reopen_assignment_route

        if "p1" in (sla.priority or "").lower():
            tiers_map[group_key]["id"] = sla.id

        tiers_map[group_key]["data"].append(
            SLAPriorityTarget(
                priority=sla.priority or "",
                response_time_minutes=sla.response_time_minutes or 0,
                resolution_time_minutes=sla.resolution_time_minutes or 0,
            )
        )

    results = []
    for t_data in tiers_map.values():
        t_data["data"].sort(key=_priority_sort_key)
        clean_fields = {k: v for k, v in t_data.items() if k in SLATierFormattedResponse.model_fields}
        results.append(SLATierFormattedResponse(**clean_fields))

    if tier_name:
        for r in results:
            if r.name.strip().lower() == tier_name.strip().lower() or (getattr(r, "tier_name", None) and str(r.tier_name).strip().lower() == tier_name.strip().lower()):
                return r
    if len(results) == 1:
        return results[0]
    return results

class SLAUpsert(BaseModel):
    name: Optional[str] = None
    tier_name: Optional[str] = None
    description: Optional[str] = None
    priority: str
    response_time_minutes: int
    resolution_time_minutes: int
    customer_id: Optional[Union[UUID4, str]] = None
    business_hours_only: Optional[bool] = True

    @model_validator(mode="before")
    @classmethod
    def validate_sla_upsert_fields(cls, data: Any) -> Any:
        if isinstance(data, dict):
            has_name = "name" in data
            has_tier = "tier_name" in data
            if has_name:
                raw_name = data.get("name")
                if raw_name is None or not str(raw_name).strip():
                    raise ValueError("SLA name cannot be empty or whitespace.")
                if str(raw_name) != str(raw_name).strip():
                    raise ValueError("SLA name must not contain leading or trailing whitespace.")
            if has_tier:
                raw_tier = data.get("tier_name")
                if raw_tier is None or not str(raw_tier).strip():
                    raise ValueError("SLA tier_name cannot be empty or whitespace.")
                if str(raw_tier) != str(raw_tier).strip():
                    raise ValueError("SLA tier_name must not contain leading or trailing whitespace.")
            if not has_name and not has_tier:
                raise ValueError("SLA name is required and cannot be empty or whitespace.")
            raw_prio = data.get("priority")
            if raw_prio is None or not str(raw_prio).strip():
                raise ValueError("SLA priority cannot be empty or whitespace.")
            data["priority"] = str(raw_prio).strip()
        return data

require_sla_admin = require_role("admin", "administrator", "msp_admin", "customer_admin")

_SLA_ADMIN_ROLES = {
    "admin", "administrator", "msp_admin", "msp admin",
    "super_admin", "superadmin", "superuser", "it_admin", "org_admin",
    "customer_admin", "customer admin", "customeradmin",
}
_CUSTOMER_ADMIN_ROLES = {"customer_admin", "customer admin", "customeradmin"}


def _customer_has_internal_support(db: Session, customer) -> bool:
    """Return True when internal support team (and UI SLA management) is enabled for the customer."""
    if not customer:
        return False
    if customer.support_team_available is not None:
        return bool(customer.support_team_available)
    from app.models.admin_config import AdminSystemConfig
    cust_cfg = (
        db.query(AdminSystemConfig)
        .filter(AdminSystemConfig.customer_id == customer.id)
        .first()
    )
    if cust_cfg and cust_cfg.support_team_available is not None:
        return bool(cust_cfg.support_team_available)
    if getattr(customer, "msp_id", None):
        msp_cfg = (
            db.query(AdminSystemConfig)
            .filter(
                AdminSystemConfig.msp_id == customer.msp_id,
                AdminSystemConfig.customer_id.is_(None),
            )
            .first()
        )
        if msp_cfg and msp_cfg.support_team_available is not None:
            return bool(msp_cfg.support_team_available)
    return True


def check_sla_write_permission(
    current_user: User,
    target_customer_id: Optional[Any] = None,
    msp_internal_only: bool = False,
    allow_customer_admin: bool = True,
):
    """Enforces strict RBAC on SLA creation, modification, and deletion."""
    user_role = (current_user.role or "").lower().strip()
    is_superuser = bool(getattr(current_user, "is_superuser", False))
    if user_role not in _SLA_ADMIN_ROLES and not is_superuser:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Forbidden: Agents and non-administrative roles cannot create, modify, or delete SLA policies."
        )
    is_customer_actor = (user_role in _CUSTOMER_ADMIN_ROLES) or (current_user.customer_id is not None)
    if is_customer_actor and not is_superuser:
        if msp_internal_only:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Forbidden: Only MSP Administrators can configure MSP internal SLA targets."
            )
        if not allow_customer_admin:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Forbidden: Customer Administrators cannot delete SLA tiers."
            )
        if not current_user.customer_id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Forbidden: Customer Administrator must belong to an organization."
            )
        if target_customer_id and str(target_customer_id) != str(current_user.customer_id):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Forbidden: Customer Administrators can only configure SLAs for their own organization."
            )


def _authorize_and_resolve_sla_target(
    db: Session,
    current_user: User,
    raw_customer_id: Optional[Any] = None,
    *,
    allow_customer_admin: bool = True,
    msp_internal_only: bool = False,
) -> Optional[UUID]:
    """Validate API-token RBAC, UI support-team parity, and MSP/Customer tenant ownership for SLA writes."""
    from app.models.customer import Customer

    check_sla_write_permission(
        current_user,
        msp_internal_only=msp_internal_only,
        allow_customer_admin=allow_customer_admin,
    )

    user_role = (current_user.role or "").lower().strip()
    is_superuser = bool(getattr(current_user, "is_superuser", False))
    is_customer_actor = (user_role in _CUSTOMER_ADMIN_ROLES) or (current_user.customer_id is not None)

    if is_customer_actor and not is_superuser:
        if raw_customer_id is not None and str(raw_customer_id).strip() != "":
            val_str = str(raw_customer_id).strip().lower()
            if val_str in ("msp_internal", "internal", "all", "none", "null"):
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Forbidden: Customer Administrators cannot create or modify MSP-level SLA policies."
                )
            resolved_target = _resolve_customer_uuid(db, raw_customer_id, current_user)
            if not resolved_target or str(resolved_target) != str(current_user.customer_id):
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Forbidden: Customer Administrators can only configure SLAs for their own organization."
                )

        cust = (
            db.query(Customer)
            .filter(Customer.id == current_user.customer_id, Customer.is_deleted == False)
            .first()
        )
        if not cust or cust.is_active is False or cust.status in ("inactive", "deactivated", "suspended"):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Forbidden: Your customer organization account is currently inactive or deleted."
            )
        if not _customer_has_internal_support(db, cust):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Forbidden: SLA Management is disabled because Internal Support Team is not enabled for your organization."
            )
        return current_user.customer_id

    if raw_customer_id is None or str(raw_customer_id).strip() == "":
        if not current_user.msp_id and not is_superuser:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Forbidden: Administrator must belong to an MSP tenant to manage MSP SLA policies."
            )
        return None

    val_str = str(raw_customer_id).strip().lower()
    if val_str in ("msp_internal", "internal", "all", "none", "null"):
        if not current_user.msp_id and not is_superuser:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Forbidden: Administrator must belong to an MSP tenant to manage MSP SLA policies."
            )
        return None

    resolved_cust_id = _resolve_customer_uuid(db, raw_customer_id, current_user)
    if not resolved_cust_id:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Target customer organization not found."
        )

    cust = (
        db.query(Customer)
        .filter(Customer.id == resolved_cust_id, Customer.is_deleted == False)
        .first()
    )
    if not cust:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Target customer organization not found."
        )
    if not is_superuser and current_user.msp_id and cust.msp_id != current_user.msp_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Forbidden: Cannot create or modify SLA policies for a customer belonging to another MSP."
        )
    return cust.id

@router.post("/upsert", response_model=SLAResponse)
def upsert_sla(
    sla_in: SLAUpsert,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_sla_admin)
):
    """Creates or updates an SLA target policy by priority & customer_id, recalculating active ticket SLA deadlines."""
    effective_cust_id = _authorize_and_resolve_sla_target(
        db,
        current_user,
        sla_in.customer_id,
        allow_customer_admin=True,
    )
    from datetime import datetime, timedelta
    from app.models.ticket import Ticket

    query = db.query(SLA).filter(SLA.priority == sla_in.priority)
    if effective_cust_id:
        query = query.filter(SLA.customer_id == effective_cust_id)
    else:
        query = query.filter(SLA.customer_id.is_(None))
        if current_user.msp_id:
            query = query.filter(SLA.msp_id == current_user.msp_id)

    sla = query.first()
    policy_name = (sla_in.name or sla_in.tier_name or "").strip()
    if not policy_name:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="SLA name is required and cannot be empty or whitespace.",
        )

    if not sla:
        sla = SLA(
            name=policy_name,
            tier_name=(sla_in.tier_name or sla_in.name or "").strip() or None,
            description=sla_in.description,
            priority=sla_in.priority,
            response_time_minutes=sla_in.response_time_minutes,
            resolution_time_minutes=sla_in.resolution_time_minutes,
            business_hours_only=sla_in.business_hours_only if sla_in.business_hours_only is not None else True,
            customer_id=effective_cust_id,
            msp_id=current_user.msp_id
        )
        db.add(sla)
    else:
        if sla_in.name:
            sla.name = sla_in.name.strip()
        if sla_in.tier_name:
            sla.tier_name = sla_in.tier_name.strip()
        if sla_in.description is not None:
            sla.description = sla_in.description
        sla.response_time_minutes = sla_in.response_time_minutes
        sla.resolution_time_minutes = sla_in.resolution_time_minutes
        if sla_in.business_hours_only is not None:
            sla.business_hours_only = sla_in.business_hours_only
        db.add(sla)

    db.commit()
    db.refresh(sla)

    # Note: SLA modifications apply strictly to future/next incidents created going forward.
    # Existing/old incidents must NEVER be updated, backfilled, or recalculated retroactively.

    try:
        from app.services.notification_engine import notification_engine, NotificationEvent
        notification_engine.dispatch_system_event(
            db,
            NotificationEvent.SLA_POLICY_UPDATED,
            actor_id=current_user.id,
            extra_context={"policy_name": sla.name}
        )
    except Exception:
        pass

    return sla


# ─── Bulk Upsert (all priorities in one request) ────────────────────────────

class SLABulkUpsertItem(BaseModel):
    name: Optional[str] = None
    description: Optional[str] = None
    priority: str
    response_time_minutes: int
    resolution_time_minutes: int
    business_hours_only: Optional[bool] = True

    @model_validator(mode="before")
    @classmethod
    def validate_item_fields(cls, data: Any) -> Any:
        if isinstance(data, dict):
            if "name" in data and data.get("name") is not None:
                raw_name = str(data.get("name"))
                if not raw_name.strip():
                    raise ValueError("SLA item name cannot be empty or whitespace.")
                if raw_name != raw_name.strip():
                    raise ValueError("SLA item name must not contain leading or trailing whitespace.")
            raw_prio = data.get("priority")
            if raw_prio is None or not str(raw_prio).strip():
                raise ValueError("SLA priority cannot be empty or whitespace.")
            data["priority"] = str(raw_prio).strip()
        return data

class SLABulkUpsertRequest(BaseModel):
    name: Optional[str] = None
    tier_name: Optional[str] = None
    original_tier_name: Optional[str] = None
    description: Optional[str] = None
    items: List[SLABulkUpsertItem]
    customer_id: Optional[Union[UUID4, str]] = None
    business_hours_mode: Optional[str] = None
    business_hours_text: Optional[str] = None
    business_days: Optional[List[str]] = None
    business_hours_start: Optional[str] = None
    business_hours_end: Optional[str] = None
    timezone: Optional[str] = None
    reopen_window_hours: Optional[float] = None
    reopen_window_unit: Optional[str] = None
    reopen_timer_behavior: Optional[str] = None
    reopen_assignment_route: Optional[str] = None
    auto_close_days: Optional[float] = None

    @model_validator(mode="before")
    @classmethod
    def validate_tier_and_name(cls, data: Any) -> Any:
        if isinstance(data, dict):
            has_name = "name" in data
            has_tier = "tier_name" in data
            if has_name:
                raw_name = data.get("name")
                if raw_name is None or not str(raw_name).strip():
                    raise ValueError("SLA name cannot be empty or whitespace.")
                if str(raw_name) != str(raw_name).strip():
                    raise ValueError("SLA name must not contain leading or trailing whitespace.")
            if has_tier:
                raw_tier = data.get("tier_name")
                if raw_tier is None or not str(raw_tier).strip():
                    raise ValueError("SLA tier_name cannot be empty or whitespace.")
                if str(raw_tier) != str(raw_tier).strip():
                    raise ValueError("SLA tier_name must not contain leading or trailing whitespace.")
            if not has_name and not has_tier:
                raise ValueError("SLA tier_name or name is required and cannot be empty or whitespace.")
            items = data.get("items")
            if not isinstance(items, list) or len(items) == 0:
                raise ValueError("At least one SLA priority target item is required.")
        return data

def _normalize_reopen_unit(raw_unit: Optional[str]) -> Optional[str]:
    if not raw_unit:
        return None
    u = str(raw_unit).strip().lower()
    if u in ("min", "mins", "minute", "minutes"):
        return "mins"
    if u in ("hr", "hrs", "hour", "hours"):
        return "hrs"
    if u in ("day", "days"):
        return "days"
    return None

@router.get("/tiers", response_model=List[SLATierResponse])
def get_sla_tiers(
    customer_id: Optional[UUID] = Query(None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    """
    Retrieve all real SLA tiers configured in the database for the given customer or MSP scope.
    Groups individual priority SLA rows into cohesive tier definitions.
    """
    from app.api.tenant_scope import resolve_tenant_scope
    from app.services.sla_calculator import parse_schedule_text

    scope = resolve_tenant_scope(current_user, str(customer_id) if customer_id else None)
    effective_cust_id = scope.customer_id

    if effective_cust_id:
        # Include customer-specific SLA tiers AND any MSP-level tier assigned via customer.sla_contract
        all_slas = db.query(SLA).filter(SLA.customer_id == effective_cust_id).order_by(SLA.updated_at.desc().nullslast(), SLA.created_at.desc()).all()
        from app.models.customer import Customer
        cust_obj = db.query(Customer).filter(Customer.id == effective_cust_id, Customer.is_deleted == False).first()
        contract_tier = (getattr(cust_obj, "sla_contract", None) or "").strip() if cust_obj else ""
        if contract_tier and contract_tier.lower() not in ("none", "null", "no sla", "no_sla", ""):
            has_contract_override = any(
                ((s.tier_name or "").strip().lower() == contract_tier.lower())
                or ((s.name or "").strip().lower().startswith(f"{contract_tier.lower()} -"))
                for s in all_slas
            )
            if not has_contract_override:
                target_msp_id = getattr(cust_obj, "msp_id", None) or current_user.msp_id
                msp_q = db.query(SLA).filter(
                    SLA.customer_id.is_(None),
                    or_(
                        func.lower(SLA.tier_name) == contract_tier.lower(),
                        func.lower(SLA.name).like(f"{contract_tier.lower()} - %"),
                        func.lower(SLA.name) == contract_tier.lower(),
                    )
                )
                if target_msp_id:
                    msp_q = msp_q.filter(or_(SLA.msp_id == target_msp_id, SLA.msp_id.is_(None)))
                all_slas = list(all_slas) + msp_q.order_by(SLA.updated_at.desc().nullslast(), SLA.created_at.desc()).all()
    else:
        global_query = db.query(SLA).filter(SLA.customer_id.is_(None))
        if current_user.msp_id:
            global_query = global_query.filter(or_(SLA.msp_id == current_user.msp_id, SLA.msp_id.is_(None)))
        all_slas = global_query.order_by(SLA.updated_at.desc().nullslast(), SLA.created_at.desc()).all()

    if not all_slas:
        return []

    # Group case-insensitively by tier_name so case differences never create duplicate tier cards
    tiers_map = {}
    for sla in all_slas:
        raw_t_name = sla.tier_name or (sla.name or "").replace(" - P1", "").replace(" - P2", "").replace(" - P3", "").replace(" - P4", "").strip()
        t_name = (raw_t_name or "Standard SLA Policy").strip()
        t_key = t_name.lower()

        if t_key not in tiers_map:
            b_days = sla.business_days
            b_start = sla.business_hours_start
            b_end = sla.business_hours_end
            b_tz = sla.timezone

            if (not b_days or len(b_days) == 0) and sla.business_hours_text:
                p_days, p_st, p_et, p_tz = parse_schedule_text(sla.business_hours_text)
                if not b_days:
                    b_days = p_days
                if not b_start:
                    b_start = p_st
                if not b_end:
                    b_end = p_et
                if not b_tz:
                    b_tz = p_tz

            tiers_map[t_key] = {
                "id": t_key.replace(" ", "_"),
                "name": t_name,
                "description": sla.description or "",
                "customer_id": sla.customer_id,
                "msp_id": sla.msp_id,
                "business_hours_mode": sla.business_hours_mode,
                "business_hours_text": sla.business_hours_text,
                "business_days": b_days,
                "business_hours_start": b_start or "09:00",
                "business_hours_end": b_end or "18:00",
                "timezone": b_tz or "IST (+5:30)",
                "reopen_window_hours": sla.reopen_window_hours,
                "reopen_window_unit": getattr(sla, "reopen_window_unit", None) or "days",
                "reopen_timer_behavior": sla.reopen_timer_behavior,
                "reopen_assignment_route": sla.reopen_assignment_route,
                "auto_close_days": sla.auto_close_days,
                "p1": None,
                "p2": None,
                "p3": None,
                "p4": None,
            }
        else:
            # Preserve non-empty description, business hours, customer_id, and msp_id from updated rows
            if sla.description and not tiers_map[t_key]["description"]:
                tiers_map[t_key]["description"] = sla.description
            if sla.business_hours_text and not tiers_map[t_key]["business_hours_text"]:
                tiers_map[t_key]["business_hours_text"] = sla.business_hours_text
            if sla.customer_id and not tiers_map[t_key]["customer_id"]:
                tiers_map[t_key]["customer_id"] = sla.customer_id
            if sla.msp_id and not tiers_map[t_key]["msp_id"]:
                tiers_map[t_key]["msp_id"] = sla.msp_id
            if getattr(sla, "reopen_window_unit", None) and not tiers_map[t_key].get("reopen_window_unit"):
                tiers_map[t_key]["reopen_window_unit"] = sla.reopen_window_unit

        p_key = (sla.priority or "").lower()
        target_dict = {
            "respMins": sla.response_time_minutes,
            "resMins": sla.resolution_time_minutes,
            "reopenMins": sla.response_time_minutes
        }
        if ("p1" in p_key or "critical" in p_key) and not tiers_map[t_key]["p1"]:
            tiers_map[t_key]["p1"] = target_dict
        elif ("p2" in p_key or "high" in p_key) and not tiers_map[t_key]["p2"]:
            tiers_map[t_key]["p2"] = target_dict
        elif ("p3" in p_key or "moderate" in p_key) and not tiers_map[t_key]["p3"]:
            tiers_map[t_key]["p3"] = target_dict
        elif ("p4" in p_key or "low" in p_key) and not tiers_map[t_key]["p4"]:
            tiers_map[t_key]["p4"] = target_dict

    return [SLATierResponse(**t) for t in tiers_map.values()]

@router.delete("/tiers/{tier_name_or_id}")
def delete_sla_tier(
    tier_name_or_id: str,
    customer_id: Optional[UUID] = Query(None),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_sla_admin)
):
    """
    Deletes an entire SLA tier and its associated priority policy rows from the database.
    Prevents deletion if the SLA tier is actively assigned to any customer.
    """
    from app.models.customer import Customer

    effective_cust_id = _authorize_and_resolve_sla_target(
        db,
        current_user,
        customer_id,
        allow_customer_admin=False,
    )

    query = db.query(SLA).filter(
        or_(
            SLA.tier_name.ilike(tier_name_or_id),
            SLA.name.ilike(f"{tier_name_or_id}%"),
            SLA.tier_name.ilike(tier_name_or_id.replace("_", " "))
        )
    )
    if effective_cust_id:
        query = query.filter(SLA.customer_id == effective_cust_id)
    else:
        query = query.filter(SLA.customer_id.is_(None))

    if current_user.msp_id:
        query = query.filter(SLA.msp_id == current_user.msp_id)

    slas_to_delete = query.all()
    if not slas_to_delete:
        return {"success": True, "deleted_count": 0, "tier": tier_name_or_id}

    # Gather all variations of the tier name
    tier_names = set()
    tier_names.add(tier_name_or_id.strip())
    tier_names.add(tier_name_or_id.replace("_", " ").strip())
    for s in slas_to_delete:
        if s.tier_name:
            tier_names.add(s.tier_name.strip())
        if s.name:
            cleaned = s.name.replace(" - P1", "").replace(" - P2", "").replace(" - P3", "").replace(" - P4", "").strip()
            tier_names.add(cleaned)

    # Check if any active customer is assigned to this SLA tier
    conditions = [Customer.sla_contract.ilike(t) for t in tier_names if t]
    cust_query = db.query(Customer).filter(
        Customer.is_deleted == False,
        or_(*conditions)
    )
    if current_user.msp_id:
        cust_query = cust_query.filter(Customer.msp_id == current_user.msp_id)

    assigned_customers = cust_query.all()
    if assigned_customers:
        cust_names = ", ".join([f"'{c.name}'" for c in assigned_customers])
        display_name = slas_to_delete[0].tier_name or tier_name_or_id
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Cannot delete SLA Tier '{display_name}' because it is assigned to customer(s): {cust_names}. Please reassign these customers to a different SLA tier before deleting."
        )

    deleted_count = 0
    for s in slas_to_delete:
        db.delete(s)
        deleted_count += 1
    db.commit()

    return {
        "success": True,
        "message": f"SLA Tier '{tier_name_or_id}' deleted successfully",
        "data": {
            "tier": tier_name_or_id,
            "deleted_count": deleted_count
        }
    }

@router.delete("/tiers")
def delete_all_sla_tiers(
    customer_id: Optional[UUID] = Query(None),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_sla_admin)
):
    """
    Deletes all SLA tiers for the scoped tenant.
    Prevents deletion if any customers are still assigned to active SLA contracts.
    """
    from app.models.customer import Customer

    effective_cust_id = _authorize_and_resolve_sla_target(
        db,
        current_user,
        customer_id,
        allow_customer_admin=False,
    )

    # Check if any customers have an assigned sla_contract
    cust_query = db.query(Customer).filter(
        Customer.is_deleted == False,
        Customer.sla_contract.isnot(None),
        Customer.sla_contract != ""
    )
    if current_user.msp_id:
        cust_query = cust_query.filter(Customer.msp_id == current_user.msp_id)
    if effective_cust_id:
        cust_query = cust_query.filter(Customer.id == effective_cust_id)

    assigned_customers = cust_query.all()
    if assigned_customers:
        cust_names = ", ".join([f"'{c.name}'" for c in assigned_customers])
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Cannot delete SLA tiers because customer(s) {cust_names} are currently assigned active SLA contracts. Please reassign those customers first."
        )

    query = db.query(SLA)
    if effective_cust_id:
        query = query.filter(SLA.customer_id == effective_cust_id)
    else:
        query = query.filter(SLA.customer_id.is_(None))

    if current_user.msp_id:
        query = query.filter(SLA.msp_id == current_user.msp_id)

    deleted_count = query.delete(synchronize_session=False)
    db.commit()
    return {
        "success": True,
        "message": "All SLA tiers deleted successfully",
        "data": {
            "deleted_count": deleted_count
        }
    }

@router.post("/bulk-upsert", response_model=SLATierFormattedResponse)
def bulk_upsert_sla(
    payload: SLABulkUpsertRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_sla_admin),
):
    """Creates or updates all SLA priority targets (P1-P4) for a specific SLA Tier in a single request and DB transaction."""
    from datetime import datetime

    effective_cust_id = _authorize_and_resolve_sla_target(
        db,
        current_user,
        payload.customer_id,
        allow_customer_admin=True,
    )

    target_tier_name = (payload.tier_name or payload.name or "").strip()
    if not target_tier_name:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="SLA tier_name or name is required and cannot be empty or whitespace.",
        )
    original_tier_name = payload.original_tier_name.strip() if payload.original_tier_name and payload.original_tier_name.strip() else None
    resolved_reopen_unit = _normalize_reopen_unit(payload.reopen_window_unit) or "days"
    saved_slas = []

    # Duplicate Tier Name Protection:
    # - When creating a new SLA tier (original_tier_name is None), reject if an SLA tier with the same name already exists.
    # - When renaming an existing SLA tier (original_tier_name != target_tier_name), reject if the new name collides with another tier.
    is_new_tier = original_tier_name is None
    is_rename = bool(original_tier_name and original_tier_name.lower() != target_tier_name.lower())
    if is_new_tier or is_rename:
        dup_tier_q = db.query(SLA).filter(
            or_(
                func.lower(SLA.tier_name) == target_tier_name.lower(),
                func.lower(SLA.name).like(f"{target_tier_name.lower()} - %"),
                func.lower(SLA.name) == target_tier_name.lower(),
            )
        )
        if effective_cust_id:
            dup_tier_q = dup_tier_q.filter(SLA.customer_id == effective_cust_id)
        else:
            dup_tier_q = dup_tier_q.filter(SLA.customer_id.is_(None))
            if current_user.msp_id and not getattr(current_user, "is_superuser", False):
                dup_tier_q = dup_tier_q.filter(SLA.msp_id == current_user.msp_id)
        if dup_tier_q.first():
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"An SLA tier named '{target_tier_name}' already exists. Duplicate SLA tier names are not allowed."
            )

    # Resolve business hours settings
    b_days = payload.business_days
    b_start = payload.business_hours_start
    b_end = payload.business_hours_end
    b_tz = payload.timezone

    if (not b_days or len(b_days) == 0) and payload.business_hours_text:
        from app.services.sla_calculator import parse_schedule_text
        p_days, p_st, p_et, p_tz = parse_schedule_text(payload.business_hours_text)
        if not b_days:
            b_days = p_days
        if not b_start:
            b_start = p_st
        if not b_end:
            b_end = p_et
        if not b_tz:
            b_tz = p_tz

    try:
        for item in payload.items:
            # Determine canonical priority code (P1, P2, P3, P4)
            p_code = None
            for code in ["P1", "P2", "P3", "P4"]:
                if code in item.priority.upper():
                    p_code = code
                    break

            item_name = f"{target_tier_name} - {item.priority}"
            item_desc = item.description if item.description is not None else payload.description

            # Exact tier matching conditions (avoid prefix collisions like "Madhu" matching "Madhu SLA")
            tier_matches = [
                SLA.tier_name.ilike(target_tier_name),
                SLA.name.ilike(f"{target_tier_name} - %"),
                SLA.name.ilike(target_tier_name),
            ]
            if original_tier_name:
                tier_matches.extend([
                    SLA.tier_name.ilike(original_tier_name),
                    SLA.name.ilike(f"{original_tier_name} - %"),
                    SLA.name.ilike(original_tier_name),
                ])

            # Flexible priority matching conditions
            prio_matches = [SLA.priority.ilike(item.priority)]
            if p_code:
                prio_matches.extend([
                    SLA.priority.ilike(f"{p_code}%"),
                    SLA.priority.ilike(f"%{p_code}%"),
                    SLA.name.ilike(f"%- {p_code}%"),
                    SLA.name.ilike(f"%{p_code}%"),
                ])

            query = db.query(SLA).filter(
                or_(*tier_matches),
                or_(*prio_matches)
            )
            if effective_cust_id:
                query = query.filter(SLA.customer_id == effective_cust_id)
            else:
                query = query.filter(SLA.customer_id.is_(None))
                if current_user.msp_id and not getattr(current_user, "is_superuser", False):
                    query = query.filter(SLA.msp_id == current_user.msp_id)

            sla = query.first()
            if not sla:
                sla = SLA(
                    name=item_name,
                    tier_name=target_tier_name,
                    description=item_desc,
                    priority=item.priority,
                    response_time_minutes=item.response_time_minutes,
                    resolution_time_minutes=item.resolution_time_minutes,
                    business_hours_only=(payload.business_hours_mode != "24x7") if payload.business_hours_mode else (item.business_hours_only if item.business_hours_only is not None else True),
                    business_hours_mode=payload.business_hours_mode or "24x7",
                    business_hours_text=payload.business_hours_text,
                    business_days=b_days,
                    business_hours_start=b_start or "09:00",
                    business_hours_end=b_end or "18:00",
                    timezone=b_tz or "IST (+5:30)",
                    reopen_window_hours=payload.reopen_window_hours if payload.reopen_window_hours is not None else ((payload.auto_close_days * 24.0) if payload.auto_close_days is not None else 48.0),
                    reopen_window_unit=resolved_reopen_unit,
                    reopen_timer_behavior=payload.reopen_timer_behavior,
                    reopen_assignment_route=payload.reopen_assignment_route,
                    auto_close_days=(payload.reopen_window_hours / 24.0) if payload.reopen_window_hours is not None else (payload.auto_close_days if payload.auto_close_days is not None else 2.0),
                    customer_id=effective_cust_id,
                    msp_id=current_user.msp_id,
                )
                db.add(sla)
            else:
                sla.name = item_name
                sla.tier_name = target_tier_name
                sla.priority = item.priority
                if item_desc is not None:
                    sla.description = item_desc
                sla.response_time_minutes = item.response_time_minutes
                sla.resolution_time_minutes = item.resolution_time_minutes
                if payload.business_hours_mode is not None:
                    sla.business_hours_mode = payload.business_hours_mode
                    sla.business_hours_only = (payload.business_hours_mode != "24x7")
                elif item.business_hours_only is not None:
                    sla.business_hours_only = item.business_hours_only
                if payload.business_hours_text is not None:
                    sla.business_hours_text = payload.business_hours_text
                if b_days is not None:
                    sla.business_days = b_days
                if b_start is not None:
                    sla.business_hours_start = b_start
                if b_end is not None:
                    sla.business_hours_end = b_end
                if b_tz is not None:
                    sla.timezone = b_tz
                if payload.reopen_window_hours is not None:
                    sla.reopen_window_hours = payload.reopen_window_hours
                    sla.auto_close_days = payload.reopen_window_hours / 24.0
                elif payload.auto_close_days is not None:
                    sla.auto_close_days = payload.auto_close_days
                    sla.reopen_window_hours = payload.auto_close_days * 24.0
                if payload.reopen_window_unit is not None:
                    sla.reopen_window_unit = resolved_reopen_unit
                if payload.reopen_timer_behavior is not None:
                    sla.reopen_timer_behavior = payload.reopen_timer_behavior
                if payload.reopen_assignment_route is not None:
                    sla.reopen_assignment_route = payload.reopen_assignment_route
                sla.customer_id = effective_cust_id
                sla.msp_id = current_user.msp_id
                sla.updated_at = datetime.utcnow()
                db.add(sla)

            saved_slas.append(sla)

        # Flush to generate IDs for new rows
        db.flush()

        # Clean up any leftover duplicate/orphaned SLA rows under the old tier name or target tier name
        saved_ids = [s.id for s in saved_slas if getattr(s, "id", None)]
        if saved_ids:
            leftover_matches = [
                SLA.tier_name.ilike(target_tier_name),
                SLA.name.ilike(f"{target_tier_name} - %"),
            ]
            if original_tier_name:
                leftover_matches.extend([
                    SLA.tier_name.ilike(original_tier_name),
                    SLA.name.ilike(f"{original_tier_name} - %"),
                    SLA.name.ilike(f"{original_tier_name}%"),
                    SLA.name.ilike(original_tier_name),
                ])
            leftover_q = db.query(SLA).filter(
                ~SLA.id.in_(saved_ids),
                or_(*leftover_matches)
            )
            if effective_cust_id:
                leftover_q = leftover_q.filter(SLA.customer_id == effective_cust_id)
            else:
                leftover_q = leftover_q.filter(SLA.customer_id.is_(None))
                if current_user.msp_id and not getattr(current_user, "is_superuser", False):
                    leftover_q = leftover_q.filter(SLA.msp_id == current_user.msp_id)
            leftover_q.delete(synchronize_session=False)

        from app.models.customer import Customer
        from app.models.msp import MSP
        from app.models.admin_config import AdminSystemConfig
        from app.models.contract import Contract

        resolved_bh_text = payload.business_hours_text
        if not resolved_bh_text:
            if payload.business_hours_mode == "24x7":
                resolved_bh_text = "24x7 Continuous Calendar Hours (365 Days / 24 Hours)"
            elif payload.business_hours_mode == "8x5":
                st = b_start or "09:00"
                et = b_end or "18:00"
                resolved_bh_text = f"Mon-Fri Standard Business Hours ({st} - {et})"
            elif payload.business_hours_mode:
                resolved_bh_text = payload.business_hours_mode

        # Auto-link new SLA tier and update customer business hours
        if effective_cust_id:
            target_cust = db.query(Customer).filter(Customer.id == effective_cust_id).first()
            if target_cust:
                target_cust.sla_contract = target_tier_name
                if resolved_bh_text:
                    target_cust.business_hours = resolved_bh_text
                db.add(target_cust)
        else:
            # Update all associated customers under this MSP whose assigned sla_contract matches this tier
            cust_filter = [Customer.sla_contract.ilike(target_tier_name)]
            if original_tier_name:
                cust_filter.append(Customer.sla_contract.ilike(original_tier_name))
            cust_q = db.query(Customer).filter(
                or_(*cust_filter),
                Customer.is_deleted == False
            )
            if current_user.msp_id:
                cust_q = cust_q.filter(Customer.msp_id == current_user.msp_id)
            custs_to_update = cust_q.all()
            for c in custs_to_update:
                c.sla_contract = target_tier_name
                if resolved_bh_text:
                    c.business_hours = resolved_bh_text
                db.add(c)

                # Also sync any customer-scoped SLA rows matching this tier so associated customers
                # immediately reflect the latest MSP SLA targets, schedule, and reopen settings.
                cust_sla_tier_matches = [
                    func.lower(SLA.tier_name) == target_tier_name.lower(),
                    func.lower(SLA.name).like(f"{target_tier_name.lower()} - %"),
                ]
                if original_tier_name:
                    cust_sla_tier_matches.extend([
                        func.lower(SLA.tier_name) == original_tier_name.lower(),
                        func.lower(SLA.name).like(f"{original_tier_name.lower()} - %"),
                    ])
                cust_sla_rows = db.query(SLA).filter(
                    SLA.customer_id == c.id,
                    or_(*cust_sla_tier_matches)
                ).all()
                if cust_sla_rows:
                    for src_sla in saved_slas:
                        src_p_code = None
                        for code in ["P1", "P2", "P3", "P4"]:
                            if code in (src_sla.priority or "").upper():
                                src_p_code = code
                                break
                        matched_cust_sla = next(
                            (
                                cs for cs in cust_sla_rows
                                if (cs.priority or "").lower() == (src_sla.priority or "").lower()
                                or (src_p_code and src_p_code in (cs.priority or "").upper())
                            ),
                            None,
                        )
                        if matched_cust_sla:
                            matched_cust_sla.name = src_sla.name
                            matched_cust_sla.tier_name = src_sla.tier_name
                            matched_cust_sla.description = src_sla.description
                            matched_cust_sla.priority = src_sla.priority
                            matched_cust_sla.response_time_minutes = src_sla.response_time_minutes
                            matched_cust_sla.resolution_time_minutes = src_sla.resolution_time_minutes
                            matched_cust_sla.business_hours_only = src_sla.business_hours_only
                            matched_cust_sla.business_hours_mode = src_sla.business_hours_mode
                            matched_cust_sla.business_hours_text = src_sla.business_hours_text
                            matched_cust_sla.business_days = src_sla.business_days
                            matched_cust_sla.business_hours_start = src_sla.business_hours_start
                            matched_cust_sla.business_hours_end = src_sla.business_hours_end
                            matched_cust_sla.timezone = src_sla.timezone
                            matched_cust_sla.reopen_window_hours = src_sla.reopen_window_hours
                            matched_cust_sla.reopen_window_unit = src_sla.reopen_window_unit
                            matched_cust_sla.reopen_timer_behavior = src_sla.reopen_timer_behavior
                            matched_cust_sla.reopen_assignment_route = src_sla.reopen_assignment_route
                            matched_cust_sla.auto_close_days = src_sla.auto_close_days
                            matched_cust_sla.updated_at = datetime.utcnow()
                            db.add(matched_cust_sla)

            # Created at MSP level: auto-link to MSP internal config ONLY if unconfigured (never overwrite explicit 'None' / No SLA)
            if current_user.msp_id:
                msp_obj = db.query(MSP).filter(MSP.id == current_user.msp_id).first()
                if msp_obj and (msp_obj.internal_sla_tier is None or msp_obj.internal_sla_tier.strip().lower() in ("null", "")):
                    msp_obj.internal_sla_tier = target_tier_name
                    db.add(msp_obj)
                admin_cfg = db.query(AdminSystemConfig).filter(
                    AdminSystemConfig.msp_id == current_user.msp_id,
                    AdminSystemConfig.customer_id.is_(None)
                ).first()
                if not admin_cfg:
                    admin_cfg = AdminSystemConfig(
                        msp_id=current_user.msp_id,
                        customer_id=None,
                        internal_sla_tier="None",
                    )
                    db.add(admin_cfg)
                else:
                    if admin_cfg.internal_sla_tier is None or admin_cfg.internal_sla_tier.strip().lower() in ("null", ""):
                        admin_cfg.internal_sla_tier = target_tier_name
                        db.add(admin_cfg)

                # Auto-link any customer under this MSP that has no SLA contract or placeholder
                all_custs = db.query(Customer).filter(Customer.msp_id == current_user.msp_id, Customer.is_deleted == False).all()
                for c in all_custs:
                    if not c.sla_contract or c.sla_contract.strip() in ("", "None", "SLA 1 Target", "Default Tiered SLA"):
                        c.sla_contract = target_tier_name
                        if resolved_bh_text:
                            c.business_hours = resolved_bh_text
                        db.add(c)

        # If tier name was renamed, update any customer assignments or contracts referencing old tier name
        if original_tier_name and original_tier_name.lower() != target_tier_name.lower():
            cust_q = db.query(Customer).filter(
                or_(
                    Customer.sla_contract.ilike(original_tier_name),
                    Customer.sla_contract.ilike(original_tier_name.replace("_", " "))
                )
            )
            if current_user.msp_id:
                cust_q = cust_q.filter(Customer.msp_id == current_user.msp_id)
            for c in cust_q.all():
                c.sla_contract = target_tier_name
                db.add(c)

            contract_q = db.query(Contract).filter(
                Contract.sla_template_name.ilike(f"{original_tier_name}%")
            )
            if current_user.msp_id:
                contract_q = contract_q.filter(Contract.msp_id == current_user.msp_id)
            for ctr in contract_q.all():
                ctr.sla_template_name = f"{target_tier_name} SLA Template"
                db.add(ctr)

        # Commit all SLA definitions and customer mappings
        db.commit()
        for sla in saved_slas:
            db.refresh(sla)
    except HTTPException:
        db.rollback()
        raise
    except Exception as e:
        db.rollback()
        logger.error(f"Error in bulk_upsert_sla: {e}", exc_info=True)
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Failed to update SLA Tier in database: {str(e)}"
        )

    # Note: SLA modifications apply strictly to future/next incidents created going forward.
    # Existing/old incidents must NEVER be updated, backfilled, or recalculated retroactively.

    try:
        from app.services.notification_engine import notification_engine, NotificationEvent
        notification_engine.dispatch_system_event(
            db,
            NotificationEvent.SLA_POLICY_UPDATED,
            actor_id=current_user.id,
            extra_context={"policy_name": target_tier_name}
        )
    except Exception:
        pass

    first_sla = saved_slas[0] if saved_slas else None

    PRIORITY_ORDER = {"p1": 1, "p2": 2, "p3": 3, "p4": 4}
    def _prio_order(p_str):
        for code, order in PRIORITY_ORDER.items():
            if code in (p_str or "").lower():
                return order
        return 99

    data_items = []
    for s in sorted(saved_slas, key=lambda x: _prio_order(x.priority)):
        data_items.append(
            SLAPriorityTarget(
                priority=s.priority or "",
                response_time_minutes=s.response_time_minutes or 0,
                resolution_time_minutes=s.resolution_time_minutes or 0,
            )
        )

    return SLATierFormattedResponse(
        success=True,
        message="SLA records retrieved successfully",
        id=first_sla.id if first_sla else None,
        name=target_tier_name,
        data=data_items,
        business_hours_only=first_sla.business_hours_only if first_sla and first_sla.business_hours_only is not None else (payload.business_hours_mode != "24x7"),
        business_hours_mode=first_sla.business_hours_mode if first_sla and first_sla.business_hours_mode else (payload.business_hours_mode or "24x7"),
        business_hours_text=first_sla.business_hours_text if first_sla and first_sla.business_hours_text else resolved_bh_text,
        business_days=first_sla.business_days if first_sla and first_sla.business_days else (b_days or ["Mon", "Tue", "Wed", "Thu", "Fri"]),
        business_hours_start=first_sla.business_hours_start if first_sla and first_sla.business_hours_start else (b_start or "09:00"),
        business_hours_end=first_sla.business_hours_end if first_sla and first_sla.business_hours_end else (b_end or "18:00"),
        timezone=first_sla.timezone if first_sla and first_sla.timezone else (b_tz or "IST (+5:30)"),
        reopen_window_hours=_normalize_num(first_sla.reopen_window_hours if first_sla and first_sla.reopen_window_hours is not None else payload.reopen_window_hours),
        reopen_window_unit=(getattr(first_sla, "reopen_window_unit", None) if first_sla else None) or resolved_reopen_unit,
        reopen_timer_behavior=first_sla.reopen_timer_behavior if first_sla and first_sla.reopen_timer_behavior else (payload.reopen_timer_behavior or "resume"),
        reopen_assignment_route=first_sla.reopen_assignment_route if first_sla and first_sla.reopen_assignment_route else (payload.reopen_assignment_route or "previous_engineer"),
        auto_close_days=_normalize_num(first_sla.auto_close_days if first_sla and first_sla.auto_close_days is not None else payload.auto_close_days),
        customer_id=first_sla.customer_id if first_sla else effective_cust_id,
        msp_id=first_sla.msp_id if first_sla else current_user.msp_id,
    )


class MSPInternalSLAConfigResponse(BaseModel):
    internal_sla_tier: Optional[str] = "None"
    internal_sla_id: Optional[UUID4] = None
    available_tiers: List[str] = []


class MSPInternalSLAUpdateRequest(BaseModel):
    internal_sla_tier: Optional[str] = None
    internal_sla_id: Optional[UUID4] = None


@router.get("/internal-config", response_model=MSPInternalSLAConfigResponse)
@router.get("/msp-internal", response_model=MSPInternalSLAConfigResponse)
def get_msp_internal_sla_config(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    """Retrieve MSP Internal SLA configuration with strict multi-tenant boundary checks."""
    from app.models.msp import MSP
    from app.models.admin_config import AdminSystemConfig

    msp_id = current_user.msp_id
    internal_tier = None
    internal_id = None

    if msp_id:
        msp = db.query(MSP).filter(MSP.id == msp_id).first()
        admin_cfg = db.query(AdminSystemConfig).filter(
            AdminSystemConfig.msp_id == msp_id,
            AdminSystemConfig.customer_id.is_(None)
        ).first()
        internal_tier = getattr(msp, "internal_sla_tier", None) or (admin_cfg.internal_sla_tier if admin_cfg else None)
        internal_id = getattr(msp, "internal_sla_id", None) or (admin_cfg.internal_sla_id if admin_cfg else None)

    if not internal_tier or internal_tier.strip().lower() in ("none", "null", "no sla", "no_sla", "none (no sla for internal incidents)", ""):
        internal_tier = "None"
        internal_id = None

    # Collect available global/MSP SLA tier names
    query = db.query(SLA.name).filter(SLA.customer_id.is_(None))
    if msp_id:
        query = query.filter(or_(SLA.msp_id == msp_id, SLA.msp_id.is_(None)))
    raw_tiers = [r[0] for r in query.distinct().all() if r[0]]
    
    tier_options = []
    for t in raw_tiers:
        t_clean = t.strip()
        t_upper = t_clean.upper()
        if not (t_upper.startswith("P1") or t_upper.startswith("P2") or t_upper.startswith("P3") or t_upper.startswith("P4") or "POLICY" in t_upper):
            if t_clean not in tier_options:
                tier_options.append(t_clean)

    return MSPInternalSLAConfigResponse(
        internal_sla_tier=internal_tier or "None",
        internal_sla_id=internal_id,
        available_tiers=tier_options
    )


@router.put("/internal-config", response_model=MSPInternalSLAConfigResponse)
@router.put("/msp-internal", response_model=MSPInternalSLAConfigResponse)
def update_msp_internal_sla_config(
    payload: MSPInternalSLAUpdateRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_role("admin", "administrator", "msp_admin"))
):
    """Update MSP Internal SLA configuration with strict tenant verification (Admin only)."""
    from app.models.msp import MSP
    from app.models.admin_config import AdminSystemConfig

    _authorize_and_resolve_sla_target(
        db,
        current_user,
        None,
        allow_customer_admin=False,
        msp_internal_only=True,
    )

    raw_tier = payload.internal_sla_tier.strip() if payload.internal_sla_tier else None
    if not raw_tier or raw_tier.lower() in ("none", "null", "no sla", "no_sla", "none (no sla for internal incidents)", ""):
        target_tier = "None"
        target_id = None
    else:
        target_tier = raw_tier
        target_id = payload.internal_sla_id

    if current_user.customer_id:
        from app.models.customer import Customer
        customer = db.query(Customer).filter(Customer.id == current_user.customer_id).first()
        if customer:
            customer.sla_contract = target_tier
            db.add(customer)
            db.commit()
        return MSPInternalSLAConfigResponse(
            internal_sla_tier=target_tier or "Standard",
            internal_sla_id=target_id,
            available_tiers=[]
        )

    msp_id = current_user.msp_id
    if not msp_id:
        primary_msp = db.query(MSP).filter(MSP.is_active == True).first() or db.query(MSP).first()
        if primary_msp:
            msp_id = primary_msp.id
        else:
            raise HTTPException(status_code=400, detail="No active MSP tenant found for current administrator.")

    # If an explicit SLA id is provided, verify it belongs to this MSP or is global
    if target_id and target_tier != "None":
        sla_rec = db.query(SLA).filter(SLA.id == target_id, SLA.customer_id.is_(None)).first()
        if not sla_rec:
            # If not found by ID (e.g. after database clean/reset), try matching by name or reset target_id
            if target_tier:
                sla_rec = db.query(SLA).filter(
                    or_(
                        func.lower(SLA.tier_name) == target_tier.lower(),
                        func.lower(SLA.name) == target_tier.lower(),
                        SLA.name.ilike(f"%{target_tier}%")
                    ),
                    SLA.customer_id.is_(None),
                    or_(SLA.msp_id == msp_id, SLA.msp_id.is_(None))
                ).first()
                if sla_rec:
                    target_id = sla_rec.id
                else:
                    target_id = None
            else:
                target_id = None
        elif sla_rec.msp_id and sla_rec.msp_id != msp_id:
            raise HTTPException(status_code=400, detail="Specified SLA policy does not belong to this MSP.")
    elif target_tier and target_tier != "None":
        # Target tier provided without explicit ID -> resolve SLA by tier_name or name
        sla_rec = db.query(SLA).filter(
            or_(
                func.lower(SLA.tier_name) == target_tier.lower(),
                func.lower(SLA.name) == target_tier.lower(),
                SLA.name.ilike(f"%{target_tier}%")
            ),
            SLA.customer_id.is_(None),
            or_(SLA.msp_id == msp_id, SLA.msp_id.is_(None))
        ).first()
        if sla_rec:
            target_id = sla_rec.id
        else:
            target_id = None
    else:
        target_id = None

    msp = db.query(MSP).filter(MSP.id == msp_id).first()
    if msp:
        msp.internal_sla_tier = target_tier
        msp.internal_sla_id = target_id
        db.add(msp)

    admin_cfg = db.query(AdminSystemConfig).filter(
        AdminSystemConfig.msp_id == msp_id,
        AdminSystemConfig.customer_id.is_(None)
    ).first()
    if not admin_cfg:
        admin_cfg = AdminSystemConfig(
            msp_id=msp_id, 
            customer_id=None,
            internal_sla_tier=target_tier, 
            internal_sla_id=target_id
        )
        db.add(admin_cfg)
    else:
        admin_cfg.internal_sla_tier = target_tier
        admin_cfg.internal_sla_id = target_id
        db.add(admin_cfg)

    # Clean any accidental customer AdminSystemConfig internal_sla_tier rows for this MSP
    db.query(AdminSystemConfig).filter(
        AdminSystemConfig.msp_id == msp_id,
        AdminSystemConfig.customer_id.isnot(None)
    ).update({"internal_sla_tier": None, "internal_sla_id": None}, synchronize_session=False)

    # Configuration changes take effect ONLY for new incidents created going forward.
    # Existing/old incidents are historical records and must NEVER be updated retroactively.
    db.commit()

    return MSPInternalSLAConfigResponse(
        internal_sla_tier=target_tier or "None",
        internal_sla_id=target_id,
        available_tiers=[]
    )


@router.put("/{id}", response_model=SLAResponse)
def update_sla(
    id: UUID,
    sla_in: SLAUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_sla_admin)
):
    """Update an SLA target policy with strict multi-tenant boundary checks."""
    from datetime import datetime, timedelta
    from app.models.ticket import Ticket

    sla = db.query(SLA).filter(SLA.id == id).first()
    if not sla:
        raise HTTPException(status_code=404, detail="SLA target policy not found")

    is_superuser = bool(getattr(current_user, "is_superuser", False))
    if not is_superuser and current_user.msp_id and sla.msp_id and sla.msp_id != current_user.msp_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Forbidden: Cannot modify SLA policies belonging to another MSP."
        )

    _authorize_and_resolve_sla_target(
        db,
        current_user,
        sla.customer_id if sla.customer_id is not None else "msp_internal",
        allow_customer_admin=True,
    )

    if sla_in.customer_id is not None and str(sla_in.customer_id) != str(sla.customer_id or ""):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Forbidden: Cannot reassign an SLA policy to a different organization."
        )
    
    data = sla_in.model_dump(exclude_unset=True)
    if "reopen_window_unit" in data and data["reopen_window_unit"] is not None:
        data["reopen_window_unit"] = _normalize_reopen_unit(data["reopen_window_unit"]) or data["reopen_window_unit"]
    for k, v in data.items():
        if k != "customer_id":
            setattr(sla, k, v)

    db.add(sla)

    # Propagate MSP-level SLA row edits to any matching customer-scoped override rows
    if sla.customer_id is None:
        from app.models.customer import Customer
        target_msp_id = sla.msp_id or current_user.msp_id
        tier_key = (sla.tier_name or "").strip()
        if not tier_key and sla.name:
            tier_key = sla.name.split(" - ")[0].strip() if " - " in sla.name else sla.name.strip()
        if tier_key and target_msp_id:
            cust_ids = [
                c.id for c in db.query(Customer).filter(
                    Customer.msp_id == target_msp_id,
                    Customer.is_deleted == False,
                    func.lower(Customer.sla_contract) == tier_key.lower(),
                ).all()
            ]
            if cust_ids:
                sync_fields = {
                    k: v for k, v in data.items()
                    if k in (
                        "description",
                        "response_time_minutes",
                        "resolution_time_minutes",
                        "business_hours_only",
                        "reopen_window_hours",
                        "reopen_window_unit",
                        "auto_close_days",
                    )
                }
                if sync_fields:
                    cust_slas = db.query(SLA).filter(
                        SLA.customer_id.in_(cust_ids),
                        SLA.priority == sla.priority,
                    ).all()
                    for cs in cust_slas:
                        for fk, fv in sync_fields.items():
                            setattr(cs, fk, fv)
                        db.add(cs)

    # Note: SLA target updates take effect ONLY for new incidents created going forward (existing incidents retain their original SLA deadlines)
    db.commit()
    db.refresh(sla)
    return sla

