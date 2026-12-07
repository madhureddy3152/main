from pydantic import BaseModel, UUID4, ConfigDict, model_validator
from typing import Optional, List, Any
from datetime import datetime
from app.core.schemas import StandardResponseMixin

CANONICAL_ASSIGNMENT_METHODS = {
    "manual claim": "Manual Claim",
    "manual_claim": "Manual Claim",
    "manual-claim": "Manual Claim",
    "round robin": "Round Robin",
    "round_robin": "Round Robin",
    "round-robin": "Round Robin",
    "least loaded": "Least Loaded",
    "least_loaded": "Least Loaded",
    "least-loaded": "Least Loaded",
}

def _validate_assignment_method_value(val: Any) -> Optional[str]:
    if val is None:
        return None
    raw_str = str(val).strip()
    if not raw_str:
        raise ValueError(
            "Invalid assignment_method. Allowed values are: Manual Claim, Round Robin, Least Loaded."
        )
    normalized = CANONICAL_ASSIGNMENT_METHODS.get(raw_str.lower())
    if not normalized:
        raise ValueError(
            f"Invalid assignment_method '{raw_str}'. Allowed values are: Manual Claim, Round Robin, Least Loaded."
        )
    return normalized

class GroupMemberUserResponse(BaseModel):
    id: Optional[UUID4] = None
    email: Optional[str] = ""
    full_name: Optional[str] = None
    employee_id: Optional[str] = None
    role: Optional[str] = "Engineer"
    module_roles: Optional[List[str]] = []
    
    model_config = ConfigDict(from_attributes=True)

class GroupMemberResponse(StandardResponseMixin):
    id: Optional[UUID4] = None
    group_id: Optional[UUID4] = None
    user_id: Optional[UUID4] = None
    member_role: Optional[str] = "Engineer"
    user: Optional[GroupMemberUserResponse] = None

    model_config = ConfigDict(from_attributes=True)

class GroupMemberAdd(BaseModel):
    user_id: UUID4
    member_role: Optional[str] = "Engineer"

class MemberRoleAssignment(BaseModel):
    user_id: UUID4
    member_role: Optional[str] = "Engineer"

class AssignmentGroupBase(BaseModel):
    id: Optional[UUID4] = None
    name: Optional[str] = None
    group_name: Optional[str] = None
    module_type: Optional[str] = "incident"
    owner_type: Optional[str] = "MSP"
    support_level: Optional[str] = "L1"
    support_level_id: Optional[Any] = None
    description: Optional[str] = None
    assignment_method: Optional[str] = "Manual Claim"
    auto_assign_enabled: Optional[bool] = True
    max_active_tickets: Optional[int] = 50
    business_hours: Optional[str] = "24x7 Coverage"
    escalation_policy: Optional[str] = "Standard Tiered Escalation"
    queue_policy: Optional[str] = "Standard Manual Queue"
    sla_policy: Optional[str] = "Default Enterprise SLA"
    is_active: Optional[bool] = True
    escalation_target_group_id: Optional[Any] = None
    escalation_sla_minutes: Optional[int] = 240
    customer_id: Optional[Any] = None
    customer_name: Optional[str] = None

    @model_validator(mode="before")
    @classmethod
    def validate_name_mandatory(cls, data: Any) -> Any:
        if isinstance(data, dict):
            has_assignment_method = "assignment_method" in data
            raw_assignment_method = data.get("assignment_method")
            for k, v in list(data.items()):
                if v == "":
                    data[k] = None
            # Never reject GET / response serialization
            if cls.__name__ in ("AssignmentGroupResponse", "AssignmentGroupBase"):
                clean_name = str(data.get("name") or data.get("group_name") or "Unnamed Group").strip()
                data["name"] = clean_name
                data["group_name"] = clean_name
                return data

            if has_assignment_method and raw_assignment_method is not None:
                data["assignment_method"] = _validate_assignment_method_value(raw_assignment_method)

            raw_name = data.get("name") if "name" in data and data.get("name") is not None else data.get("group_name")
            if raw_name is None or not str(raw_name).strip():
                raise ValueError("Group name is required and cannot be empty or whitespace.")
            clean_name = str(raw_name).strip()
            data["name"] = clean_name
            data["group_name"] = clean_name
        return data

class AssignmentGroupCreate(AssignmentGroupBase):
    support_level: Optional[str] = None
    support_level_id: Optional[Any] = None
    manager_ids: Optional[List[Any]] = []
    member_assignments: Optional[List[MemberRoleAssignment]] = []

class AssignmentGroupUpdate(BaseModel):
    name: Optional[str] = None
    group_name: Optional[str] = None
    module_type: Optional[str] = None
    owner_type: Optional[str] = None
    support_level: Optional[str] = None
    support_level_id: Optional[Any] = None
    description: Optional[str] = None
    assignment_method: Optional[str] = None
    auto_assign_enabled: Optional[bool] = None
    max_active_tickets: Optional[int] = None
    business_hours: Optional[str] = None
    escalation_policy: Optional[str] = None
    queue_policy: Optional[str] = None
    sla_policy: Optional[str] = None
    is_active: Optional[bool] = None
    escalation_target_group_id: Optional[Any] = None
    escalation_sla_minutes: Optional[int] = None
    customer_id: Optional[Any] = None
    customer_name: Optional[str] = None
    manager_ids: Optional[List[Any]] = None
    member_assignments: Optional[List[MemberRoleAssignment]] = None

    @model_validator(mode="before")
    @classmethod
    def validate_update_name(cls, data: Any) -> Any:
        if isinstance(data, dict):
            has_assignment_method = "assignment_method" in data
            raw_assignment_method = data.get("assignment_method")
            for k, v in list(data.items()):
                if v == "":
                    data[k] = None
            if has_assignment_method and raw_assignment_method is not None:
                data["assignment_method"] = _validate_assignment_method_value(raw_assignment_method)
            if "name" in data or "group_name" in data:
                raw_name = data.get("name") if "name" in data and data.get("name") is not None else data.get("group_name")
                if raw_name is not None:
                    if not str(raw_name).strip():
                        raise ValueError("Group name cannot be empty or whitespace.")
                    clean_name = str(raw_name).strip()
                    data["name"] = clean_name
                    data["group_name"] = clean_name
        return data

class AssignmentGroupResponse(AssignmentGroupBase, StandardResponseMixin):
    id: Optional[UUID4] = None
    owner_type: Optional[str] = "MSP"
    created_at: Optional[datetime] = None
    updated_at: Optional[datetime] = None
    organization_id: Optional[UUID4] = None
    customer_id: Optional[UUID4] = None
    customer_name: Optional[str] = None
    escalation_target_group_name: Optional[str] = None
    support_level_code: Optional[str] = None
    support_level_name: Optional[str] = None
    badge_color: Optional[str] = None
    managers: Optional[List[GroupMemberUserResponse]] = []
    members: Optional[List[GroupMemberResponse]] = []
    team_leads: Optional[List[GroupMemberUserResponse]] = []
    engineers: Optional[List[GroupMemberUserResponse]] = []

    model_config = ConfigDict(from_attributes=True)
