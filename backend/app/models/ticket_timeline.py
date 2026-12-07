from sqlalchemy import Column, String, Text, ForeignKey
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import relationship
from app.db.base_class import Base
from app.models.mixins import TenantMixin

class TicketTimeline(Base, TenantMixin):
    __tablename__ = "ticket_timelines"

    ticket_id = Column(UUID(as_uuid=True), ForeignKey("ticket.id", ondelete="CASCADE"), nullable=False, index=True)
    actor_id = Column(UUID(as_uuid=True), ForeignKey("user.id"), nullable=True)
    action_type = Column(String, nullable=False, index=True) # e.g., Ticket Created, Assigned, Accepted, Info Requested, Customer Replied, Put On Hold, Resumed, Escalated, Resolved, Closed
    description = Column(Text, nullable=False)

    ticket = relationship("Ticket", back_populates="timeline_entries")
    actor = relationship("User", foreign_keys=[actor_id])
