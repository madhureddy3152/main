from sqlalchemy import Column, String, Boolean
from app.db.base_class import Base
from app.models.mixins import TenantMixin

class NotificationMatrixConfig(Base, TenantMixin):
    __tablename__ = "notification_matrix_configs"

    role = Column(String, nullable=False, index=True)         # 'requester', 'agent', 'manager', 'admin'
    event_type = Column(String, nullable=False, index=True)   # e.g., 'INCIDENT_CREATED', 'SLA_BREACHED'
    email_enabled = Column(Boolean, default=True)
    in_app_enabled = Column(Boolean, default=True)
    is_mandatory = Column(Boolean, default=False)             # If True, rule cannot be disabled by user
