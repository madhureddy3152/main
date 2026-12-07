import uuid
from sqlalchemy import Column, String, Boolean, Integer, Text, JSON, ForeignKey
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import relationship
from app.db.base_class import Base
from app.models.mixins import TenantMixin
from app.models.assignment_group import AssignmentGroup

class AdminSystemConfig(Base, TenantMixin):
    __tablename__ = "admin_system_configs"

    # Reopen Policies
    reopen_sla_policy = Column(String, default="continue")  # "continue" (resume SLA) or "restart" (fresh SLA)
    reopen_assignment_policy = Column(String, default="previous_engineer")  # "previous_engineer", "team_queue", "available_queue"

    # Auto-Close Policy
    auto_close_enabled = Column(Boolean, default=True)
    auto_close_days = Column(Integer, default=5)

    # SLA Acknowledgement Policy
    acknowledgement_sla_enabled = Column(Boolean, default=True)
    acknowledgement_target_minutes = Column(Integer, default=15)

    # Business Hours Default Mode & Custom Time Settings
    default_business_hours_mode = Column(String, default="24x7")  # "24x7" or "business_hours"
    business_hours_start = Column(String, default="09:00")
    business_hours_end = Column(String, default="18:00")
    business_days = Column(String, default="Mon,Tue,Wed,Thu,Fri")
    timezone = Column(String, default="Asia/Kolkata (IST +5:30)")

    # Priority Matrix Configuration (Impact x Urgency -> Priority)
    priority_matrix = Column(JSON, nullable=True)

    # MSP Internal SLA Configuration
    internal_sla_id = Column(UUID(as_uuid=True), ForeignKey("sla.id", ondelete="SET NULL"), nullable=True)
    internal_sla_tier = Column(String, nullable=True)  # e.g. "MSP-Internal-Standard", "None"

    # Queue Configuration Settings
    default_intake_group_id = Column(UUID(as_uuid=True), ForeignKey("assignment_groups.id"), nullable=True)
    default_assignment_strategy = Column(String, default="Group Queue")
    allow_manual_assignment = Column(Boolean, default=True)
    allow_auto_claim = Column(Boolean, default=True)
    support_team_available = Column(Boolean, default=True)

    default_intake_group = relationship("AssignmentGroup", foreign_keys=[default_intake_group_id])
