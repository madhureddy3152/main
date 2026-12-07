from pydantic import BaseModel, EmailStr, UUID4, ConfigDict
from typing import Optional, List, Any
from app.core.schemas import StandardResponseMixin

# --- Token Schemas ---
class Token(BaseModel):
    access_token: str
    token_type: str
    must_change_password: bool = False
    workspace_user_id: Optional[str] = None
    role: Optional[str] = None
    has_itsm_access: Optional[bool] = None
    applications: Optional[List[str]] = None
    msp_id: Optional[Any] = None
    customer_id: Optional[Any] = None
    role_type: Optional[str] = None

class TokenPayload(BaseModel):
    sub: Optional[str] = None

class ChangePasswordRequest(BaseModel):
    current_password: Optional[str] = None
    new_password: str
    confirm_password: str

class ForgotPasswordRequest(BaseModel):
    username_or_email: str

class ResetPasswordRequest(BaseModel):
    token: str
    new_password: str
    confirm_password: str

class ValidateTokenResponse(BaseModel):
    valid: bool
    email: Optional[str] = None
    full_name: Optional[str] = None

# --- User Schemas ---
class UserBase(BaseModel):
    email: Optional[str] = ""  # str (not EmailStr) so .local / internal domains are accepted
    full_name: Optional[str] = None
    role: Optional[str] = "user"

class UserCreate(BaseModel):
    email: EmailStr  # strict validation only on create/register
    full_name: Optional[str] = None
    role: Optional[str] = "user"
    password: str
    organization_id: Optional[UUID4] = None

class PreferencesUpdate(BaseModel):
    notifications_enabled: bool

class UserUpdate(BaseModel):
    full_name: Optional[str] = None
    email: Optional[EmailStr] = None
    password: Optional[str] = None
    is_active: Optional[bool] = None
    role: Optional[str] = None
    notifications_enabled: Optional[bool] = None
    employee_id: Optional[str] = None
    department: Optional[str] = None
    job_title: Optional[str] = None
    phone_number: Optional[str] = None

class UserResponse(UserBase, StandardResponseMixin):
    id: Optional[UUID4] = None
    is_active: Optional[bool] = True
    is_superuser: Optional[bool] = False
    must_change_password: Optional[bool] = False
    notifications_enabled: Optional[bool] = True
    employee_id: Optional[str] = None
    department: Optional[str] = None
    job_title: Optional[str] = None
    phone_number: Optional[str] = None
    organization_id: Optional[UUID4] = None
    msp_id: Optional[UUID4] = None
    customer_id: Optional[UUID4] = None
    msp_name: Optional[str] = None
    customer_name: Optional[str] = None
    msp_slug: Optional[str] = None
    customer_slug: Optional[str] = None
    role_type: Optional[str] = None
    assignment_group_id: Optional[UUID4] = None
    group_name: Optional[str] = None
    support_level: Optional[str] = None
    has_itsm_access: Optional[bool] = True
    applications: Optional[List[str]] = []
    
    model_config = ConfigDict(from_attributes=True)
