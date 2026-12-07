from sqlalchemy import Column, String, Integer, DateTime, ForeignKey, UniqueConstraint
from sqlalchemy.dialects.postgresql import UUID
from datetime import datetime
import uuid

from app.db.base_class import Base

class IncidentCounter(Base):
    __tablename__ = "incident_counters"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    msp_id = Column(UUID(as_uuid=True), ForeignKey("msp.id", ondelete="CASCADE"), nullable=False, index=True)
    ticket_type = Column(String, nullable=False, default="incident", index=True)
    last_number = Column(Integer, nullable=False, default=0)
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    __table_args__ = (
        UniqueConstraint("msp_id", "ticket_type", name="uq_incident_counter_msp_type"),
    )
