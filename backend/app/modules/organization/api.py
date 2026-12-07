from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session
from typing import List
from uuid import UUID
from app.api.deps import get_db, get_current_active_user
from app.models.user import User
from app.modules.organization.schemas import OrganizationCreate, OrganizationUpdate, OrganizationResponse
from app.modules.organization.service import organization_service

router = APIRouter()


def _require_admin(current_user: User):
    if (current_user.role or "").lower() not in ("admin", "administrator", "msp_admin", "customer_admin"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Admin privileges required."
        )


@router.post("", response_model=OrganizationResponse)
@router.post("/", response_model=OrganizationResponse)
def create_organization(
    org_in: OrganizationCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    """Create a new organization. Admin only."""
    _require_admin(current_user)
    # Scope new organization to authenticated user's MSP/customer
    data = org_in.dict()
    if not data.get("msp_id"):
        data["msp_id"] = current_user.msp_id
    if not data.get("customer_id") and current_user.customer_id:
        data["customer_id"] = current_user.customer_id
    return organization_service.create_organization(db, OrganizationCreate(**data))


@router.get("", response_model=List[OrganizationResponse])
@router.get("/", response_model=List[OrganizationResponse])
def read_organizations(
    skip: int = 0,
    limit: int = 100,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    """Retrieve organizations scoped to the authenticated user's tenant."""
    return organization_service.get_organizations(
        db, skip=skip, limit=limit,
        msp_id=current_user.msp_id,
        customer_id=current_user.customer_id
    )


@router.get("/{org_id}", response_model=OrganizationResponse)
def read_organization(
    org_id: UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    """Get organization by ID."""
    org = organization_service.get_organization(db, org_id)
    if current_user.customer_id and getattr(org, "customer_id", None) != current_user.customer_id:
        raise HTTPException(status_code=404, detail="Organization not found")
    if current_user.msp_id and getattr(org, "msp_id", None) and getattr(org, "msp_id", None) != current_user.msp_id:
        raise HTTPException(status_code=404, detail="Organization not found")
    return org


@router.put("/{org_id}", response_model=OrganizationResponse)
def update_organization(
    org_id: UUID,
    org_in: OrganizationUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    """Update an organization. Admin only."""
    _require_admin(current_user)
    org = organization_service.get_organization(db, org_id)
    if current_user.customer_id and getattr(org, "customer_id", None) != current_user.customer_id:
        raise HTTPException(status_code=403, detail="Access denied to this organization")
    if current_user.msp_id and getattr(org, "msp_id", None) and getattr(org, "msp_id", None) != current_user.msp_id:
        raise HTTPException(status_code=403, detail="Access denied to this organization")
    return organization_service.update_organization(db, org_id, org_in)


@router.delete("/{org_id}", response_model=OrganizationResponse)
def delete_organization(
    org_id: UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    """Delete an organization. Admin only."""
    _require_admin(current_user)
    org = organization_service.get_organization(db, org_id)
    if current_user.customer_id and getattr(org, "customer_id", None) != current_user.customer_id:
        raise HTTPException(status_code=403, detail="Access denied to this organization")
    if current_user.msp_id and getattr(org, "msp_id", None) and getattr(org, "msp_id", None) != current_user.msp_id:
        raise HTTPException(status_code=403, detail="Access denied to this organization")
    return organization_service.delete_organization(db, org_id)

