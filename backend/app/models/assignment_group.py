from datetime import datetime
from sqlalchemy import Column, String, Text, ForeignKey, Integer, Boolean, DateTime
from sqlalchemy.orm import relationship
from sqlalchemy.dialects.postgresql import UUID
from app.db.base_class import Base
from app.models.mixins import TenantMixin

class AssignmentGroup(Base, TenantMixin):
    __tablename__ = "assignment_groups"

    name = Column(String, index=True, nullable=False)
    module_type = Column(String, default="incident", nullable=True, index=True) # Options: "incident", "problem", "both"
    owner_type = Column(String, default="MSP", nullable=True, index=True) # Options: "MSP", "CUSTOMER"
    support_level = Column(String, default="L1", nullable=True) # Options: "L1", "L2", "L3" (Legacy String)
    support_level_id = Column(UUID(as_uuid=True), ForeignKey("support_levels.id", ondelete="RESTRICT"), nullable=True, index=True)
    description = Column(Text, nullable=True)
    assignment_method = Column(String, default="Manual Claim", nullable=True) # Options: "Manual Claim", "Round Robin", "Least Loaded"
    routing_method_updated_at = Column(DateTime, default=datetime.utcnow, nullable=True)
    is_active = Column(Boolean, default=True, nullable=True)

    # Configuration-Driven Policies & Settings
    max_active_tickets = Column(Integer, default=50, nullable=True)
    business_hours = Column(String, default="24x7 Coverage", nullable=True)
    escalation_policy = Column(String, default="Standard Tiered Escalation", nullable=True)
    queue_policy = Column(String, default="Standard Manual Queue", nullable=True)
    sla_policy = Column(String, default="Default Enterprise SLA", nullable=True)

    # Legacy compatibility fields
    auto_assign_enabled = Column(Boolean, default=True)
    max_active_ticket_cap = Column(Integer, default=50)
    escalation_target_group_id = Column(UUID(as_uuid=True), ForeignKey("assignment_groups.id", ondelete="SET NULL"), nullable=True)
    escalation_sla_minutes = Column(Integer, default=240) # 4 Hours default escalation threshold

    # Relationships
    support_level_rel = relationship("SupportLevel", back_populates="assignment_groups")
    group_managers = relationship("GroupManager", back_populates="group", cascade="all, delete-orphan")
    members = relationship("GroupMember", back_populates="group", cascade="all, delete-orphan")
    tickets = relationship("Ticket", back_populates="assignment_group", foreign_keys="Ticket.assignment_group_id")
    escalation_target_group = relationship("AssignmentGroup", remote_side="AssignmentGroup.id", foreign_keys=[escalation_target_group_id])

    @property
    def escalation_target_group_name(self):
        if self.escalation_target_group:
            return self.escalation_target_group.name
        return None


class GroupManager(Base, TenantMixin):
    __tablename__ = "group_managers"

    group_id = Column(UUID(as_uuid=True), ForeignKey("assignment_groups.id", ondelete="CASCADE"), nullable=False, index=True)
    manager_id = Column(UUID(as_uuid=True), ForeignKey("user.id", ondelete="CASCADE"), nullable=False, index=True)

    # Relationships
    group = relationship("AssignmentGroup", back_populates="group_managers")
    manager = relationship("User", back_populates="managed_group_memberships")


class GroupMember(Base, TenantMixin):
    __tablename__ = "group_members"

    group_id = Column(UUID(as_uuid=True), ForeignKey("assignment_groups.id", ondelete="CASCADE"), nullable=False, index=True)
    user_id = Column(UUID(as_uuid=True), ForeignKey("user.id", ondelete="CASCADE"), nullable=False, index=True)
    member_role = Column(String, default="Engineer", nullable=False) # Options: "Engineer", "Team Lead", "Shift Lead", "Backup Lead"

    # Relationships
    group = relationship("AssignmentGroup", back_populates="members")
    user = relationship("User", back_populates="group_memberships")
