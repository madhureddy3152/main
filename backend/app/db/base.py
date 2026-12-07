from app.db.base_class import Base
from app.models.msp import MSP
from app.models.customer import Customer
from app.models.department import Department
from app.models.contract import Contract, SLAContract
from app.models.organization import Organization
from app.models.user import User
from app.models.user_membership import UserMembership
from app.models.site import Site
from app.models.assignment_group import AssignmentGroup, GroupMember, GroupManager
from app.models.support_level import SupportLevel
from app.models.ticket import Ticket, WorkNote, CustomerComment
from app.models.attachment import TicketAttachment
from app.models.notification import InAppNotification, NotificationOutbox, NotificationAuditLog, SLAWarningLog
from app.models.notification_matrix import NotificationMatrixConfig
from app.models.ticket_timeline import TicketTimeline
from app.models.sla import SLA, TicketSLA
from app.models.audit_log import AuditLog
from app.models.knowledge_base import KnowledgeArticle
from app.models.category import Category, SubCategory
from app.models.admin_config import AdminSystemConfig
from app.models.escalation_rule import EscalationRule
from app.models.routing_rule import AssignmentRoutingRule, RoutingRuleAuditLog
from app.models.incident_form_config import (
    IncidentFormField, IncidentConditionalRule,
    IncidentPriorityMatrix, IncidentReportedForOption
)
from app.models.password_reset import PasswordResetToken
from app.models.incident_counter import IncidentCounter
from app.models.deleted_user_registry import DeletedUserRegistry
from app.models.problem import (
    Problem, ProblemIncident, ProblemTimeline, ProblemTask, ProblemWorkNote,
    ProblemInvestigationRequest, ProblemWorkaround, IncidentWorkaroundExecution, ProblemRelationship,
    KnownError, ProblemApprovalHistory
)
from app.models.problem_sla import ProblemSLAPolicy
from app.modules.integration.models import (
    Integration, IntegrationCredential, IntegrationEventLog,
    WebhookSubscription, WebhookDeliveryLog, IntegrationTemplate,
    IntegrationCorrelation
)

