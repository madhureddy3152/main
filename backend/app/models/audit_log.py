from sqlalchemy import Column, String, Text, ForeignKey, JSON, DateTime
from sqlalchemy.dialects.postgresql import UUID
from datetime import datetime
from app.db.base_class import Base
from app.models.mixins import TenantMixin

class AuditLog(Base, TenantMixin):
    __tablename__ = "audit_logs"

    action = Column(String, index=True, nullable=False) # e.g. "TICKET_CREATED", "TICKET_ACCEPTED", "TICKET_ESCALATED", "USER_CREATED", "GROUP_UPDATED"
    entity_type = Column(String, index=True, nullable=False) # "Ticket", "User", "AssignmentGroup", "SLA"
    entity_id = Column(UUID(as_uuid=True), nullable=True)
    actor_id = Column(UUID(as_uuid=True), ForeignKey("user.id", ondelete="SET NULL"), nullable=True)
    actor_email = Column(String, nullable=True)
    details = Column(Text, nullable=True)
    ip_address = Column(String, nullable=True)
