from sqlalchemy import Column, ForeignKey
from sqlalchemy.orm import declared_attr
from sqlalchemy.dialects.postgresql import UUID

class TenantMixin:
    @declared_attr
    def msp_id(cls):
        return Column(UUID(as_uuid=True), ForeignKey("msp.id", ondelete="SET NULL"), nullable=True, index=True)

    @declared_attr
    def customer_id(cls):
        return Column(UUID(as_uuid=True), ForeignKey("customer.id", ondelete="SET NULL"), nullable=True, index=True)

    @declared_attr
    def organization_id(cls):
        # Kept for 100% backward compatibility
        return Column(UUID(as_uuid=True), ForeignKey("organization.id", ondelete="SET NULL"), nullable=True, index=True)

