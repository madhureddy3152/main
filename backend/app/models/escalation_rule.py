from datetime import datetime
from sqlalchemy import Column, String, Text, Integer, Boolean, ForeignKey, DateTime
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import relationship
from app.db.base_class import Base
from app.models.mixins import TenantMixin

class EscalationRule(Base, TenantMixin):
    __tablename__ = "escalation_rules"

    # Keep updated_at nullable on insert without an implicit default=now so tests/seeds
    # that backdate created_at are not falsely treated as "updated now", while API
    # creation sets both explicitly and any subsequent update records updated_at.
    updated_at = Column(DateTime, nullable=True, onupdate=datetime.utcnow)

    name = Column(String, nullable=False, index=True)
    description = Column(Text, nullable=True)
    trigger_type = Column(String, nullable=True)
    trigger_value = Column(Integer, nullable=True)
    priority = Column(String, nullable=True)
    category = Column(String, nullable=True)
    source_group_id = Column(UUID(as_uuid=True), ForeignKey("assignment_groups.id", ondelete="SET NULL"), nullable=True)
    target_group_id = Column(UUID(as_uuid=True), ForeignKey("assignment_groups.id", ondelete="SET NULL"), nullable=True)
    assignment_strategy = Column(String, nullable=True)
    action_type = Column(String, nullable=True)
    
    # Notification & Action Governance
    notify_roles_json = Column(Text, nullable=True)
    notification_channels_json = Column(Text, nullable=True)
    increase_priority = Column(Boolean, default=False, nullable=True)
    require_manager_approval = Column(Boolean, default=False, nullable=True)
    work_note_template = Column(Text, nullable=True)

    # SLA Behavior on Escalation
    sla_behavior = Column(String, nullable=True)

    # SLA Scope
    sla_scope = Column(String, nullable=True)

    is_active = Column(Boolean, default=True, nullable=False)

    # Relationships
    source_group = relationship("AssignmentGroup", foreign_keys=[source_group_id])
    target_group = relationship("AssignmentGroup", foreign_keys=[target_group_id])

    @property
    def source_group_name(self):
        return self.source_group.name if self.source_group else None

    @property
    def target_group_name(self):
        return self.target_group.name if self.target_group else None
