from pydantic import BaseModel, UUID4, ConfigDict
from typing import Optional
from datetime import datetime
from app.core.schemas import StandardResponseMixin

class OrganizationBase(BaseModel):
    name: Optional[str] = None
    domain: Optional[str] = None
    is_active: Optional[bool] = True

class OrganizationCreate(BaseModel):
    name: str
    domain: str
    is_active: Optional[bool] = True

class OrganizationUpdate(BaseModel):
    name: Optional[str] = None
    domain: Optional[str] = None
    is_active: Optional[bool] = None

class OrganizationResponse(StandardResponseMixin):
    id: Optional[UUID4] = None
    name: Optional[str] = ""
    domain: Optional[str] = ""
    is_active: Optional[bool] = True
    created_at: Optional[datetime] = None
    updated_at: Optional[datetime] = None
    created_by: Optional[UUID4] = None
    updated_by: Optional[UUID4] = None
    is_deleted: Optional[bool] = False
    
    model_config = ConfigDict(from_attributes=True)
