import uuid
from datetime import datetime
from typing import Optional, List, Dict, Any
from sqlalchemy import Column, String, Text, Boolean, Integer, Float, ForeignKey, DateTime, JSON, UniqueConstraint, Index
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import relationship

from app.db.base_class import Base
from app.models.mixins import TenantMixin


class Integration(Base, TenantMixin):
    """
    Dynamic, application-agnostic Integration registry.
    Applications are data (configuration), never hardcoded code paths.
    """
    __tablename__ = "integrations"

    __table_args__ = (
        Index("ix_integrations_msp_status", "msp_id", "status", "is_deleted"),
        Index("ix_integrations_cust_status", "customer_id", "status", "is_deleted"),
    )

    name = Column(String(255), nullable=False, index=True)
    integration_type = Column(String(100), nullable=False, default="custom", index=True)  # e.g. hr, monitoring, cicd, crm, chat, custom
    status = Column(String(50), nullable=False, default="active", index=True)  # active, inactive, draft
    description = Column(Text, nullable=True)
    owner = Column(String(255), nullable=True)

    # Defaults for incident creation
    default_assignment_group_id = Column(UUID(as_uuid=True), ForeignKey("assignment_groups.id", ondelete="SET NULL"), nullable=True)
    default_category = Column(String(100), nullable=True)
    default_subcategory = Column(String(100), nullable=True)
    default_ticket_type = Column(String(50), nullable=False, default="incident")  # incident, service_request
    default_priority = Column(String(50), nullable=True)  # e.g. P1 - Critical, P2 - High, P3 - Moderate, P4 - Low
    default_impact = Column(String(50), nullable=True)    # High, Medium, Low
    default_urgency = Column(String(50), nullable=True)   # High, Medium, Low
    source_name = Column(String(100), nullable=True)      # Populated into Ticket.source, defaults to integration name

    # Capabilities & Access Scopes (e.g. ["incidents:create", "incidents:read", "incidents:update"])
    scopes = Column(JSON, nullable=False, default=lambda: ["incidents:create", "incidents:read"])

    # Declarative Field Mapping Configuration (JSONPath, templates, value maps, conditional rules)
    mapping_config = Column(JSON, nullable=False, default=dict)

    # Idempotency & Deduplication Configuration (key source, path, header, duplicate handling)
    dedupe_config = Column(JSON, nullable=False, default=dict)

    # Inbound HMAC Signature Verification (optional per integration)
    hmac_config = Column(JSON, nullable=False, default=dict)

    # Relationships
    credentials = relationship("IntegrationCredential", back_populates="integration", cascade="all, delete-orphan")
    event_logs = relationship("IntegrationEventLog", back_populates="integration", cascade="all, delete-orphan")
    default_assignment_group = relationship("AssignmentGroup", foreign_keys=[default_assignment_group_id])


class IntegrationCredential(Base, TenantMixin):
    """
    Scoped machine credentials (API Keys) bound to an Integration.
    Raw keys are displayed ONCE upon creation and stored hashed.
    """
    __tablename__ = "integration_credentials"

    __table_args__ = (
        Index("ix_int_cred_prefix_revoked", "key_prefix", "is_revoked"),
    )

    integration_id = Column(UUID(as_uuid=True), ForeignKey("integrations.id", ondelete="CASCADE"), nullable=False, index=True)
    name = Column(String(255), nullable=False)  # e.g. "HR System Prod Ingestion"
    key_prefix = Column(String(32), nullable=False, index=True)  # e.g. "itsm_live_a1b2c3d4"
    client_id = Column(String(64), nullable=True, index=True)  # Public Client ID for OAuth2 Client Credentials
    hashed_secret = Column(String(255), nullable=False)  # Secure hash of full token / client_secret

    # Scopes granted to this credential (subset of integration scopes)
    scopes = Column(JSON, nullable=False, default=lambda: ["incidents:create"])
    rate_limit_per_minute = Column(Integer, nullable=False, default=120)

    # Lifecycle & Revocation
    expires_at = Column(DateTime, nullable=True)
    is_revoked = Column(Boolean, nullable=False, default=False, index=True)
    revoked_at = Column(DateTime, nullable=True)
    last_used_at = Column(DateTime, nullable=True)

    # Relationships
    integration = relationship("Integration", back_populates="credentials")


class IntegrationEventLog(Base, TenantMixin):
    """
    Detailed audit log for every inbound event processed by the integration platform.
    Never stores plain-text authorization secrets.
    """
    __tablename__ = "integration_event_logs"

    __table_args__ = (
        Index("ix_int_log_int_status", "integration_id", "status", "created_at"),
        Index("ix_int_log_idempotency", "integration_id", "idempotency_key"),
    )

    integration_id = Column(UUID(as_uuid=True), ForeignKey("integrations.id", ondelete="SET NULL"), nullable=True, index=True)
    credential_id = Column(UUID(as_uuid=True), ForeignKey("integration_credentials.id", ondelete="SET NULL"), nullable=True, index=True)

    endpoint = Column(String(255), nullable=True)
    method = Column(String(10), nullable=True, default="POST")
    client_ip = Column(String(64), nullable=True)
    source_system = Column(String(100), nullable=True)
    external_id = Column(String(255), nullable=True)
    event_type = Column(String(100), nullable=True, default="EVENT")

    # Payloads & Diagnostics (sanitized)
    redacted_headers = Column(JSON, nullable=True)
    raw_payload = Column(JSON, nullable=True)
    mapped_result = Column(JSON, nullable=True)

    status = Column(String(50), nullable=False, index=True)  # success, duplicate_ignored, updated_existing, validation_failed, auth_failed, error, dry_run
    error_message = Column(Text, nullable=True)

    # Linked Ticket
    incident_id = Column(UUID(as_uuid=True), ForeignKey("ticket.id", ondelete="SET NULL"), nullable=True, index=True)
    incident_number = Column(String(50), nullable=True, index=True)
    idempotency_key = Column(String(255), nullable=True, index=True)

    # Correlation Identifiers
    external_event_id = Column(String(255), nullable=True, index=True)
    correlation_id = Column(String(255), nullable=True, index=True)
    application_name = Column(String(255), nullable=True)
    processed_at = Column(DateTime, nullable=True)

    duration_ms = Column(Float, nullable=False, default=0.0)

    # Relationships
    integration = relationship("Integration", back_populates="event_logs")
    credential = relationship("IntegrationCredential")
    incident = relationship("Ticket", foreign_keys=[incident_id])


class WebhookSubscription(Base, TenantMixin):
    """
    Outbound webhook subscription for broadcasting ITSM lifecycle events
    to external applications (HTTP POST callbacks).
    """
    __tablename__ = "webhook_subscriptions"

    __table_args__ = (
        Index("ix_wh_sub_msp_status", "msp_id", "is_active", "is_deleted"),
        Index("ix_wh_sub_cust_status", "customer_id", "is_active", "is_deleted"),
    )

    integration_id = Column(UUID(as_uuid=True), ForeignKey("integrations.id", ondelete="SET NULL"), nullable=True, index=True)
    name = Column(String(255), nullable=False)
    url = Column(String(1024), nullable=False)
    secret = Column(String(255), nullable=True)  # Secret key used for HMAC-SHA256 signature
    
    # Event types subscribed to, e.g. ["incident.created", "incident.updated", "incident.resolved", "incident.closed"]
    events = Column(JSON, nullable=False, default=lambda: ["incident.created", "incident.updated", "incident.resolved"])
    
    # Filters e.g. {"category": "Infrastructure", "priority": ["P1 - Critical"]}
    filters = Column(JSON, nullable=False, default=dict)
    
    # Custom headers to pass with every outbound dispatch e.g. {"X-Custom-Auth": "secret"}
    headers = Column(JSON, nullable=True, default=dict)

    is_active = Column(Boolean, nullable=False, default=True, index=True)
    retry_max_attempts = Column(Integer, nullable=False, default=5)

    # Relationships
    integration = relationship("Integration")
    deliveries = relationship("WebhookDeliveryLog", back_populates="subscription", cascade="all, delete-orphan", order_by="desc(WebhookDeliveryLog.created_at)")


class WebhookDeliveryLog(Base, TenantMixin):
    """
    Detailed audit log for every outbound webhook delivery attempt.
    Supports exponential backoff, retry counters, and dead-letter state.
    """
    __tablename__ = "webhook_delivery_logs"

    __table_args__ = (
        Index("ix_wh_del_sub_status", "subscription_id", "status", "created_at"),
        Index("ix_wh_del_event_id", "event_id"),
    )

    subscription_id = Column(UUID(as_uuid=True), ForeignKey("webhook_subscriptions.id", ondelete="CASCADE"), nullable=False, index=True)
    incident_id = Column(UUID(as_uuid=True), ForeignKey("ticket.id", ondelete="SET NULL"), nullable=True, index=True)
    integration_id = Column(UUID(as_uuid=True), ForeignKey("integrations.id", ondelete="SET NULL"), nullable=True, index=True)
    correlation_id = Column(String(255), nullable=True, index=True)
    external_event_id = Column(String(255), nullable=True, index=True)
    application_name = Column(String(255), nullable=True)

    event_type = Column(String(100), nullable=False, index=True)
    event_id = Column(String(64), nullable=False, index=True)  # Idempotency token for external consumers
    
    target_url = Column(String(1024), nullable=False)
    payload = Column(JSON, nullable=False)
    request_headers = Column(JSON, nullable=True)

    # Response diagnostics
    response_status_code = Column(Integer, nullable=True)
    response_body = Column(Text, nullable=True)
    error_message = Column(Text, nullable=True)
    duration_ms = Column(Float, nullable=False, default=0.0)

    # Retry & Delivery State (success, failed, retrying, dead_letter)
    status = Column(String(50), nullable=False, index=True)
    attempt = Column(Integer, nullable=False, default=1)
    max_attempts = Column(Integer, nullable=False, default=5)
    next_retry_at = Column(DateTime, nullable=True)
    delivered_at = Column(DateTime, nullable=True)

    # Relationships
    subscription = relationship("WebhookSubscription", back_populates="deliveries")
    incident = relationship("Ticket", foreign_keys=[incident_id])
    integration = relationship("Integration", foreign_keys=[integration_id])


class IntegrationCorrelation(Base, TenantMixin):
    """
    Maintains external application-to-ITSM incident relationships.
    Tracks connector, external event/record ID, ITSM incident, and correlation ID.
    Supports multiple external events associated with one ITSM incident.
    """
    __tablename__ = "integration_correlations"

    __table_args__ = (
        UniqueConstraint("integration_id", "external_record_id", "incident_id", name="uq_int_corr_record_incident"),
        Index("ix_int_corr_incident", "incident_id"),
        Index("ix_int_corr_correlation", "correlation_id"),
        Index("ix_int_corr_external_record", "integration_id", "external_record_id"),
        Index("ix_int_corr_tenant", "msp_id", "customer_id"),
    )

    integration_id = Column(UUID(as_uuid=True), ForeignKey("integrations.id", ondelete="CASCADE"), nullable=False, index=True)
    incident_id = Column(UUID(as_uuid=True), ForeignKey("ticket.id", ondelete="CASCADE"), nullable=False, index=True)
    external_record_id = Column(String(255), nullable=False, index=True)  # e.g. HIRE-1001, SEC-5001
    correlation_id = Column(String(255), nullable=False, index=True)      # e.g. CORR-90001
    external_app_id = Column(String(255), nullable=True, index=True)      # e.g. "Hire ATS", "Cybersecurity SOC"
    inbound_event_id = Column(UUID(as_uuid=True), ForeignKey("integration_event_logs.id", ondelete="SET NULL"), nullable=True, index=True)
    event_type = Column(String(100), nullable=True, default="inbound_event")
    metadata_payload = Column(JSON, nullable=True, default=dict)

    # Relationships
    integration = relationship("Integration")
    incident = relationship("Ticket", back_populates="correlations")
    inbound_event = relationship("IntegrationEventLog")



class IntegrationTemplate(Base, TenantMixin):
    """
    Pre-packaged or custom integration templates (data only, never code).
    Admins can pick, clone, or customize templates in the UI.
    """
    __tablename__ = "integration_templates"

    __table_args__ = (
        Index("ix_int_tmpl_type", "integration_type"),
    )

    name = Column(String(255), nullable=False, index=True)
    integration_type = Column(String(100), nullable=False, index=True)  # hr, monitoring, cicd, crm, chat, custom
    description = Column(Text, nullable=True)
    icon = Column(String(100), nullable=True)

    # Default blueprints
    default_mapping_config = Column(JSON, nullable=False, default=dict)
    default_dedupe_config = Column(JSON, nullable=False, default=dict)
    sample_payload = Column(JSON, nullable=False, default=dict)

    default_category = Column(String(100), nullable=True)
    default_subcategory = Column(String(100), nullable=True)
    default_ticket_type = Column(String(50), nullable=False, default="incident")
    default_priority = Column(String(50), nullable=True)
    source_name = Column(String(100), nullable=True)
    
    is_system = Column(Boolean, nullable=False, default=True)
