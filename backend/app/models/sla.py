from sqlalchemy import Column, Integer, String, ForeignKey, DateTime, Boolean, JSON, Float
from sqlalchemy.dialects.postgresql import UUID
from app.db.base_class import Base
from app.models.mixins import TenantMixin

class SLA(Base, TenantMixin):
    name = Column(String, nullable=False)
    tier_name = Column(String, nullable=True) # e.g. "Gold SLA", "Standard Support", "op"
    description = Column(String, nullable=True)
    priority = Column(String, nullable=False)
    response_time_minutes = Column(Integer, nullable=False)
    resolution_time_minutes = Column(Integer, nullable=False)
    business_hours_only = Column(Boolean, default=True)
    business_hours_mode = Column(String, default="24x7", nullable=True)
    business_hours_text = Column(String, nullable=True)
    business_days = Column(JSON, nullable=True)
    business_hours_start = Column(String, default="09:00", nullable=True)
    business_hours_end = Column(String, default="18:00", nullable=True)
    timezone = Column(String, default="IST (+5:30)", nullable=True)
    reopen_window_hours = Column(Float, default=48.0, nullable=True)
    reopen_window_unit = Column(String, default="days", nullable=True)
    reopen_timer_behavior = Column(String, default="resume", nullable=True)
    reopen_assignment_route = Column(String, default="previous_engineer", nullable=True)
    auto_close_days = Column(Float, default=3.0, nullable=True)

class TicketSLA(Base, TenantMixin):
    ticket_id = Column(UUID(as_uuid=True), ForeignKey("ticket.id", ondelete="CASCADE"), nullable=False)
    sla_id = Column(UUID(as_uuid=True), ForeignKey("sla.id"), nullable=False)
    
    response_deadline = Column(DateTime, nullable=True)
    resolution_deadline = Column(DateTime, nullable=True)
    
    response_breached = Column(Boolean, default=False)
    resolution_breached = Column(Boolean, default=False)
    
    is_paused = Column(Boolean, default=False)
    paused_at = Column(DateTime, nullable=True)
    total_paused_minutes = Column(Integer, default=0)
