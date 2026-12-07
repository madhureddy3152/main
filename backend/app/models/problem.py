from sqlalchemy import Column, String, Boolean, ForeignKey, Text, Integer, DateTime, UniqueConstraint, Index, text, JSON
from sqlalchemy.orm import relationship
from sqlalchemy.dialects.postgresql import UUID
from datetime import datetime

from app.db.base_class import Base
from app.models.mixins import TenantMixin

class Problem(Base, TenantMixin):
    __tablename__ = "problems"

    problem_number = Column(String, index=True, nullable=False)
    title = Column(String, index=True, nullable=False)
    description = Column(Text, nullable=False)

    __table_args__ = (
        UniqueConstraint("msp_id", "problem_number", name="uq_problem_msp_problem_number"),
        Index("ix_problem_msp_status_del", "msp_id", "status", "is_deleted"),
        Index("ix_problem_msp_created_del", "msp_id", "is_deleted", text("created_at DESC")),
        Index("ix_problem_cust_status_del", "customer_id", "status", "is_deleted"),
        Index("ix_problem_cust_created_del", "customer_id", "is_deleted", text("created_at DESC")),
        Index("ix_problem_group_status_del", "assignment_group_id", "status", "is_deleted"),
        Index("ix_problem_assigned_status_del", "assigned_to_id", "status", "is_deleted"),
    )

    # Classification
    category = Column(String, index=True, nullable=False, default="General IT")
    subcategory = Column(String, index=True, nullable=True)
    problem_type = Column(String, index=True, nullable=False, default="Reactive") # "Reactive", "Proactive"
    source = Column(String, default="Manual") # "Manual", "Related Incidents", "Major Incident", "Monitoring/NMT", "Failed Change", "Proactive Investigation"
    affected_service = Column(String, nullable=True)
    configuration_item = Column(String, nullable=True)

    # Prioritization
    priority = Column(String, default="P3 - Moderate") # P1 - Critical, P2 - High, P3 - Moderate, P4 - Low
    impact = Column(String, default="Medium")
    urgency = Column(String, default="Medium")

    # Lifecycle State
    # Problem Workflow: New -> Assess -> RCA -> Fix in Progress -> Resolved -> Closed (Cancelled)
    status = Column(String, default="New", index=True)

    # Problem SLA Tracking (Assessment, RCA, Resolution)
    sla_id = Column(UUID(as_uuid=True), ForeignKey("sla.id", ondelete="SET NULL"), nullable=True)
    assessment_sla_start = Column(DateTime, nullable=True)
    assessment_sla_due = Column(DateTime, nullable=True)
    assessment_breached = Column(Boolean, default=False)
    assessment_completed_at = Column(DateTime, nullable=True)

    rca_sla_start = Column(DateTime, nullable=True)
    rca_sla_due = Column(DateTime, nullable=True)
    rca_breached = Column(Boolean, default=False)
    rca_completed_at = Column(DateTime, nullable=True)

    resolution_sla_start = Column(DateTime, nullable=True)
    resolution_sla_due = Column(DateTime, nullable=True)
    resolution_breached = Column(Boolean, default=False)

    sla_paused = Column(Boolean, default=False)
    sla_paused_at = Column(DateTime, nullable=True)
    total_paused_seconds = Column(Integer, default=0)
    pause_reason = Column(String, nullable=True)

    # Assignment & Ownership Model (Section 3)
    assignment_group_id = Column(UUID(as_uuid=True), ForeignKey("assignment_groups.id", ondelete="SET NULL"), nullable=True, index=True)
    assigned_group = Column(String, nullable=True)
    assigned_to_id = Column(UUID(as_uuid=True), ForeignKey("user.id", ondelete="SET NULL"), nullable=True, index=True)
    primary_technical_owner_id = Column(UUID(as_uuid=True), ForeignKey("user.id", ondelete="SET NULL"), nullable=True, index=True)
    problem_manager_id = Column(UUID(as_uuid=True), ForeignKey("user.id", ondelete="SET NULL"), nullable=True, index=True)
    work_mode = Column(String, default="Individual Resolution", nullable=False, index=True) # "Individual Resolution", "Delegated Resolution"
    target_resolution_date = Column(DateTime, nullable=True)

    # Investigation & Root Cause Analysis
    suspected_cause = Column(Text, nullable=True)
    root_cause = Column(Text, nullable=True)
    rca_category = Column(String, nullable=True) # Application, Database, Network, Infrastructure, Configuration, Integration, Security, Human Error, Third-Party Service, Other
    rca_status = Column(String, default="Not Started", nullable=False) # Not Started, Draft, Submitted for Review, Approved, Rejected
    rca_approved_by = Column(UUID(as_uuid=True), ForeignKey("user.id", ondelete="SET NULL"), nullable=True)
    rca_approved_at = Column(DateTime, nullable=True)
    rca_rejection_reason = Column(Text, nullable=True)
    contributing_factors = Column(Text, nullable=True)
    evidence_references = Column(Text, nullable=True)
    investigation_findings = Column(Text, nullable=True)
    investigation_owner_id = Column(UUID(as_uuid=True), ForeignKey("user.id", ondelete="SET NULL"), nullable=True)

    # Mandatory Investigation Approval Lifecycle
    investigation_approval_status = Column(String, default="Draft", nullable=False, index=True) # Draft, Pending Approval, Approved, Rework Required
    investigation_submitted_by = Column(UUID(as_uuid=True), ForeignKey("user.id", ondelete="SET NULL"), nullable=True)
    investigation_submitted_at = Column(DateTime, nullable=True)
    investigation_approved_by = Column(UUID(as_uuid=True), ForeignKey("user.id", ondelete="SET NULL"), nullable=True)
    investigation_approved_at = Column(DateTime, nullable=True)
    investigation_rejection_reason = Column(Text, nullable=True)
    investigation_review_comments = Column(Text, nullable=True)
    investigation_checklist = Column(JSON, nullable=True)
    investigation_summary = Column(Text, nullable=True)
    technical_findings = Column(Text, nullable=True)
    investigation_evidence = Column(Text, nullable=True)
    investigation_agent_comments = Column(Text, nullable=True)

    # Mandatory RCA Approval Lifecycle
    rca_approval_status = Column(String, default="Draft", nullable=False, index=True) # Draft, Pending Approval, Approved, Rework Required
    rca_submitted_by = Column(UUID(as_uuid=True), ForeignKey("user.id", ondelete="SET NULL"), nullable=True)
    rca_submitted_at = Column(DateTime, nullable=True)
    rca_review_comments = Column(Text, nullable=True)
    rca_title = Column(String, nullable=True)
    rca_description = Column(Text, nullable=True)
    technical_explanation = Column(Text, nullable=True)
    why_occurred = Column(Text, nullable=True)
    corrective_actions = Column(Text, nullable=True)
    preventive_actions = Column(Text, nullable=True)
    permanent_fix_recommendation = Column(Text, nullable=True)
    rca_evidence = Column(Text, nullable=True)

    # Workaround Management & Approval Lifecycle
    workaround_title = Column(String, nullable=True)
    workaround_available = Column(Boolean, default=False)
    workaround = Column(Text, nullable=True)
    workaround_instructions = Column(Text, nullable=True)
    workaround_prerequisites = Column(Text, nullable=True)
    workaround_risks = Column(Text, nullable=True)
    workaround_validation_evidence = Column(Text, nullable=True)
    workaround_rejection_reason = Column(Text, nullable=True)
    workaround_submitted_by = Column(UUID(as_uuid=True), ForeignKey("user.id", ondelete="SET NULL"), nullable=True)
    workaround_submitted_at = Column(DateTime, nullable=True)
    workaround_status = Column(String, default="Draft") # "Draft", "Pending Approval", "Approved", "Published", "Rejected", "Deprecated"
    workaround_reviewed_at = Column(DateTime, nullable=True)
    workaround_reviewed_by_id = Column(UUID(as_uuid=True), ForeignKey("user.id", ondelete="SET NULL"), nullable=True)
    workaround_published_at = Column(DateTime, nullable=True)
    workaround_published_by = Column(UUID(as_uuid=True), ForeignKey("user.id", ondelete="SET NULL"), nullable=True)
    is_known_error = Column(Boolean, default=False, index=True)
    known_error_details = Column(Text, nullable=True)
    known_error_approved_by = Column(UUID(as_uuid=True), ForeignKey("user.id", ondelete="SET NULL"), nullable=True)
    known_error_approved_at = Column(DateTime, nullable=True)
    known_error_rejection_reason = Column(Text, nullable=True)
    kb_article_id = Column(UUID(as_uuid=True), ForeignKey("knowledge_articles.id", ondelete="SET NULL"), nullable=True)

    # Related Changes
    related_change_number = Column(String, nullable=True)
    related_change_title = Column(String, nullable=True)
    related_change_status = Column(String, nullable=True)

    # Permanent Resolution, Fix Plan & Closure
    fix_status = Column(String, default="Pending", nullable=False) # Pending, Planned, Fix in Progress, Implemented, Verification Pending, Verified, Failed
    fix_owner_id = Column(UUID(as_uuid=True), ForeignKey("user.id", ondelete="SET NULL"), nullable=True)
    fix_plan = Column(Text, nullable=True)
    planned_start_date = Column(DateTime, nullable=True)
    planned_completion_date = Column(DateTime, nullable=True)
    actual_completion_date = Column(DateTime, nullable=True)
    permanent_fix_description = Column(Text, nullable=True)
    permanent_resolution = Column(Text, nullable=True)
    verification_result = Column(Text, nullable=True)
    resolution_code = Column(String, nullable=True) # Solved Permanently, Workaround Applied, Vendor Fix, Hardware Replaced, Configuration Changed
    resolution_notes = Column(Text, nullable=True)
    resolved_by = Column(UUID(as_uuid=True), ForeignKey("user.id", ondelete="SET NULL"), nullable=True)
    resolved_at = Column(DateTime, nullable=True)

    closure_reason = Column(String, nullable=True) # "Root Cause Eliminated", "Known Error Documented", "Duplicate Problem", "No Further Action Required", "Risk Accepted"
    closure_notes = Column(Text, nullable=True)
    closed_by = Column(UUID(as_uuid=True), ForeignKey("user.id", ondelete="SET NULL"), nullable=True)
    closed_at = Column(DateTime, nullable=True)
    hold_reason = Column(String, nullable=True)
    reopen_reason = Column(Text, nullable=True)

    # Duplicate Merging
    duplicate_of_id = Column(UUID(as_uuid=True), ForeignKey("problems.id", ondelete="SET NULL"), nullable=True)
    merged_at = Column(DateTime, nullable=True)
    merged_by_id = Column(UUID(as_uuid=True), ForeignKey("user.id", ondelete="SET NULL"), nullable=True)
    merged_reason = Column(Text, nullable=True)

    # Parent - Child Hierarchy
    parent_id = Column(UUID(as_uuid=True), ForeignKey("problems.id", ondelete="SET NULL"), nullable=True, index=True)
    is_parent = Column(Boolean, default=False, index=True)
    auto_resolve_children = Column(Boolean, default=False)
    verification_required = Column(Boolean, default=True)
    verification_status = Column(String, default="Not Required", nullable=True, index=True) # "Not Required", "Pending", "Verified", "Failed"
    verification_notes = Column(Text, nullable=True)
    verified_by_id = Column(UUID(as_uuid=True), ForeignKey("user.id", ondelete="SET NULL"), nullable=True)
    verified_at = Column(DateTime, nullable=True)

    # Problem Manager Ownership & Cross-Group Transfer History
    problem_manager_ownership_history = Column(JSON, nullable=True, default=list)
    transfer_history = Column(JSON, nullable=True, default=list)

    # Fast access customer metadata
    customer_name = Column(String, nullable=True, index=True)

    # Relationships
    linked_incidents = relationship("ProblemIncident", back_populates="problem", cascade="all, delete-orphan")
    timeline = relationship("ProblemTimeline", back_populates="problem", cascade="all, delete-orphan", order_by="ProblemTimeline.created_at.desc()")
    tasks = relationship("ProblemTask", back_populates="problem", cascade="all, delete-orphan", order_by="ProblemTask.created_at.desc()")
    work_notes = relationship("ProblemWorkNote", back_populates="problem", cascade="all, delete-orphan", order_by="ProblemWorkNote.created_at.desc()")
    assigned_to = relationship("User", foreign_keys=[assigned_to_id])
    primary_technical_owner = relationship("User", foreign_keys=[primary_technical_owner_id])
    assignment_group = relationship("AssignmentGroup", foreign_keys=[assignment_group_id])
    investigation_owner = relationship("User", foreign_keys=[investigation_owner_id])
    problem_manager = relationship("User", foreign_keys=[problem_manager_id])
    rca_approver = relationship("User", foreign_keys=[rca_approved_by])
    known_error_approver = relationship("User", foreign_keys=[known_error_approved_by])
    fix_owner = relationship("User", foreign_keys=[fix_owner_id])
    investigation_requests = relationship("ProblemInvestigationRequest", back_populates="linked_problem")
    workaround_executions = relationship("IncidentWorkaroundExecution", back_populates="problem", cascade="all, delete-orphan")
    known_errors = relationship("KnownError", back_populates="problem", cascade="all, delete-orphan")
    workaround_reviewed_by = relationship("User", foreign_keys=[workaround_reviewed_by_id])
    resolved_by_user = relationship("User", foreign_keys=[resolved_by])
    closed_by_user = relationship("User", foreign_keys=[closed_by])
    verified_by = relationship("User", foreign_keys=[verified_by_id])
    duplicate_of = relationship("Problem", remote_side="Problem.id", foreign_keys=[duplicate_of_id])
    merged_by = relationship("User", foreign_keys=[merged_by_id])

    investigation_submitter = relationship("User", foreign_keys=[investigation_submitted_by])
    investigation_approver = relationship("User", foreign_keys=[investigation_approved_by])
    rca_submitter = relationship("User", foreign_keys=[rca_submitted_by])
    workaround_submitter = relationship("User", foreign_keys=[workaround_submitted_by])
    workaround_publisher = relationship("User", foreign_keys=[workaround_published_by])
    approval_history = relationship("ProblemApprovalHistory", back_populates="problem", cascade="all, delete-orphan", order_by="ProblemApprovalHistory.created_at.desc()")

    parent = relationship("Problem", remote_side="Problem.id", foreign_keys=[parent_id], back_populates="children")
    children = relationship("Problem", foreign_keys=[parent_id], back_populates="parent")


class ProblemIncident(Base, TenantMixin):
    __tablename__ = "problem_incidents"

    problem_id = Column(UUID(as_uuid=True), ForeignKey("problems.id", ondelete="CASCADE"), nullable=False, index=True)
    incident_id = Column(UUID(as_uuid=True), ForeignKey("ticket.id", ondelete="CASCADE"), nullable=False, index=True)
    linked_by_id = Column(UUID(as_uuid=True), ForeignKey("user.id", ondelete="SET NULL"), nullable=True)

    __table_args__ = (
        UniqueConstraint("problem_id", "incident_id", name="uq_problem_incident_link"),
        Index("ix_problem_incident_problem_id", "problem_id"),
        Index("ix_problem_incident_incident_id", "incident_id"),
    )

    # Relationships
    problem = relationship("Problem", back_populates="linked_incidents")
    incident = relationship("Ticket", back_populates="problem_links")
    linked_by = relationship("User", foreign_keys=[linked_by_id])


class ProblemTimeline(Base, TenantMixin):
    __tablename__ = "problem_timelines"

    problem_id = Column(UUID(as_uuid=True), ForeignKey("problems.id", ondelete="CASCADE"), nullable=False, index=True)
    actor_id = Column(UUID(as_uuid=True), ForeignKey("user.id", ondelete="SET NULL"), nullable=True)
    action_type = Column(String, nullable=False) # created, status_changed, assigned, rca_updated, workaround_updated, known_error_marked, incident_linked, incident_unlinked, resolved, closed
    description = Column(Text, nullable=False)
    details = Column(JSON, nullable=True)

    # Relationships
    problem = relationship("Problem", back_populates="timeline")
    actor = relationship("User", foreign_keys=[actor_id])


class ProblemTask(Base, TenantMixin):
    __tablename__ = "problem_tasks"

    task_number = Column(String, index=True, nullable=False)
    problem_id = Column(UUID(as_uuid=True), ForeignKey("problems.id", ondelete="CASCADE"), nullable=False, index=True)
    title = Column(String, index=True, nullable=False)
    description = Column(Text, nullable=False)

    # Task Specialization & Templates (Section 9)
    # Types: application_investigation, database_investigation, network_investigation, rca, workaround, permanent_fix, fix_verification, general
    task_type = Column(String, default="application_investigation", nullable=False, index=True)
    task_instructions = Column(Text, nullable=True)
    task_data = Column(JSON, nullable=True) # Specialized observations e.g. logs, connection pool, query analysis, test scenario/results
    attachments = Column(JSON, nullable=True) # Technical evidence references or attachments

    # Lifecycle & Prioritization (Section 8)
    # Statuses: "New", "Accepted", "In Progress", "Pending Review", "Rework Required", "Completed", "Cancelled"
    status = Column(String, default="New", index=True, nullable=False)
    priority = Column(String, default="P3 - Moderate", nullable=False) # "P1 - Critical", "P2 - High", "P3 - Moderate", "P4 - Low"
    due_date = Column(DateTime, nullable=True)

    # Assignment
    assignment_group_id = Column(UUID(as_uuid=True), ForeignKey("assignment_groups.id", ondelete="SET NULL"), nullable=True, index=True)
    assigned_group = Column(String, nullable=True)
    assigned_to_id = Column(UUID(as_uuid=True), ForeignKey("user.id", ondelete="SET NULL"), nullable=True, index=True)
    assigned_by_id = Column(UUID(as_uuid=True), ForeignKey("user.id", ondelete="SET NULL"), nullable=True)

    # Work, Review & Completion
    work_notes = Column(Text, nullable=True)
    completion_notes = Column(Text, nullable=True)
    completed_by_id = Column(UUID(as_uuid=True), ForeignKey("user.id", ondelete="SET NULL"), nullable=True)
    completed_at = Column(DateTime, nullable=True)

    # Governance & Review Actions (Section 8)
    review_notes = Column(Text, nullable=True) # Comments on review or rework requested
    reviewed_by_id = Column(UUID(as_uuid=True), ForeignKey("user.id", ondelete="SET NULL"), nullable=True)
    reviewed_at = Column(DateTime, nullable=True)
    rework_count = Column(Integer, default=0, nullable=False)

    __table_args__ = (
        UniqueConstraint("msp_id", "task_number", name="uq_problem_task_msp_number"),
        Index("ix_problem_task_problem_id", "problem_id"),
        Index("ix_problem_task_status", "status"),
        Index("ix_problem_task_assigned_to", "assigned_to_id"),
        Index("ix_problem_task_group", "assignment_group_id"),
        Index("ix_problem_task_type", "task_type"),
    )

    # Relationships
    problem = relationship("Problem", back_populates="tasks")
    assignment_group = relationship("AssignmentGroup", foreign_keys=[assignment_group_id])
    assigned_to = relationship("User", foreign_keys=[assigned_to_id])
    assigned_by = relationship("User", foreign_keys=[assigned_by_id])
    completed_by = relationship("User", foreign_keys=[completed_by_id])
    reviewed_by = relationship("User", foreign_keys=[reviewed_by_id])


class ProblemWorkNote(Base, TenantMixin):
    __tablename__ = "problem_work_notes"

    problem_id = Column(UUID(as_uuid=True), ForeignKey("problems.id", ondelete="CASCADE"), nullable=False, index=True)
    author_id = Column(UUID(as_uuid=True), ForeignKey("user.id", ondelete="SET NULL"), nullable=True)
    author_name = Column(String, nullable=True)
    author_email = Column(String, nullable=True)
    author_role = Column(String, nullable=True)
    content = Column(Text, nullable=False)

    __table_args__ = (
        Index("ix_problem_work_notes_created_at", "created_at"),
    )

    # Relationships
    problem = relationship("Problem", back_populates="work_notes")
    author = relationship("User", foreign_keys=[author_id])


class ProblemInvestigationRequest(Base, TenantMixin):
    __tablename__ = "problem_investigation_requests"

    request_number = Column(String, index=True, nullable=False)
    title = Column(String, nullable=False, index=True)
    description = Column(Text, nullable=False)
    affected_service = Column(String, nullable=True, index=True)
    category = Column(String, nullable=True, index=True)
    subcategory = Column(String, nullable=True)
    impact = Column(String, default="P3 - Moderate", nullable=False)
    urgency = Column(String, default="P3 - Moderate", nullable=False)
    priority = Column(String, default="P3 - Moderate", nullable=False)
    affected_users_count = Column(Integer, default=1, nullable=True)
    supporting_evidence = Column(Text, nullable=True)
    investigation_notes = Column(Text, nullable=True)
    
    # Status: Draft, Submitted, Under Review, More Information Required, Approved, Linked to Existing Problem, Rejected
    status = Column(String, default="Submitted", index=True, nullable=False)
    
    requested_by_id = Column(UUID(as_uuid=True), ForeignKey("user.id", ondelete="SET NULL"), nullable=True)
    requested_date = Column(DateTime, nullable=True)
    reviewed_by_id = Column(UUID(as_uuid=True), ForeignKey("user.id", ondelete="SET NULL"), nullable=True)
    reviewed_date = Column(DateTime, nullable=True)
    rejection_reason = Column(Text, nullable=True)
    more_info_notes = Column(Text, nullable=True)

    # Advanced PIR Governance: Reviewer Assignment, Transfers, Linking & Structured Assessment
    assigned_reviewer_id = Column(UUID(as_uuid=True), ForeignKey("user.id", ondelete="SET NULL"), nullable=True, index=True)
    target_assignment_group_id = Column(UUID(as_uuid=True), ForeignKey("assignment_groups.id", ondelete="SET NULL"), nullable=True, index=True)
    target_assignment_group_name = Column(String, nullable=True)
    relationship_type = Column(String, nullable=True) # "Duplicate / Same Underlying Issue", "Related Problem", "Parent/Child Relationship"
    linking_justification = Column(Text, nullable=True)
    transfer_history = Column(JSON, nullable=True, default=list)
    review_history = Column(JSON, nullable=True, default=list)
    assessment = Column(JSON, nullable=True)
    sla_start_date = Column(DateTime, nullable=True)
    sla_due_date = Column(DateTime, nullable=True)
    sla_paused = Column(Boolean, default=False)
    sla_paused_at = Column(DateTime, nullable=True)
    total_paused_seconds = Column(Integer, default=0)
    
    linked_problem_id = Column(UUID(as_uuid=True), ForeignKey("problems.id", ondelete="SET NULL"), nullable=True, index=True)
    source_incident_id = Column(UUID(as_uuid=True), ForeignKey("ticket.id", ondelete="SET NULL"), nullable=True, index=True)
    related_incident_ids = Column(JSON, nullable=True) # List of UUID strings
    customer_name = Column(String, nullable=True, index=True)

    __table_args__ = (
        UniqueConstraint("msp_id", "request_number", name="uq_problem_inv_req_msp_number"),
        Index("ix_problem_inv_req_status", "status"),
        Index("ix_problem_inv_req_msp", "msp_id"),
        Index("ix_problem_inv_req_customer", "customer_id"),
        Index("ix_problem_inv_req_reviewer", "assigned_reviewer_id"),
    )

    # Relationships
    requested_by = relationship("User", foreign_keys=[requested_by_id])
    reviewed_by = relationship("User", foreign_keys=[reviewed_by_id])
    assigned_reviewer = relationship("User", foreign_keys=[assigned_reviewer_id])
    target_assignment_group = relationship("AssignmentGroup", foreign_keys=[target_assignment_group_id])
    linked_problem = relationship("Problem", foreign_keys=[linked_problem_id], back_populates="investigation_requests")
    source_incident = relationship("Ticket", foreign_keys=[source_incident_id])


class ProblemRelationship(Base, TenantMixin):
    __tablename__ = "problem_relationships"

    source_problem_id = Column(UUID(as_uuid=True), ForeignKey("problems.id", ondelete="CASCADE"), nullable=False, index=True)
    target_problem_id = Column(UUID(as_uuid=True), ForeignKey("problems.id", ondelete="CASCADE"), nullable=False, index=True)
    relationship_type = Column(String, nullable=False, index=True) # "Duplicate / Same Underlying Issue", "Related Problem", "Parent/Child Relationship"
    reason = Column(Text, nullable=False)
    created_by_id = Column(UUID(as_uuid=True), ForeignKey("user.id", ondelete="SET NULL"), nullable=True)

    __table_args__ = (
        UniqueConstraint("source_problem_id", "target_problem_id", "relationship_type", name="uq_problem_rel_source_target_type"),
        Index("ix_prob_rel_source", "source_problem_id"),
        Index("ix_prob_rel_target", "target_problem_id"),
    )

    source_problem = relationship("Problem", foreign_keys=[source_problem_id], backref="outgoing_relationships")
    target_problem = relationship("Problem", foreign_keys=[target_problem_id], backref="incoming_relationships")
    created_by = relationship("User", foreign_keys=[created_by_id])


class ProblemWorkaround(Base, TenantMixin):
    __tablename__ = "problem_workarounds"

    workaround_number = Column(String, nullable=False, index=True) # WRK000001
    title = Column(String, nullable=False, index=True)

    # Link to source Problem (mandatory)
    problem_id = Column(UUID(as_uuid=True), ForeignKey("problems.id", ondelete="CASCADE"), nullable=False, index=True)
    problem_number = Column(String, nullable=True, index=True)

    # Workaround Technical Content
    summary = Column(Text, nullable=True)
    instructions = Column(Text, nullable=False) # Step-by-step instructions
    prerequisites = Column(Text, nullable=True) # Access, permissions, conditions
    impact = Column(Text, nullable=True) # Service disruption or risks
    rollback_steps = Column(Text, nullable=True) # Revert procedures
    verification_steps = Column(Text, nullable=True) # Verification procedures

    # Lifecycle Status: Draft, Pending Review, Changes Requested, Rejected, Approved, Published, Retired
    status = Column(String, default="Draft", nullable=False, index=True)

    # Submitter & Submission details
    submitted_by_id = Column(UUID(as_uuid=True), ForeignKey("user.id", ondelete="SET NULL"), nullable=True)
    submitted_at = Column(DateTime, nullable=True)

    # Reviewer & Governance decisions
    reviewed_by_id = Column(UUID(as_uuid=True), ForeignKey("user.id", ondelete="SET NULL"), nullable=True)
    reviewed_at = Column(DateTime, nullable=True)
    review_comments = Column(Text, nullable=True)
    rejection_reason = Column(Text, nullable=True)
    changes_requested_comments = Column(Text, nullable=True)

    # Approval & Publishing
    approved_by_id = Column(UUID(as_uuid=True), ForeignKey("user.id", ondelete="SET NULL"), nullable=True)
    approved_at = Column(DateTime, nullable=True)
    published_by_id = Column(UUID(as_uuid=True), ForeignKey("user.id", ondelete="SET NULL"), nullable=True)
    published_at = Column(DateTime, nullable=True)

    # Retirement
    retired_by_id = Column(UUID(as_uuid=True), ForeignKey("user.id", ondelete="SET NULL"), nullable=True)
    retired_at = Column(DateTime, nullable=True)
    retirement_reason = Column(Text, nullable=True)

    # KEDB integration
    kedb_id = Column(UUID(as_uuid=True), ForeignKey("known_errors.id", ondelete="SET NULL"), nullable=True)
    kedb_number = Column(String, nullable=True)

    # Usage / Execution metrics
    usage_count = Column(Integer, default=0, nullable=False)

    # Audit Trail
    audit_trail = Column(JSON, nullable=True, default=list)

    __table_args__ = (
        Index("ix_problem_workarounds_msp_status", "msp_id", "status"),
        Index("ix_problem_workarounds_cust_status", "customer_id", "status"),
    )

    # Relationships
    problem = relationship("Problem", foreign_keys=[problem_id], backref="workaround_list")
    submitted_by = relationship("User", foreign_keys=[submitted_by_id])
    reviewed_by = relationship("User", foreign_keys=[reviewed_by_id])
    approved_by = relationship("User", foreign_keys=[approved_by_id])
    published_by = relationship("User", foreign_keys=[published_by_id])
    retired_by = relationship("User", foreign_keys=[retired_by_id])
    kedb = relationship("KnownError", foreign_keys=[kedb_id])
    executions = relationship("IncidentWorkaroundExecution", back_populates="workaround", cascade="all, delete-orphan")


class IncidentWorkaroundExecution(Base, TenantMixin):
    __tablename__ = "incident_workaround_executions"

    incident_id = Column(UUID(as_uuid=True), ForeignKey("ticket.id", ondelete="CASCADE"), nullable=False, index=True)
    problem_id = Column(UUID(as_uuid=True), ForeignKey("problems.id", ondelete="CASCADE"), nullable=False, index=True)
    executed_by_id = Column(UUID(as_uuid=True), ForeignKey("user.id", ondelete="SET NULL"), nullable=True)
    executed_at = Column(DateTime, nullable=False)
    workaround_summary = Column(Text, nullable=False)
    execution_notes = Column(Text, nullable=True)
    outcome = Column(String, default="Successful", nullable=False) # Successful, Partially Successful, Failed

    # Workaround & KEDB linkage
    workaround_id = Column(UUID(as_uuid=True), ForeignKey("problem_workarounds.id", ondelete="SET NULL"), nullable=True, index=True)
    workaround_number = Column(String, nullable=True)
    kedb_id = Column(UUID(as_uuid=True), ForeignKey("known_errors.id", ondelete="SET NULL"), nullable=True)
    kedb_number = Column(String, nullable=True)

    __table_args__ = (
        Index("ix_incident_workaround_exec_incident", "incident_id"),
        Index("ix_incident_workaround_exec_problem", "problem_id"),
    )

    # Relationships
    incident = relationship("Ticket", foreign_keys=[incident_id], back_populates="workaround_executions")
    problem = relationship("Problem", foreign_keys=[problem_id], back_populates="workaround_executions")
    workaround = relationship("ProblemWorkaround", foreign_keys=[workaround_id], back_populates="executions")
    executed_by = relationship("User", foreign_keys=[executed_by_id])
    kedb = relationship("KnownError", foreign_keys=[kedb_id], back_populates="workaround_executions")






class KnownError(Base, TenantMixin):
    __tablename__ = "known_errors"

    kedb_number = Column(String, nullable=False, index=True)
    title = Column(String, nullable=False, index=True)

    # Link to source Problem (mandatory)
    problem_id = Column(UUID(as_uuid=True), ForeignKey("problems.id", ondelete="CASCADE"), nullable=False, index=True)

    # Classification
    category = Column(String, nullable=True, index=True)
    subcategory = Column(String, nullable=True)
    affected_service = Column(String, nullable=True, index=True)
    configuration_item = Column(String, nullable=True)
    priority = Column(String, nullable=True, index=True)

    # Problem description
    symptoms = Column(Text, nullable=True)
    error_messages = Column(Text, nullable=True)
    root_cause = Column(Text, nullable=False)
    technical_diagnosis = Column(Text, nullable=True)
    evidence_references = Column(Text, nullable=True)
    attachments = Column(JSON, nullable=True, default=list)

    # Workaround governance
    # Draft, Pending Approval, Approved, Published, Rejected, Withdrawn
    workaround_status = Column(String, default="Draft", nullable=False, index=True)
    workaround_instructions = Column(Text, nullable=True)
    workaround_prerequisites = Column(Text, nullable=True)
    workaround_risks = Column(Text, nullable=True)
    workaround_verification_steps = Column(Text, nullable=True)
    workaround_approved_by_id = Column(UUID(as_uuid=True), ForeignKey("user.id", ondelete="SET NULL"), nullable=True)
    workaround_approved_at = Column(DateTime, nullable=True)
    workaround_rejection_reason = Column(Text, nullable=True)
    workaround_approval_history = Column(JSON, nullable=True, default=list)

    # Permanent fix lifecycle
    # Not Started, Planned, In Progress, Pending Verification, Verified, Failed, Cancelled
    fix_status = Column(String, default="Not Started", nullable=False, index=True)
    permanent_fix_description = Column(Text, nullable=True)
    fix_owner_id = Column(UUID(as_uuid=True), ForeignKey("user.id", ondelete="SET NULL"), nullable=True)
    target_date = Column(DateTime, nullable=True)
    related_change_number = Column(String, nullable=True)
    related_change_id = Column(UUID(as_uuid=True), nullable=True)
    fix_implementation_evidence = Column(Text, nullable=True)
    fix_verification_result = Column(Text, nullable=True)
    fix_verified_by_id = Column(UUID(as_uuid=True), ForeignKey("user.id", ondelete="SET NULL"), nullable=True)
    fix_verified_at = Column(DateTime, nullable=True)

    # KEDB lifecycle status: Active, Retired
    status = Column(String, default="Active", nullable=False, index=True)
    retirement_reason = Column(Text, nullable=True)
    retired_by_id = Column(UUID(as_uuid=True), ForeignKey("user.id", ondelete="SET NULL"), nullable=True)
    retired_at = Column(DateTime, nullable=True)
    published_by_id = Column(UUID(as_uuid=True), ForeignKey("user.id", ondelete="SET NULL"), nullable=True)
    published_at = Column(DateTime, nullable=True)

    __table_args__ = (
        UniqueConstraint("msp_id", "kedb_number", name="uq_kedb_msp_number"),
        Index("ix_kedb_msp_status", "msp_id", "status"),
        Index("ix_kedb_problem_id", "problem_id"),
        Index("ix_kedb_workaround_status", "workaround_status"),
        Index("ix_kedb_fix_status", "fix_status"),
    )

    # Relationships
    problem = relationship("Problem", back_populates="known_errors")
    workaround_approved_by = relationship("User", foreign_keys=[workaround_approved_by_id])
    fix_owner = relationship("User", foreign_keys=[fix_owner_id])
    fix_verified_by = relationship("User", foreign_keys=[fix_verified_by_id])
    retired_by = relationship("User", foreign_keys=[retired_by_id])
    published_by = relationship("User", foreign_keys=[published_by_id])
    workaround_executions = relationship("IncidentWorkaroundExecution", back_populates="kedb", foreign_keys="IncidentWorkaroundExecution.kedb_id")


class ProblemApprovalHistory(Base, TenantMixin):
    __tablename__ = "problem_approval_history"

    problem_id = Column(UUID(as_uuid=True), ForeignKey("problems.id", ondelete="CASCADE"), nullable=False, index=True)
    stage = Column(String, nullable=False, index=True)  # "Investigation", "RCA", "Workaround"
    action = Column(String, nullable=False, index=True)  # "Draft Saved", "Submitted", "Approved", "Rework Required", "Published", "Rejected"
    actor_id = Column(UUID(as_uuid=True), ForeignKey("user.id", ondelete="SET NULL"), nullable=True)
    actor_name = Column(String, nullable=True)
    actor_role = Column(String, nullable=True)
    comments = Column(Text, nullable=True)
    rejection_reason = Column(Text, nullable=True)
    snapshot_data = Column(JSON, nullable=True)

    __table_args__ = (
        Index("ix_prob_appr_hist_problem", "problem_id"),
        Index("ix_prob_appr_hist_stage", "stage"),
    )

    # Relationships
    problem = relationship("Problem", back_populates="approval_history")
    actor = relationship("User", foreign_keys=[actor_id])

