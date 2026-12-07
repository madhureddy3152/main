from sqlalchemy import Column, String, Text, Integer, Boolean
from sqlalchemy.orm import relationship
from app.db.base_class import Base
from app.models.mixins import TenantMixin

class SupportLevel(Base, TenantMixin):
    __tablename__ = "support_levels"

    level_code = Column(String, index=True, nullable=False) # e.g., "L0", "L1", "L2", "L3", "L4", "Vendor"
    level_name = Column(String, nullable=False) # e.g., "Service Desk", "Technical Support"
    description = Column(Text, nullable=True)
    display_order = Column(Integer, default=0, nullable=True)
    badge_color = Column(String, default="#3B82F6", nullable=True) # Hex color e.g., "#3B82F6", "#8B5CF6"
    is_active = Column(Boolean, default=True, nullable=True)

    # Relationships
    assignment_groups = relationship("AssignmentGroup", back_populates="support_level_rel")
