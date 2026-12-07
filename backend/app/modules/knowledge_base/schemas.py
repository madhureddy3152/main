from pydantic import BaseModel, UUID4, ConfigDict
from typing import Optional
from datetime import datetime
from app.core.schemas import StandardResponseMixin

class ArticleBase(BaseModel):
    title: Optional[str] = ""
    category: Optional[str] = "General"
    content: Optional[str] = ""
    is_published: Optional[bool] = True
    status: Optional[str] = "Published"
    visibility: Optional[str] = "public"

class ArticleCreate(BaseModel):
    title: str
    content: str
    category: Optional[str] = "General"
    is_published: Optional[bool] = True
    status: Optional[str] = "Published"
    visibility: Optional[str] = "public"

class ArticleUpdate(BaseModel):
    title: Optional[str] = None
    category: Optional[str] = None
    content: Optional[str] = None
    is_published: Optional[bool] = None
    status: Optional[str] = None
    visibility: Optional[str] = None

class ArticleResponse(ArticleBase, StandardResponseMixin):
    id: Optional[UUID4] = None
    views: Optional[int] = 0
    helpful_count: Optional[int] = 0
    unhelpful_count: Optional[int] = 0
    created_at: Optional[datetime] = None
    updated_at: Optional[datetime] = None
    author_id: Optional[UUID4] = None
    msp_id: Optional[UUID4] = None
    customer_id: Optional[UUID4] = None
    
    model_config = ConfigDict(from_attributes=True)
