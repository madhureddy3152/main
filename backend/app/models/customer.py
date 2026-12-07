from sqlalchemy import Column, String, Boolean, ForeignKey, Text, UniqueConstraint
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import relationship
from app.db.base_class import Base

class Customer(Base):
    __tablename__ = "customer"

    __table_args__ = (
        # Customer slugs are unique within an MSP (not globally)
        UniqueConstraint("msp_id", "slug", name="uq_customer_msp_slug"),
    )

    msp_id = Column(UUID(as_uuid=True), ForeignKey("msp.id", ondelete="CASCADE"), nullable=False, index=True)
    name = Column(String, index=True, nullable=False)
    code = Column(String, index=True, nullable=False)
    # slug: URL-safe lowercase identifier used as path prefix e.g. "accenture"
    slug = Column(String, index=True, nullable=True)
    domain = Column(String, index=True, nullable=True)
    contact_email = Column(String, nullable=True)
    branding_json = Column(Text, nullable=True)
    is_active = Column(Boolean, default=True)
    # status: "active", "inactive", "suspended", "onboarding"
    status = Column(String, default="active", nullable=False, server_default="active")
    support_team_available = Column(Boolean, default=True, nullable=True)

    primary_group_id = Column(UUID(as_uuid=True), ForeignKey("assignment_groups.id", ondelete="SET NULL"), nullable=True)
    backup_group_id = Column(UUID(as_uuid=True), ForeignKey("assignment_groups.id", ondelete="SET NULL"), nullable=True)
    escalation_group_id = Column(UUID(as_uuid=True), ForeignKey("assignment_groups.id", ondelete="SET NULL"), nullable=True)
    assignment_strategy = Column(String, default="Manual Claim", nullable=True)  # "Manual Claim", "Round Robin", "Least Loaded", "Skill Based", "Manual Assignment", "Capacity Based"
    csm_id = Column(UUID(as_uuid=True), ForeignKey("user.id", ondelete="SET NULL"), nullable=True)  # Customer Success Manager
    business_hours = Column(String, default="24x7 Coverage", nullable=True)
    sla_contract = Column(String, nullable=True)
    contract_tier = Column(String, default="Premium Support", nullable=True)  # "Standard Support", "Premium Support", "Dedicated Support"
    dedicated_engineer_ids = Column(Text, nullable=True)  # JSON array string of user IDs

    msp = relationship("MSP", foreign_keys=[msp_id])
    primary_group = relationship("AssignmentGroup", foreign_keys=[primary_group_id])
    backup_group = relationship("AssignmentGroup", foreign_keys=[backup_group_id])
    escalation_group = relationship("AssignmentGroup", foreign_keys=[escalation_group_id])
    csm = relationship("User", foreign_keys=[csm_id])


from sqlalchemy import event

@event.listens_for(Customer, "before_delete")
def before_customer_delete(mapper, connection, target):
    from app.models.user import User
    # Automatically deactivate and soft-delete all customer employees before customer is deleted
    # and lock user_type to 'customer' so they can never be orphaned or treated as MSP internal staff
    connection.execute(
        User.__table__.update()
        .where(User.customer_id == target.id)
        .values(
            is_active=False,
            is_deleted=True,
            activation_status="Disabled",
            user_type="customer"
        )
    )

