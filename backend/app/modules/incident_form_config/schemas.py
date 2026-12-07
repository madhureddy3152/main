from typing import Optional, List, Any
from uuid import UUID
from pydantic import BaseModel, ConfigDict, field_validator
from datetime import datetime
from app.core.schemas import StandardResponseMixin


class IncidentFormFieldResponse(StandardResponseMixin):
    id: Optional[UUID] = None
    field_name: Optional[str] = ""
    field_label: Optional[str] = ""
    field_type: Optional[str] = "text"
    section: Optional[str] = "general"
    display_order: Optional[int] = 0
    is_visible: Optional[bool] = True
    is_required: Optional[bool] = False
    is_read_only: Optional[bool] = False
    is_active: Optional[bool] = True
    default_value: Optional[str] = None
    placeholder: Optional[str] = None
    help_text: Optional[str] = None
    width: Optional[str] = "full"
    max_length: Optional[int] = None
    min_length: Optional[int] = None
    role_visibility: Optional[str] = None
    editable_after_creation: Optional[bool] = True
    options: Optional[List[str]] = None
    is_custom: Optional[bool] = False

    model_config = ConfigDict(from_attributes=True)


class PaginatedIncidentFormFieldResponse(BaseModel):
    items: List[IncidentFormFieldResponse] = []
    total: Optional[int] = 0
    page: Optional[int] = 1
    page_size: Optional[int] = 10
    total_pages: Optional[int] = 1


class IncidentFormFieldCreate(BaseModel):
    field_name: str
    field_label: str
    field_type: str = "text"
    section: Optional[str] = "details"
    display_order: Optional[int] = 99
    is_visible: bool = True
    is_required: bool = False
    is_read_only: bool = False
    default_value: Optional[str] = None
    placeholder: Optional[str] = None
    help_text: Optional[str] = None
    width: str = "full"
    options: Optional[List[str]] = None


class IncidentFormFieldUpdate(BaseModel):
    field_label: Optional[str] = None
    field_type: Optional[str] = None
    section: Optional[str] = None
    display_order: Optional[int] = None
    is_visible: Optional[bool] = None
    is_required: Optional[bool] = None
    is_read_only: Optional[bool] = None
    is_active: Optional[bool] = None
    default_value: Optional[str] = None
    placeholder: Optional[str] = None
    help_text: Optional[str] = None
    width: Optional[str] = None
    max_length: Optional[int] = None
    min_length: Optional[int] = None
    role_visibility: Optional[str] = None
    editable_after_creation: Optional[bool] = None
    options: Optional[List[str]] = None


class IncidentConditionalRuleResponse(StandardResponseMixin):
    id: Optional[UUID] = None
    rule_name: Optional[str] = ""
    trigger_field: Optional[str] = ""
    trigger_value: Optional[str] = ""
    target_field: Optional[str] = ""
    action: Optional[str] = "show"
    priority_order: Optional[int] = 1
    is_active: Optional[bool] = True

    model_config = ConfigDict(from_attributes=True)


class PaginatedIncidentConditionalRuleResponse(BaseModel):
    items: List[IncidentConditionalRuleResponse] = []
    total: Optional[int] = 0
    page: Optional[int] = 1
    page_size: Optional[int] = 10
    total_pages: Optional[int] = 1


class IncidentConditionalRuleCreate(BaseModel):
    rule_name: str
    trigger_field: str
    trigger_value: str
    target_field: str
    action: str = "show"
    priority_order: int = 1
    is_active: bool = True


class IncidentConditionalRuleUpdate(BaseModel):
    rule_name: Optional[str] = None
    trigger_field: Optional[str] = None
    trigger_value: Optional[str] = None
    target_field: Optional[str] = None
    action: Optional[str] = None
    priority_order: Optional[int] = None
    is_active: Optional[bool] = None


class IncidentPriorityMatrixResponse(StandardResponseMixin):
    id: Optional[UUID] = None
    impact: Optional[str] = ""
    urgency: Optional[str] = ""
    priority: Optional[str] = ""
    priority_code: Optional[str] = ""
    color: Optional[str] = "gray"

    model_config = ConfigDict(from_attributes=True)


class IncidentPriorityMatrixUpdate(BaseModel):
    priority: str
    priority_code: str
    color: Optional[str] = "gray"


class IncidentReportedForOptionResponse(StandardResponseMixin):
    id: Optional[UUID] = None
    option_key: Optional[str] = ""
    option_label: Optional[str] = ""
    option_icon: Optional[str] = "User"
    is_active: Optional[bool] = True
    display_order: Optional[int] = 0
    role_visibility: Optional[str] = None

    model_config = ConfigDict(from_attributes=True)


class PaginatedIncidentReportedForOptionResponse(BaseModel):
    items: List[IncidentReportedForOptionResponse] = []
    total: Optional[int] = 0
    page: Optional[int] = 1
    page_size: Optional[int] = 10
    total_pages: Optional[int] = 1


class IncidentReportedForOptionCreate(BaseModel):
    option_key: str
    option_label: str
    option_icon: Optional[str] = "User"
    is_active: bool = True
    display_order: Optional[int] = None
    role_visibility: Optional[str] = None

    @field_validator("display_order", mode="before")
    @classmethod
    def coerce_empty_display_order(cls, v: Any) -> Any:
        if v is None or (isinstance(v, str) and not v.strip()):
            return None
        return v


class IncidentFormConfigBundleResponse(BaseModel):
    fields: List[IncidentFormFieldResponse] = []
    conditional_rules: List[IncidentConditionalRuleResponse] = []
    priority_matrix: List[IncidentPriorityMatrixResponse] = []
    reported_for_options: List[IncidentReportedForOptionResponse] = []


class IncidentReportedForOptionUpdate(BaseModel):
    option_label: Optional[str] = None
    option_icon: Optional[str] = None
    is_active: Optional[bool] = None
    display_order: Optional[int] = None

    @field_validator("display_order", mode="before")
    @classmethod
    def coerce_empty_display_order(cls, v: Any) -> Any:
        if v is None or (isinstance(v, str) and not v.strip()):
            return None
        return v


class IncidentFormConfigBundleResponse(BaseModel):
    fields: List[IncidentFormFieldResponse] = []
    conditional_rules: List[IncidentConditionalRuleResponse] = []
    priority_matrix: List[IncidentPriorityMatrixResponse] = []
    reported_for_options: List[IncidentReportedForOptionResponse] = []
