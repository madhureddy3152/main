from sqlalchemy import Column, String, Boolean, Integer, UniqueConstraint, ForeignKey
from sqlalchemy.dialects.postgresql import UUID
from app.db.base_class import Base

class MSP(Base):
    __tablename__ = "msp"

    name = Column(String, index=True, nullable=False)
    code = Column(String, unique=True, index=True, nullable=False)
    # slug: URL-safe lowercase identifier used as subdomain  e.g. "xevyte"
    slug = Column(String, unique=True, index=True, nullable=True)
    # subdomain: ITSM-side subdomain (company identifier)  e.g. "xevyte"
    subdomain = Column(String, unique=True, index=True, nullable=True)
    # workspace_subdomain: The actual Workspace tenant subdomain (e.g. "yahoo" from yahoo.workspacetest.scaloz.com)
    # This may differ from the ITSM company subdomain/code and is resolved dynamically from the request host.
    workspace_subdomain = Column(String, index=True, nullable=True)
    domain = Column(String, unique=True, index=True, nullable=False)
    license_tier = Column(String, default="enterprise")  # "starter", "professional", "enterprise"
    max_customers = Column(Integer, nullable=True, default=None)
    is_active = Column(Boolean, default=True)
    # status: "active", "inactive", "suspended"
    status = Column(String, default="active", nullable=False, server_default="active")

    # MSP Internal SLA Configuration
    internal_sla_id = Column(UUID(as_uuid=True), ForeignKey("sla.id", ondelete="SET NULL"), nullable=True)
    internal_sla_tier = Column(String, nullable=True)  # e.g. "MSP-Internal-Standard", "Enterprise SLA", "None"

