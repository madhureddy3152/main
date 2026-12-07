import uuid
from sqlalchemy import Column, String, Boolean, ForeignKey, Integer, Text
from sqlalchemy.orm import relationship
from sqlalchemy.dialects.postgresql import UUID
from app.db.base_class import Base
from app.models.mixins import TenantMixin

class Category(Base, TenantMixin):
    __tablename__ = "categories"

    name = Column(String, nullable=False, index=True)
    code = Column(String, nullable=True, index=True)
    description = Column(Text, nullable=True)
    is_active = Column(Boolean, default=True, index=True)
    display_order = Column(Integer, default=0)

    subcategories = relationship("SubCategory", back_populates="category", cascade="all, delete-orphan", order_by="SubCategory.display_order")

class SubCategory(Base, TenantMixin):
    __tablename__ = "subcategories"

    category_id = Column(UUID(as_uuid=True), ForeignKey("categories.id", ondelete="CASCADE"), nullable=False, index=True)
    name = Column(String, nullable=False, index=True)
    code = Column(String, nullable=True)
    description = Column(Text, nullable=True)
    is_active = Column(Boolean, default=True, index=True)
    display_order = Column(Integer, default=0)

    category = relationship("Category", back_populates="subcategories")
