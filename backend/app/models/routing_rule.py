import uuid
import json
from datetime import datetime
from sqlalchemy import Column, String, Boolean, Integer, DateTime, ForeignKey, Text
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import relationship
from app.db.base_class import Base
from app.models.mixins import TenantMixin

class AssignmentRoutingRule(Base, TenantMixin):
    __tablename__ = "assignment_routing_rule"

    rule_name = Column(String(255), nullable=False)
    priority_order = Column(Integer, nullable=False, default=1)
    is_active = Column(Boolean, nullable=False, default=True)
    # owner_type: "MSP" (MSP-defined routing rules) vs "CUSTOMER" (Customer-defined internal routing rules)
    owner_type = Column(String(50), nullable=False, default="MSP", server_default="MSP")
    # module_type: "incident" vs "problem" — keeps incident and problem routing completely separate
    module_type = Column(String(50), nullable=False, default="incident", server_default="incident")
    problem_type = Column(String(50), nullable=True, default="*", server_default="*")


    # Match Criteria (wildcard '*' matches any value; supports multi-value comma-separated strings)
    incident_source = Column(String(50), nullable=True, default="*", server_default="*")
    category_name = Column(Text, nullable=False, default="*")
    subcategory_name = Column(Text, nullable=False, default="*")
    priority = Column(Text, nullable=True, default="*")
    impact = Column(Text, nullable=True, default="*")
    urgency = Column(Text, nullable=True, default="*")
    site_name = Column(Text, nullable=True, default="*")
    department = Column(Text, nullable=True, default="*")
    asset_type = Column(Text, nullable=True, default="*")
    business_service = Column(Text, nullable=True, default="*")
    is_vip_user = Column(Boolean, nullable=True, default=None)
    organization_id = Column(UUID(as_uuid=True), ForeignKey("organization.id"), nullable=True)
    customer_id = Column(UUID(as_uuid=True), ForeignKey("customer.id"), nullable=True)
    customer_name = Column(Text, nullable=True, default="*")

    # Action Target — primary (first) group FK for backward compat
    target_assignment_group_id = Column(UUID(as_uuid=True), ForeignKey("assignment_groups.id"), nullable=False)
    target_assignment_group_name = Column(String(255), nullable=False)

    # Multi-group support — stores JSON array of {id, name} objects
    # e.g. '[{"id": "uuid1", "name": "L1 Service Desk"}, {"id": "uuid2", "name": "L2 Network"}]'
    target_groups_json = Column(Text, nullable=True)

    enable_auto_assignment = Column(Boolean, nullable=False, default=True)
    assignment_strategy = Column(String(100), nullable=False, default="group_queue")

    # Creator FK
    created_by_id = Column(UUID(as_uuid=True), ForeignKey("user.id"), nullable=True)

    # Relationships
    target_group = relationship("AssignmentGroup", foreign_keys=[target_assignment_group_id])
    created_by_user = relationship("User", foreign_keys=[created_by_id])

    @property
    def target_groups(self):
        """Returns list of {id, name} dicts for all target groups."""
        if self.target_groups_json:
            try:
                return json.loads(self.target_groups_json)
            except Exception:
                pass
        # Fallback: single group from primary FK columns
        return [{"id": str(self.target_assignment_group_id), "name": self.target_assignment_group_name}]


class RoutingRuleAuditLog(Base):
    __tablename__ = "routing_rule_audit_log"

    rule_id = Column(UUID(as_uuid=True), nullable=True)
    rule_name = Column(String(255), nullable=False)
    action_type = Column(String(50), nullable=False)  # CREATE, UPDATE, DELETE, REORDER, TOGGLE_ACTIVE
    changed_by_id = Column(UUID(as_uuid=True), ForeignKey("user.id"), nullable=True)
    changed_by_name = Column(String(255), nullable=False, default="System Admin")
    changes_json = Column(Text, nullable=True)
    timestamp = Column(DateTime, default=datetime.utcnow, nullable=False)
    msp_id = Column(UUID(as_uuid=True), ForeignKey("msp.id"), nullable=True)
    customer_id = Column(UUID(as_uuid=True), ForeignKey("customer.id"), nullable=True)

    changed_by_user = relationship("User", foreign_keys=[changed_by_id])
