from pydantic import BaseModel, UUID4, ConfigDict, model_validator
from typing import Optional, Any
from datetime import datetime
from app.core.schemas import StandardResponseMixin

class EscalationRuleBase(BaseModel):
    name: Optional[str] = "Default Escalation Rule"
    description: Optional[str] = None
    trigger_type: Optional[str] = "time_based"
    trigger_value: Optional[int] = 60
    priority: Optional[str] = "P3 - Moderate"
    category: Optional[str] = None
    source_group_id: Optional[UUID4] = None
    target_group_id: Optional[UUID4] = None
    assignment_strategy: Optional[str] = None
    action_type: Optional[str] = "reassign_group"
    
    notify_roles_json: Optional[str] = None
    notification_channels_json: Optional[str] = None
    increase_priority: Optional[bool] = False
    require_manager_approval: Optional[bool] = False
    work_note_template: Optional[str] = None

    sla_behavior: Optional[str] = None
    sla_scope: Optional[str] = None
    is_active: Optional[bool] = True

    @model_validator(mode="before")
    @classmethod
    def sanitize_inputs(cls, data: Any) -> Any:
        if isinstance(data, dict):
            if not data.get("name") or not str(data.get("name")).strip():
                data["name"] = "Default Escalation Rule"
            if not data.get("trigger_type") or not str(data.get("trigger_type")).strip():
                data["trigger_type"] = "time_based"
            if not data.get("priority") or not str(data.get("priority")).strip():
                data["priority"] = "P3 - Moderate"
            if "action" in data and not data.get("action_type"):
                data["action_type"] = data["action"]
            if not data.get("action_type") or not str(data.get("action_type")).strip():
                data["action_type"] = "reassign_group"
            for k, v in list(data.items()):
                if v == "":
                    data[k] = None
            if data.get("name") is None:
                data["name"] = "Default Escalation Rule"
            if data.get("trigger_type") is None:
                data["trigger_type"] = "time_based"
            if data.get("priority") is None:
                data["priority"] = "P3 - Moderate"
            if data.get("action_type") is None:
                data["action_type"] = "reassign_group"
            if data.get("trigger_value") is None:
                data["trigger_value"] = 60
            if data.get("increase_priority") is None:
                data["increase_priority"] = False
            if data.get("require_manager_approval") is None:
                data["require_manager_approval"] = False
            if data.get("is_active") is None:
                data["is_active"] = True
        return data

class EscalationRuleCreate(EscalationRuleBase):
    target_group_id: Optional[UUID4] = None

class EscalationRuleUpdate(BaseModel):
    name: Optional[str] = None
    description: Optional[str] = None
    trigger_type: Optional[str] = None
    trigger_value: Optional[int] = None
    priority: Optional[str] = None
    category: Optional[str] = None
    source_group_id: Optional[UUID4] = None
    target_group_id: Optional[UUID4] = None
    assignment_strategy: Optional[str] = None
    action_type: Optional[str] = None
    notify_roles_json: Optional[str] = None
    notification_channels_json: Optional[str] = None
    increase_priority: Optional[bool] = None
    require_manager_approval: Optional[bool] = None
    work_note_template: Optional[str] = None
    sla_behavior: Optional[str] = None
    sla_scope: Optional[str] = None
    is_active: Optional[bool] = None

class EscalationRuleResponse(EscalationRuleBase, StandardResponseMixin):
    id: Optional[UUID4] = None
    created_at: Optional[datetime] = None
    updated_at: Optional[datetime] = None
    organization_id: Optional[UUID4] = None
    source_group_name: Optional[str] = None
    target_group_name: Optional[str] = None

    model_config = ConfigDict(from_attributes=True)
