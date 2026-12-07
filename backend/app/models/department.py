from sqlalchemy import Column, String, Boolean, ForeignKey
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import relationship
from app.db.base_class import Base

class Department(Base):
    __tablename__ = "department"

    msp_id = Column(UUID(as_uuid=True), ForeignKey("msp.id", ondelete="CASCADE"), nullable=False, index=True)
    customer_id = Column(UUID(as_uuid=True), ForeignKey("customer.id", ondelete="CASCADE"), nullable=False, index=True)
    name = Column(String, index=True, nullable=False)
    code = Column(String, nullable=True)
    manager_id = Column(UUID(as_uuid=True), ForeignKey("user.id"), nullable=True)
    is_active = Column(Boolean, default=True)

    customer = relationship("Customer", foreign_keys=[customer_id])
    manager = relationship("User", foreign_keys=[manager_id])
