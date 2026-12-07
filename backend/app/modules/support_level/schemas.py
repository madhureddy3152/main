import re
from pydantic import BaseModel, Field, field_validator, model_validator
from typing import Optional, List, Any
from uuid import UUID
from datetime import datetime
from app.core.schemas import StandardResponseMixin


def validate_support_level_code_value(v: Any) -> str:
    """Validate support level code format, length (2..10), and requirement for at least one letter."""
    raw = str(v) if v is not None else ""
    clean = raw.strip()
    if not clean:
        raise ValueError("Support Level Code cannot be empty.")
    if any(ch.isspace() for ch in raw):
        raise ValueError(
            "Support Level Code must contain only alphanumeric characters (e.g. L0, L1). Spaces and special characters are not allowed."
        )
    if not re.match(r'^[a-zA-Z0-9]+$', clean):
        raise ValueError(
            "Support Level Code must contain only alphanumeric characters (e.g. L0, L1). Spaces and special characters are not allowed."
        )
    if len(clean) < 2 or len(clean) > 10:
        raise ValueError("Support Level Code must be between 2 and 10 alphanumeric characters (e.g. L0, L1).")
    if not re.search(r'[a-zA-Z]', clean):
        raise ValueError(
            "Support Level Code must include at least one letter (e.g. L0, L1). Numbers-only codes are not allowed."
        )
    return clean


def validate_support_level_name_value(v: Any) -> str:
    """Validate support level name has no leading/trailing spaces, valid characters, and at least one letter."""
    raw = str(v) if v is not None else ""
    clean = raw.strip()
    if not clean:
        raise ValueError("Support Level Name cannot be empty.")
    if raw != clean:
        raise ValueError("Support Level Name must not contain leading or trailing whitespace.")
    if len(clean) < 2 or len(clean) > 35:
        raise ValueError("Support Level Name must be between 2 and 35 characters.")
    if not re.match(r'^[a-zA-Z0-9 -]+$', clean) or not re.search(r'[a-zA-Z]', clean):
        raise ValueError(
            "Support Level Name must contain letters and may include numbers, spaces, or hyphens only (special characters or numbers-only names are not allowed)."
        )
    return clean


class SupportLevelBase(BaseModel):
    level_code: str = Field(..., description="Unique code e.g. L0, L1, L2, L3, L4")
    level_name: str = Field(..., description="Level display name e.g. Service Desk")
    description: Optional[str] = Field(None, max_length=500)
    display_order: Optional[int] = Field(default=0, ge=0, le=1000, description="Sorting order")
    is_active: bool = True

class SupportLevelCreate(BaseModel):
    level_code: str = Field(..., description="Unique code e.g. L0, L1, L2, L3, L4")
    level_name: str = Field(..., description="Level display name e.g. Service Desk")
    description: Optional[str] = Field(None, max_length=500)
    display_order: Optional[int] = Field(default=0, ge=0, le=1000, description="Sorting order")
    badge_color: Optional[str] = None
    is_active: bool = True

    @field_validator("level_code", mode="before")
    @classmethod
    def validate_code(cls, v: Any) -> str:
        return validate_support_level_code_value(v)

    @field_validator("level_name", mode="before")
    @classmethod
    def validate_name(cls, v: Any) -> str:
        return validate_support_level_name_value(v)

    @field_validator("badge_color")
    @classmethod
    def validate_color(cls, v: Optional[str]) -> Optional[str]:
        if not v:
            return None
        clean = str(v).strip()
        if not clean:
            return None
        if not re.match(r'^#([A-Fa-f0-9]{6}|[A-Fa-f0-9]{3})$', clean):
            return "#3B82F6"
        return clean

class SupportLevelCreateResponse(BaseModel):
    id: Optional[UUID] = None
    success: Optional[bool] = True
    httpCode: str = "200"
    message: str = "support level created successful."
    level_code: Optional[str] = ""
    level_name: Optional[str] = ""
    is_active: Optional[bool] = True
    createdByName: Optional[str] = None
    assigned_groups_count: Optional[int] = 0
    created_at: Optional[datetime] = None
    updated_at: Optional[datetime] = None
    data: Optional[dict] = None

    class Config:
        from_attributes = True

class SupportLevelUpdate(BaseModel):
    level_code: Optional[str] = None
    level_name: Optional[str] = Field(None, max_length=35)
    description: Optional[str] = Field(None, max_length=500)
    display_order: Optional[int] = Field(None, ge=0, le=1000)
    badge_color: Optional[str] = None
    is_active: Optional[bool] = None

    @model_validator(mode="before")
    @classmethod
    def reject_null_code_or_name(cls, data: Any) -> Any:
        if isinstance(data, dict):
            if "level_code" in data and (data["level_code"] is None or not str(data["level_code"]).strip()):
                raise ValueError("Support Level Code cannot be empty.")
            if "level_name" in data and (data["level_name"] is None or not str(data["level_name"]).strip()):
                raise ValueError("Support Level Name cannot be empty.")
        return data

    @field_validator("level_code")
    @classmethod
    def validate_code(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        return validate_support_level_code_value(v)

    @field_validator("level_name")
    @classmethod
    def validate_name(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        return validate_support_level_name_value(v)

    @field_validator("badge_color")
    @classmethod
    def validate_color(cls, v: Optional[str]) -> Optional[str]:
        if not v:
            return None
        clean = str(v).strip()
        if not clean:
            return None
        if not re.match(r'^#([A-Fa-f0-9]{6}|[A-Fa-f0-9]{3})$', clean):
            return "#3B82F6"
        return clean

class SupportLevelUpdateResponse(BaseModel):
    id: Optional[UUID] = None
    success: Optional[bool] = True
    httpCode: str = "200"
    message: str = "support level updated successful."
    level_code: Optional[str] = ""
    level_name: Optional[str] = ""
    is_active: Optional[bool] = True
    updatedByName: Optional[str] = None
    assigned_groups_count: Optional[int] = 0
    created_at: Optional[datetime] = None
    updated_at: Optional[datetime] = None
    data: Optional[dict] = None

    class Config:
        from_attributes = True

class SupportLevelResponse(StandardResponseMixin):
    id: Optional[UUID] = None
    level_code: Optional[str] = ""
    level_name: Optional[str] = ""
    description: Optional[str] = None
    display_order: Optional[int] = 0
    badge_color: Optional[str] = None
    is_active: Optional[bool] = True
    assigned_groups_count: Optional[int] = 0
    created_at: Optional[datetime] = None
    updated_at: Optional[datetime] = None

    class Config:
        from_attributes = True

class SupportLevelReorderRequest(BaseModel):
    level_ids: List[UUID]
