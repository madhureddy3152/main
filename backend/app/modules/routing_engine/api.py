import json
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session
from typing import List, Optional
from uuid import UUID
from app.api.deps import get_db, get_current_active_user, get_current_active_user_optional
from app.models.user import User
from app.models.routing_rule import AssignmentRoutingRule, RoutingRuleAuditLog
from app.models.assignment_group import AssignmentGroup
from app.modules.routing_engine.schemas import (
    RoutingRuleCreate, RoutingRuleUpdate, RoutingRuleResponse,
    ReorderRulesRequest, TestRoutingRequest, TestRoutingResponse,
    RoutingRuleAuditLogResponse, TargetGroupItem
)
from app.modules.routing_engine.service import routing_engine_service

router = APIRouter()


def _require_admin(user: User):
    if getattr(user, "is_superuser", False):
        return
    role_lower = (user.role or "").lower().strip()
    if role_lower not in ["admin", "customer_admin", "msp_admin", "administrator", "super_admin", "superuser"]:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Admin privileges required to manage routing rules."
        )


def _rule_to_response(rule: AssignmentRoutingRule) -> dict:
    """Serialize rule including target_groups from JSON column."""
    groups = rule.target_groups  # uses @property defined on model
    return {
        "id": rule.id,
        "rule_name": rule.rule_name,
        "priority_order": rule.priority_order,
        "is_active": rule.is_active,
        "owner_type": getattr(rule, "owner_type", "MSP"),
        "module_type": getattr(rule, "module_type", "incident") or "incident",
        "problem_type": getattr(rule, "problem_type", "*") or "*",
        "incident_source": getattr(rule, "incident_source", "*") or "*",
        "category_name": rule.category_name,
        "subcategory_name": rule.subcategory_name,
        "priority": rule.priority,
        "impact": rule.impact,
        "urgency": rule.urgency,
        "site_name": rule.site_name,
        "department": rule.department,
        "asset_type": rule.asset_type,
        "business_service": rule.business_service,
        "is_vip_user": rule.is_vip_user,
        "organization_id": rule.organization_id,
        "customer_id": rule.customer_id,
        "customer_name": rule.customer_name or "*",
        "target_assignment_group_id": rule.target_assignment_group_id,
        "target_assignment_group_name": rule.target_assignment_group_name,
        "target_groups": groups,
        "enable_auto_assignment": rule.enable_auto_assignment,
        "assignment_strategy": rule.assignment_strategy,
        "created_at": rule.created_at,
        "updated_at": rule.updated_at,
        "created_by_id": rule.created_by_id,
    }


@router.get("", response_model=List[RoutingRuleResponse])
@router.get("/", response_model=List[RoutingRuleResponse])
def get_routing_rules(
    customer_id: Optional[str] = None,
    msp_only: Optional[bool] = None,
    module_type: Optional[str] = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    """List assignment routing rules ordered by priority, enforcing strict customer privacy and tenant isolation."""
    _require_admin(current_user)
    query = db.query(AssignmentRoutingRule).filter(AssignmentRoutingRule.is_deleted == False)

    if module_type == "problem":
        query = query.filter(AssignmentRoutingRule.module_type == "problem")
    elif module_type == "incident":
        query = query.filter(
            (AssignmentRoutingRule.module_type == "incident") |
            (AssignmentRoutingRule.module_type.is_(None))
        )

    from app.api.tenant_scope import resolve_tenant_scope
    scope = resolve_tenant_scope(current_user, customer_id)

    if scope.is_customer_user:
        # Customer users ONLY see Customer-owned rules (created by customer admin for internal routing)
        query = query.filter(
            AssignmentRoutingRule.owner_type == "CUSTOMER",
            AssignmentRoutingRule.customer_id == scope.customer_id
        )
        if scope.msp_id:
            query = query.filter(AssignmentRoutingRule.msp_id == scope.msp_id)
    else:
        # MSP users see ALL MSP-created routing rules (rules defined by MSP for incident intake and queue assignment)
        query = query.filter(AssignmentRoutingRule.owner_type == "MSP")
        if scope.msp_id:
            query = query.filter(AssignmentRoutingRule.msp_id == scope.msp_id)
        elif not current_user.is_superuser:
            query = query.filter(AssignmentRoutingRule.id == None)
        if customer_id and customer_id not in ("*", "all", "none", "null", ""):
            query = query.filter(AssignmentRoutingRule.customer_id == customer_id)

    rules = query.order_by(
        AssignmentRoutingRule.priority_order.asc(),
        AssignmentRoutingRule.created_at.asc()
    ).all()

    valid_rules = []
    needs_reindex = False
    for r in rules:
        if r.target_assignment_group_id:
            grp = db.query(AssignmentGroup).filter(
                AssignmentGroup.id == r.target_assignment_group_id,
                AssignmentGroup.is_deleted == False
            ).first()
            if not grp:
                r.is_deleted = True
                needs_reindex = True
                continue
        valid_rules.append(r)

    # Contiguously re-index priorities (1, 2, 3...) so evaluation order is strictly sequential
    for idx, r in enumerate(valid_rules, start=1):
        if r.priority_order != idx:
            r.priority_order = idx
            needs_reindex = True

    if needs_reindex:
        db.commit()

    return [_rule_to_response(r) for r in valid_rules]


@router.post("", response_model=RoutingRuleResponse)
@router.post("/", response_model=RoutingRuleResponse)
def create_routing_rule(
    rule_in: RoutingRuleCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    """Create a new assignment routing rule with tenant isolation."""
    _require_admin(current_user)

    clean_rule_name = (rule_in.rule_name or "").strip()
    if not clean_rule_name:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Rule Name is mandatory and cannot be empty."
        )

    # Validate primary group
    group_q = db.query(AssignmentGroup).filter(
        AssignmentGroup.id == rule_in.target_assignment_group_id,
        AssignmentGroup.is_deleted == False
    )
    if current_user.customer_id:
        group_q = group_q.filter(AssignmentGroup.customer_id == current_user.customer_id)
    elif current_user.msp_id and not current_user.is_superuser:
        group_q = group_q.filter(AssignmentGroup.msp_id == current_user.msp_id)
    group = group_q.first()
    if not group:
        from app.modules.assignment_group.repository import ensure_assignment_group_exists
        group = ensure_assignment_group_exists(
            db=db,
            group_id=rule_in.target_assignment_group_id,
            msp_id=current_user.msp_id,
            customer_id=current_user.customer_id,
            creator_id=current_user.id
        )

    # Build target_groups list — merge primary + any extras from target_groups
    all_groups: List[TargetGroupItem] = rule_in.target_groups or []
    primary_already_in_list = any(str(g.id) == str(group.id) for g in all_groups)
    if not primary_already_in_list:
        all_groups = [TargetGroupItem(id=str(group.id), name=group.name)] + list(all_groups)

    # Tenant scoping: Rule Ownership
    if current_user.customer_id:
        rule_owner_type = "CUSTOMER"
        rule_customer_id = current_user.customer_id
        rule_customer_name = getattr(current_user, "customer_name", None) or "*"
    else:
        rule_owner_type = "MSP"
        # MSP User creating rule
        raw_cust_id = str(rule_in.customer_id) if rule_in.customer_id else ""
        if raw_cust_id and raw_cust_id not in ("*", "msp_internal", "all", "none", "null", "undefined", ""):
            try:
                from app.models.customer import Customer
                c_obj = db.query(Customer).filter(Customer.id == raw_cust_id).first()
                if c_obj:
                    rule_customer_id = c_obj.id
                    rule_customer_name = c_obj.name
                else:
                    rule_customer_id = None
                    msp_name = current_user.msp.name if (current_user and getattr(current_user, "msp", None)) else "MSP"
                    rule_customer_name = f"{msp_name} (Internal)"
            except Exception:
                rule_customer_id = None
                msp_name = current_user.msp.name if (current_user and getattr(current_user, "msp", None)) else "MSP"
                rule_customer_name = f"{msp_name} (Internal)"
        elif raw_cust_id == "msp_internal":
            rule_customer_id = None
            msp_name = current_user.msp.name if (current_user and getattr(current_user, "msp", None)) else "MSP"
            rule_customer_name = f"{msp_name} (Internal)"
        else:
            rule_customer_id = None
            rule_customer_name = rule_in.customer_name if rule_in.customer_name else "*"

    from sqlalchemy import func
    max_prio_query = db.query(func.max(AssignmentRoutingRule.priority_order)).filter(
        AssignmentRoutingRule.is_deleted == False
    )
    if rule_owner_type == "CUSTOMER" and rule_customer_id:
        max_prio_query = max_prio_query.filter(
            AssignmentRoutingRule.owner_type == "CUSTOMER",
            AssignmentRoutingRule.customer_id == rule_customer_id
        )
    elif current_user.msp_id:
        max_prio_query = max_prio_query.filter(
            AssignmentRoutingRule.owner_type == "MSP",
            AssignmentRoutingRule.msp_id == current_user.msp_id
        )

    if rule_in.priority_order is None or rule_in.priority_order <= 1:
        prio_order = 1
        shift_q = db.query(AssignmentRoutingRule).filter(
            AssignmentRoutingRule.is_deleted == False
        )
        if rule_owner_type == "CUSTOMER" and rule_customer_id:
            shift_q = shift_q.filter(
                AssignmentRoutingRule.owner_type == "CUSTOMER",
                AssignmentRoutingRule.customer_id == rule_customer_id
            )
        elif current_user.msp_id:
            shift_q = shift_q.filter(
                AssignmentRoutingRule.owner_type == "MSP",
                AssignmentRoutingRule.msp_id == current_user.msp_id
            )
        shift_q.update(
            {AssignmentRoutingRule.priority_order: func.coalesce(AssignmentRoutingRule.priority_order, 1) + 1},
            synchronize_session=False
        )
    else:
        prio_order = rule_in.priority_order

    rule = AssignmentRoutingRule(
        rule_name=clean_rule_name,
        priority_order=prio_order,
        is_active=rule_in.is_active,
        owner_type=rule_owner_type,
        module_type=rule_in.module_type or "incident",
        problem_type=rule_in.problem_type or "*",
        incident_source=rule_in.incident_source if (rule_in.incident_source and rule_in.incident_source.strip()) else "ITSM",
        category_name=rule_in.category_name or "*",

        subcategory_name=rule_in.subcategory_name or "*",
        priority=rule_in.priority or "*",
        impact=rule_in.impact or "*",
        urgency=rule_in.urgency or "*",
        site_name=rule_in.site_name or "*",
        department=rule_in.department or "*",
        asset_type=rule_in.asset_type or "*",
        business_service=rule_in.business_service or "*",
        is_vip_user=rule_in.is_vip_user,
        organization_id=current_user.organization_id,
        msp_id=current_user.msp_id,
        customer_id=rule_customer_id,
        customer_name=rule_customer_name,
        target_assignment_group_id=group.id,
        target_assignment_group_name=group.name,
        target_groups_json=json.dumps([g.model_dump() for g in all_groups]),
        enable_auto_assignment=rule_in.enable_auto_assignment,
        assignment_strategy=rule_in.assignment_strategy or "group_queue",
        created_by_id=current_user.id
    )
    db.add(rule)
    db.commit()
    db.refresh(rule)

    routing_engine_service.log_audit(
        db, rule.id, rule.rule_name, "CREATE", current_user, rule_in.model_dump(mode="json")
    )

    try:
        from app.services.notification_engine import notification_engine, NotificationEvent
        notification_engine.dispatch_system_event(
            db,
            NotificationEvent.ROUTING_RULE_UPDATED,
            actor_id=current_user.id,
            extra_context={"rule_name": rule.rule_name}
        )
    except Exception:
        pass

    return _rule_to_response(rule)


@router.put("/{rule_id}", response_model=RoutingRuleResponse)
def update_routing_rule(
    rule_id: UUID,
    rule_in: RoutingRuleUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    """Update an existing assignment routing rule."""
    _require_admin(current_user)

    query = db.query(AssignmentRoutingRule).filter(
        AssignmentRoutingRule.id == rule_id,
        AssignmentRoutingRule.is_deleted == False
    )
    if current_user.customer_id:
        query = query.filter(AssignmentRoutingRule.customer_id == current_user.customer_id)

    rule = query.first()
    if not rule:
        raise HTTPException(status_code=404, detail="Routing rule not found.")

    update_data = rule_in.model_dump(exclude_unset=True)
    if "rule_name" in update_data:
        clean_rule_name = (update_data["rule_name"] or "").strip()
        if not clean_rule_name:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Rule Name is mandatory and cannot be empty."
            )
        update_data["rule_name"] = clean_rule_name

    # Extract and handle group fields explicitly — never let setattr touch UUID FK columns
    target_groups_raw = update_data.pop("target_groups", None)
    raw_group_id = update_data.pop("target_assignment_group_id", None)
    update_data.pop("target_assignment_group_name", None)

    if target_groups_raw is not None and len(target_groups_raw) > 0:
        # Multi-group update
        groups_list = [{"id": str(g["id"]), "name": g["name"]} for g in target_groups_raw]
        rule.target_groups_json = json.dumps(groups_list)
        # Primary = first group in list
        first_group_q = db.query(AssignmentGroup).filter(
            AssignmentGroup.id == groups_list[0]["id"],
            AssignmentGroup.is_deleted == False
        )
        if current_user.customer_id:
            first_group_q = first_group_q.filter(AssignmentGroup.customer_id == current_user.customer_id)
        elif current_user.msp_id and not current_user.is_superuser:
            first_group_q = first_group_q.filter(AssignmentGroup.msp_id == current_user.msp_id)
        first_group = first_group_q.first()
        if first_group:
            rule.target_assignment_group_id = first_group.id
            rule.target_assignment_group_name = first_group.name
    elif raw_group_id:
        # Single-group update via legacy FK field
        group_q = db.query(AssignmentGroup).filter(
            AssignmentGroup.id == raw_group_id,
            AssignmentGroup.is_deleted == False
        )
        if current_user.customer_id:
            group_q = group_q.filter(AssignmentGroup.customer_id == current_user.customer_id)
        elif current_user.msp_id and not current_user.is_superuser:
            group_q = group_q.filter(AssignmentGroup.msp_id == current_user.msp_id)
        group = group_q.first()
        if not group:
            raise HTTPException(status_code=404, detail="Target Assignment Group not found or does not belong to your tenant.")
        rule.target_assignment_group_id = group.id
        rule.target_assignment_group_name = group.name
        rule.target_groups_json = json.dumps([{"id": str(group.id), "name": group.name}])

    # Apply remaining safe scalar fields
    SAFE_FIELDS = {
        "rule_name", "priority_order", "is_active", "incident_source",
        "module_type", "problem_type",
        "category_name", "subcategory_name", "priority",
        "impact", "urgency", "site_name", "department",
        "asset_type", "business_service", "is_vip_user",
        "organization_id", "customer_id", "customer_name",
        "enable_auto_assignment", "assignment_strategy"
    }

    for field, val in update_data.items():
        if field in SAFE_FIELDS:
            if field == "customer_id":
                if not current_user.customer_id:
                    setattr(rule, "customer_id", None)
                else:
                    setattr(rule, "customer_id", current_user.customer_id)
            else:
                setattr(rule, field, val)

    db.commit()
    db.refresh(rule)

    routing_engine_service.log_audit(
        db, rule.id, rule.rule_name, "UPDATE", current_user, {"rule_id": str(rule.id)}
    )
    return _rule_to_response(rule)


@router.delete("/{rule_id}")
def delete_routing_rule(
    rule_id: UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    """Delete (soft-delete) an assignment routing rule."""
    _require_admin(current_user)

    query = db.query(AssignmentRoutingRule).filter(
        AssignmentRoutingRule.id == rule_id,
        AssignmentRoutingRule.is_deleted == False
    )
    if current_user.customer_id:
        query = query.filter(AssignmentRoutingRule.customer_id == current_user.customer_id)

    rule = query.first()
    if not rule:
        raise HTTPException(status_code=404, detail="Routing rule not found.")

    rule.is_deleted = True
    
    # Re-normalize priority sequence of remaining active rules
    rem_query = db.query(AssignmentRoutingRule).filter(AssignmentRoutingRule.is_deleted == False)
    if rule.owner_type == "CUSTOMER" and rule.customer_id:
        rem_query = rem_query.filter(
            AssignmentRoutingRule.owner_type == "CUSTOMER",
            AssignmentRoutingRule.customer_id == rule.customer_id
        )
    elif rule.msp_id:
        rem_query = rem_query.filter(
            AssignmentRoutingRule.owner_type == "MSP",
            AssignmentRoutingRule.msp_id == rule.msp_id
        )
    rem_rules = rem_query.order_by(AssignmentRoutingRule.priority_order.asc(), AssignmentRoutingRule.created_at.asc()).all()
    for idx, r in enumerate(rem_rules, start=1):
        if r.priority_order != idx:
            r.priority_order = idx

    db.commit()

    routing_engine_service.log_audit(
        db, rule.id, rule.rule_name, "DELETE", current_user, {"rule_id": str(rule.id), "rule_name": rule.rule_name}
    )
    return {
        "success": True,
        "message": f"Routing rule '{rule.rule_name}' deleted successfully.",
        "data": {
            "id": str(rule.id),
            "rule_name": rule.rule_name,
            "deleted": True
        }
    }


@router.post("/reorder", response_model=List[RoutingRuleResponse])
def reorder_routing_rules(
    reorder_in: ReorderRulesRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    """Batch reorder rule priority sequence."""
    _require_admin(current_user)
    rules = routing_engine_service.reorder_rules(db, reorder_in.rule_ids, current_user)
    return [_rule_to_response(r) for r in rules]


@router.post("/test-routing", response_model=TestRoutingResponse)
def test_routing_simulator(
    test_req: TestRoutingRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    """Dry-run interactive routing rule simulator."""
    _require_admin(current_user)
    return routing_engine_service.test_routing(db, test_req)


@router.get("/audit-logs", response_model=List[RoutingRuleAuditLogResponse])
def get_routing_audit_logs(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    """List routing rule change audit logs, scoped to the authenticated user's MSP."""
    _require_admin(current_user)
    q = db.query(RoutingRuleAuditLog)
    # Tenant isolation: MSP and customer users only see their own MSP's audit logs
    if current_user.msp_id:
        q = q.filter(RoutingRuleAuditLog.msp_id == current_user.msp_id)
    else:
        q = q.filter(RoutingRuleAuditLog.id == None)
    return q.order_by(RoutingRuleAuditLog.timestamp.desc()).limit(100).all()
