from sqlalchemy import Column, String, Boolean, ForeignKey, DateTime, JSON
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import relationship
from app.db.base_class import Base
from app.models.mixins import TenantMixin
from app.models.site import Site  # Ensures Site is registered with SQLAlchemy mapper

class User(Base, TenantMixin):
    workspace_user_id = Column(String, index=True, nullable=True)
    email = Column(String, unique=True, index=True, nullable=False)
    hashed_password = Column(String, nullable=True)
    full_name = Column(String, index=True)
    user_type = Column(String, default="msp", nullable=False, server_default="msp") # "msp", "customer"
    is_active = Column(Boolean, default=True)
    is_superuser = Column(Boolean, default=False)
    is_primary_admin = Column(Boolean, default=False, server_default="false")
    role = Column(String, nullable=True, default=None) # "admin", "agent", "user", None
    module_roles = Column(JSON, default=list, nullable=True) # e.g. ["incident_agent_l2", "problem_agent_l2"]

    # Enterprise Requester Profile Fields
    employee_id = Column(String, index=True, nullable=True)
    phone_number = Column(String, nullable=True)
    department = Column(String, nullable=True)
    department_id = Column(UUID(as_uuid=True), ForeignKey("department.id"), nullable=True)
    site_id = Column(UUID(as_uuid=True), ForeignKey("site.id"), nullable=True)
    job_title = Column(String, nullable=True)
    manager_id = Column(UUID(as_uuid=True), ForeignKey("user.id"), nullable=True)
    reports_to_user_id = Column(UUID(as_uuid=True), ForeignKey("user.id"), nullable=True)
    assignment_group_id = Column(UUID(as_uuid=True), ForeignKey("assignment_groups.id"), nullable=True)
    problem_assignment_group_id = Column(UUID(as_uuid=True), ForeignKey("assignment_groups.id"), nullable=True)
    last_login = Column(DateTime, nullable=True)
    last_login_at = Column(DateTime, nullable=True)
    must_change_password = Column(Boolean, default=False)
    password_changed_at = Column(DateTime, nullable=True)
    temp_password_created_at = Column(DateTime, nullable=True)
    temp_password_expires_at = Column(DateTime, nullable=True)
    notifications_enabled = Column(Boolean, default=True, server_default="true")
    email_notifications_enabled = Column(Boolean, default=True, server_default="true")
    in_app_notifications_enabled = Column(Boolean, default=True, server_default="true")
    notification_mode = Column(String, default="all", server_default="all") # "all", "email_only", "in_app_only", "none"

    # Customer Onboarding & Account Activation Fields
    activation_token = Column(String, index=True, nullable=True)
    activation_token_expires_at = Column(DateTime, nullable=True)
    activation_status = Column(String, default="Pending Activation", server_default="Pending Activation") # "Pending Activation", "Active", "Expired", "Disabled"

    # Scaloz Workspace Reverse Provisioning Metadata
    workspace_sync_status = Column(String, default="PENDING", nullable=True) # "PENDING", "SUCCESS", "FAILED", "NOT_REQUIRED"
    workspace_sync_error = Column(String, nullable=True)
    workspace_provisioned_at = Column(DateTime, nullable=True)

    # Relationships
    site = relationship("Site", foreign_keys=[site_id], lazy="joined")
    organization = relationship("Organization", foreign_keys="User.organization_id", lazy="joined")
    customer = relationship("Customer", foreign_keys="User.customer_id", lazy="joined")
    msp = relationship("MSP", foreign_keys="User.msp_id", lazy="joined")
    manager = relationship("User", remote_side="User.id", foreign_keys=[manager_id])
    reports_to_user = relationship("User", remote_side="User.id", foreign_keys=[reports_to_user_id])
    assignment_group = relationship("AssignmentGroup", foreign_keys=[assignment_group_id], lazy="joined")
    problem_assignment_group = relationship("AssignmentGroup", foreign_keys=[problem_assignment_group_id], lazy="joined")
    group_memberships = relationship("GroupMember", back_populates="user", cascade="all, delete-orphan")
    managed_group_memberships = relationship("GroupManager", back_populates="manager", cascade="all, delete-orphan")



