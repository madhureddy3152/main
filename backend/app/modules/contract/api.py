from typing import List, Optional, Any
from uuid import UUID
from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, ConfigDict, model_validator
from sqlalchemy.orm import Session
from app.api.deps import get_db, get_current_active_user, require_role
from app.models.user import User
from app.models.contract import Contract, SLAContract
from app.models.customer import Customer
from app.core.schemas import StandardResponseMixin

router = APIRouter()

class ContractCreate(BaseModel):
    customer_id: Optional[UUID] = None
    contract_name: str
    contract_number: str
    contract_type: Optional[str] = "Gold"
    sla_template_name: Optional[str] = "Gold SLA"

    @model_validator(mode="before")
    @classmethod
    def sanitize_inputs(cls, data: Any) -> Any:
        if isinstance(data, dict):
            if data.get("customer_id") == "":
                data["customer_id"] = None
        return data

class ContractResponse(StandardResponseMixin):
    id: Optional[UUID] = None
    msp_id: Optional[UUID] = None
    customer_id: Optional[UUID] = None
    contract_name: Optional[str] = ""
    contract_number: Optional[str] = ""
    contract_type: Optional[str] = "Gold"
    sla_template_name: Optional[str] = None
    is_active: Optional[bool] = True

    model_config = ConfigDict(from_attributes=True)

class SLAContractResponse(StandardResponseMixin):
    id: Optional[UUID] = None
    customer_id: Optional[UUID] = None
    policy_name: Optional[str] = ""
    priority: Optional[str] = "P3 - Moderate"
    response_mins: Optional[int] = 0
    resolution_mins: Optional[int] = 0
    is_active: Optional[bool] = True

    model_config = ConfigDict(from_attributes=True)

@router.get("", response_model=List[ContractResponse])
@router.get("/", response_model=List[ContractResponse])
def list_contracts(
    customer_id: Optional[UUID] = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    """List contracts under MSP or for a specific customer."""
    query = db.query(Contract).filter(Contract.is_active == True)
    if current_user.msp_id:
        query = query.filter(Contract.msp_id == current_user.msp_id)
    if current_user.customer_id:
        query = query.filter(Contract.customer_id == current_user.customer_id)
    elif customer_id:
        query = query.filter(Contract.customer_id == customer_id)
    elif not current_user.is_superuser:
        query = query.filter(Contract.id == None)

    return query.all()

@router.post("", response_model=ContractResponse, status_code=status.HTTP_201_CREATED)
@router.post("/", response_model=ContractResponse, status_code=status.HTTP_201_CREATED)
def create_contract(
    cnt_in: ContractCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_role("msp_admin"))
):
    """Create a new SLA contract for a customer (MSP Admin only)."""
    if current_user.customer_id:
        raise HTTPException(status_code=403, detail="Customer users cannot create contracts")
    if not current_user.msp_id and not current_user.is_superuser:
        raise HTTPException(status_code=400, detail="Only MSP users can create contracts")

    customer = db.query(Customer).filter(Customer.id == cnt_in.customer_id, Customer.is_deleted == False).first()
    if not customer:
        raise HTTPException(status_code=404, detail="Customer organization not found")

    if not current_user.is_superuser and current_user.msp_id and customer.msp_id != current_user.msp_id:
        raise HTTPException(status_code=403, detail="Customer belongs to another MSP organization")

    cnt = Contract(
        msp_id=customer.msp_id,
        customer_id=customer.id,
        contract_name=cnt_in.contract_name,
        contract_number=cnt_in.contract_number,
        contract_type=cnt_in.contract_type or "Gold",
        sla_template_name=cnt_in.sla_template_name or "Gold SLA",
        is_active=True
    )
    db.add(cnt)
    db.commit()
    db.refresh(cnt)
    return cnt
