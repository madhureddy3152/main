from sqlalchemy import Column, String, Integer, ForeignKey
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import relationship
from app.db.base_class import Base
from app.models.mixins import TenantMixin

class TicketAttachment(Base, TenantMixin):
    __tablename__ = "ticket_attachments"

    ticket_id = Column(UUID(as_uuid=True), ForeignKey("ticket.id", ondelete="CASCADE"), nullable=False, index=True)
    comment_id = Column(UUID(as_uuid=True), ForeignKey("customer_comments.id", ondelete="CASCADE"), nullable=True, index=True)
    work_note_id = Column(UUID(as_uuid=True), ForeignKey("worknote.id", ondelete="CASCADE"), nullable=True, index=True)
    filename = Column(String, nullable=False)
    file_path = Column(String, nullable=False)
    file_size = Column(Integer, nullable=False)
    content_type = Column(String, nullable=False)
    uploaded_by_id = Column(UUID(as_uuid=True), ForeignKey("user.id"), nullable=True)

    ticket = relationship("Ticket", back_populates="attachments")
    uploaded_by = relationship("User", foreign_keys=[uploaded_by_id])
    comment = relationship("CustomerComment", foreign_keys=[comment_id], back_populates="attachments")
    work_note = relationship("WorkNote", foreign_keys=[work_note_id], back_populates="attachments")
