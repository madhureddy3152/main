from pydantic import BaseModel, EmailStr, UUID4, ConfigDict, model_validator, field_validator
from typing import Optional, List, Any
from app.core.schemas import StandardResponseMixin

# UUID fields that may arrive as empty strings from the frontend
_UUID_FIELDS = {"assignment_group_id", "problem_assignment_group_id", "reports_to_user_id", "customer_id", "msp_id"}

class UserAdminCreate(BaseModel):
    email: EmailStr
    full_name: str
    employee_id: Optional[str] = None
    role: str # "admin", "user", "l1_agent", "l2_engineer", "manager", "problem_manager", "problem_agent", etc.
    module_roles: Optional[List[str]] = []
    password: Optional[str] = None
    is_active: Optional[bool] = True
    is_superuser: Optional[bool] = False
    assignment_group_id: Optional[UUID4] = None
    problem_assignment_group_id: Optional[UUID4] = None
    reports_to_user_id: Optional[UUID4] = None
    customer_id: Optional[UUID4] = None
    msp_id: Optional[UUID4] = None

    @field_validator("full_name", mode="before")
    @classmethod
    def strip_full_name(cls, v: Any) -> str:
        clean = str(v).strip() if v is not None else ""
        if not clean:
            raise ValueError("Full Name cannot be empty.")
        return clean

    @model_validator(mode="before")
    @classmethod
    def sanitize_empty_uuid_strings(cls, data: Any) -> Any:
        if isinstance(data, dict):
            for field in _UUID_FIELDS:
                if field in data and data[field] == "":
                    data[field] = None
        return data

class UserAdminUpdate(BaseModel):
    full_name: Optional[str] = None
    email: Optional[EmailStr] = None
    employee_id: Optional[str] = None
    role: Optional[str] = None
    module_roles: Optional[List[str]] = None
    is_active: Optional[bool] = None
    password: Optional[str] = None
    assignment_group_id: Optional[UUID4] = None
    problem_assignment_group_id: Optional[UUID4] = None
    reports_to_user_id: Optional[UUID4] = None
    customer_id: Optional[UUID4] = None
    customer_name: Optional[str] = None

    @field_validator("full_name", mode="before")
    @classmethod
    def strip_full_name(cls, v: Any) -> Optional[str]:
        if v is None:
            return None
        clean = str(v).strip()
        if not clean:
            raise ValueError("Full Name cannot be empty.")
        return clean

    @model_validator(mode="before")
    @classmethod
    def sanitize_empty_uuid_strings(cls, data: Any) -> Any:
        if isinstance(data, dict):
            for field in _UUID_FIELDS:
                if field in data and data[field] == "":
                    data[field] = None
        return data

class UserRoleUpdate(BaseModel):
    role: str
    module_roles: Optional[List[str]] = None

class UserAdminResponse(StandardResponseMixin):
    id: Optional[UUID4] = None
    email: Optional[str] = ""
    full_name: Optional[str] = ""
    employee_id: Optional[str] = None
    role: Optional[str] = None
    module_roles: Optional[List[str]] = []
    has_itsm_access: Optional[bool] = True
    applications: Optional[List[str]] = []
    is_active: Optional[bool] = True
    is_superuser: Optional[bool] = False
    is_primary_admin: Optional[bool] = False
    must_change_password: Optional[bool] = False
    assignment_group_id: Optional[UUID4] = None
    group_name: Optional[str] = None
    problem_assignment_group_id: Optional[UUID4] = None
    problem_group_name: Optional[str] = None
    support_level: Optional[str] = None
    reports_to_user_id: Optional[UUID4] = None
    reports_to_name: Optional[str] = None
    customer_id: Optional[UUID4] = None
    customer_name: Optional[str] = None
    user_type: Optional[str] = "msp"
    
    model_config = ConfigDict(from_attributes=True)
