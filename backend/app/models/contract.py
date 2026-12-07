from sqlalchemy import Column, String, Boolean, ForeignKey, DateTime, Text, Integer
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import relationship
from app.db.base_class import Base

class Contract(Base):
    __tablename__ = "contract"

    msp_id = Column(UUID(as_uuid=True), ForeignKey("msp.id", ondelete="CASCADE"), nullable=False, index=True)
    customer_id = Column(UUID(as_uuid=True), ForeignKey("customer.id", ondelete="CASCADE"), nullable=False, index=True)
    contract_name = Column(String, nullable=False)
    contract_number = Column(String, unique=True, index=True, nullable=False)
    contract_type = Column(String, default="Standard") # "Gold", "Silver", "Bronze", "Custom"
    start_date = Column(DateTime, nullable=True)
    end_date = Column(DateTime, nullable=True)
    sla_template_name = Column(String, default="Gold")
    response_hours_json = Column(Text, nullable=True)
    resolution_hours_json = Column(Text, nullable=True)
    is_active = Column(Boolean, default=True)

    customer = relationship("Customer", foreign_keys=[customer_id])

class SLAContract(Base):
    __tablename__ = "sla_contract"

    msp_id = Column(UUID(as_uuid=True), ForeignKey("msp.id", ondelete="CASCADE"), nullable=False, index=True)
    customer_id = Column(UUID(as_uuid=True), ForeignKey("customer.id", ondelete="CASCADE"), nullable=False, index=True)
    contract_id = Column(UUID(as_uuid=True), ForeignKey("contract.id", ondelete="CASCADE"), nullable=True, index=True)
    policy_name = Column(String, nullable=False)
    priority = Column(String, nullable=False) # "P1 - Critical", "P2 - High", etc.
    response_mins = Column(Integer, nullable=False, default=60)
    resolution_mins = Column(Integer, nullable=False, default=480)
    is_active = Column(Boolean, default=True)
