from typing import List, Optional, Union
from uuid import UUID
from fastapi import APIRouter, Depends, HTTPException, status, Query
from sqlalchemy.orm import Session
from app.api.deps import get_db, get_current_active_user
from app.api.tenant_scope import resolve_tenant_scope
from app.models.user import User
from app.modules.incident_form_config.schemas import (
    IncidentFormFieldResponse, IncidentFormFieldCreate, IncidentFormFieldUpdate,
    PaginatedIncidentFormFieldResponse,
    IncidentConditionalRuleResponse, IncidentConditionalRuleCreate,
    PaginatedIncidentConditionalRuleResponse,
    IncidentPriorityMatrixResponse, IncidentPriorityMatrixUpdate,
    IncidentReportedForOptionResponse, IncidentReportedForOptionCreate, IncidentReportedForOptionUpdate,
    PaginatedIncidentReportedForOptionResponse,
    IncidentFormConfigBundleResponse,
)
from app.modules.incident_form_config.service import incident_form_config_service

router = APIRouter()


@router.get("/config", response_model=IncidentFormConfigBundleResponse)
def get_incident_form_config_bundle(
    customer_id: Optional[str] = Query(None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    """Returns profile cards (reported_for_options), fields, conditional rules, and priority matrix in one response."""
    scope = resolve_tenant_scope(current_user, requested_customer_id=customer_id, db=db)
    return incident_form_config_service.get_full_config(
        db,
        msp_id=scope.msp_id,
        customer_id=scope.customer_id,
    )

def _require_admin(current_user: User):
    user_role = (current_user.role or "").lower().strip()
    if user_role not in ("admin", "customer_admin", "msp_admin", "administrator"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only administrators can manage Incident Form Configuration."
        )

# ── Fields ─────────────────────────────────────────────────────────────
@router.get("", response_model=Union[PaginatedIncidentFormFieldResponse, List[IncidentFormFieldResponse]])
@router.get("/", response_model=Union[PaginatedIncidentFormFieldResponse, List[IncidentFormFieldResponse]])
@router.get("/fields", response_model=Union[PaginatedIncidentFormFieldResponse, List[IncidentFormFieldResponse]])
def list_form_fields(
    customer_id: Optional[str] = Query(None),
    page: Optional[int] = Query(None, description="Page number for pagination"),
    page_size: Optional[int] = Query(None, description="Page size for pagination"),
    search: Optional[str] = Query(None, description="Search term for field name or label"),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    scope = resolve_tenant_scope(current_user, requested_customer_id=customer_id, db=db)
    return incident_form_config_service.get_fields(
        db,
        msp_id=scope.msp_id,
        customer_id=scope.customer_id,
        page=page,
        page_size=page_size,
        search=search
    )

@router.post("/fields", response_model=IncidentFormFieldResponse)
def create_form_field(
    payload: IncidentFormFieldCreate,
    customer_id: Optional[str] = Query(None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    _require_admin(current_user)
    scope = resolve_tenant_scope(current_user, requested_customer_id=customer_id, db=db)
    return incident_form_config_service.create_field(db, payload.model_dump(), msp_id=scope.msp_id, customer_id=scope.customer_id)

@router.delete("/fields/{field_id}")
def delete_form_field(
    field_id: UUID,
    customer_id: Optional[str] = Query(None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    _require_admin(current_user)
    scope = resolve_tenant_scope(current_user, requested_customer_id=customer_id, db=db)
    success = incident_form_config_service.delete_field(db, field_id, msp_id=scope.msp_id, customer_id=scope.customer_id)
    if not success:
        raise HTTPException(status_code=404, detail="Form field not found.")
    return {
        "success": True,
        "message": "Field deleted successfully",
        "data": {
            "id": str(field_id),
            "deleted": True
        }
    }

@router.put("/fields/{field_id}", response_model=IncidentFormFieldResponse)
def update_form_field(
    field_id: UUID,
    payload: IncidentFormFieldUpdate,
    customer_id: Optional[str] = Query(None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    _require_admin(current_user)
    scope = resolve_tenant_scope(current_user, requested_customer_id=customer_id, db=db)
    updated = incident_form_config_service.update_field(db, field_id, payload.model_dump(exclude_unset=True), msp_id=scope.msp_id, customer_id=scope.customer_id)
    if not updated:
        raise HTTPException(status_code=404, detail="Form field not found.")
    return updated

@router.post("/fields/reorder", response_model=List[IncidentFormFieldResponse])
def reorder_form_fields(
    field_ids: List[UUID],
    customer_id: Optional[str] = Query(None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    _require_admin(current_user)
    scope = resolve_tenant_scope(current_user, requested_customer_id=customer_id, db=db)
    return incident_form_config_service.reorder_fields(db, field_ids, msp_id=scope.msp_id, customer_id=scope.customer_id)

# ── Conditional Rules ──────────────────────────────────────────────────
@router.get("/conditional-rules", response_model=Union[PaginatedIncidentConditionalRuleResponse, List[IncidentConditionalRuleResponse]])
def list_conditional_rules(
    customer_id: Optional[str] = Query(None),
    page: Optional[int] = Query(None, description="Page number for pagination"),
    page_size: Optional[int] = Query(None, description="Page size for pagination"),
    search: Optional[str] = Query(None, description="Search term for rule name or field"),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    scope = resolve_tenant_scope(current_user, requested_customer_id=customer_id, db=db)
    return incident_form_config_service.get_conditional_rules(
        db,
        msp_id=scope.msp_id,
        customer_id=scope.customer_id,
        page=page,
        page_size=page_size,
        search=search
    )

@router.post("/conditional-rules", response_model=IncidentConditionalRuleResponse)
def create_conditional_rule(
    payload: IncidentConditionalRuleCreate,
    customer_id: Optional[str] = Query(None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    _require_admin(current_user)
    scope = resolve_tenant_scope(current_user, requested_customer_id=customer_id, db=db)
    return incident_form_config_service.create_conditional_rule(db, payload.model_dump(), msp_id=scope.msp_id, customer_id=scope.customer_id)

@router.put("/conditional-rules/{rule_id}", response_model=IncidentConditionalRuleResponse)
def update_conditional_rule(
    rule_id: UUID,
    payload: IncidentConditionalRuleCreate,
    customer_id: Optional[str] = Query(None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    _require_admin(current_user)
    scope = resolve_tenant_scope(current_user, requested_customer_id=customer_id, db=db)
    updated = incident_form_config_service.update_conditional_rule(db, rule_id, payload.model_dump(exclude_unset=True), msp_id=scope.msp_id, customer_id=scope.customer_id)
    if not updated:
        raise HTTPException(status_code=404, detail="Rule not found.")
    return updated

@router.delete("/conditional-rules/{rule_id}")
def delete_conditional_rule(
    rule_id: UUID,
    customer_id: Optional[str] = Query(None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    _require_admin(current_user)
    scope = resolve_tenant_scope(current_user, requested_customer_id=customer_id, db=db)
    success = incident_form_config_service.delete_conditional_rule(db, rule_id, msp_id=scope.msp_id, customer_id=scope.customer_id)
    if not success:
        raise HTTPException(status_code=404, detail="Rule not found.")
    return {
        "success": True,
        "message": "Rule deleted successfully",
        "data": {
            "id": str(rule_id),
            "deleted": True
        }
    }

# ── Priority Matrix ────────────────────────────────────────────────────
@router.get("/priority-matrix", response_model=List[IncidentPriorityMatrixResponse])
def get_priority_matrix(
    customer_id: Optional[str] = Query(None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    scope = resolve_tenant_scope(current_user, requested_customer_id=customer_id, db=db)
    return incident_form_config_service.get_priority_matrix(db, msp_id=scope.msp_id, customer_id=scope.customer_id)

@router.put("/priority-matrix/{matrix_id}", response_model=IncidentPriorityMatrixResponse)
def update_priority_matrix(
    matrix_id: UUID,
    payload: IncidentPriorityMatrixUpdate,
    customer_id: Optional[str] = Query(None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    _require_admin(current_user)
    scope = resolve_tenant_scope(current_user, requested_customer_id=customer_id, db=db)
    updated = incident_form_config_service.update_priority_matrix_cell(db, matrix_id, payload.model_dump(exclude_unset=True), msp_id=scope.msp_id, customer_id=scope.customer_id)
    if not updated:
        raise HTTPException(status_code=404, detail="Priority matrix cell not found.")
    return updated

# ── Reported For Options ───────────────────────────────────────────────
@router.get("/reported-for", response_model=Union[PaginatedIncidentReportedForOptionResponse, List[IncidentReportedForOptionResponse]])
def get_reported_for_options(
    customer_id: Optional[str] = Query(None),
    page: Optional[int] = Query(None, description="Page number for pagination"),
    page_size: Optional[int] = Query(None, description="Page size for pagination"),
    search: Optional[str] = Query(None, description="Search term for option key or label"),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    scope = resolve_tenant_scope(current_user, requested_customer_id=customer_id, db=db)
    return incident_form_config_service.get_reported_for_options(
        db,
        msp_id=scope.msp_id,
        customer_id=scope.customer_id,
        page=page,
        page_size=page_size,
        search=search
    )

@router.post("/reported-for", response_model=IncidentReportedForOptionResponse)
def create_reported_for_option(
    payload: IncidentReportedForOptionCreate,
    customer_id: Optional[str] = Query(None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    _require_admin(current_user)
    scope = resolve_tenant_scope(current_user, requested_customer_id=customer_id, db=db)
    return incident_form_config_service.create_reported_for_option(db, payload.model_dump(), msp_id=scope.msp_id, customer_id=scope.customer_id)

@router.put("/reported-for/{option_id}", response_model=IncidentReportedForOptionResponse)
def update_reported_for_option(
    option_id: UUID,
    payload: IncidentReportedForOptionUpdate,
    customer_id: Optional[str] = Query(None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    _require_admin(current_user)
    scope = resolve_tenant_scope(current_user, requested_customer_id=customer_id, db=db)
    updated = incident_form_config_service.update_reported_for_option(db, option_id, payload.model_dump(exclude_unset=True), msp_id=scope.msp_id, customer_id=scope.customer_id)
    if not updated:
        raise HTTPException(status_code=404, detail="Option not found.")
    return updated

@router.delete("/reported-for/{option_id}")
def delete_reported_for_option(
    option_id: UUID,
    customer_id: Optional[str] = Query(None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    _require_admin(current_user)
    scope = resolve_tenant_scope(current_user, requested_customer_id=customer_id, db=db)
    success = incident_form_config_service.delete_reported_for_option(db, option_id, msp_id=scope.msp_id, customer_id=scope.customer_id)
    if not success:
        raise HTTPException(status_code=404, detail="Option not found.")
    return {
        "success": True,
        "message": "Option deleted successfully",
        "data": {
            "id": str(option_id),
            "deleted": True
        }
    }

