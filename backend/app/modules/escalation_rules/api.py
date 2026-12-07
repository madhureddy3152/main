from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session
from sqlalchemy import or_
from typing import List, Optional
from uuid import UUID

from app.api.deps import get_db, get_current_active_user, get_current_active_user_optional, require_role
from app.models.user import User
from app.models.escalation_rule import EscalationRule
from app.models.assignment_group import AssignmentGroup
from app.modules.escalation_rules.schemas import (
    EscalationRuleCreate, EscalationRuleUpdate, EscalationRuleResponse
)

router = APIRouter(prefix="/admin/escalation-rules", tags=["escalation-rules"])

def _apply_tenant_isolation(query, current_user: User, customer_id: Optional[str] = None):
    """Enforces strict multi-tenant, MSP, and customer data isolation filters."""
    from app.api.tenant_scope import resolve_tenant_scope
    scope = resolve_tenant_scope(current_user, customer_id)

    if scope.is_customer_user:
        query = query.filter(EscalationRule.customer_id == scope.customer_id)
        if scope.msp_id:
            query = query.filter(EscalationRule.msp_id == scope.msp_id)
    elif scope.scope_type == "SPECIFIC_CUSTOMER":
        query = query.filter(EscalationRule.customer_id == scope.customer_id)
        if scope.msp_id:
            query = query.filter(EscalationRule.msp_id == scope.msp_id)
    else:
        # Default MSP View / MSP Internal: ONLY MSP escalation rules (customer_id IS NULL)
        query = query.filter(EscalationRule.customer_id.is_(None))
        if scope.msp_id:
            query = query.filter(EscalationRule.msp_id == scope.msp_id)
        else:
            query = query.filter(EscalationRule.id == None)

    return query

@router.get("", response_model=List[EscalationRuleResponse])
def list_escalation_rules(
    assignment_group_id: Optional[UUID] = Query(None, description="Filter rules for a specific assignment group"),
    customer_id: Optional[str] = Query(None, description="Filter rules for a specific customer"),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_role("admin", "Administrator", "msp_admin", "customer_admin"))
):
    """List escalation rules strictly scoped by Assignment Group and Tenant/Customer."""
    query = db.query(EscalationRule)
    query = _apply_tenant_isolation(query, current_user, customer_id)

    if assignment_group_id:
        query = query.filter(EscalationRule.source_group_id == assignment_group_id)

    rules = query.order_by(EscalationRule.created_at).all()
    return rules

@router.post("", response_model=EscalationRuleResponse, status_code=status.HTTP_201_CREATED)
def create_escalation_rule(
    payload: EscalationRuleCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_role("admin", "Administrator", "msp_admin", "customer_admin"))
):
    """Create a new escalation rule scoped strictly to source assignment group and tenant/customer."""
    if payload.trigger_type == "sla_percent" and payload.trigger_value is not None:
        if payload.trigger_value < 1 or payload.trigger_value > 100:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Custom SLA percentage trigger value must be between 1% and 100%.")

    target_group = None
    if payload.target_group_id:
        target_group_q = db.query(AssignmentGroup).filter(
            AssignmentGroup.id == payload.target_group_id,
            AssignmentGroup.is_deleted == False
        )
        if current_user.customer_id:
            target_group_q = target_group_q.filter(
                AssignmentGroup.customer_id == current_user.customer_id
            )
            if current_user.msp_id:
                target_group_q = target_group_q.filter(AssignmentGroup.msp_id == current_user.msp_id)
        elif current_user.msp_id:
            target_group_q = target_group_q.filter(
                AssignmentGroup.owner_type == "MSP",
                AssignmentGroup.customer_id.is_(None),
                AssignmentGroup.msp_id == current_user.msp_id
            )
        target_group = target_group_q.first()
        if not target_group:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Target assignment group not found in tenant scope."
            )

    group = None
    if payload.source_group_id:
        group_q = db.query(AssignmentGroup).filter(
            AssignmentGroup.id == payload.source_group_id,
            AssignmentGroup.is_deleted == False
        )
        if current_user.customer_id:
            group_q = group_q.filter(AssignmentGroup.customer_id == current_user.customer_id)
        elif current_user.msp_id:
            group_q = group_q.filter(AssignmentGroup.msp_id == current_user.msp_id)
        group = group_q.first()

    from datetime import datetime
    now_utc = datetime.utcnow()
    rule_data = payload.model_dump()
    if not rule_data.get("name"):
        rule_data["name"] = "Default Escalation Rule"
    if not rule_data.get("trigger_type"):
        rule_data["trigger_type"] = "time_based"
    if not rule_data.get("priority"):
        rule_data["priority"] = "P3 - Moderate"
    if not rule_data.get("action_type"):
        rule_data["action_type"] = "reassign_group"
    if rule_data.get("trigger_value") is None:
        rule_data["trigger_value"] = 60
    if rule_data.get("increase_priority") is None:
        rule_data["increase_priority"] = False
    if rule_data.get("require_manager_approval") is None:
        rule_data["require_manager_approval"] = False
    if rule_data.get("is_active") is None:
        rule_data["is_active"] = True

    valid_cols = {c.name for c in EscalationRule.__table__.columns}
    create_kwargs = {k: v for k, v in rule_data.items() if k in valid_cols}
    create_kwargs["organization_id"] = (getattr(group, "organization_id", None) if group else getattr(current_user, "organization_id", None))
    create_kwargs["msp_id"] = (getattr(group, "msp_id", None) if group else getattr(current_user, "msp_id", None))
    create_kwargs["customer_id"] = (getattr(group, "customer_id", None) if group else getattr(current_user, "customer_id", None))
    create_kwargs["created_by"] = current_user.id
    create_kwargs["created_at"] = now_utc
    create_kwargs["updated_at"] = now_utc

    db_obj = EscalationRule(**create_kwargs)
    db.add(db_obj)
    db.commit()
    db.refresh(db_obj)

    try:
        from app.services.notification_engine import notification_engine, NotificationEvent
        notification_engine.dispatch_system_event(
            db,
            NotificationEvent.ESCALATION_RULE_UPDATED,
            actor_id=current_user.id,
            extra_context={"rule_name": db_obj.name}
        )
    except Exception:
        pass

    return db_obj

@router.put("/{id}", response_model=EscalationRuleResponse)
def update_escalation_rule(
    id: UUID,
    payload: EscalationRuleUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_role("admin", "Administrator", "msp_admin", "customer_admin"))
):
    """Update an escalation rule with tenant & customer isolation check."""
    from datetime import datetime
    query = db.query(EscalationRule).filter(EscalationRule.id == id)
    query = _apply_tenant_isolation(query, current_user)
    rule = query.first()
    if not rule:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Escalation Rule not found or access denied")

    target_trigger_type = payload.trigger_type or rule.trigger_type
    target_trigger_val = payload.trigger_value if payload.trigger_value is not None else rule.trigger_value
    if target_trigger_type == "sla_percent" and target_trigger_val is not None:
        if target_trigger_val < 1 or target_trigger_val > 100:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Custom SLA percentage trigger value must be between 1% and 100%.")

    for field, val in payload.model_dump(exclude_unset=True).items():
        setattr(rule, field, val)

    rule.updated_at = datetime.utcnow()
    rule.updated_by = current_user.id
    db.commit()
    db.refresh(rule)
    return rule

@router.patch("/{id}/toggle", response_model=EscalationRuleResponse)
def toggle_escalation_rule(
    id: UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_role("admin", "Administrator", "msp_admin", "customer_admin"))
):
    """Toggle active/inactive status of an escalation rule with tenant & customer isolation check."""
    from datetime import datetime
    query = db.query(EscalationRule).filter(EscalationRule.id == id)
    query = _apply_tenant_isolation(query, current_user)
    rule = query.first()
    if not rule:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Escalation Rule not found or access denied")

    rule.is_active = not rule.is_active
    rule.updated_at = datetime.utcnow()
    rule.updated_by = current_user.id
    db.commit()
    db.refresh(rule)
    return rule

@router.delete("/{id}")
def delete_escalation_rule(
    id: UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_role("admin", "Administrator", "msp_admin", "customer_admin"))
):
    """Delete an escalation rule with tenant & customer isolation check."""
    query = db.query(EscalationRule).filter(EscalationRule.id == id)
    query = _apply_tenant_isolation(query, current_user)
    rule = query.first()
    if not rule:
        raise HTTPException(status_code=404, detail="Escalation rule not found")
    
    rule_name = rule.name
    db.delete(rule)
    db.commit()
    return {
        "success": True,
        "message": f"Escalation rule '{rule_name}' deleted successfully",
        "data": {
            "id": str(id),
            "name": rule_name,
            "deleted": True
        }
    }

@router.post("/evaluate")
def run_escalation_evaluation(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_role("admin", "Administrator", "msp_admin"))
):
    """Triggers real-time evaluation of all active SLA escalation rules against open tickets."""
    from app.services.escalation_engine import evaluate_escalation_rules
    result = evaluate_escalation_rules(db)
    return result
