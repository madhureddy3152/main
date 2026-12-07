from typing import List, Optional, Dict
from uuid import UUID
from datetime import datetime, timedelta
from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, ConfigDict
from sqlalchemy import func, or_
from sqlalchemy.orm import Session
from app.api.deps import get_db, get_current_active_user
from app.api.tenant_context import require_super_admin
from app.models.user import User
from app.models.msp import MSP
from app.models.customer import Customer
from app.models.ticket import Ticket
from app.core.schemas import StandardResponseMixin

router = APIRouter()



class MSPCreate(BaseModel):
    name: str
    code: str
    domain: str
    slug: Optional[str] = None  # auto-derived from code.lower() if not provided
    license_tier: Optional[str] = "enterprise"
    max_customers: Optional[int] = None


class MSPResponse(StandardResponseMixin):
    id: Optional[UUID] = None
    name: Optional[str] = ""
    code: Optional[str] = ""
    slug: Optional[str] = None
    subdomain: Optional[str] = None
    domain: Optional[str] = ""
    license_tier: Optional[str] = "enterprise"
    max_customers: Optional[int] = None
    is_active: Optional[bool] = True
    status: Optional[str] = "active"

    model_config = ConfigDict(from_attributes=True)


class PlatformAnalyticsResponse(BaseModel):
    total_msps: Optional[int] = 0
    total_customers: Optional[int] = 0
    total_tickets: Optional[int] = 0
    total_active_agents: Optional[int] = 0
    platform_health: Optional[str] = "Operational"
    sparklines: Optional[Dict[str, List[float]]] = None


class MSPUpdate(BaseModel):
    name: Optional[str] = None
    max_customers: Optional[int] = None
    is_active: Optional[bool] = None
    license_tier: Optional[str] = None


@router.put("/msps/{msp_id}", response_model=MSPResponse)
def update_msp(
    msp_id: UUID,
    msp_in: MSPUpdate,
    db: Session = Depends(get_db),
    _: User = Depends(require_super_admin)
):
    msp = db.query(MSP).filter(MSP.id == msp_id).first()
    if not msp:
        raise HTTPException(status_code=404, detail="MSP not found")
    if msp_in.name is not None:
        msp.name = msp_in.name
    if msp_in.max_customers is not None:
        msp.max_customers = msp_in.max_customers
    if msp_in.is_active is not None:
        msp.is_active = msp_in.is_active
    if msp_in.license_tier is not None:
        msp.license_tier = msp_in.license_tier
    db.commit()
    db.refresh(msp)
    return msp


@router.get("/msps", response_model=List[MSPResponse])
def list_msps(
    db: Session = Depends(get_db),
    _: User = Depends(require_super_admin)
):
    """List all registered MSPs. Super Admin only."""
    return db.query(MSP).filter(MSP.is_active == True).all()


@router.post("/msps", response_model=MSPResponse, status_code=status.HTTP_201_CREATED)
def create_msp(
    msp_in: MSPCreate,
    db: Session = Depends(get_db),
    _: User = Depends(require_super_admin)
):
    """Provision a new MSP tenant. Super Admin only."""
    existing = db.query(MSP).filter(MSP.code == msp_in.code).first()
    if existing:
        raise HTTPException(status_code=400, detail="An MSP with this code already exists")

    domain_conflict = db.query(MSP).filter(MSP.domain == msp_in.domain).first()
    if domain_conflict:
        raise HTTPException(status_code=400, detail="An MSP with this domain already exists")

    msp_slug = (msp_in.slug or msp_in.code.lower()).strip().lower()

    # Verify slug is unique
    slug_conflict = db.query(MSP).filter(MSP.slug == msp_slug).first()
    if slug_conflict:
        raise HTTPException(status_code=400, detail=f"MSP slug '{msp_slug}' is already taken.")

    msp = MSP(
        name=msp_in.name,
        code=msp_in.code,
        slug=msp_slug,
        subdomain=msp_slug,
        domain=msp_in.domain,
        license_tier=msp_in.license_tier or "enterprise",
        max_customers=msp_in.max_customers,
        is_active=True,
        status="active"
    )
    db.add(msp)
    db.commit()
    db.refresh(msp)
    return msp


@router.get("/analytics", response_model=PlatformAnalyticsResponse)
def get_platform_analytics(
    date_range: Optional[str] = None,
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
    db: Session = Depends(get_db),
    _: User = Depends(require_super_admin)
):
    """Get global platform operational analytics. Super Admin only."""
    from app.modules.reports.api import get_date_bounds, _build_trend_buckets, _to_naive_utc

    now_utc = datetime.utcnow()
    start_dt, end_dt = get_date_bounds(date_range, start_date, end_date)
    is_filtered = bool(start_dt is not None or end_dt is not None)

    msp_q = db.query(MSP).filter(MSP.is_active == True)
    cust_q = db.query(Customer).filter(Customer.is_active == True)
    ticket_q = db.query(Ticket).filter(Ticket.is_deleted == False)
    if start_dt is not None:
        msp_q = msp_q.filter(MSP.created_at >= start_dt)
        cust_q = cust_q.filter(Customer.created_at >= start_dt)
        ticket_q = ticket_q.filter(Ticket.created_at >= start_dt)
    if end_dt is not None:
        msp_q = msp_q.filter(MSP.created_at <= end_dt)
        cust_q = cust_q.filter(Customer.created_at <= end_dt)
        ticket_q = ticket_q.filter(Ticket.created_at <= end_dt)

    total_msps = msp_q.count()
    total_customers = cust_q.count()
    total_tickets = ticket_q.count()
    agent_roles = ["l1_agent", "l2_engineer", "l3_engineer", "agent", "technician", "support_agent", "customer_agent"]
    agents_q = db.query(User).filter(
        User.is_active == True,
        User.is_deleted == False,
        or_(
            func.lower(User.role).in_(agent_roles),
            func.lower(User.role).like("%agent%"),
            func.lower(User.role).like("%engineer%"),
            func.lower(User.role).like("%tech%"),
        )
    )
    if is_filtered and end_dt is not None:
        agents_q = agents_q.filter(User.created_at <= end_dt)
    total_active_agents = agents_q.count()

    trend_buckets = _build_trend_buckets(date_range, start_dt, end_dt, now_utc)
    day_ends = [b_end for _, _, _, b_end in trend_buckets]

    msp_created_dates = [_to_naive_utc(r[0]) for r in msp_q.with_entities(MSP.created_at).all() if r[0]]
    cust_created_dates = [_to_naive_utc(r[0]) for r in cust_q.with_entities(Customer.created_at).all() if r[0]]
    ticket_created_dates = [_to_naive_utc(r[0]) for r in ticket_q.with_entities(Ticket.created_at).all() if r[0]]

    sparklines = {
        "registered_msps": [float(sum(1 for d in msp_created_dates if d and d <= d_end)) for d_end in day_ends],
        "total_customers": [float(sum(1 for d in cust_created_dates if d and d <= d_end)) for d_end in day_ends],
        "active_incidents": [float(sum(1 for d in ticket_created_dates if d and d <= d_end)) for d_end in day_ends],
        "platform_health": [100.0] * len(day_ends),
    }

    return {
        "total_msps": total_msps,
        "total_customers": total_customers,
        "total_tickets": total_tickets,
        "total_active_agents": total_active_agents,
        "platform_health": "100% Operational",
        "sparklines": sparklines,
    }

