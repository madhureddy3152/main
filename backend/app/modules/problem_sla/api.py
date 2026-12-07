import logging
from typing import List, Optional
from uuid import UUID
from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from app.api.deps import get_db, get_current_active_user, require_role
from app.models.user import User
from app.models.customer import Customer
from app.modules.problem_sla.schemas import (
    ProblemSLAPolicyCreate, ProblemSLAPolicyUpdate, ProblemSLAPolicyResponse
)
from app.modules.problem_sla.service import problem_sla_service

logger = logging.getLogger("problem_sla_api")

router = APIRouter()


def _require_msp_admin(current_user: User) -> None:
    """Reject customer-scoped users from mutating MSP-level Problem SLA policies."""
    user_role = (current_user.role or "").lower().strip()
    is_customer_role = user_role in ("customer_admin", "customer admin", "customeradmin")
    if (getattr(current_user, "customer_id", None) or is_customer_role) and not getattr(current_user, "is_superuser", False):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only MSP administrators can manage Problem SLA policies."
        )


def _to_response(db: Session, policy) -> ProblemSLAPolicyResponse:
    cust_name = None
    if getattr(policy, "customer_id", None):
        cust = db.query(Customer).filter(Customer.id == policy.customer_id).first()
        cust_name = cust.name if cust else None
    res = ProblemSLAPolicyResponse.model_validate(policy)
    res.customer_name = cust_name
    return res


@router.get("", response_model=List[ProblemSLAPolicyResponse])
@router.get("/", response_model=List[ProblemSLAPolicyResponse], include_in_schema=False)
def list_problem_sla_policies(
    customer_id: Optional[str] = Query(None, description="'all', 'msp_internal', or specific customer UUID"),
    include_inactive: bool = Query(True),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    """List Problem SLA policies for the MSP."""
    msp_id = current_user.msp_id
    if not msp_id:
        from app.models.msp import MSP
        active_msp = db.query(MSP).filter(MSP.is_active == True).first() or db.query(MSP).first()
        msp_id = active_msp.id if active_msp else None

    if not msp_id:
        return []

    # If customer user, restrict to their customer scope
    effective_cust_id = customer_id
    if current_user.customer_id:
        effective_cust_id = str(current_user.customer_id)

    return problem_sla_service.list_policies(
        db,
        msp_id=msp_id,
        customer_id=effective_cust_id,
        include_inactive=include_inactive
    )


@router.get("/applicable", response_model=Optional[ProblemSLAPolicyResponse])
def get_applicable_problem_sla(
    customer_id: Optional[UUID] = Query(None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    """Resolve the applicable Problem SLA policy for a customer or MSP internal scope."""
    msp_id = current_user.msp_id
    if not msp_id:
        from app.models.msp import MSP
        active_msp = db.query(MSP).filter(MSP.is_active == True).first() or db.query(MSP).first()
        msp_id = active_msp.id if active_msp else None

    if not msp_id:
        return None

    policy = problem_sla_service.get_applicable_policy(db, msp_id=msp_id, customer_id=customer_id)
    if not policy:
        return None

    return _to_response(db, policy)


@router.post("", response_model=ProblemSLAPolicyResponse, status_code=status.HTTP_201_CREATED)
@router.post("/", response_model=ProblemSLAPolicyResponse, status_code=status.HTTP_201_CREATED, include_in_schema=False)
def create_problem_sla_policy(
    policy_in: ProblemSLAPolicyCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_role("admin", "msp_admin"))
):
    """Create a new Problem SLA policy."""
    _require_msp_admin(current_user)
    msp_id = current_user.msp_id
    if not msp_id:
        from app.models.msp import MSP
        active_msp = db.query(MSP).filter(MSP.is_active == True).first() or db.query(MSP).first()
        msp_id = active_msp.id if active_msp else None

    if not msp_id:
        raise HTTPException(status_code=400, detail="MSP context required to create Problem SLA policy")

    if getattr(policy_in, "customer_id", None) and not getattr(current_user, "is_superuser", False):
        target_cust = (
            db.query(Customer)
            .filter(Customer.id == policy_in.customer_id, Customer.is_deleted == False)
            .first()
        )
        if not target_cust:
            raise HTTPException(status_code=404, detail="Target customer organization not found")
        if target_cust.msp_id != msp_id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Forbidden: Cannot create Problem SLA policy for a customer belonging to another MSP."
            )

    policy = problem_sla_service.create_policy(
        db,
        data=policy_in,
        msp_id=msp_id,
        current_user_id=current_user.id
    )

    return _to_response(db, policy)


@router.get("/{policy_id}", response_model=ProblemSLAPolicyResponse)
def get_problem_sla_policy(
    policy_id: UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    """Get Problem SLA policy details."""
    policy = problem_sla_service.get_policy(db, policy_id, msp_id=current_user.msp_id)
    if not policy:
        raise HTTPException(status_code=404, detail="Problem SLA policy not found")

    return _to_response(db, policy)


@router.put("/{policy_id}", response_model=ProblemSLAPolicyResponse)
def update_problem_sla_policy(
    policy_id: UUID,
    policy_in: ProblemSLAPolicyUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_role("admin", "msp_admin"))
):
    """Update a Problem SLA policy."""
    _require_msp_admin(current_user)
    policy = problem_sla_service.get_policy(db, policy_id, msp_id=current_user.msp_id)
    if not policy:
        raise HTTPException(status_code=404, detail="Problem SLA policy not found")

    updated = problem_sla_service.update_policy(db, policy, policy_in)
    return _to_response(db, updated)


@router.patch("/{policy_id}/toggle-active", response_model=ProblemSLAPolicyResponse)
def toggle_problem_sla_active(
    policy_id: UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_role("admin", "msp_admin"))
):
    """Toggle Problem SLA policy between active and deactivated."""
    _require_msp_admin(current_user)
    policy = problem_sla_service.get_policy(db, policy_id, msp_id=current_user.msp_id)
    if not policy:
        raise HTTPException(status_code=404, detail="Problem SLA policy not found")

    updated = problem_sla_service.toggle_active(db, policy)
    return _to_response(db, updated)


@router.delete("/{policy_id}", status_code=status.HTTP_200_OK)
def delete_problem_sla_policy(
    policy_id: UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_role("admin", "msp_admin"))
):
    """Delete (soft-delete) a Problem SLA policy."""
    _require_msp_admin(current_user)
    policy = problem_sla_service.get_policy(db, policy_id, msp_id=current_user.msp_id)
    if not policy:
        raise HTTPException(status_code=404, detail="Problem SLA policy not found")

    problem_sla_service.delete_policy(db, policy)
    return {"status": "success", "message": "Problem SLA policy deleted successfully"}
