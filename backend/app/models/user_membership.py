from sqlalchemy import Column, String, Boolean, ForeignKey, UniqueConstraint
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import relationship
from app.db.base_class import Base

class UserMembership(Base):
    __tablename__ = "user_memberships"

    workspace_user_id = Column(String, index=True, nullable=False)
    user_id = Column(UUID(as_uuid=True), ForeignKey("user.id", ondelete="CASCADE"), nullable=True, index=True)
    msp_id = Column(UUID(as_uuid=True), ForeignKey("msp.id", ondelete="CASCADE"), nullable=False, index=True)
    customer_id = Column(UUID(as_uuid=True), ForeignKey("customer.id", ondelete="CASCADE"), nullable=True, index=True)
    role = Column(String, nullable=True, default=None)
    status = Column(String, nullable=False, default="ACTIVE")
    is_active = Column(Boolean, default=True)

    # Relationships
    user = relationship("User", foreign_keys=[user_id], lazy="joined")
    msp = relationship("MSP", foreign_keys=[msp_id], lazy="joined")
    customer = relationship("Customer", foreign_keys=[customer_id], lazy="joined")

    __table_args__ = (
        UniqueConstraint("workspace_user_id", "msp_id", "customer_id", name="uq_workspace_user_tenant_customer"),
    )
