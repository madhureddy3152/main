from datetime import datetime
from sqlalchemy import Column, String, Text, Boolean, ForeignKey, Integer, DateTime, UniqueConstraint, Index, JSON
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import relationship
from app.db.base_class import Base
from app.models.mixins import TenantMixin

class InAppNotification(Base, TenantMixin):
    __tablename__ = "in_app_notifications"

    user_id = Column(UUID(as_uuid=True), ForeignKey("user.id", ondelete="CASCADE"), nullable=False, index=True)
    title = Column(String, nullable=False)
    message = Column(Text, nullable=False)
    ticket_id = Column(UUID(as_uuid=True), ForeignKey("ticket.id", ondelete="CASCADE"), nullable=True)
    ticket_number = Column(String, nullable=True)
    notification_type = Column(String, nullable=True)
    is_read = Column(Boolean, default=False, index=True)

    user = relationship("User", foreign_keys=[user_id])
    ticket = relationship("Ticket", foreign_keys=[ticket_id])


class NotificationOutbox(Base, TenantMixin):
    """
    Transactional Outbox for reliable event-driven incident notifications.
    Prevents committed incident changes from losing notification events.
    """
    __tablename__ = "notification_outbox"

    event_id = Column(String, index=True, nullable=False)
    event_type = Column(String, index=True, nullable=False)
    ticket_id = Column(UUID(as_uuid=True), ForeignKey("ticket.id", ondelete="CASCADE"), nullable=True, index=True)
    ticket_number = Column(String, nullable=True)
    actor_id = Column(UUID(as_uuid=True), ForeignKey("user.id", ondelete="SET NULL"), nullable=True)
    actor_role = Column(String, nullable=True)
    payload = Column(JSON, nullable=True)
    status = Column(String, default="PENDING", index=True, nullable=False)  # PENDING, PROCESSING, PROCESSED, FAILED
    attempts = Column(Integer, default=0, nullable=False)
    max_attempts = Column(Integer, default=3, nullable=False)
    last_error = Column(Text, nullable=True)
    processed_at = Column(DateTime, nullable=True)

    ticket = relationship("Ticket", foreign_keys=[ticket_id])
    actor = relationship("User", foreign_keys=[actor_id])


class NotificationAuditLog(Base, TenantMixin):
    """
    ServiceNow-style Notification Audit Log.
    Tracks every email and in-app delivery attempt, deduplication keys, recipient identity, and delivery status.
    """
    __tablename__ = "notification_audit_logs"

    event_id = Column(String, index=True, nullable=False)
    incident_id = Column(UUID(as_uuid=True), ForeignKey("ticket.id", ondelete="SET NULL"), nullable=True, index=True)
    ticket_number = Column(String, nullable=True)
    recipient_id = Column(UUID(as_uuid=True), ForeignKey("user.id", ondelete="SET NULL"), nullable=True, index=True)
    recipient_email = Column(String, nullable=True)
    recipient_role = Column(String, nullable=True)
    notification_channel = Column(String, nullable=False, index=True)  # 'email', 'in_app'
    notification_type = Column(String, nullable=False, index=True)     # e.g. 'incident.created', 'incident.assigned'
    delivery_status = Column(String, default="SENT", index=True, nullable=False)  # 'SENT', 'FAILED', 'SUPPRESSED', 'SKIPPED'
    attempt_count = Column(Integer, default=1, nullable=False)
    error_details = Column(Text, nullable=True)
    sent_at = Column(DateTime, nullable=True)

    __table_args__ = (
        UniqueConstraint("event_id", "recipient_id", "notification_channel", name="uq_notification_audit_dedup"),
        Index("ix_notif_audit_incident_type", "incident_id", "notification_type"),
        Index("ix_notif_audit_event_status", "event_id", "delivery_status"),
    )

    incident = relationship("Ticket", foreign_keys=[incident_id])
    recipient = relationship("User", foreign_keys=[recipient_id])


class SLAWarningLog(Base, TenantMixin):
    """
    Prevents duplicate SLA threshold warnings (50%, 75%, 80%, 90%) and breach alerts.
    """
    __tablename__ = "sla_warning_logs"

    ticket_id = Column(UUID(as_uuid=True), ForeignKey("ticket.id", ondelete="CASCADE"), nullable=False, index=True)
    sla_target = Column(String, nullable=False)       # 'response' or 'resolution'
    threshold_percent = Column(Integer, nullable=False) # 50, 75, 80, 90, 100
    is_breach = Column(Boolean, default=False)

    __table_args__ = (
        UniqueConstraint("ticket_id", "sla_target", "threshold_percent", name="uq_sla_warning_threshold"),
    )

    ticket = relationship("Ticket", foreign_keys=[ticket_id])
