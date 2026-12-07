from pydantic import BaseModel, ConfigDict, field_validator
from typing import Optional, Dict, Any
from uuid import UUID

class AdminSystemConfigBase(BaseModel):
    reopen_sla_policy: Optional[str] = "continue" # "continue" or "restart"
    reopen_assignment_policy: Optional[str] = "previous_engineer" # "previous_engineer", "team_queue", "available_queue"
    auto_close_enabled: Optional[bool] = True
    auto_close_days: Optional[int] = 5
    acknowledgement_sla_enabled: Optional[bool] = True
    acknowledgement_target_minutes: Optional[int] = 15
    default_business_hours_mode: Optional[str] = "24x7"
    business_hours_start: Optional[str] = "09:00"
    business_hours_end: Optional[str] = "18:00"
    business_days: Optional[str] = "Mon,Tue,Wed,Thu,Fri"
    timezone: Optional[str] = "Asia/Kolkata (IST +5:30)"
    priority_matrix: Optional[Dict[str, Any]] = None

    default_intake_group_id: Optional[UUID] = None
    default_assignment_strategy: Optional[str] = "Group Queue"
    allow_manual_assignment: Optional[bool] = True
    allow_auto_claim: Optional[bool] = True

    model_config = ConfigDict(from_attributes=True)

    @field_validator("auto_close_enabled", "acknowledgement_sla_enabled", "allow_manual_assignment", "allow_auto_claim", mode="before")
    @classmethod
    def validate_booleans(cls, v):
        if v is None:
            return True
        return bool(v)

class AdminSystemConfigUpdate(BaseModel):
    reopen_sla_policy: Optional[str] = None
    reopen_assignment_policy: Optional[str] = None
    auto_close_enabled: Optional[bool] = None
    auto_close_days: Optional[int] = None
    acknowledgement_sla_enabled: Optional[bool] = None
    acknowledgement_target_minutes: Optional[int] = None
    default_business_hours_mode: Optional[str] = None
    business_hours_start: Optional[str] = None
    business_hours_end: Optional[str] = None
    business_days: Optional[str] = None
    timezone: Optional[str] = None
    priority_matrix: Optional[Dict[str, Any]] = None

    default_intake_group_id: Optional[UUID] = None
    default_assignment_strategy: Optional[str] = None
    allow_manual_assignment: Optional[bool] = None
    allow_auto_claim: Optional[bool] = None

class AdminSystemConfigResponse(AdminSystemConfigBase):
    model_config = ConfigDict(from_attributes=True)

