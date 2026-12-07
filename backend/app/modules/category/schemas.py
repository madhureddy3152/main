from pydantic import BaseModel, ConfigDict, field_validator
from typing import Optional, List, Any
import uuid
from app.core.schemas import StandardResponseMixin

def _strip_required_name(v: Any) -> str:
    clean = str(v).strip() if v is not None else ""
    if not clean:
        raise ValueError("Name cannot be empty.")
    return clean

def _strip_optional_name(v: Any) -> Optional[str]:
    if v is None:
        return None
    clean = str(v).strip()
    if not clean:
        raise ValueError("Name cannot be empty.")
    return clean

class SubCategoryBase(BaseModel):
    name: Optional[str] = None
    code: Optional[str] = None
    description: Optional[str] = None
    is_active: Optional[bool] = True
    display_order: Optional[int] = 0

class SubCategoryCreate(BaseModel):
    name: str
    code: Optional[str] = None
    description: Optional[str] = None
    is_active: Optional[bool] = True
    display_order: Optional[int] = 0

    @field_validator("name", mode="before")
    @classmethod
    def strip_name(cls, v: Any) -> str:
        return _strip_required_name(v)

class SubCategoryUpdate(BaseModel):
    name: Optional[str] = None
    code: Optional[str] = None
    description: Optional[str] = None
    is_active: Optional[bool] = None
    display_order: Optional[int] = None

    @field_validator("name", mode="before")
    @classmethod
    def strip_name(cls, v: Any) -> Optional[str]:
        return _strip_optional_name(v)

class SubCategoryResponse(StandardResponseMixin):
    id: Optional[uuid.UUID] = None
    category_id: Optional[uuid.UUID] = None
    name: Optional[str] = ""
    code: Optional[str] = None
    description: Optional[str] = None
    is_active: Optional[bool] = True
    display_order: Optional[int] = 0

    model_config = ConfigDict(from_attributes=True)

class CategoryBase(BaseModel):
    name: Optional[str] = None
    code: Optional[str] = None
    description: Optional[str] = None
    is_active: Optional[bool] = True
    display_order: Optional[int] = 0

class CategoryCreate(BaseModel):
    name: str
    code: Optional[str] = None
    description: Optional[str] = None
    is_active: Optional[bool] = True
    display_order: Optional[int] = 0

    @field_validator("name", mode="before")
    @classmethod
    def strip_name(cls, v: Any) -> str:
        return _strip_required_name(v)

class CategoryUpdate(BaseModel):
    name: Optional[str] = None
    code: Optional[str] = None
    description: Optional[str] = None
    is_active: Optional[bool] = None
    display_order: Optional[int] = None

    @field_validator("name", mode="before")
    @classmethod
    def strip_name(cls, v: Any) -> Optional[str]:
        return _strip_optional_name(v)

class CategoryResponse(StandardResponseMixin):
    id: Optional[uuid.UUID] = None
    name: Optional[str] = ""
    code: Optional[str] = None
    description: Optional[str] = None
    is_active: Optional[bool] = True
    display_order: Optional[int] = 0
    subcategories: Optional[List[SubCategoryResponse]] = []

    model_config = ConfigDict(from_attributes=True)

class PaginatedCategoryResponse(BaseModel):
    items: List[CategoryResponse] = []
    total: Optional[int] = 0
    page: Optional[int] = 1
    page_size: Optional[int] = 10
    total_pages: Optional[int] = 1
