from pydantic import BaseModel, model_validator
from typing import Optional, List, Dict, Any
from uuid import UUID
from datetime import datetime
from app.core.schemas import StandardResponseMixin


class TargetGroupItem(BaseModel):
    """Represents a single target assignment group in a multi-group list."""
    id: Optional[str] = ""
    name: Optional[str] = ""


class RoutingRuleBase(BaseModel):
    rule_name: Optional[str] = None
    priority_order: Optional[int] = None
    is_active: Optional[bool] = True
    owner_type: Optional[str] = "MSP"
    module_type: Optional[str] = "incident"
    problem_type: Optional[str] = "*"

    incident_source: Optional[str] = "ITSM"
    category_name: str = "*"

    subcategory_name: str = "*"
    priority: Optional[str] = "*"
    impact: Optional[str] = "*"
    urgency: Optional[str] = "*"
    site_name: Optional[str] = "*"
    department: Optional[str] = "*"
    asset_type: Optional[str] = "*"
    business_service: Optional[str] = "*"
    is_vip_user: Optional[bool] = None
    organization_id: Optional[UUID] = None
    customer_id: Optional[Any] = None
    customer_name: Optional[str] = "*"

    # Primary (first) group — kept for backward compatibility
    target_assignment_group_id: Optional[UUID] = None
    target_assignment_group_name: Optional[str] = None

    # Multi-group: list of {id, name} objects
    target_groups: Optional[List[TargetGroupItem]] = []

    enable_auto_assignment: Optional[bool] = True
    assignment_strategy: Optional[str] = "group_queue"

    @model_validator(mode="before")
    @classmethod
    def sanitize_inputs(cls, data: Any) -> Any:
        if isinstance(data, dict):
            if data.get("organization_id") == "":
                data["organization_id"] = None
            if data.get("customer_id") == "":
                data["customer_id"] = None
            if data.get("target_assignment_group_id") == "":
                data["target_assignment_group_id"] = None
            # If target_assignment_group_id is not set but target_groups is provided
            groups = data.get("target_groups")
            if not data.get("target_assignment_group_id") and isinstance(groups, list) and len(groups) > 0:
                first = groups[0]
                if isinstance(first, dict):
                    data["target_assignment_group_id"] = first.get("id") or None
                    data["target_assignment_group_name"] = first.get("name") or "Primary Group"
                elif hasattr(first, "id"):
                    data["target_assignment_group_id"] = getattr(first, "id", None)
                    data["target_assignment_group_name"] = getattr(first, "name", "Primary Group")
        return data


class RoutingRuleCreate(RoutingRuleBase):
    pass


class RoutingRuleUpdate(BaseModel):
    rule_name: Optional[str] = None
    module_type: Optional[str] = None
    problem_type: Optional[str] = None
    priority_order: Optional[int] = None
    is_active: Optional[bool] = None
    incident_source: Optional[str] = None
    category_name: Optional[str] = None
    subcategory_name: Optional[str] = None
    priority: Optional[str] = None
    impact: Optional[str] = None
    urgency: Optional[str] = None
    site_name: Optional[str] = None
    department: Optional[str] = None
    asset_type: Optional[str] = None
    business_service: Optional[str] = None
    is_vip_user: Optional[bool] = None
    organization_id: Optional[UUID] = None
    customer_id: Optional[Any] = None
    customer_name: Optional[str] = None
    target_assignment_group_id: Optional[UUID] = None
    target_assignment_group_name: Optional[str] = None
    target_groups: Optional[List[TargetGroupItem]] = None
    enable_auto_assignment: Optional[bool] = None
    assignment_strategy: Optional[str] = None

    @model_validator(mode="before")
    @classmethod
    def sanitize_inputs(cls, data: Any) -> Any:
        if isinstance(data, dict):
            if data.get("organization_id") == "":
                data["organization_id"] = None
            if data.get("customer_id") == "":
                data["customer_id"] = None
            if data.get("target_assignment_group_id") == "":
                data["target_assignment_group_id"] = None
        return data


class RoutingRuleResponse(StandardResponseMixin):
    id: Optional[UUID] = None
    rule_name: Optional[str] = ""
    priority_order: Optional[int] = 0
    is_active: Optional[bool] = True
    owner_type: Optional[str] = "MSP"
    module_type: Optional[str] = "incident"
    problem_type: Optional[str] = "*"

    incident_source: Optional[str] = "*"
    category_name: Optional[str] = "*"

    subcategory_name: Optional[str] = "*"
    priority: Optional[str] = "*"
    impact: Optional[str] = "*"
    urgency: Optional[str] = "*"
    site_name: Optional[str] = "*"
    department: Optional[str] = "*"
    asset_type: Optional[str] = "*"
    business_service: Optional[str] = "*"
    is_vip_user: Optional[bool] = None
    organization_id: Optional[UUID] = None
    customer_id: Optional[Any] = None
    customer_name: Optional[str] = "*"

    target_assignment_group_id: Optional[UUID] = None
    target_assignment_group_name: Optional[str] = ""
    target_groups: Optional[List[TargetGroupItem]] = []

    enable_auto_assignment: Optional[bool] = True
    assignment_strategy: Optional[str] = "group_queue"

    created_at: Optional[datetime] = None
    updated_at: Optional[datetime] = None
    created_by_id: Optional[UUID] = None

    class Config:
        from_attributes = True


class ReorderRulesRequest(BaseModel):
    rule_ids: List[UUID]


class TestRoutingRequest(BaseModel):
    source: Optional[str] = None
    incident_source: Optional[str] = None
    category: Optional[str] = None
    subcategory: Optional[str] = None
    priority: Optional[str] = None
    impact: Optional[str] = None
    urgency: Optional[str] = None
    site_name: Optional[str] = None
    department: Optional[str] = None
    asset_type: Optional[str] = None
    business_service: Optional[str] = None
    is_vip_user: Optional[bool] = None
    organization_id: Optional[UUID] = None


class TestRoutingResponse(BaseModel):
    matched: bool
    matched_rule_id: Optional[UUID] = None
    matched_rule_name: Optional[str] = None
    target_assignment_group_id: Optional[UUID] = None
    target_assignment_group_name: Optional[str] = None
    target_groups: List[TargetGroupItem] = []
    enable_auto_assignment: bool = False
    assignment_strategy: str = "group_queue"
    matched_conditions: List[str] = []
    evaluation_logs: List[str] = []


class RoutingRuleAuditLogResponse(BaseModel):
    id: Optional[UUID] = None
    rule_id: Optional[UUID] = None
    rule_name: Optional[str] = ""
    action_type: Optional[str] = ""
    changed_by_name: Optional[str] = ""
    changes_json: Optional[str] = None
    timestamp: Optional[datetime] = None

    class Config:
        from_attributes = True
