from sqlalchemy import Column, String, Boolean, ForeignKey, Text, Integer, DateTime, UniqueConstraint, Index, text, JSON
from sqlalchemy.orm import relationship
from sqlalchemy.dialects.postgresql import UUID
from app.db.base_class import Base
from app.models.mixins import TenantMixin

class Ticket(Base, TenantMixin):
    ticket_number = Column(String, index=True, nullable=False)
    title = Column(String, index=True, nullable=False)
    description = Column(Text, nullable=False)

    __table_args__ = (
        UniqueConstraint("msp_id", "ticket_number", name="uq_ticket_msp_ticket_number"),
        Index("ix_ticket_msp_status_del", "msp_id", "status", "is_deleted"),
        Index("ix_ticket_msp_created_del", "msp_id", "is_deleted", text("created_at DESC")),
        Index("ix_ticket_cust_status_del", "customer_id", "status", "is_deleted"),
        Index("ix_ticket_cust_created_del", "customer_id", "is_deleted", text("created_at DESC")),
        Index("ix_ticket_group_status_del", "assignment_group_id", "status", "is_deleted"),
        Index("ix_ticket_assigned_status_del", "assigned_to_id", "status", "is_deleted"),
        Index("ix_ticket_msp_type_del", "msp_id", "ticket_type", "is_deleted"),
    )
    
    # Classification
    category = Column(String, index=True, nullable=False, default="General IT")
    subcategory = Column(String, index=True)
    product_service = Column(String, nullable=True)
    
    # Prioritization
    priority = Column(String, default="P4 - Low")
    impact = Column(String, default="Low")
    urgency = Column(String, default="Low")
    severity = Column(String, default="Low")
    
    # State & Type
    status = Column(String, default="New", index=True) # New, Assigned, In Progress, Waiting for Customer, On Hold, Escalated, Resolved, Closed, Cancelled
    ticket_type = Column(String, default="incident", index=True) # "incident" or "service_request"
    
    # Assignment
    assignment_group_id = Column(UUID(as_uuid=True), ForeignKey("assignment_groups.id", ondelete="SET NULL"), nullable=True, index=True)
    assigned_group = Column(String, index=True)
    assigned_to_id = Column(UUID(as_uuid=True), ForeignKey("user.id"), nullable=True)
    accepted_at = Column(DateTime, nullable=True)
    group_assigned_at = Column(DateTime, nullable=True)
    escalation_level = Column(Integer, default=0)
    
    # Caller/Context
    requester_id = Column(UUID(as_uuid=True), ForeignKey("user.id"), nullable=True)
    created_by_user_id = Column(UUID(as_uuid=True), ForeignKey("user.id"), nullable=True)
    requested_for_user_id = Column(UUID(as_uuid=True), ForeignKey("user.id"), nullable=True)
    reported_for_type = Column(String, default="myself") # "myself", "another_employee", "customer"
    on_behalf_of_name = Column(String, nullable=True)
    on_behalf_of_email = Column(String, nullable=True)
    on_behalf_of_phone = Column(String, nullable=True)
    custom_fields = Column(JSON, nullable=True, default=dict)
    site_id = Column(UUID(as_uuid=True), ForeignKey("site.id"), nullable=True)
    asset_id = Column(UUID(as_uuid=True), nullable=True)
    contract_id = Column(UUID(as_uuid=True), ForeignKey("contract.id", ondelete="SET NULL"), nullable=True)
    sla_id = Column(UUID(as_uuid=True), ForeignKey("sla.id", ondelete="SET NULL"), nullable=True)
    department = Column(String)
    source = Column(String, default="ITSM")
    customer_name = Column(String, nullable=True, index=True)  # Denormalized for fast list queries
    
    # Hold & Customer Waiting
    hold_reason = Column(String, nullable=True) # Waiting Vendor, Waiting Third Party, Waiting Hardware, Waiting Change Window, Waiting Approval, Other
    customer_waiting = Column(Boolean, default=False)

    # Acknowledgement SLA
    acknowledged_at = Column(DateTime, nullable=True)
    acknowledged_by_id = Column(UUID(as_uuid=True), ForeignKey("user.id"), nullable=True)
    acknowledgement_sla_due = Column(DateTime, nullable=True)
    acknowledgement_breached = Column(Boolean, default=False)
    
    # SLA Tracking
    sla_due_at = Column(DateTime, nullable=True, index=True)
    sla_breached_at = Column(DateTime, nullable=True, index=True)
    response_sla_start = Column(DateTime, nullable=True)
    response_sla_due = Column(DateTime, nullable=True)
    resolution_sla_start = Column(DateTime, nullable=True)
    resolution_sla_due = Column(DateTime, nullable=True)
    response_remaining = Column(Integer, nullable=True) # in seconds
    resolution_remaining = Column(Integer, nullable=True) # in seconds
    response_breached = Column(Boolean, default=False)
    resolution_breached = Column(Boolean, default=False)
    sla_paused = Column(Boolean, default=False)
    sla_paused_at = Column(DateTime, nullable=True)
    total_paused_seconds = Column(Integer, default=0)
    
    # Reopen Tracking
    reopen_reason = Column(Text, nullable=True)
    reopened_count = Column(Integer, default=0)
    reopened_at = Column(DateTime, nullable=True)

    # Future MSP Integration & Support Team Configuration Fields
    support_team_available = Column(Boolean, default=True)
    is_escalated = Column(Boolean, default=False)
    waiting_for_msp = Column(Boolean, default=False)
    escalation_reason = Column(Text, nullable=True)
    escalated_at = Column(DateTime, nullable=True)
    escalated_by_id = Column(UUID(as_uuid=True), ForeignKey("user.id"), nullable=True)
    previous_assignment_group_id = Column(UUID(as_uuid=True), ForeignKey("assignment_groups.id"), nullable=True)
    previous_assigned_group_name = Column(String, nullable=True)
    current_owner = Column(String, nullable=True)

    # Dynamic Application-Agnostic Integration Platform Fields
    integration_id = Column(UUID(as_uuid=True), ForeignKey("integrations.id", ondelete="SET NULL"), nullable=True, index=True)
    external_reference_id = Column(String, nullable=True, index=True)
    idempotency_key = Column(String, nullable=True, index=True)
    correlation_id = Column(String, nullable=True, index=True)

    # Resolution & Closure
    resolved_by = Column(UUID(as_uuid=True), ForeignKey("user.id"), nullable=True)
    resolved_at = Column(DateTime, nullable=True)
    closed_by = Column(UUID(as_uuid=True), ForeignKey("user.id"), nullable=True)
    closed_at = Column(DateTime, nullable=True)
    resolution_summary = Column(Text, nullable=True)
    resolution_code = Column(String, nullable=True)
    root_cause = Column(Text, nullable=True)
    time_spent = Column(Integer, default=0) # in minutes
    
    # Relationships
    assignment_group = relationship("AssignmentGroup", back_populates="tickets", foreign_keys=[assignment_group_id])
    previous_assignment_group = relationship("AssignmentGroup", foreign_keys=[previous_assignment_group_id])
    assigned_to = relationship("User", foreign_keys=[assigned_to_id])
    requester = relationship("User", foreign_keys=[requester_id])
    created_by_user = relationship("User", foreign_keys=[created_by_user_id])
    requested_for_user = relationship("User", foreign_keys=[requested_for_user_id])
    resolver = relationship("User", foreign_keys=[resolved_by])
    closer = relationship("User", foreign_keys=[closed_by])
    integration = relationship("Integration", foreign_keys=[integration_id])
    site = relationship("Site", foreign_keys=[site_id])
    work_notes = relationship("WorkNote", back_populates="ticket", cascade="all, delete-orphan")
    comments = relationship("CustomerComment", back_populates="ticket", cascade="all, delete-orphan")
    attachments = relationship("TicketAttachment", back_populates="ticket", cascade="all, delete-orphan")
    timeline_entries = relationship("TicketTimeline", back_populates="ticket", cascade="all, delete-orphan", order_by="desc(TicketTimeline.created_at)")
    problem_links = relationship("ProblemIncident", back_populates="incident", cascade="all, delete-orphan")
    workaround_executions = relationship("IncidentWorkaroundExecution", back_populates="incident", cascade="all, delete-orphan")
    correlations = relationship("IntegrationCorrelation", back_populates="incident", cascade="all, delete-orphan")

class WorkNote(Base, TenantMixin):
    """Internal Work Notes — Visible ONLY to Admin, L1 Agent, L2 Engineer"""
    ticket_id = Column(UUID(as_uuid=True), ForeignKey("ticket.id", ondelete="CASCADE"), nullable=False)
    content = Column(Text, nullable=False)
    is_public = Column(Boolean, default=False) # Always False for internal notes
    
    ticket = relationship("Ticket", back_populates="work_notes")
    author = relationship("User", foreign_keys="WorkNote.created_by", primaryjoin="WorkNote.created_by == User.id")
    attachments = relationship("TicketAttachment", back_populates="work_note", cascade="all, delete-orphan")

class CustomerComment(Base, TenantMixin):
    """Customer Discussion Thread — Visible to User, L1, L2, Admin"""
    __tablename__ = "customer_comments"
    
    ticket_id = Column(UUID(as_uuid=True), ForeignKey("ticket.id", ondelete="CASCADE"), nullable=False, index=True)
    content = Column(Text, nullable=False)
    
    ticket = relationship("Ticket", back_populates="comments")
    author = relationship("User", foreign_keys="CustomerComment.created_by", primaryjoin="CustomerComment.created_by == User.id")
    attachments = relationship("TicketAttachment", back_populates="comment", cascade="all, delete-orphan")
