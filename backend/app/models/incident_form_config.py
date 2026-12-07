import uuid
import json
from datetime import datetime
from sqlalchemy import Column, String, Boolean, Integer, DateTime, Text, Float
from sqlalchemy.dialects.postgresql import UUID
from app.db.base_class import Base
from app.models.mixins import TenantMixin


class IncidentFormField(Base, TenantMixin):
    """
    Stores configuration for every field on the Create Incident form.
    Multi-tenant scoped per MSP and Organization.
    """
    __tablename__ = "incident_form_field"

    field_name = Column(String(100), nullable=False)   # e.g. "title", "category"
    field_label = Column(String(255), nullable=False)                # Display label
    field_type = Column(String(50), nullable=False, default="text")  # text|textarea|select|email|file|date|user_search|calculated
    section = Column(String(100), nullable=True, default="general")  # section grouping

    display_order = Column(Integer, nullable=False, default=99)
    is_visible = Column(Boolean, nullable=False, default=True)
    is_required = Column(Boolean, nullable=False, default=False)
    is_read_only = Column(Boolean, nullable=False, default=False)
    is_active = Column(Boolean, nullable=False, default=True)

    default_value = Column(String(500), nullable=True)
    placeholder = Column(String(500), nullable=True)
    help_text = Column(Text, nullable=True)
    width = Column(String(20), nullable=False, default="full")       # full|half|third

    max_length = Column(Integer, nullable=True)
    min_length = Column(Integer, nullable=True)

    # JSON array of roles that can see this field e.g. '["admin","agent","user"]'
    # null = all roles
    options_json = Column(Text, nullable=True)                      # JSON array of select options e.g. ["Option A", "Option B"]
    is_custom = Column(Boolean, nullable=False, default=False)       # True if created dynamically by admin

    editable_after_creation = Column(Boolean, nullable=False, default=True)

    @property
    def options(self):
        if self.options_json:
            try:
                return json.loads(self.options_json)
            except Exception:
                pass
        return []

    @property
    def role_visibility_list(self):
        if self.role_visibility:
            try:
                return json.loads(self.role_visibility)
            except Exception:
                pass
        return None  # None = all roles


class IncidentConditionalRule(Base, TenantMixin):
    """
    Controls show/hide/require of a target field based on another field's value.
    Example: IF reported_for = 'customer' THEN show customer_name
    """
    __tablename__ = "incident_conditional_rule"

    rule_name = Column(String(255), nullable=False, default="")
    trigger_field = Column(String(100), nullable=False)   # field_name of the trigger
    trigger_value = Column(String(255), nullable=False)   # value that triggers the rule
    target_field = Column(String(100), nullable=False)    # field_name to show/hide/require
    action = Column(String(20), nullable=False, default="show")  # show|hide|require|optional
    priority_order = Column(Integer, nullable=False, default=1)
    is_active = Column(Boolean, nullable=False, default=True)


class IncidentPriorityMatrix(Base, TenantMixin):
    """
    Admin-configurable Impact × Urgency → Priority matrix.
    9 rows: High/Medium/Low × High/Medium/Low
    """
    __tablename__ = "incident_priority_matrix"

    impact = Column(String(20), nullable=False)    # High|Medium|Low
    urgency = Column(String(20), nullable=False)   # High|Medium|Low
    priority = Column(String(30), nullable=False)  # P1 - Critical | P2 - High | P3 - Moderate | P4 - Low
    priority_code = Column(String(5), nullable=False, default="P4")  # P1|P2|P3|P4
    color = Column(String(20), nullable=True, default="gray")        # red|orange|yellow|gray


class IncidentReportedForOption(Base, TenantMixin):
    """
    Controls which 'Reported For' options appear on the Create Incident form.
    """
    __tablename__ = "incident_reported_for_option"

    option_key = Column(String(50), nullable=False)  # myself|another_employee|customer
    option_label = Column(String(100), nullable=False)
    option_icon = Column(String(50), nullable=True)               # lucide icon name
    is_active = Column(Boolean, nullable=False, default=True)
    display_order = Column(Integer, nullable=False, default=1)
    role_visibility = Column(Text, nullable=True)                 # JSON array or null=all
