from sqlalchemy import Column, Integer, String, ForeignKey, DateTime, Boolean, JSON, Text
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import relationship
from datetime import datetime
import uuid

from app.db.base_class import Base
from app.models.mixins import TenantMixin


class ProblemSLAPolicy(Base, TenantMixin):
    """
    Dedicated Problem SLA Policy configuration.
    Operates independently from Incident SLA.
    Supports Assessment, RCA, and Permanent Resolution targets for P1, P2, P3, and P4.
    Supports MSP Internal (customer_id = NULL) and Customer-specific scopes.
    """
    __tablename__ = "problem_sla_policies"

    name = Column(String, nullable=False, index=True)
    description = Column(Text, nullable=True)
    is_active = Column(Boolean, default=True, nullable=False)
    is_default = Column(Boolean, default=False, nullable=False)

    # Multi-tenant scoping: customer_id is NULL for MSP Internal
    customer_id = Column(UUID(as_uuid=True), ForeignKey("customer.id", ondelete="CASCADE"), nullable=True, index=True)

    # Business Hours & Calendar
    business_hours_mode = Column(String, default="24x7", nullable=False)  # "24x7", "8x5", "custom"
    business_hours_text = Column(String, nullable=True)
    business_days = Column(JSON, nullable=True)  # ["Mon", "Tue", "Wed", "Thu", "Fri"]
    business_hours_start = Column(String, default="09:00", nullable=True)
    business_hours_end = Column(String, default="18:00", nullable=True)
    timezone = Column(String, default="IST (+5:30)", nullable=True)

    # Priority Targets: Assessment SLA (in minutes)
    p1_assessment_minutes = Column(Integer, default=120, nullable=False)   # 2 hours
    p2_assessment_minutes = Column(Integer, default=240, nullable=False)   # 4 hours
    p3_assessment_minutes = Column(Integer, default=480, nullable=False)   # 8 hours
    p4_assessment_minutes = Column(Integer, default=1440, nullable=False)  # 24 hours

    # Priority Targets: Root Cause Analysis (RCA) SLA (in minutes)
    p1_rca_minutes = Column(Integer, default=480, nullable=False)          # 8 hours
    p2_rca_minutes = Column(Integer, default=1440, nullable=False)         # 24 hours / 1 day
    p3_rca_minutes = Column(Integer, default=4320, nullable=False)         # 72 hours / 3 days
    p4_rca_minutes = Column(Integer, default=10080, nullable=False)        # 168 hours / 7 days

    # Priority Targets: Permanent Resolution SLA (in minutes)
    p1_resolution_minutes = Column(Integer, default=1440, nullable=False)  # 24 hours / 1 day
    p2_resolution_minutes = Column(Integer, default=4320, nullable=False)  # 72 hours / 3 days
    p3_resolution_minutes = Column(Integer, default=10080, nullable=False) # 168 hours / 7 days
    p4_resolution_minutes = Column(Integer, default=20160, nullable=False) # 336 hours / 14 days

    # Governance & Pause Rules
    allow_pause = Column(Boolean, default=True, nullable=False)
    max_pause_days = Column(Integer, default=7, nullable=True)
    pause_reasons = Column(JSON, nullable=True)

    # Audit metadata
    created_by = Column(UUID(as_uuid=True), ForeignKey("user.id", ondelete="SET NULL"), nullable=True)
    is_deleted = Column(Boolean, default=False, server_default="false", nullable=False)

    creator = relationship("User", foreign_keys=[created_by])
