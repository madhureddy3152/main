import json
import logging
import re
from pydantic import BaseModel, ConfigDict, model_validator, field_validator
from typing import List, Optional, Any
from uuid import UUID
from fastapi import APIRouter, Depends, HTTPException, status, Request, BackgroundTasks
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, joinedload
from sqlalchemy import or_, and_
from app.api.deps import get_db, get_current_active_user
from app.core.config import settings
from app.core.security import get_password_hash, generate_temporary_password
from app.models.user import User
from app.models.customer import Customer
from app.models.msp import MSP
from app.models.assignment_group import AssignmentGroup, GroupMember
from app.core.schemas import StandardResponseMixin

logger = logging.getLogger(__name__)

MAX_DOMAIN_LENGTH = 100
DOMAIN_REGEX = r'^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)*\.[a-z]{2,24}$'


def _validate_domain_value(raw_domain: str) -> str:
    """Validate domain syntax, RFC label length (<=63), TLD length (2..24), and max length (<=100)."""
    d = raw_domain.strip().lower()
    if len(d) > MAX_DOMAIN_LENGTH:
        raise ValueError(f"Primary Domain must not exceed {MAX_DOMAIN_LENGTH} characters.")
    labels = d.split(".")
    if len(labels) < 2 or any((not lbl or len(lbl) > 63) for lbl in labels):
        raise ValueError("Each domain label must be between 1 and 63 characters (RFC DNS limit).")
    if not re.match(DOMAIN_REGEX, d):
        raise ValueError(
            f"Invalid domain format '{d}'. Domain must be a valid fully-qualified domain name with a 2-24 letter extension (e.g. company.com)."
        )
    return d

router = APIRouter()

_CUSTOMER_UUID_FIELDS = {
    "primary_group_id",
    "backup_group_id",
    "escalation_group_id",
    "csm_id"
}

class CustomerCreate(BaseModel):
    name: str
    code: str
    domain: Optional[str] = None
    contact_email: Optional[str] = None
    primary_group_id: Optional[UUID] = None
    backup_group_id: Optional[UUID] = None
    escalation_group_id: Optional[UUID] = None
    assignment_strategy: Optional[str] = "Round Robin"
    csm_id: Optional[UUID] = None
    csm_name: Optional[str] = None
    business_hours: Optional[str] = "24x7 Coverage"
    sla_contract: Optional[str] = None
    contract_tier: Optional[str] = "Premium Support"
    dedicated_engineer_ids: Optional[List[str]] = None
    support_team_available: Optional[bool] = True

    @field_validator("name")
    @classmethod
    def validate_name(cls, v):
        if not v or not str(v).strip():
            raise ValueError("Customer Organization Name is required.")
        if len(str(v).strip()) < 2:
            raise ValueError("Customer Organization Name must be at least 2 characters.")
        return str(v).strip()

    @field_validator("code")
    @classmethod
    def validate_code(cls, v):
        if not v or not str(v).strip():
            raise ValueError("Customer ID is required.")
        c = str(v).strip().upper()
        if not re.match(r'^[A-Z0-9_-]+$', c):
            raise ValueError("Customer ID must contain only alphanumeric characters (A-Z, 0-9). Spaces and special characters are not allowed.")
        if not re.match(r'^(?=.*[A-Z])(?=.*[0-9])[A-Z0-9_-]+$', c):
            raise ValueError("Customer ID must be alphanumeric and contain both letters and numbers (e.g. CUST01).")
        return c

    @field_validator("domain")
    @classmethod
    def validate_domain(cls, v):
        if v is not None and str(v).strip():
            return _validate_domain_value(str(v))
        return None

    @field_validator("contact_email")
    @classmethod
    def validate_contact_email(cls, v):
        if v is not None and str(v).strip():
            e = str(v).strip().lower()
            if not re.match(r'^[^\s@]+@[^\s@]+\.[^\s@]+$', e):
                raise ValueError("Invalid email format for Customer Admin Email.")
            return e
        return None

    @model_validator(mode="before")
    @classmethod
    def sanitize_inputs(cls, data: Any) -> Any:
        if isinstance(data, dict):
            # Alias primary_contact_email -> contact_email
            if "primary_contact_email" in data and not data.get("contact_email"):
                data["contact_email"] = data["primary_contact_email"]
            # Alias customer_name -> name
            if "customer_name" in data and not data.get("name"):
                data["name"] = data["customer_name"]
            # Convert empty string to None for UUID fields
            for field in _CUSTOMER_UUID_FIELDS:
                if field in data and data[field] == "":
                    data[field] = None
        return data

class CustomerUpdate(BaseModel):
    name: Optional[str] = None
    code: Optional[str] = None
    domain: Optional[str] = None
    contact_email: Optional[str] = None
    primary_group_id: Optional[UUID] = None
    primary_group_name: Optional[str] = None
    business_hours: Optional[str] = None
    sla_contract: Optional[str] = None
    support_team_available: Optional[bool] = None
    is_active: Optional[bool] = None

    @field_validator("name")
    @classmethod
    def validate_name(cls, v):
        if v is not None:
            if not str(v).strip():
                raise ValueError("Customer Organization Name cannot be empty.")
            if len(str(v).strip()) < 2:
                raise ValueError("Customer Organization Name must be at least 2 characters.")
            return str(v).strip()
        return None

    @field_validator("code")
    @classmethod
    def validate_code(cls, v):
        if v is not None:
            if not str(v).strip():
                raise ValueError("Customer ID cannot be empty.")
            c = str(v).strip().upper()
            if not re.match(r'^[A-Z0-9_-]+$', c):
                raise ValueError("Customer ID must contain only alphanumeric characters (A-Z, 0-9). Spaces and special characters are not allowed.")
            if not re.match(r'^(?=.*[A-Z])(?=.*[0-9])[A-Z0-9_-]+$', c):
                raise ValueError("Customer ID must be alphanumeric and contain both letters and numbers (e.g. CUST01).")
            return c
        return None

    @field_validator("domain")
    @classmethod
    def validate_domain(cls, v):
        if v is not None and str(v).strip():
            return _validate_domain_value(str(v))
        return None

    @field_validator("contact_email")
    @classmethod
    def validate_contact_email(cls, v):
        if v is not None and str(v).strip():
            e = str(v).strip().lower()
            if not re.match(r'^[^\s@]+@[^\s@]+\.[^\s@]+$', e):
                raise ValueError("Invalid email format for Customer Admin Email.")
            return e
        return None

    @model_validator(mode="before")
    @classmethod
    def sanitize_inputs(cls, data: Any) -> Any:
        if isinstance(data, dict):
            if "primary_contact_email" in data and not data.get("contact_email"):
                data["contact_email"] = data["primary_contact_email"]
            if "customer_name" in data and not data.get("name"):
                data["name"] = data["customer_name"]
            for field in _CUSTOMER_UUID_FIELDS:
                if field in data and data[field] == "":
                    data[field] = None
        return data

class CustomerResponse(StandardResponseMixin):
    id: Optional[UUID] = None
    msp_id: Optional[UUID] = None
    name: Optional[str] = ""
    code: Optional[str] = ""
    slug: Optional[str] = None
    portal_url: Optional[str] = None
    domain: Optional[str] = None
    contact_email: Optional[str] = None
    primary_group_id: Optional[UUID] = None
    primary_group_name: Optional[str] = None
    business_hours: Optional[str] = "24x7 Coverage"
    timezone: Optional[str] = "UTC+05:30 (IST)"
    sla_contract: Optional[str] = None
    sla_response_time_minutes: Optional[int] = None
    support_team_available: Optional[bool] = True
    is_active: Optional[bool] = True
    open_incidents: Optional[int] = 0

    model_config = ConfigDict(from_attributes=True)


def _build_customer_dto(
    db: Session, 
    cust: Customer, 
    request: Optional[Request] = None,
    open_count_map: Optional[dict] = None,
    primary_group_map: Optional[dict] = None,
    routing_rule_map: Optional[dict] = None,
    sla_map: Optional[dict] = None,
    is_msp_caller: bool = True
) -> CustomerResponse:
    from app.services.url_service import url_service
    msp_slug = getattr(cust.msp, "slug", None) if getattr(cust, "msp", None) else None
    c_slug = cust.slug or (cust.code.lower() if cust.code else "cust")
    cust_portal_url = url_service.get_customer_url(c_slug, msp_slug=msp_slug, request=request)

    # Primary Group details
    pg_name = None
    if primary_group_map is not None:
        pg_name = primary_group_map.get(cust.primary_group_id)
    elif cust.primary_group_id:
        pg = db.query(AssignmentGroup.name).filter(
            AssignmentGroup.id == cust.primary_group_id,
            AssignmentGroup.is_deleted == False
        ).first()
        if pg:
            pg_name = pg[0]

    if not pg_name:
        if routing_rule_map is not None:
            if cust.id in routing_rule_map:
                rule_pg_id, rule_pg_name = routing_rule_map[cust.id]
                if rule_pg_id:
                    cust.primary_group_id = rule_pg_id
                pg_name = rule_pg_name
        else:
            from app.models.routing_rule import AssignmentRoutingRule
            rule = db.query(AssignmentRoutingRule.target_assignment_group_id, AssignmentRoutingRule.target_assignment_group_name).filter(
                AssignmentRoutingRule.customer_id == cust.id,
                AssignmentRoutingRule.is_deleted == False
            ).order_by(AssignmentRoutingRule.priority_order.asc()).first()
            if rule:
                if rule.target_assignment_group_id:
                    cust.primary_group_id = rule.target_assignment_group_id
                pg_name = rule.target_assignment_group_name

    # Real open incidents count (not resolved/closed/cancelled) for this customer
    # In MSP context, count only incidents escalated to MSP
    if open_count_map is not None:
        open_count = open_count_map.get(cust.id, 0)
    else:
        from app.models.ticket import Ticket
        from sqlalchemy import or_
        count_filters = [
            Ticket.customer_id == cust.id,
            Ticket.is_deleted == False,
            ~Ticket.status.in_(["Closed", "Cancelled"])
        ]
        if is_msp_caller:
            count_filters.append(
                or_(
                    Ticket.waiting_for_msp == True,
                    Ticket.status == "Pending MSP",
                    Ticket.support_team_available == False
                )
            )
        open_count = db.query(Ticket.id).filter(*count_filters).count()

    # Dynamic Business Hours and Timezone from Assigned SLA Tier
    resolved_business_hours = cust.business_hours or "24x7 Coverage"
    resolved_timezone = getattr(cust, "timezone", None) or "UTC+05:30 (IST)"
    resolved_sla_resp_mins = None

    sla_target = (cust.sla_contract or "").strip()
    if sla_target and sla_target.lower() not in ("none", "null", "no sla", "no_sla", ""):
        matched_sla = None
        if sla_map is not None:
            matched_sla = sla_map.get(cust.id)
        else:
            from app.models.sla import SLA
            matched_sla = db.query(SLA).filter(
                or_(
                    SLA.customer_id == cust.id,
                    and_(SLA.customer_id.is_(None), or_(SLA.msp_id == cust.msp_id, SLA.msp_id.is_(None)))
                ),
                or_(
                    SLA.tier_name.ilike(sla_target),
                    SLA.name.ilike(f"{sla_target} - %"),
                    SLA.name.ilike(sla_target)
                )
            ).order_by(SLA.customer_id.isnot(None).desc(), SLA.id.desc()).first()

        if matched_sla:
            if getattr(matched_sla, "response_time_minutes", None):
                resolved_sla_resp_mins = matched_sla.response_time_minutes
            if matched_sla.business_hours_text:
                resolved_business_hours = matched_sla.business_hours_text
            elif matched_sla.business_hours_mode == "8x5":
                days_list = matched_sla.business_days or ["Mon", "Tue", "Wed", "Thu", "Fri"]
                day_str = ", ".join(days_list) if (len(days_list) != 5 or "Mon" not in days_list or "Fri" not in days_list) else "Mon-Fri"
                st = matched_sla.business_hours_start or "09:00"
                et = matched_sla.business_hours_end or "18:00"
                resolved_business_hours = f"{day_str} Custom Business Hours ({st} - {et})"
            elif matched_sla.business_hours_mode == "24x7":
                resolved_business_hours = "24x7 Continuous Calendar Hours"
            elif matched_sla.business_hours_mode:
                resolved_business_hours = matched_sla.business_hours_mode

            if matched_sla.timezone:
                resolved_timezone = matched_sla.timezone

    return CustomerResponse(
        id=cust.id,
        msp_id=cust.msp_id,
        name=cust.name,
        code=cust.code,
        slug=c_slug,
        portal_url=cust_portal_url,
        domain=cust.domain,
        contact_email=cust.contact_email,
        is_active=cust.is_active,
        primary_group_id=cust.primary_group_id,
        primary_group_name=pg_name,
        business_hours=resolved_business_hours,
        timezone=resolved_timezone,
        sla_contract=cust.sla_contract,
        sla_response_time_minutes=resolved_sla_resp_mins,
        support_team_available=cust.support_team_available if cust.support_team_available is not None else True,
        open_incidents=open_count
    )


@router.get("", response_model=List[CustomerResponse])
@router.get("/", response_model=List[CustomerResponse])
def list_customers(
    request: Request,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    """List all customer organizations - scoped to current user's tenant or customer account."""
    if current_user.customer_id:
        # Customer users & Customer Admins ONLY ever see their own customer organization
        customers = db.query(Customer).options(joinedload(Customer.msp)).filter(
            Customer.id == current_user.customer_id,
            Customer.is_deleted == False
        ).order_by(Customer.created_at.asc()).all()
    elif current_user.msp_id:
        # MSP staff and MSP Admins strictly see customers within their assigned MSP tenant
        customers = db.query(Customer).options(joinedload(Customer.msp)).filter(
            Customer.msp_id == current_user.msp_id,
            Customer.is_deleted == False
        ).order_by(Customer.created_at.asc()).all()
    else:
        # Strict isolation: users without msp_id cannot see cross-tenant customer accounts
        customers = []

    if not customers:
        return []

    customer_ids = [c.id for c in customers]

    is_msp_caller = not current_user.customer_id

    # Batch 1: Open Incidents count grouped by customer_id (only escalated to MSP in MSP view)
    from app.models.ticket import Ticket
    from sqlalchemy import func, or_
    count_filters = [
        Ticket.customer_id.in_(customer_ids),
        Ticket.is_deleted == False,
        ~Ticket.status.in_(["Closed", "Cancelled"])
    ]
    if is_msp_caller:
        count_filters.append(
            or_(
                Ticket.waiting_for_msp == True,
                Ticket.status == "Pending MSP",
                Ticket.support_team_available == False
            )
        )
    counts = db.query(
        Ticket.customer_id,
        func.count(Ticket.id)
    ).filter(*count_filters).group_by(Ticket.customer_id).all()
    open_count_map = {cid: cnt for cid, cnt in counts}

    # Batch 2: Primary Assignment Group names
    group_ids = [c.primary_group_id for c in customers if c.primary_group_id]
    primary_group_map = {}
    if group_ids:
        grps = db.query(AssignmentGroup.id, AssignmentGroup.name).filter(
            AssignmentGroup.id.in_(group_ids),
            AssignmentGroup.is_deleted == False
        ).all()
        primary_group_map = {gid: gname for gid, gname in grps}

    # Batch 4: Assignment Routing Rules for customers missing primary_group
    missing_pg_cust_ids = [c.id for c in customers if not c.primary_group_id or c.primary_group_id not in primary_group_map]
    routing_rule_map = {}
    if missing_pg_cust_ids:
        from app.models.routing_rule import AssignmentRoutingRule
        rules = db.query(
            AssignmentRoutingRule.customer_id,
            AssignmentRoutingRule.target_assignment_group_id,
            AssignmentRoutingRule.target_assignment_group_name
        ).filter(
            AssignmentRoutingRule.customer_id.in_(missing_pg_cust_ids),
            AssignmentRoutingRule.is_deleted == False
        ).order_by(AssignmentRoutingRule.priority_order.asc()).all()
        for r in rules:
            if r.customer_id not in routing_rule_map:
                routing_rule_map[r.customer_id] = (r.target_assignment_group_id, r.target_assignment_group_name)

    # Batch 5: Dynamic SLA Business Hours & Timezone resolution for customers
    sla_map = {}
    from app.models.sla import SLA
    msp_ids = list({c.msp_id for c in customers if c.msp_id})
    all_slas = db.query(SLA).filter(
        or_(
            SLA.customer_id.in_(customer_ids),
            and_(SLA.customer_id.is_(None), or_(SLA.msp_id.in_(msp_ids), SLA.msp_id.is_(None)))
        )
    ).order_by(SLA.customer_id.isnot(None).desc(), SLA.id.desc()).all()

    for c in customers:
        if not c.sla_contract or not c.sla_contract.strip():
            continue
        tgt = c.sla_contract.strip().lower()
        matched = None
        p1_matched = None
        for s in all_slas:
            if s.customer_id and s.customer_id != c.id:
                continue
            if not s.customer_id and s.msp_id and s.msp_id != c.msp_id:
                continue
            s_tier = (s.tier_name or "").strip().lower()
            s_name = (s.name or "").strip().lower()
            if s_tier == tgt or s_name == tgt or s_name.startswith(f"{tgt} -"):
                if not matched:
                    matched = s
                if "p1" in (s.priority or "").lower():
                    p1_matched = s
                    break
        if p1_matched:
            sla_map[c.id] = p1_matched
        elif matched:
            sla_map[c.id] = matched

    return [
        _build_customer_dto(
            db, c, request=request,
            open_count_map=open_count_map,
            primary_group_map=primary_group_map,
            routing_rule_map=routing_rule_map,
            sla_map=sla_map,
            is_msp_caller=is_msp_caller
        ) for c in customers
    ]


@router.get("/validate")
def validate_customer_field(
    code: Optional[str] = None,
    domain: Optional[str] = None,
    email: Optional[str] = None,
    name: Optional[str] = None,
    key: Optional[str] = None,
    field: Optional[str] = None,
    value: Optional[str] = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    """
    Validate availability of customer code, domain, admin email, or organization name during onboarding.
    Supports single-key validation via direct parameters or key/field + value queries.
    Enforces strict global uniqueness across all MSPs and Customer organizations.
    Returns {"available": bool, "message": str, "field": str}.
    """
    target_field = (field or key or "").strip().lower()
    if target_field and value is not None:
        val = value.strip()
        if target_field in ["code", "customer_code", "customer_id", "id"]:
            code = val
        elif target_field in ["domain", "primary_domain"]:
            domain = val
        elif target_field in ["email", "admin_email", "contact_email"]:
            email = val
        elif target_field in ["name", "customer_name", "organization_name", "org_name"]:
            name = val

    if email:
        email_str = email.strip().lower()
        if not re.match(r"^[^@\s]+@[^@\s]+\.[^@\s]+$", email_str):
            return {"available": False, "message": f"Invalid email format '{email_str}'.", "field": "email"}
        existing_user = db.query(User).filter(User.email.ilike(email_str), User.is_deleted == False).first()
        if existing_user:
            return {
                "available": False,
                "message": f"Email '{email_str}' is already registered in the system (assigned to '{existing_user.full_name or existing_user.email}'). An email address can only be registered once.",
                "field": "email"
            }
        existing_cust = db.query(Customer).filter(Customer.contact_email.ilike(email_str), Customer.is_deleted == False).first()
        if existing_cust:
            return {
                "available": False,
                "message": f"Email '{email_str}' is already registered as primary contact email for customer '{existing_cust.name}'.",
                "field": "email"
            }
        return {"available": True, "message": f"Email '{email_str}' is available.", "field": "email"}

    if code:
        code_str = code.strip().upper()
        if not re.match(r'^[A-Z0-9_-]+$', code_str):
            return {"available": False, "message": "Customer ID must contain only alphanumeric characters (A-Z, 0-9). Spaces and special characters are not allowed.", "field": "code"}
        if not re.match(r'^(?=.*[A-Z])(?=.*[0-9])[A-Z0-9_-]+$', code_str):
            return {"available": False, "message": "Customer ID must be alphanumeric and contain both letters and numbers (e.g. CUST01).", "field": "code"}

        # Check if code already exists under ANY MSP or Customer
        existing_cust = db.query(Customer).filter(Customer.code == code_str, Customer.is_deleted == False).first()
        if existing_cust:
            return {"available": False, "message": f"Customer ID/Code '{code_str}' is already in use by '{existing_cust.name}'.", "field": "code"}
        existing_msp = db.query(MSP).filter(MSP.code == code_str).first()
        if existing_msp:
            return {"available": False, "message": f"Code '{code_str}' is already used by MSP '{existing_msp.name}'.", "field": "code"}
        return {"available": True, "message": f"Customer ID '{code_str}' is unique and ready to use.", "field": "code"}

    if domain:
        try:
            domain_str = _validate_domain_value(domain)
        except ValueError as exc:
            return {
                "available": False,
                "message": str(exc),
                "field": "domain"
            }
        domain_prefix = domain_str.split(".")[0]

        # 1. Check if domain is already registered as an MSP
        existing_msp = db.query(MSP).filter(
            (MSP.domain.ilike(domain_str)) |
            (MSP.slug.ilike(domain_prefix))
        ).first()
        if existing_msp:
            return {
                "available": False,
                "message": f"Domain '{domain_str}' is already registered as an MSP organization ('{existing_msp.name}'). A domain can only be onboarded once.",
                "field": "domain"
            }

        # 2. Check if domain is already registered to an existing Customer
        existing_cust = db.query(Customer).filter(
            Customer.domain.ilike(domain_str),
            Customer.is_deleted == False
        ).first()
        if existing_cust:
            return {
                "available": False,
                "message": f"Domain '{domain_str}' is already registered to customer '{existing_cust.name}'. A domain can only be onboarded once.",
                "field": "domain"
            }

        return {"available": True, "message": f"Domain '{domain_str}' is available.", "field": "domain"}

    if name:
        name_str = name.strip()
        if len(name_str) < 2:
            return {"available": False, "message": "Customer organization name must be at least 2 characters.", "field": "name"}
        existing_cust = db.query(Customer).filter(
            Customer.name.ilike(name_str),
            Customer.is_deleted == False
        ).first()
        if existing_cust:
            return {"available": False, "message": f"Customer organization name '{name_str}' is already registered.", "field": "name"}
        existing_msp = db.query(MSP).filter(MSP.name.ilike(name_str)).first()
        if existing_msp:
            return {"available": False, "message": f"Organization name '{name_str}' is reserved by MSP.", "field": "name"}
        return {"available": True, "message": f"Organization name '{name_str}' is available.", "field": "name"}

    return {"available": True, "message": "Valid.", "field": target_field or "general"}


@router.get("/{id}", response_model=CustomerResponse)
def get_customer(
    id: UUID,
    request: Request,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    """Get single customer details by ID."""
    cust = db.query(Customer).filter(Customer.id == id, Customer.is_deleted == False).first()
    if not cust:
        raise HTTPException(status_code=404, detail="Customer organization not found")
    if current_user.customer_id and current_user.customer_id != id:
        raise HTTPException(status_code=404, detail="Customer organization not found")
    if current_user.msp_id and cust.msp_id != current_user.msp_id:
        raise HTTPException(status_code=404, detail="Customer organization not found")
    return _build_customer_dto(db, cust, request=request)


@router.delete("/{id}")
def delete_customer(
    id: UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    """Soft-delete a customer organization (MSP Admin only). Deactivates and marks as deleted."""
    from app.api.deps import require_role
    if current_user.customer_id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Customer users cannot delete customer organizations.")
    user_role = (current_user.role or "").lower().strip()
    if not getattr(current_user, "is_superuser", False) and user_role not in ("admin", "administrator", "msp_admin"):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only admins can delete customers.")

    cust = db.query(Customer).filter(Customer.id == id).first()
    if not cust:
        raise HTTPException(status_code=404, detail="Customer organization not found")

    # Guard: prevent deleting a customer of another MSP
    if cust.msp_id != current_user.msp_id:
        raise HTTPException(status_code=403, detail="Access denied to this customer.")

    # Soft-delete: deactivate and mark deleted
    cust.is_active = False
    cust.status = "inactive"
    if hasattr(cust, "is_deleted"):
        cust.is_deleted = True

    # Deactivate and soft-delete all employee users under this customer organization
    db.query(User).filter(User.customer_id == id).update(
        {"is_active": False, "activation_status": "Disabled", "is_deleted": True, "user_type": "customer"},
        synchronize_session=False
    )
    from app.models.user_membership import UserMembership
    db.query(UserMembership).filter(UserMembership.customer_id == id).update(
        {"is_active": False},
        synchronize_session=False
    )
    db.commit()
    return {
        "success": True,
        "message": f"Customer organization '{cust.name}' deleted successfully",
        "data": {
            "id": str(id),
            "name": cust.name,
            "deleted": True
        }
    }


@router.post("", response_model=CustomerResponse, status_code=status.HTTP_201_CREATED)
@router.post("/", response_model=CustomerResponse, status_code=status.HTTP_201_CREATED)
def create_customer(
    cust_in: CustomerCreate,
    background_tasks: BackgroundTasks,
    request: Request,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    """Create a new customer organization under the current MSP."""
    if current_user.customer_id:
        raise HTTPException(status_code=403, detail="Customer users cannot create customer organizations")
    user_role = (current_user.role or "").lower().strip()
    if not getattr(current_user, "is_superuser", False) and user_role not in ("admin", "msp_admin", "administrator"):
        raise HTTPException(status_code=403, detail="Only MSP administrators can create customers")
    if not current_user.msp_id and user_role not in ("admin", "msp_admin", "administrator"):
        raise HTTPException(status_code=400, detail="Only MSP users can create customers")

    msp_id = current_user.msp_id
    if not msp_id and request:
        host = request.headers.get("x-forwarded-host") or request.headers.get("host") or ""
        host_parts = host.split(":")[0].split(".")
        if len(host_parts) >= 3 and host_parts[0] not in ("www", "api", "app", "portal", "localhost"):
            subdomain = host_parts[0].lower()
            matched_msp = db.query(MSP).filter(
                (MSP.subdomain == subdomain) | 
                (MSP.slug == subdomain) | 
                (MSP.code.ilike(subdomain)) | 
                (MSP.name.ilike(subdomain)) |
                (MSP.workspace_subdomain == subdomain)
            ).first()
            if not matched_msp and subdomain:
                matched_msp = MSP(
                    name=f"{subdomain.capitalize()} MSP",
                    code=subdomain.upper(),
                    slug=subdomain.lower(),
                    subdomain=subdomain.lower(),
                    workspace_subdomain=subdomain.lower(),
                    domain=f"{subdomain.lower()}.scaloz.com",
                    license_tier="enterprise",
                    max_customers=None,
                    status="active"
                )
                db.add(matched_msp)
                db.commit()
                db.refresh(matched_msp)
            elif matched_msp and not getattr(matched_msp, "workspace_subdomain", None):
                # Backfill workspace_subdomain if it was created before this field existed
                matched_msp.workspace_subdomain = subdomain.lower()
                db.commit()
            if matched_msp:
                msp_id = matched_msp.id

    if not msp_id:
        first_msp = db.query(MSP).filter(MSP.is_active == True).first()
        msp_id = first_msp.id if first_msp else None

    if not msp_id:
        raise HTTPException(status_code=400, detail="No active MSP organization found. Please ensure an MSP organization is registered.")

    parent_msp = db.query(MSP).filter(MSP.id == msp_id).first()
    if parent_msp and parent_msp.max_customers is not None:
        current_cust_count = db.query(Customer).filter(Customer.msp_id == msp_id, Customer.is_deleted == False).count()
        if current_cust_count >= parent_msp.max_customers:
            raise HTTPException(
                status_code=400,
                detail=f"Maximum customer limit of {parent_msp.max_customers} reached for this MSP."
            )

    contact_email_clean = cust_in.contact_email.strip().lower() if cust_in.contact_email and cust_in.contact_email.strip() else None
    if contact_email_clean:
        existing_user_email = db.query(User).filter(User.email.ilike(contact_email_clean), User.is_deleted == False).first()
        if existing_user_email:
            raise HTTPException(
                status_code=400,
                detail=f"Email address '{contact_email_clean}' is already registered in the system (assigned to user '{existing_user_email.full_name or existing_user_email.email}'). An email address cannot be onboarded again."
            )

        existing_cust_email = db.query(Customer).filter(Customer.contact_email.ilike(contact_email_clean), Customer.is_deleted == False).first()
        if existing_cust_email:
            raise HTTPException(
                status_code=400,
                detail=f"Email address '{contact_email_clean}' is already registered as contact email for customer '{existing_cust_email.name}'."
            )

    # Primary Assignment Group: use provided or fallback to first available active group
    target_primary_group_id = cust_in.primary_group_id
    if not target_primary_group_id:
        default_grp = db.query(AssignmentGroup).filter(
            AssignmentGroup.is_active == True,
            or_(AssignmentGroup.msp_id == msp_id, AssignmentGroup.msp_id.is_(None))
        ).first()
        if default_grp:
            target_primary_group_id = default_grp.id

    # SLA Contract: use provided or fallback to Standard SLA
    target_sla_contract = cust_in.sla_contract.strip() if cust_in.sla_contract and cust_in.sla_contract.strip() not in ("none", "null", "no sla", "no_sla", "") else "Standard SLA"

    if cust_in.domain and cust_in.domain.strip():
        try:
            dom_clean = _validate_domain_value(cust_in.domain)
        except ValueError as exc:
            raise HTTPException(
                status_code=400,
                detail=str(exc)
            )
        dom_prefix = dom_clean.split(".")[0]
        
        # Check MSP domains
        existing_msp = db.query(MSP).filter(
            (MSP.domain.ilike(dom_clean)) |
            (MSP.slug.ilike(dom_prefix))
        ).first()
        if existing_msp:
            raise HTTPException(
                status_code=400,
                detail=f"Domain '{dom_clean}' is already registered as an MSP organization ('{existing_msp.name}'). A domain can only be onboarded once."
            )
        
        # Check Customer domains
        existing_cust = db.query(Customer).filter(
            Customer.domain.ilike(dom_clean),
            Customer.is_deleted == False
        ).first()
        if existing_cust:
            raise HTTPException(
                status_code=400,
                detail=f"Domain '{dom_clean}' is already registered to customer '{existing_cust.name}'. A domain can only be onboarded once."
            )

    code_clean = cust_in.code.strip().upper()
    if not re.match(r'^[A-Z0-9_-]+$', code_clean):
        raise HTTPException(
            status_code=400,
            detail="Customer ID must contain only alphanumeric characters (A-Z, 0-9). Spaces and special characters are not allowed."
        )
    if not re.match(r'^(?=.*[A-Z])(?=.*[0-9])[A-Z0-9_-]+$', code_clean):
        raise HTTPException(
            status_code=400,
            detail="Customer ID must be alphanumeric and contain both letters and numbers (e.g. CUST01)."
        )

    existing = db.query(Customer).filter(Customer.msp_id == msp_id, Customer.code == code_clean).first()
    if existing:
        raise HTTPException(status_code=400, detail="A customer with this code already exists under this MSP")

    dedicated_str = json.dumps(cust_in.dedicated_engineer_ids) if cust_in.dedicated_engineer_ids else "[]"

    words = [w.lower() for w in re.findall(r'[a-zA-Z0-9]+', cust_in.name) if w.lower() not in ('org', 'inc', 'corp', 'ltd', 'llc', 'co')]
    computed_slug = "-".join(words) if words else re.sub(r'[^a-z0-9]+', '-', cust_in.name.lower()).strip('-')

    # -- Slug duplicate pre-check (scoped to this MSP) ----------------------
    # The unique constraint uq_customer_msp_slug enforces (msp_id, slug) uniqueness.
    # Check before insert to return a friendly 409 instead of an unhandled 500.
    slug_conflict = db.query(Customer).filter(
        Customer.msp_id == msp_id,
        Customer.slug == computed_slug
    ).first()
    if slug_conflict:
        # Append a short unique suffix so onboarding can still proceed
        import secrets as _sec
        computed_slug = f"{computed_slug}-{_sec.token_hex(2)}"
    # -------------------------------------------------------------------------

    cust = Customer(
        name=cust_in.name,
        code=code_clean,
        slug=computed_slug,
        domain=cust_in.domain,
        contact_email=contact_email_clean,
        primary_group_id=target_primary_group_id,
        business_hours=cust_in.business_hours,
        sla_contract=target_sla_contract,
        dedicated_engineer_ids=dedicated_str,
        support_team_available=cust_in.support_team_available if cust_in.support_team_available is not None else True,
        msp_id=msp_id,
        is_active=True
    )
    db.add(cust)
    db.commit()
    db.refresh(cust)

    # Automatically set up default assignment routing rule for the customer
    if target_primary_group_id:
        try:
            from app.models.assignment_group import AssignmentGroup
            from app.models.routing_rule import AssignmentRoutingRule
            group = db.query(AssignmentGroup).filter(AssignmentGroup.id == cust_in.primary_group_id).first()
            if group:
                existing_rule = db.query(AssignmentRoutingRule).filter(
                    AssignmentRoutingRule.customer_id == cust.id,
                    AssignmentRoutingRule.is_deleted == False
                ).first()
                if not existing_rule:
                    from sqlalchemy import func
                    max_priority = db.query(func.max(AssignmentRoutingRule.priority_order)).filter(
                        AssignmentRoutingRule.is_deleted == False,
                        AssignmentRoutingRule.msp_id == cust.msp_id,
                        AssignmentRoutingRule.owner_type == "MSP"
                    ).scalar() or 0

                    routing_rule = AssignmentRoutingRule(
                        rule_name=f"Default Routing: {cust.name} -> {group.name}",
                        priority_order=max_priority + 1,
                        is_active=True,
                        owner_type="CUSTOMER" if (group and (getattr(group, "owner_type", None) == "CUSTOMER" or getattr(group, "customer_id", None) == cust.id)) else "MSP",
                        category_name="*",
                        subcategory_name="*",
                        priority="*",
                        impact="*",
                        urgency="*",
                        site_name="*",
                        department="*",
                        asset_type="*",
                        business_service="*",
                        customer_id=cust.id,
                        customer_name=cust.name,
                        target_assignment_group_id=group.id,
                        target_assignment_group_name=group.name,
                        target_groups_json=json.dumps([{"id": str(group.id), "name": group.name}]),
                        enable_auto_assignment=True,
                        assignment_strategy=group.assignment_method or "Round Robin",
                        created_by_id=current_user.id,
                        msp_id=cust.msp_id
                    )
                    db.add(routing_rule)
                    db.commit()
                    logger.info(f"Auto-created default assignment routing rule for customer '{cust.name}' -> group '{group.name}'")
        except Exception as err:
            logger.error(f"Failed to auto-create assignment routing rule for customer {cust.name}: {err}")

    # Dispatch Customer Onboarded System Event Notification to Admins
    try:
        from app.services.notification_engine import notification_engine, NotificationEvent
        notification_engine.dispatch_system_event(
            db,
            NotificationEvent.CUSTOMER_ONBOARDED,
            actor_id=current_user.id,
            extra_context={"customer_name": cust.name, "customer_code": cust.code},
            target_customer_id=cust.id,
            target_msp_id=cust.msp_id or current_user.msp_id
        )
    except Exception as e:
        logger.warning(f"Failed to dispatch CUSTOMER_ONBOARDED system notification: {e}")

    # Automatically create Customer Admin user, UserMembership & offload external provisioning
    if cust_in.contact_email:
        from datetime import datetime, timedelta
        import secrets
        from app.core.security import get_password_hash, generate_temporary_password
        from app.models.audit_log import AuditLog
        from app.models.user_membership import UserMembership
        from app.services.url_service import url_service

        contact_email = cust_in.contact_email.strip().lower()
        admin_user = db.query(User).filter(User.email == contact_email, User.is_deleted == False).first()

        token = secrets.token_urlsafe(32)
        temp_password = getattr(settings, "DEFAULT_TEMP_PASSWORD", "Welcome123!") or "Welcome123!"

        if not admin_user:
            admin_user = User(
                email=contact_email,
                full_name=cust.name,
                role="customer_admin",
                user_type="customer",
                customer_id=cust.id,
                msp_id=msp_id,
                is_active=True,
                activation_status="Active",
                activation_token=None,
                activation_token_expires_at=None,
                hashed_password=get_password_hash(temp_password),
                must_change_password=True
            )
            db.add(admin_user)
            db.commit()
            db.refresh(admin_user)
            logger.info(f"[Customer Provisioning] ITSM user created: {admin_user.id}")
        else:
            admin_user.role = "customer_admin"
            admin_user.customer_id = cust.id
            admin_user.msp_id = msp_id
            admin_user.is_active = True
            db.add(admin_user)
            db.commit()
            db.refresh(admin_user)
            logger.info(f"[Customer Provisioning] Existing user elevated to customer_admin: {admin_user.id}")

        # Ensure immediate UserMembership record exists in ITSM database
        initial_ws_user_id = admin_user.workspace_user_id or str(admin_user.id)
        membership = db.query(UserMembership).filter(
            (UserMembership.user_id == admin_user.id) | (UserMembership.workspace_user_id == initial_ws_user_id),
            UserMembership.customer_id == cust.id
        ).first()
        if not membership:
            membership = UserMembership(
                user_id=admin_user.id,
                workspace_user_id=initial_ws_user_id,
                msp_id=msp_id,
                customer_id=cust.id,
                role="customer_admin",
                is_active=True
            )
            db.add(membership)
            db.commit()
        else:
            membership.role = "customer_admin"
            membership.msp_id = msp_id
            membership.is_active = True
            db.commit()

        # Synchronously provision Customer Admin to Workspace immediately to lock product scope and role
        try:
            from app.services.workspace_provisioning import sync_user_to_workspace
            sync_user_to_workspace(db, admin_user, password=temp_password, must_change_password=True)
            db.refresh(admin_user)
        except Exception as e_sync:
            logger.warning(f"Immediate workspace sync warning for customer admin {contact_email}: {e_sync}")

        msp_slug = getattr(current_user.msp, "slug", None) if getattr(current_user, "msp", None) else None
        c_slug = cust.slug or cust.code.lower()
        cust_portal_url = url_service.get_customer_url(c_slug, msp_slug=msp_slug, request=request)
        activation_url = url_service.get_customer_invitation_url(c_slug, token, msp_slug=msp_slug, request=request)

        audit_entry = AuditLog(
            action="CUSTOMER_ONBOARDED_ACTIVATION_SENT",
            entity_type="Customer",
            entity_id=cust.id,
            actor_id=current_user.id,
            actor_email=current_user.email,
            details=f"Onboarded customer organization {cust.name} ({cust.code}). Activation scheduled for {contact_email}."
        )
        db.add(audit_entry)
        db.commit()

        # Background task for external Workspace reverse provisioning and activation email
        def _bg_post_create_customer(
            admin_user_id: UUID,
            cust_id: UUID,
            cust_name: str,
            cust_code: str,
            c_email: str,
            c_name: str,
            supp_plan: str,
            b_hours: str,
            supp_contact: str,
            act_url: str,
            t_pw: str,
            p_url: str
        ):
            from app.db.session import SessionLocal
            bg_db = SessionLocal()
            try:
                user_rec = bg_db.query(User).filter(User.id == admin_user_id).first()
                if user_rec:
                    try:
                        from app.services.workspace_provisioning import sync_user_to_workspace
                        sync_user_to_workspace(bg_db, user_rec, password=t_pw, must_change_password=True)
                    except Exception as e_sync:
                        logger.warning(f"Background workspace sync warning for customer admin {c_email}: {e_sync}")

                try:
                    from app.services.email_service import email_service
                    email_service.send_customer_welcome_activation_email(
                        to_email=c_email,
                        contact_name=c_name,
                        customer_name=cust_name,
                        customer_code=cust_code,
                        support_plan=supp_plan,
                        business_hours=b_hours,
                        support_contact=supp_contact,
                        activation_url=act_url,
                        temp_password=t_pw,
                        portal_url=p_url
                    )
                except Exception as e_mail:
                    logger.warning(f"Background customer welcome email warning for {c_email}: {e_mail}")
            except Exception as ex:
                logger.error(f"Error in background customer post-creation task: {ex}")
            finally:
                bg_db.close()

        background_tasks.add_task(
            _bg_post_create_customer,
            admin_user.id,
            cust.id,
            cust.name,
            cust.code,
            contact_email,
            admin_user.full_name or "Customer Administrator",
            cust.sla_contract or "Gold Support",
            cust.business_hours or "24x7 Coverage",
            current_user.email,
            activation_url,
            temp_password,
            cust_portal_url
        )

    return _build_customer_dto(db, cust, request=request)


@router.post("/{id}/send-invitation")
@router.post("/{id}/resend-activation")
def send_customer_invitation(
    id: UUID,
    request: Request,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    """Sends / Resends Customer Administrator onboarding welcome email with a fresh 24-hour token and portal URL."""
    from datetime import datetime, timedelta
    import secrets
    from app.models.audit_log import AuditLog
    from app.services.email_service import email_service
    from app.services.url_service import url_service

    user_role = (current_user.role or "").lower().strip()
    if user_role not in ("admin", "msp_admin", "administrator"):
        raise HTTPException(status_code=403, detail="Only MSP administrators can send customer invitations.")

    cust = db.query(Customer).filter(Customer.id == id, Customer.is_deleted == False).first()
    if not cust:
        raise HTTPException(status_code=404, detail="Customer organization not found")

    if current_user.msp_id and cust.msp_id != current_user.msp_id:
        raise HTTPException(status_code=403, detail="Access denied to this customer organization.")

    if not cust.contact_email:
        raise HTTPException(status_code=400, detail="Customer organization has no primary contact email configured")

    if request:
        host = request.headers.get("x-forwarded-host") or request.headers.get("host") or ""
        host_parts = host.split(":")[0].split(".")
        if len(host_parts) >= 3 and host_parts[0] not in ("www", "api", "app", "portal", "localhost"):
            subdomain = host_parts[0].lower()
            matched_msp = db.query(MSP).filter(
                (MSP.subdomain == subdomain) | 
                (MSP.slug == subdomain) | 
                (MSP.code.ilike(subdomain)) | 
                (MSP.name.ilike(subdomain)) |
                (MSP.workspace_subdomain == subdomain)
            ).first()
            if matched_msp:
                if not cust.msp_id or cust.msp_id != matched_msp.id:
                    cust.msp_id = matched_msp.id
                # Always backfill workspace_subdomain so provisioning uses the correct Workspace tenant subdomain
                if not getattr(matched_msp, "workspace_subdomain", None):
                    matched_msp.workspace_subdomain = subdomain
                db.commit()

    contact_email = cust.contact_email.strip().lower()
    admin_user = db.query(User).filter(User.customer_id == cust.id, User.email == contact_email).first()
    if not admin_user:
        admin_user = db.query(User).filter(User.email == contact_email).first()

    token = secrets.token_urlsafe(32)
    expires_at = datetime.utcnow() + timedelta(hours=24)
    temp_password = getattr(settings, "DEFAULT_TEMP_PASSWORD", "Welcome123!") or "Welcome123!"

    if not admin_user:
        admin_user = User(
            email=contact_email,
            full_name=cust.name,
            role="customer_admin",
            user_type="customer",
            customer_id=cust.id,
            msp_id=cust.msp_id,
            is_active=True,
            activation_status="Active",
            activation_token=None,
            activation_token_expires_at=None,
            hashed_password=get_password_hash(temp_password),
            must_change_password=True,
            temp_password_created_at=datetime.utcnow(),
            temp_password_expires_at=datetime.utcnow() + timedelta(hours=24)
        )
        db.add(admin_user)
    else:
        admin_user.role = "customer_admin"
        admin_user.customer_id = cust.id
        admin_user.msp_id = cust.msp_id
        admin_user.is_active = True
        admin_user.activation_status = "Active"
        admin_user.activation_token = None
        admin_user.activation_token_expires_at = None
        admin_user.hashed_password = get_password_hash(temp_password)
        admin_user.must_change_password = True
        admin_user.temp_password_created_at = datetime.utcnow()
        admin_user.temp_password_expires_at = datetime.utcnow() + timedelta(hours=24)

    db.commit()
    db.refresh(admin_user)

    # Automatically provision / sync user and password to Scaloz Workspace
    try:
        from app.services.workspace_provisioning import sync_user_to_workspace
        sync_user_to_workspace(db, admin_user, password=temp_password, must_change_password=True)
        db.refresh(admin_user)
    except Exception as e:
        logger.warning(f"[Customer Invitation] Workspace provisioning warning for {admin_user.email}: {e}")

    msp_slug = getattr(cust.msp, "slug", None) if getattr(cust, "msp", None) else None
    c_slug = cust.slug or cust.code.lower()
    cust_portal_url = url_service.get_customer_url(c_slug, msp_slug=msp_slug, request=request)
    activation_url = url_service.get_customer_invitation_url(c_slug, token, msp_slug=msp_slug, request=request)

    email_service.send_customer_welcome_activation_email(
        to_email=contact_email,
        contact_name=admin_user.full_name or "Customer Administrator",
        customer_name=cust.name,
        customer_code=cust.code,
        support_plan=cust.sla_contract or "Gold Support",
        business_hours=cust.business_hours or "24x7 Coverage",
        support_contact=current_user.email,
        activation_url=activation_url,
        temp_password=temp_password,
        portal_url=cust_portal_url
    )

    audit_entry = AuditLog(
        action="ACTIVATION_EMAIL_RESENT",
        entity_type="Customer",
        entity_id=cust.id,
        actor_id=current_user.id,
        actor_email=current_user.email,
        details=f"Sent customer portal invitation for {cust.name} to {contact_email} (Portal: {cust_portal_url})."
    )
    db.add(audit_entry)
    db.commit()

    return {
        "message": f"Invitation email successfully sent to {contact_email} (Link valid for 24 hours).",
        "portal_url": cust_portal_url,
        "invitation_url": activation_url
    }


@router.put("/{id}", response_model=CustomerResponse)
def update_customer(
    id: UUID,
    cust_in: CustomerUpdate,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    """Update customer details and support configuration."""
    user_role = (current_user.role or "").lower().strip()
    is_admin = user_role in ("admin", "msp_admin", "administrator", "customer_admin")
    if not is_admin:
        raise HTTPException(status_code=403, detail="Admin privileges required to update customer organization.")

    cust = db.query(Customer).filter(Customer.id == id, Customer.is_deleted == False).first()
    if not cust:
        raise HTTPException(status_code=404, detail="Customer organization not found")

    if current_user.customer_id and current_user.customer_id != id:
        raise HTTPException(status_code=403, detail="Access denied to this customer organization.")
    if current_user.msp_id and cust.msp_id != current_user.msp_id:
        raise HTTPException(status_code=403, detail="Access denied to this customer organization.")

    if cust_in.name is not None and cust_in.name != cust.name:
        old_name = cust.name
        cust.name = cust_in.name
        try:
            from app.models.ticket import Ticket
            db.query(Ticket).filter(Ticket.customer_id == id).update({"customer_name": cust_in.name}, synchronize_session=False)
            from app.models.routing_rule import AssignmentRoutingRule
            db.query(AssignmentRoutingRule).filter(AssignmentRoutingRule.customer_id == id).update({"customer_name": cust_in.name}, synchronize_session=False)
            
            # Update default routing rules title
            rules = db.query(AssignmentRoutingRule).filter(
                AssignmentRoutingRule.customer_id == id,
                AssignmentRoutingRule.is_deleted == False
            ).all()
            for r in rules:
                if r.rule_name and (old_name in r.rule_name or r.rule_name.startswith("Default Routing:")):
                    target_name = r.target_assignment_group_name or "Support"
                    r.rule_name = f"Default Routing: {cust_in.name} -> {target_name}"
                    db.add(r)
        except Exception as e:
            logger.error(f"Failed to sync customer_name child records: {e}")

    if cust_in.code is not None:
        c_code = cust_in.code.strip().upper()
        if not re.match(r'^[A-Z0-9_-]+$', c_code):
            raise HTTPException(
                status_code=400,
                detail="Customer ID must contain only alphanumeric characters (A-Z, 0-9). Spaces and special characters are not allowed."
            )
        if not re.match(r'^(?=.*[A-Z])(?=.*[0-9])[A-Z0-9_-]+$', c_code):
            raise HTTPException(
                status_code=400,
                detail="Customer ID must be alphanumeric and contain both letters and numbers (e.g. CUST01)."
            )
        cust.code = c_code
    if cust_in.domain is not None and cust_in.domain.strip() != (cust.domain or "").strip():
        dom_clean = cust_in.domain.strip().lower()
        if dom_clean:
            if not re.match(DOMAIN_REGEX, dom_clean):
                raise HTTPException(
                    status_code=400,
                    detail=f"Invalid domain format '{dom_clean}'. Domain must be a valid fully-qualified domain name (e.g. company.com)."
                )
        dom_prefix = dom_clean.split(".")[0]
        
        existing_msp = db.query(MSP).filter(
            (MSP.domain.ilike(dom_clean)) |
            (MSP.slug.ilike(dom_prefix))
        ).first()
        if existing_msp:
            raise HTTPException(
                status_code=400,
                detail=f"Domain '{dom_clean}' is already registered as an MSP organization ('{existing_msp.name}'). A domain can only be onboarded once."
            )
        
        existing_cust = db.query(Customer).filter(
            Customer.domain.ilike(dom_clean),
            Customer.id != id,
            Customer.is_deleted == False
        ).first()
        if existing_cust:
            raise HTTPException(
                status_code=400,
                detail=f"Domain '{dom_clean}' is already registered to customer '{existing_cust.name}'. A domain can only be onboarded once."
            )
        cust.domain = dom_clean
    if cust_in.contact_email is not None:
        cust.contact_email = cust_in.contact_email
    if cust_in.is_active is not None:
        cust.is_active = cust_in.is_active
        cust.status = "active" if cust_in.is_active else "inactive"
        from app.models.user_membership import UserMembership
        if cust_in.is_active is False:
            db.query(User).filter(User.customer_id == id).update(
                {"is_active": False, "activation_status": "Disabled"},
                synchronize_session=False
            )
            db.query(UserMembership).filter(UserMembership.customer_id == id).update(
                {"is_active": False},
                synchronize_session=False
            )
        else:
            db.query(User).filter(User.customer_id == id, User.is_deleted == False).update(
                {"is_active": True, "activation_status": "Active"},
                synchronize_session=False
            )
            db.query(UserMembership).filter(UserMembership.customer_id == id).update(
                {"is_active": True},
                synchronize_session=False
            )

    # Primary Group (by ID or by Name)
    resolved_group_id = cust_in.primary_group_id
    if not resolved_group_id and cust_in.primary_group_name:
        from app.models.assignment_group import AssignmentGroup
        grp_cand = db.query(AssignmentGroup).filter(
            (AssignmentGroup.name.ilike(cust_in.primary_group_name)) | (AssignmentGroup.name == cust_in.primary_group_name),
            (AssignmentGroup.msp_id == cust.msp_id) | (AssignmentGroup.customer_id == cust.id),
            AssignmentGroup.is_deleted == False
        ).first()
        if grp_cand:
            resolved_group_id = grp_cand.id

    if resolved_group_id is not None:
        cust.primary_group_id = resolved_group_id
        try:
            from app.models.assignment_group import AssignmentGroup
            from app.models.routing_rule import AssignmentRoutingRule
            group = db.query(AssignmentGroup).filter(AssignmentGroup.id == resolved_group_id).first()
            if group:
                rules = db.query(AssignmentRoutingRule).filter(
                    AssignmentRoutingRule.customer_id == cust.id,
                    AssignmentRoutingRule.is_deleted == False
                ).all()
                default_rule = None
                for r in rules:
                    if r.rule_name.startswith("Default Routing:") or len(rules) == 1:
                        default_rule = r
                        break

                if default_rule:
                    default_rule.rule_name = f"Default Routing: {cust.name} -> {group.name}"
                    default_rule.target_assignment_group_id = group.id
                    default_rule.target_assignment_group_name = group.name
                    default_rule.target_groups_json = json.dumps([{"id": str(group.id), "name": group.name}])
                    default_rule.customer_name = cust.name
                    default_rule.assignment_strategy = group.assignment_method or "Round Robin"
                    default_rule.is_active = True
                    db.add(default_rule)
                else:
                    from sqlalchemy import func
                    max_prio = db.query(func.max(AssignmentRoutingRule.priority_order)).filter(
                        AssignmentRoutingRule.is_deleted == False,
                        AssignmentRoutingRule.msp_id == cust.msp_id,
                        AssignmentRoutingRule.owner_type == "MSP"
                    ).scalar() or 0
                    new_rule = AssignmentRoutingRule(
                        rule_name=f"Default Routing: {cust.name} -> {group.name}",
                        priority_order=max_prio + 1,
                        is_active=True,
                        owner_type="CUSTOMER" if (group and (getattr(group, "owner_type", None) == "CUSTOMER" or getattr(group, "customer_id", None) == cust.id)) else "MSP",
                        category_name="*",
                        subcategory_name="*",
                        priority="*",
                        impact="*",
                        urgency="*",
                        site_name="*",
                        department="*",
                        asset_type="*",
                        business_service="*",
                        customer_id=cust.id,
                        customer_name=cust.name,
                        target_assignment_group_id=group.id,
                        target_assignment_group_name=group.name,
                        target_groups_json=json.dumps([{"id": str(group.id), "name": group.name}]),
                        enable_auto_assignment=True,
                        assignment_strategy=group.assignment_method or "Round Robin",
                        created_by_id=current_user.id,
                        msp_id=cust.msp_id
                    )
                    db.add(new_rule)
                db.commit()
        except Exception as err:
            logger.error(f"Failed to sync routing rule for customer {cust.name}: {err}")

    if cust_in.business_hours is not None:
        cust.business_hours = cust_in.business_hours

    if cust_in.sla_contract is not None:
        if not cust_in.sla_contract.strip() or cust_in.sla_contract.strip().lower() in ("none", "null", "no sla", "no_sla", ""):
            raise HTTPException(status_code=400, detail="SLA Tier is mandatory.")
        new_sla_contract = cust_in.sla_contract.strip()
        if cust.sla_contract != new_sla_contract:
            cust.sla_contract = new_sla_contract
            # Note: Customer SLA contract changes apply strictly to future/next incidents created going forward.
            # Existing/old customer incidents must NEVER be updated or retroactively recalculated.

    if cust_in.support_team_available is not None and cust_in.support_team_available != cust.support_team_available:
        old_val = "YES" if cust.support_team_available else "NO"
        new_val = "YES" if cust_in.support_team_available else "NO"
        cust.support_team_available = cust_in.support_team_available

        from app.models.audit_log import AuditLog
        actor_role = getattr(current_user, "role", "MSP Admin") or "MSP Admin"
        audit_entry = AuditLog(
            action="SUPPORT_CONFIGURATION_CHANGED",
            entity_type="Customer",
            entity_id=cust.id,
            actor_id=current_user.id,
            actor_email=current_user.email,
            details=f"Support Configuration changed for {cust.name}: Old Value: Internal Support Team = {old_val}, New Value: Internal Support Team = {new_val}. Changed By: {actor_role} ({current_user.full_name or current_user.email})"
        )
        db.add(audit_entry)

    db.commit()
    db.refresh(cust)
    return _build_customer_dto(db, cust)
