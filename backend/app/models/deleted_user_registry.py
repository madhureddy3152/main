import uuid
from datetime import datetime
from sqlalchemy import Column, String, Boolean, DateTime, ForeignKey, Index
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import relationship
from app.db.base_class import Base

class DeletedUserRegistry(Base):
    """
    Durable ITSM-specific Deletion Registry (Tombstone).
    
    Identifies deleted ITSM memberships by stable Workspace user ID, email,
    and exact tenant scope (MSP / Customer).
    
    Prevents automatic recreation or reprovisioning of deleted users via Workspace SSO,
    without modifying the central Workspace identity provider or affecting other applications.
    """
    __tablename__ = "itsm_deleted_user_registry"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4, index=True)
    workspace_user_id = Column(String, index=True, nullable=True)
    email = Column(String, index=True, nullable=False)
    msp_id = Column(UUID(as_uuid=True), ForeignKey("msp.id", ondelete="CASCADE"), nullable=False, index=True)
    customer_id = Column(UUID(as_uuid=True), ForeignKey("customer.id", ondelete="CASCADE"), nullable=True, index=True)
    deleted_user_id = Column(UUID(as_uuid=True), nullable=True)
    deleted_by_id = Column(UUID(as_uuid=True), nullable=True)
    deleted_by_email = Column(String, nullable=True)
    deleted_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    reason = Column(String, nullable=True, default="Admin deletion")
    is_active = Column(Boolean, default=True, nullable=False) # True = deletion restriction active

    # Relationships
    msp = relationship("MSP", foreign_keys=[msp_id], lazy="joined")
    customer = relationship("Customer", foreign_keys=[customer_id], lazy="joined")

    __table_args__ = (
        Index("ix_dur_email_msp_cust", "email", "msp_id", "customer_id"),
        Index("ix_dur_ws_uid_msp_cust", "workspace_user_id", "msp_id", "customer_id"),
    )
