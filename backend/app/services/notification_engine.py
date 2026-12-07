import logging
import uuid
import sys
import os
from concurrent.futures import ThreadPoolExecutor
from typing import List, Optional, Dict, Any, Set
from uuid import UUID
from datetime import datetime, timedelta
from sqlalchemy.orm import Session
from sqlalchemy import or_, func

_NOTIF_EXECUTOR = ThreadPoolExecutor(max_workers=4, thread_name_prefix="notif-worker")

from app.models.user import User
from app.models.ticket import Ticket
from app.models.notification import InAppNotification, NotificationOutbox, NotificationAuditLog, SLAWarningLog
from app.models.assignment_group import GroupManager, AssignmentGroup, GroupMember
from app.models.customer import Customer
from app.services.email_service import email_service

logger = logging.getLogger("notification_engine")

class NotificationEvent:
    # Canonical dot-notation event types
    INCIDENT_CREATED = "incident.created"
    INCIDENT_ASSIGNED = "incident.assigned"
    INCIDENT_REASSIGNED = "incident.reassigned"
    REASSIGNMENT = "incident.reassigned"
    PUBLIC_COMMENT_ADDED = "incident.comment_added"
    CUSTOMER_REPLIED = "incident.comment_added"
    COMMENT_WITH_ATTACHMENTS = "incident.attachment_added"
    WORK_NOTE_ADDED = "incident.work_note_added"
    PENDING_CUSTOMER = "incident.information_requested"
    INFORMATION_REQUESTED = "incident.information_requested"
    ON_HOLD = "incident.put_on_hold"
    WORK_RESUMED = "incident.work_resumed"
    INCIDENT_RESOLVED = "incident.resolved"
    INCIDENT_CLOSED = "incident.closed"
    INCIDENT_AUTO_CLOSED = "incident.auto_closed"
    INCIDENT_REOPENED = "incident.reopened"
    TEAM_TRANSFER = "incident.group_transferred"
    INCIDENT_GROUP_TRANSFERRED = "incident.group_transferred"
    INCIDENT_MANAGER_TRANSFERRED = "incident.manager_transferred"
    INCIDENT_ESCALATED = "incident.escalated"
    MSP_ESCALATED = "incident.escalated"
    SLA_WARNING = "incident.sla_warning"
    SLA_BREACHED = "incident.sla_breached"

    FIRST_RESPONSE = "incident.first_response"
    WAITING_FOR_APPROVAL = "incident.waiting_for_approval"
    APPROVAL_RESULT = "incident.approval_result"
    USER_MENTIONED = "incident.user_mentioned"
    TICKET_UNASSIGNED = "incident.unassigned"
    UNASSIGNED_THRESHOLD_EXCEEDED = "incident.unassigned_threshold_exceeded"
    NEGATIVE_CSAT_RECEIVED = "incident.negative_csat_received"
    AUTO_CLOSE_REMINDER = "incident.auto_close_reminder"
    MAJOR_INCIDENT = "incident.major_incident"
    CRITICAL_PRIORITY = "incident.critical_priority"
    ASSIGNMENT_FAILURE = "incident.assignment_failure"
    SYSTEM_HEALTH_ALERT = "system.health_alert"
    AUTOMATION_FAILURE = "system.automation_failure"

    # Governance & Admin Events
    CUSTOMER_ONBOARDED = "CUSTOMER_ONBOARDED"
    USER_CREATED = "USER_CREATED"
    AGENT_ADDED = "AGENT_ADDED"
    GROUP_CONFIG_UPDATED = "GROUP_CONFIG_UPDATED"
    ROUTING_RULE_UPDATED = "ROUTING_RULE_UPDATED"
    SLA_POLICY_UPDATED = "SLA_POLICY_UPDATED"
    ESCALATION_RULE_UPDATED = "ESCALATION_RULE_UPDATED"

    # Suppressed
    TICKET_ACKNOWLEDGED = "TICKET_ACKNOWLEDGED"
    TICKET_CLAIMED = "TICKET_CLAIMED"


def normalize_event_type(event_type: str) -> str:
    """Normalizes legacy UPPERCASE constants and new dot-notation event types."""
    if not event_type:
        return "incident.general"
    clean = event_type.strip()
    clean_upper = clean.upper()
    clean_lower = clean.lower()
    mapping = {
        "INCIDENT_CREATED": NotificationEvent.INCIDENT_CREATED,
        "INCIDENT.CREATED": NotificationEvent.INCIDENT_CREATED,
        "INCIDENT_ASSIGNED": NotificationEvent.INCIDENT_ASSIGNED,
        "INCIDENT.ASSIGNED": NotificationEvent.INCIDENT_ASSIGNED,
        "REASSIGNMENT": NotificationEvent.INCIDENT_REASSIGNED,
        "INCIDENT_REASSIGNED": NotificationEvent.INCIDENT_REASSIGNED,
        "INCIDENT.REASSIGNED": NotificationEvent.INCIDENT_REASSIGNED,
        "PUBLIC_COMMENT_ADDED": NotificationEvent.PUBLIC_COMMENT_ADDED,
        "INCIDENT.COMMENT_ADDED": NotificationEvent.PUBLIC_COMMENT_ADDED,
        "COMMENT.ADDED": NotificationEvent.PUBLIC_COMMENT_ADDED,
        "CUSTOMER_REPLIED": NotificationEvent.CUSTOMER_REPLIED,
        "COMMENT_WITH_ATTACHMENTS": NotificationEvent.COMMENT_WITH_ATTACHMENTS,
        "WORK_NOTE_ADDED": NotificationEvent.WORK_NOTE_ADDED,
        "WORK_NOTE.ADDED": NotificationEvent.WORK_NOTE_ADDED,
        "WORKNOTE.ADDED": NotificationEvent.WORK_NOTE_ADDED,
        "INCIDENT.WORK_NOTE_ADDED": NotificationEvent.WORK_NOTE_ADDED,
        "PENDING_CUSTOMER": NotificationEvent.PENDING_CUSTOMER,
        "INFORMATION_REQUESTED": NotificationEvent.INFORMATION_REQUESTED,
        "INCIDENT.INFORMATION_REQUESTED": NotificationEvent.INFORMATION_REQUESTED,
        "ON_HOLD": NotificationEvent.ON_HOLD,
        "WORK_RESUMED": NotificationEvent.WORK_RESUMED,
        "INCIDENT_RESOLVED": NotificationEvent.INCIDENT_RESOLVED,
        "INCIDENT.RESOLVED": NotificationEvent.INCIDENT_RESOLVED,
        "INCIDENT_CLOSED": NotificationEvent.INCIDENT_CLOSED,
        "INCIDENT.CLOSED": NotificationEvent.INCIDENT_CLOSED,
        "INCIDENT_AUTO_CLOSED": NotificationEvent.INCIDENT_AUTO_CLOSED,
        "INCIDENT_REOPENED": NotificationEvent.INCIDENT_REOPENED,
        "INCIDENT.REOPENED": NotificationEvent.INCIDENT_REOPENED,
        "TEAM_TRANSFER": NotificationEvent.INCIDENT_GROUP_TRANSFERRED,
        "INCIDENT_GROUP_TRANSFERRED": NotificationEvent.INCIDENT_GROUP_TRANSFERRED,
        "INCIDENT_MANAGER_TRANSFERRED": NotificationEvent.INCIDENT_MANAGER_TRANSFERRED,
        "INCIDENT_ESCALATED": NotificationEvent.INCIDENT_ESCALATED,
        "INCIDENT.ESCALATED": NotificationEvent.INCIDENT_ESCALATED,
        "MSP_ESCALATED": NotificationEvent.INCIDENT_ESCALATED,
        "SLA_WARNING": NotificationEvent.SLA_WARNING,
        "SLA_BREACHED": NotificationEvent.SLA_BREACHED,
        "FIRST_RESPONSE": NotificationEvent.FIRST_RESPONSE,
        "MAJOR_INCIDENT": NotificationEvent.MAJOR_INCIDENT,
        "CRITICAL_PRIORITY": NotificationEvent.CRITICAL_PRIORITY,
    }
    return mapping.get(clean_upper, mapping.get(clean_lower, mapping.get(clean, clean)))


class NotificationEngine:
    """
    Centralized ServiceNow-Style Incident Notification Engine for Scaloz ITSM.
    Features:
    - Event-driven transactional outbox persistence.
    - Role-based authoritative recipient resolution.
    - Deduplication by event_id, recipient, and channel.
    - Customer internal-support routing & exclusion handling.
    - Strict MSP multi-tenant isolation.
    - Non-blocking asynchronous delivery with retry and audit logging.
    """

    # Section 9: End-User (Requester & Affected User) Allowed Events
    REQUESTER_ALLOWED_EVENTS = {
        NotificationEvent.INCIDENT_CREATED,
        NotificationEvent.INCIDENT_ASSIGNED,
        NotificationEvent.INCIDENT_REASSIGNED,
        NotificationEvent.INFORMATION_REQUESTED,
        NotificationEvent.PENDING_CUSTOMER,
        NotificationEvent.ON_HOLD,
        NotificationEvent.WORK_RESUMED,
        NotificationEvent.INCIDENT_RESOLVED,
        NotificationEvent.INCIDENT_CLOSED,
        NotificationEvent.INCIDENT_AUTO_CLOSED,
        NotificationEvent.INCIDENT_REOPENED,
        NotificationEvent.PUBLIC_COMMENT_ADDED,
        NotificationEvent.COMMENT_WITH_ATTACHMENTS,
    }

    # Suppressed Events
    SUPPRESSED_EVENTS = {
        NotificationEvent.TICKET_ACKNOWLEDGED,
        NotificationEvent.TICKET_CLAIMED,
    }

    def dispatch_event(
        self,
        db: Session,
        event_type: str,
        ticket: Ticket,
        actor_id: Optional[UUID] = None,
        title_override: Optional[str] = None,
        message_override: Optional[str] = None,
        extra_context: Optional[Dict[str, Any]] = None,
        sync_delivery: bool = False
    ) -> Optional[str]:
        """
        Main entry point for dispatching ticket event notifications.
        Persists event in NotificationOutbox within or adjacent to DB transaction,
        and dispatches processing without blocking the HTTP response.
        """
        canonical_event = normalize_event_type(event_type)
        if not ticket or canonical_event in self.SUPPRESSED_EVENTS:
            return None

        event_id = uuid.uuid4().hex
        ticket_id = ticket.id
        ctx = dict(extra_context or {})
        if not ctx.get("portal_base_url"):
            try:
                from app.services.url_service import UrlService
                req_portal_url = UrlService.get_request_portal_base_url()
                if req_portal_url:
                    ctx["portal_base_url"] = req_portal_url
            except Exception:
                pass

        # Resolve Actor details from authoritative user record
        actor_role = "System"
        actor_name = "System"
        if actor_id:
            ctx["actor_id"] = str(actor_id)
            try:
                actor_user = db.query(User).filter(User.id == actor_id).first()
                if actor_user:
                    actor_role = self._normalize_user_role(actor_user)
                    actor_name = actor_user.full_name or actor_user.email
                    if actor_user.email:
                        clean_email = actor_user.email.strip().lower()
                        ctx.setdefault("actor_email", clean_email)
                        ctx.setdefault("author_email", clean_email)
            except Exception:
                pass
        
        ctx["actor_name"] = ctx.get("actor_name") or actor_name
        ctx["actor_role"] = ctx.get("actor_role") or actor_role

        # 1. Persist Event to Transactional Outbox (ensure payload is JSON-safe for UUID/datetime values)
        def _json_safe(val):
            if isinstance(val, UUID):
                return str(val)
            if isinstance(val, datetime):
                return val.isoformat()
            if isinstance(val, dict):
                return {str(k): _json_safe(v) for k, v in val.items()}
            if isinstance(val, (list, tuple, set)):
                return [_json_safe(v) for v in val]
            if hasattr(val, "id"):
                return str(getattr(val, "id"))
            return val

        outbox_entry = NotificationOutbox(
            id=uuid.uuid4(),
            event_id=event_id,
            event_type=canonical_event,
            ticket_id=ticket.id,
            ticket_number=ticket.ticket_number,
            actor_id=actor_id,
            actor_role=actor_role,
            payload=_json_safe(ctx),
            status="PENDING",
            attempts=0,
            msp_id=ticket.msp_id,
            customer_id=ticket.customer_id,
            organization_id=ticket.organization_id
        )
        try:
            db.add(outbox_entry)
            db.commit()
        except Exception as e:
            db.rollback()
            logger.error(f"[OUTBOX] Failed to write outbox record for event {canonical_event}: {e}")

        outbox_id = outbox_entry.id
        ticket_id = ticket.id

        # 2. Dispatch processing
        is_testing = (os.environ.get("TESTING") == "1") or ("unittest" in sys.modules)
        if sync_delivery or is_testing:
            # Synchronous execution (useful for testing & immediate validations)
            self._process_dispatch(
                db, event_id, canonical_event, ticket, actor_id, actor_role,
                title_override, message_override, ctx, outbox_id
            )
        else:
            # Asynchronous execution in worker thread (non-blocking HTTP response)
            def _async_worker():
                from app.db.session import SessionLocal
                from app.models.ticket import Ticket as TicketModel
                bg_db = SessionLocal()
                try:
                    bg_ticket = bg_db.query(TicketModel).filter(TicketModel.id == ticket_id).first()
                    if not bg_ticket:
                        return
                    self._process_dispatch(
                        bg_db, event_id, canonical_event, bg_ticket, actor_id, actor_role,
                        title_override, message_override, ctx, outbox_id
                    )
                except Exception as e:
                    logger.error(f"[NOTIFICATION] Async worker error for event {canonical_event} ({event_id}): {e}")
                finally:
                    try:
                        bg_db.close()
                    except Exception:
                        pass

            _NOTIF_EXECUTOR.submit(_async_worker)

        # 3. Dynamic Integration Platform: Dispatch to Outbound Webhooks
        self.dispatch_outbound_webhook(db, canonical_event, ticket, sync_delivery=sync_delivery)

        return event_id

    def dispatch_outbound_webhook(
        self,
        db: Session,
        event_type: str,
        ticket: Ticket,
        sync_delivery: bool = False
    ):
        """Dispatches an outbound integration webhook for a ticket event without triggering email/in-app notifications."""
        if not ticket:
            return
        canonical_event = normalize_event_type(event_type)
        is_testing = (os.environ.get("TESTING") == "1") or ("unittest" in sys.modules)
        try:
            from app.modules.integration.outbound_dispatcher import outbound_dispatcher
            ticket_summary = {
                "id": str(ticket.id),
                "ticket_number": ticket.ticket_number,
                "title": ticket.title,
                "description": ticket.description,
                "status": ticket.status,
                "priority": ticket.priority,
                "category": ticket.category,
                "subcategory": ticket.subcategory,
                "ticket_type": ticket.ticket_type,
                "source": ticket.source,
                "integration_id": str(ticket.integration_id) if getattr(ticket, "integration_id", None) else None,
                "external_reference_id": getattr(ticket, "external_reference_id", None),
                "assigned_group": ticket.assigned_group,
                "custom_fields": ticket.custom_fields or {},
                "created_at": ticket.created_at.isoformat() if ticket.created_at else None,
                "updated_at": ticket.updated_at.isoformat() if ticket.updated_at else None
            }
            outbound_dispatcher.dispatch_event(
                db,
                event_type=canonical_event,
                ticket_data=ticket_summary,
                msp_id=ticket.msp_id,
                customer_id=ticket.customer_id,
                integration_id=getattr(ticket, "integration_id", None),
                sync=sync_delivery or is_testing
            )
        except Exception as _wh_err:
            logger.warning(f"[OUTBOUND WEBHOOK] Dispatch exception: {_wh_err}")

    def _is_hidden_problem_role(self, user: Optional[User]) -> bool:
        """Hidden problem management roles are treated as standard End User."""
        if not user:
            return False
        raw_role = (getattr(user, "role", None) or "").strip().lower()
        return "problem" in raw_role

    def _is_admin_role(self, user: Optional[User]) -> bool:
        if not user or self._is_hidden_problem_role(user):
            return False
        raw_role = (getattr(user, "role", None) or "").strip().lower()
        return "admin" in raw_role or bool(getattr(user, "is_superuser", False))

    def _is_manager_role(self, user: Optional[User]) -> bool:
        if not user or self._is_hidden_problem_role(user):
            return False
        raw_role = (getattr(user, "role", None) or "").strip().lower()
        if "manager" in raw_role:
            return True
        try:
            mg = getattr(user, "managed_groups", None)
            if mg is not None:
                return (mg.count() > 0) if hasattr(mg, "count") else bool(mg)
        except Exception:
            pass
        return False

    def _is_agent_role(self, user: Optional[User]) -> bool:
        if not user or self._is_hidden_problem_role(user) or self._is_admin_role(user) or self._is_manager_role(user):
            return False
        raw_role = (getattr(user, "role", None) or "").strip().lower()
        if any(tok in raw_role for tok in ("agent", "engineer", "technician", "resolver", "support")):
            return True
        if raw_role in ("l1", "l2", "l3", "staff"):
            return True
        if getattr(user, "assignment_group_id", None) is not None:
            return True
        return False

    def _is_end_user_role(self, user: Optional[User]) -> bool:
        if not user:
            return True
        if self._is_hidden_problem_role(user):
            return True
        return not (self._is_admin_role(user) or self._is_manager_role(user) or self._is_agent_role(user))

    def _normalize_user_role(self, user: User) -> str:
        """Determines authoritative human-readable role (Manager, Agent, Admin, Requester)."""
        if self._is_hidden_problem_role(user):
            return "Requester"
        if self._is_manager_role(user):
            return "Manager"
        if self._is_admin_role(user):
            return "MSP Admin" if not getattr(user, "customer_id", None) else "Customer Admin"
        if self._is_agent_role(user):
            return "Agent"
        return "Requester"

    def _normalize_routing_method(self, method: Optional[str]) -> str:
        """Normalizes group assignment/routing method."""
        if not method:
            return "manual_claim"
        m = method.strip().lower().replace("_", " ").replace("-", " ")
        if "round" in m:
            return "round_robin"
        if "least" in m or "loaded" in m:
            return "least_loaded"
        if "claim" in m or "manual" in m:
            return "manual_claim"
        return "manual_claim"

    def _get_group_members(self, db: Session, group_id: Any) -> List[User]:
        """Resolves active agent members for an assignment group."""
        if not group_id:
            return []
        if isinstance(group_id, str):
            try:
                group_id = UUID(group_id)
            except Exception:
                pass
        members: List[User] = []
        seen_ids: Set[UUID] = set()

        # 1. Via GroupMember table
        gm_filters = [GroupMember.group_id == group_id]
        if hasattr(GroupMember, "is_deleted"):
            gm_filters.append(GroupMember.is_deleted.isnot(True))
        gm_records = db.query(GroupMember).filter(*gm_filters).all()
        for gm in gm_records:
            u = getattr(gm, "user", None)
            if not u and getattr(gm, "user_id", None):
                u = db.query(User).filter(User.id == gm.user_id).first()
            if u and u.is_active and not getattr(u, "is_deleted", False) and u.id not in seen_ids:
                if not self._is_end_user_role(u) and not self._is_admin_role(u):
                    members.append(u)
                    seen_ids.add(u.id)

        # 2. Via User.assignment_group_id
        direct_users = db.query(User).filter(
            User.assignment_group_id == group_id,
            User.is_active == True,
            User.is_deleted.isnot(True)
        ).all()
        for u in direct_users:
            if u.id not in seen_ids and not self._is_end_user_role(u) and not self._is_admin_role(u):
                members.append(u)
                seen_ids.add(u.id)

        return members

    def _deliver_transient_email(
        self,
        db: Session,
        event_id: str,
        recipient_email: str,
        recipient_name: str,
        event_type: str,
        ticket: Ticket,
        role_label: str,
        title_override: Optional[str],
        message_override: Optional[str],
        extra_context: Dict[str, Any]
    ):
        """Delivers email notification to an external or transient recipient not in user table."""
        # Never send comment or work note notifications to the person who wrote them
        norm_ev = str(event_type).lower().replace(".", "_")
        if "comment" in norm_ev or "note" in norm_ev or "attachment" in norm_ev:
            recip_email_str = str(recipient_email or "").strip().lower()
            recip_name_str = str(recipient_name or "").strip().lower()
            act_email = str(extra_context.get("author_email") or extra_context.get("actor_email") or "").strip().lower() if extra_context else ""
            act_name = str(extra_context.get("author_name") or extra_context.get("actor_name") or "").strip().lower() if extra_context else ""
            if (act_email and recip_email_str == act_email) or (act_name and recip_name_str and act_name == recip_name_str):
                return

        existing_audit = db.query(NotificationAuditLog).filter(
            NotificationAuditLog.event_id == event_id,
            NotificationAuditLog.recipient_email == recipient_email,
            NotificationAuditLog.notification_channel == "email"
        ).first()

        if existing_audit:
            return

        title, message = self._build_event_content(
            event_type, ticket, role_label, title_override, message_override, extra_context, db=db
        )

        ctx = dict(extra_context)
        ctx["recipient_role"] = role_label
        ctx["recipient_is_end_user"] = True
        ctx["recipient_customer_id"] = str(ticket.customer_id) if getattr(ticket, "customer_id", None) else None
        if ticket and not ctx.get("incident_url"):
            try:
                from app.services.url_service import UrlService
                ctx["incident_url"] = UrlService.get_incident_url(
                    ticket,
                    portal_base_url=ctx.get("portal_base_url"),
                    recipient_customer_id=ctx["recipient_customer_id"],
                    db=db,
                )
            except Exception:
                pass

        delivery_status = "SENT"
        err_msg = None
        try:
            success = email_service.send_event_notification_email(
                recipient_email=recipient_email,
                recipient_name=recipient_name,
                event_type=event_type,
                title=title,
                message=message,
                ticket=ticket,
                extra_context=ctx,
                recipient_role=role_label
            )
            if not success:
                delivery_status = "FAILED"
                err_msg = "Email service returned False"
        except Exception as ex:
            delivery_status = "FAILED"
            err_msg = str(ex)

        try:
            audit = NotificationAuditLog(
                event_id=event_id,
                incident_id=ticket.id if ticket else None,
                ticket_number=ticket.ticket_number if ticket else "SYSTEM",
                recipient_id=None,
                recipient_email=recipient_email,
                recipient_role=role_label,
                notification_channel="email",
                notification_type=event_type,
                delivery_status=delivery_status,
                attempt_count=1,
                error_details=err_msg,
                sent_at=datetime.utcnow() if delivery_status == "SENT" else None,
                msp_id=ticket.msp_id if ticket else None,
                customer_id=ticket.customer_id if ticket else None
            )
            db.add(audit)
            db.commit()
        except Exception as ae:
            db.rollback()
            logger.warning(f"[NOTIFICATION] Audit log error for transient email: {ae}")

    def _get_ticket_creator(self, db: Session, ticket: Ticket) -> Optional[User]:
        """Resolves the user (agent/requester) who originally created/raised the ticket."""
        creator_id = getattr(ticket, "created_by_user_id", None) or getattr(ticket, "created_by", None) or getattr(ticket, "requester_id", None)
        if not creator_id:
            return None
        try:
            c_uuid = UUID(str(creator_id)) if not isinstance(creator_id, UUID) else creator_id
        except Exception:
            return None
        return db.query(User).filter(
            User.id == c_uuid,
            User.is_active == True,
            User.is_deleted.isnot(True)
        ).first()

    def _get_working_agents(
        self,
        db: Session,
        ticket: Ticket,
        extra_context: Optional[Dict[str, Any]] = None
    ) -> List[User]:
        """Resolves all active agents currently working on or assigned to the incident."""
        extra_context = extra_context or {}
        assigned_id_set: Set[UUID] = set()
        candidate_ids: Set[UUID] = set()
        if ticket.assigned_to_id:
            try:
                aid = UUID(str(ticket.assigned_to_id))
                assigned_id_set.add(aid)
                candidate_ids.add(aid)
            except Exception:
                pass

        # Context-supplied agents
        for key in ("working_agents", "working_agent_ids", "additional_agents"):
            items = extra_context.get(key)
            if isinstance(items, list):
                for item in items:
                    uid = getattr(item, "id", item)
                    try:
                        candidate_ids.add(UUID(str(uid)))
                    except Exception:
                        pass

        # Previous assigned agent
        prev_a_id = extra_context.get("source_agent_id") or extra_context.get("previous_assigned_to_id") or extra_context.get("previous_agent_id")
        if prev_a_id:
            try:
                candidate_ids.add(UUID(str(prev_a_id)))
            except Exception:
                pass

        # Agents who contributed work notes (strictly filtered to actual agents below)
        try:
            from app.models.ticket import WorkNote
            note_authors = db.query(WorkNote.created_by).filter(
                WorkNote.ticket_id == ticket.id,
                WorkNote.created_by.isnot(None)
            ).distinct().all()
            for (na_id,) in note_authors:
                if na_id:
                    try:
                        candidate_ids.add(UUID(str(na_id)))
                    except Exception:
                        pass
        except Exception:
            pass

        if not candidate_ids:
            return []

        has_internal = self._check_customer_internal_support(db, ticket)
        agents = db.query(User).filter(
            User.id.in_(list(candidate_ids)),
            User.is_active == True,
            User.is_deleted.isnot(True)
        ).all()
        result: List[User] = []
        for ag in agents:
            if not self._is_recipient_allowed_under_internal_support(ag, ticket, has_internal):
                continue
            if self._is_end_user_role(ag) or self._is_admin_role(ag):
                continue
            # Managers are notified through manager rules, unless explicitly assigned as ticket worker
            if self._is_manager_role(ag) and ag.id not in assigned_id_set:
                continue
            if not self._is_agent_role(ag) and ag.id not in assigned_id_set:
                continue
            result.append(ag)
        return result

    def _process_dispatch(
        self,
        db: Session,
        event_id: str,
        event_type: str,
        ticket: Ticket,
        actor_id: Optional[UUID],
        actor_role: str,
        title_override: Optional[str],
        message_override: Optional[str],
        extra_context: Dict[str, Any],
        outbox_id: Optional[UUID] = None
    ):
        actor_str = str(actor_id) if actor_id else (str(extra_context.get("actor_id")) if extra_context and extra_context.get("actor_id") else None)
        author_email = (str(extra_context.get("author_email") or extra_context.get("actor_email") or "")).strip().lower() if extra_context else ""
        author_name = (str(extra_context.get("author_name") or extra_context.get("actor_name") or "")).strip().lower() if extra_context else ""

        def _safe_get_user(u_id: Any) -> Optional[User]:
            if not u_id:
                return None
            try:
                u_uuid = UUID(str(u_id)) if not isinstance(u_id, UUID) else u_id
                return db.query(User).filter(User.id == u_uuid, User.is_active == True, User.is_deleted.isnot(True)).first()
            except Exception:
                return db.query(User).filter(User.id == u_id, User.is_active == True).first()

        actor_user = None
        if actor_id:
            actor_user = _safe_get_user(actor_id)
        elif actor_str:
            actor_user = _safe_get_user(actor_str)
        elif author_email:
            actor_user = db.query(User).filter(func.lower(User.email) == author_email, User.is_active == True).first()

        if actor_user:
            actor_str = str(actor_user.id)
            if actor_user.email:
                author_email = actor_user.email.strip().lower()
            if actor_user.full_name:
                author_name = actor_user.full_name.strip().lower()

        if extra_context is not None:
            if actor_str:
                extra_context["actor_id"] = actor_str
            if author_email:
                extra_context["author_email"] = author_email
                extra_context["actor_email"] = author_email
            if author_name and "author_name" not in extra_context:
                extra_context["author_name"] = actor_user.full_name if actor_user else author_name

        notified_users: Set[UUID] = set()
        notified_emails: Set[str] = set()

        norm_ev_check = str(event_type).lower().replace(".", "_")
        is_comment_or_note = (
            event_type in (NotificationEvent.PUBLIC_COMMENT_ADDED, NotificationEvent.COMMENT_WITH_ATTACHMENTS, NotificationEvent.WORK_NOTE_ADDED, NotificationEvent.CUSTOMER_REPLIED)
            or "comment" in norm_ev_check
            or "note" in norm_ev_check
            or "attachment" in norm_ev_check
        )
        if is_comment_or_note:
            if actor_id:
                try:
                    notified_users.add(UUID(str(actor_id)))
                except Exception:
                    pass
            if actor_str:
                try:
                    notified_users.add(UUID(str(actor_str)))
                except Exception:
                    pass
            if author_email:
                notified_emails.add(author_email)
            if actor_user:
                notified_users.add(actor_user.id)
                if actor_user.email:
                    notified_emails.add(actor_user.email.strip().lower())

        def _is_already_notified(user: Optional[User]) -> bool:
            if not user:
                return True
            if user.id in notified_users:
                return True
            if user.email and user.email.strip().lower() in notified_emails:
                return True
            if is_comment_or_note and author_name and user.full_name and user.full_name.strip().lower() == author_name:
                return True
            return False

        def _record_notified(user: Optional[User]):
            if not user:
                return
            notified_users.add(user.id)
            if user.email:
                notified_emails.add(user.email.strip().lower())

        # Resolve authoritative Reported By / Reported For / Assigned Agent context
        # once per event using DB so email templates never guess from recipient_name.
        if extra_context is not None and ticket is not None:
            creator_lookup_id = getattr(ticket, "created_by_user_id", None) or getattr(ticket, "created_by", None)
            requester_lookup_id = getattr(ticket, "requester_id", None)
            creator_obj = _safe_get_user(creator_lookup_id) if creator_lookup_id else None
            requester_obj = _safe_get_user(requester_lookup_id) if requester_lookup_id else None
            resolved_reporter = creator_obj or requester_obj
            if resolved_reporter and not extra_context.get("reported_by_name"):
                extra_context["reported_by_name"] = resolved_reporter.full_name or resolved_reporter.email
            elif not extra_context.get("reported_by_name"):
                obo = getattr(ticket, "on_behalf_of_name", None) or getattr(ticket, "on_behalf_of_email", None)
                if obo:
                    extra_context["reported_by_name"] = obo

            affected_lookup_id = getattr(ticket, "requested_for_user_id", None)
            affected_obj = _safe_get_user(affected_lookup_id) if affected_lookup_id else None
            if not affected_obj and requester_obj and creator_obj and str(requester_obj.id) != str(creator_obj.id):
                affected_obj = requester_obj
            if affected_obj and not extra_context.get("reported_for_name"):
                aff_name = affected_obj.full_name or affected_obj.email
                if aff_name and aff_name != extra_context.get("reported_by_name"):
                    extra_context["reported_for_name"] = aff_name
            elif not extra_context.get("reported_for_name") and getattr(ticket, "on_behalf_of_name", None):
                if ticket.on_behalf_of_name != extra_context.get("reported_by_name"):
                    extra_context["reported_for_name"] = ticket.on_behalf_of_name

            if getattr(ticket, "assigned_to_id", None) and not extra_context.get("assigned_agent_name"):
                ass_obj = _safe_get_user(ticket.assigned_to_id)
                if ass_obj:
                    extra_context["assigned_agent_name"] = ass_obj.full_name or ass_obj.email

            if getattr(ticket, "resolved_by", None) and not extra_context.get("resolver_name"):
                res_obj = _safe_get_user(ticket.resolved_by)
                if res_obj:
                    extra_context["resolver_name"] = res_obj.full_name or res_obj.email
                    extra_context["resolver_phone"] = getattr(res_obj, "phone_number", "") or ""

            if not extra_context.get("sla_duration_preloaded"):
                extra_context["sla_duration_preloaded"] = True
                try:
                    from app.models.sla import SLA as SLAModel
                    from app.modules.incident.service import _get_sla_policy
                    def _fmt_dur(m: Optional[int]) -> Optional[str]:
                        if not m or m <= 0:
                            return None
                        if m % 60 == 0:
                            h = m // 60
                            return f"{h} hr" if h == 1 else f"{h} hrs"
                        return f"{m // 60}h {m % 60}m" if m > 60 else f"{m} mins"

                    sla_rec = None
                    if getattr(ticket, "sla_id", None):
                        sla_rec = db.query(SLAModel).filter(SLAModel.id == ticket.sla_id).first()
                    if not sla_rec and getattr(ticket, "priority", None):
                        sla_rec = _get_sla_policy(
                            db=db,
                            priority=ticket.priority,
                            customer_id=getattr(ticket, "customer_id", None),
                            msp_id=getattr(ticket, "msp_id", None),
                        )
                    if sla_rec:
                        r_dur = _fmt_dur(getattr(sla_rec, "response_time_minutes", None))
                        res_dur = _fmt_dur(getattr(sla_rec, "resolution_time_minutes", None))
                        if r_dur:
                            extra_context["response_sla_duration"] = r_dur
                        if res_dur:
                            extra_context["resolution_sla_duration"] = res_dur
                except Exception:
                    pass

        # Check Authoritative Customer Support Configuration
        has_internal_support = self._check_customer_internal_support(db, ticket)

        # ----------------------------------------------------------------------
        # RECIPIENT RESOLUTION PIPELINE
        # ----------------------------------------------------------------------

        # === 1. Requester & Incident Creator Resolution ===
        # End users receive allowed events. The person who raised the incident must always receive notifications.
        req_id = getattr(ticket, "requester_id", None)
        creator_id = getattr(ticket, "created_by_user_id", None) or getattr(ticket, "created_by", None)

        req_user = _safe_get_user(req_id or creator_id)
        creator_user = _safe_get_user(creator_id) if (creator_id and req_id and str(creator_id) != str(req_id)) else None

        req_name = req_user.full_name or req_user.email if req_user else "Requester"

        # Determine if ticket was raised on behalf of another user (Affected User)
        affected_user = None
        affected_id = getattr(ticket, "requested_for_user_id", None)
        if affected_id and (not req_id or str(affected_id) != str(req_id)):
            affected_user = _safe_get_user(affected_id)
        elif getattr(ticket, "on_behalf_of_email", None) and (not req_user or ticket.on_behalf_of_email.lower() != req_user.email.lower()):
            affected_user = db.query(User).filter(User.email == ticket.on_behalf_of_email, User.is_active == True).first()

        if event_type in self.REQUESTER_ALLOWED_EVENTS:
            is_confirmation = event_type in (
                NotificationEvent.INCIDENT_CREATED,
                NotificationEvent.INCIDENT_ASSIGNED,
                NotificationEvent.INCIDENT_REASSIGNED,
                NotificationEvent.INCIDENT_RESOLVED,
                NotificationEvent.INCIDENT_CLOSED,
                NotificationEvent.INCIDENT_AUTO_CLOSED,
                NotificationEvent.PENDING_CUSTOMER,
                NotificationEvent.ON_HOLD,
                NotificationEvent.WORK_RESUMED,
                NotificationEvent.INCIDENT_REOPENED,
            )

            # Deliver to Requester (Mail + In-App)
            # If the requester is actually the newly assigned agent on assignment/creation,
            # let Step 2 ("Assigned Agent") handle them so they get the Assigned Agent notification/email.
            is_req_assigned_agent = bool(
                ticket.assigned_to_id
                and req_user
                and str(req_user.id) == str(ticket.assigned_to_id)
                and event_type in (
                    NotificationEvent.INCIDENT_CREATED,
                    NotificationEvent.INCIDENT_ASSIGNED,
                    NotificationEvent.INCIDENT_REASSIGNED,
                )
            )
            is_req_author = bool(req_user and ((actor_str and str(req_user.id) == actor_str) or (author_email and req_user.email and req_user.email.strip().lower() == author_email)))
            if req_user and not is_req_assigned_agent and (not is_req_author or is_confirmation):
                if not _is_already_notified(req_user):
                    req_role_label = "Incident Creator" if (not self._is_end_user_role(req_user) and creator_id and str(req_user.id) == str(creator_id)) else "Requester"
                    self._deliver_to_recipient(
                        db, event_id, req_user, event_type, ticket, req_role_label,
                        title_override, message_override, extra_context
                    )
                    _record_notified(req_user)

            # Deliver to Person who raised the incident (if different from requester)
            is_cr_assigned_agent = bool(
                ticket.assigned_to_id
                and creator_user
                and str(creator_user.id) == str(ticket.assigned_to_id)
                and event_type in (
                    NotificationEvent.INCIDENT_CREATED,
                    NotificationEvent.INCIDENT_ASSIGNED,
                    NotificationEvent.INCIDENT_REASSIGNED,
                )
            )
            if creator_user and not is_cr_assigned_agent and (not req_user or creator_user.id != req_user.id):
                is_cr_author = bool((actor_str and str(creator_user.id) == actor_str) or (author_email and creator_user.email and creator_user.email.strip().lower() == author_email))
                if not is_cr_author or is_confirmation:
                    if not _is_already_notified(creator_user):
                        self._deliver_to_recipient(
                            db, event_id, creator_user, event_type, ticket, "Incident Creator",
                            title_override, message_override, extra_context
                        )
                        _record_notified(creator_user)

            # Deliver to Affected User (Mail + In-App)
            is_aff_author = bool(affected_user and ((actor_str and str(affected_user.id) == actor_str) or (author_email and affected_user.email and affected_user.email.strip().lower() == author_email)))
            if affected_user and (not req_user or affected_user.id != req_user.id) and (not creator_user or affected_user.id != creator_user.id):
                if not _is_already_notified(affected_user) and (not is_aff_author or is_confirmation):
                    ctx_affected = dict(extra_context)
                    ctx_affected["requester_name"] = req_name
                    self._deliver_to_recipient(
                        db, event_id, affected_user, event_type, ticket, "Affected User",
                        title_override, message_override, ctx_affected
                    )
                    _record_notified(affected_user)
            elif not affected_user and getattr(ticket, "on_behalf_of_email", None) and (not req_user or ticket.on_behalf_of_email.lower() != req_user.email.lower()):
                t_email = ticket.on_behalf_of_email.strip().lower()
                if t_email not in notified_emails and (not author_email or t_email != author_email):
                    ctx_affected = dict(extra_context)
                    ctx_affected["requester_name"] = req_name
                    self._deliver_transient_email(
                        db, event_id, ticket.on_behalf_of_email, ticket.on_behalf_of_name or ticket.on_behalf_of_email,
                        event_type, ticket, "Affected User", title_override, message_override, ctx_affected
                    )
                    notified_emails.add(t_email)

        # === 2. Assigned Agent Resolution ===
        # If incident is assigned to an agent, deliver Mail + In-App to that agent
        if event_type == NotificationEvent.WORK_NOTE_ADDED:
            assigned_agent_id = ticket.assigned_to_id
        else:
            assigned_agent_id = ticket.assigned_to_id or (extra_context.get("previous_worker_id") if extra_context else None) or getattr(ticket, "resolved_by", None)
        if assigned_agent_id:
            # Check customer internal support: If disabled, exclude internal agents
            agent_user = _safe_get_user(assigned_agent_id)
            if agent_user and self._is_recipient_allowed_under_internal_support(agent_user, ticket, has_internal_support):
                agent_events = {
                    NotificationEvent.INCIDENT_CREATED, # If assigned during creation
                    NotificationEvent.INCIDENT_ASSIGNED,
                    NotificationEvent.INCIDENT_REASSIGNED,
                    NotificationEvent.PUBLIC_COMMENT_ADDED,
                    NotificationEvent.COMMENT_WITH_ATTACHMENTS,
                    NotificationEvent.WORK_NOTE_ADDED,
                    NotificationEvent.PENDING_CUSTOMER,
                    NotificationEvent.INFORMATION_REQUESTED,
                    NotificationEvent.ON_HOLD,
                    NotificationEvent.WORK_RESUMED,
                    NotificationEvent.INCIDENT_RESOLVED,
                    NotificationEvent.INCIDENT_CLOSED,
                    NotificationEvent.INCIDENT_REOPENED,
                    NotificationEvent.INCIDENT_ESCALATED,
                    NotificationEvent.SLA_WARNING,
                    NotificationEvent.SLA_BREACHED,
                }
                if event_type in agent_events:
                    if event_type == NotificationEvent.WORK_NOTE_ADDED and (
                        self._is_end_user_role(agent_user) or self._is_admin_role(agent_user)
                    ):
                        agent_user = None
                    if agent_user:
                        is_assignment_event = event_type in (
                            NotificationEvent.INCIDENT_CREATED,
                            NotificationEvent.INCIDENT_ASSIGNED,
                            NotificationEvent.INCIDENT_REASSIGNED,
                            NotificationEvent.PENDING_CUSTOMER,
                            NotificationEvent.INFORMATION_REQUESTED,
                            NotificationEvent.WORK_RESUMED,
                            NotificationEvent.SLA_WARNING,
                            NotificationEvent.SLA_BREACHED,
                            NotificationEvent.INCIDENT_RESOLVED,
                            NotificationEvent.INCIDENT_CLOSED,
                            NotificationEvent.ON_HOLD,
                            NotificationEvent.INCIDENT_ESCALATED,
                            NotificationEvent.INCIDENT_REOPENED,
                        )
                        is_agent_author = bool(agent_user and ((actor_str and str(agent_user.id) == actor_str) or (author_email and agent_user.email and agent_user.email.strip().lower() == author_email)))
                        if not is_agent_author or is_assignment_event:
                            if not _is_already_notified(agent_user):
                                recip_label = (
                                    "MSP Admin"
                                    if event_type == NotificationEvent.INCIDENT_RESOLVED and self._normalize_user_role(agent_user) == "MSP Admin"
                                    else "Assigned Agent"
                                )
                                self._deliver_to_recipient(
                                    db, event_id, agent_user, event_type, ticket, recip_label,
                                    title_override, message_override, extra_context
                                )
                                _record_notified(agent_user)

        # === 2b. Reopen Explicit Delivery ("who reopent and who was working 2 persons are go the mail") ===
        if event_type == NotificationEvent.INCIDENT_REOPENED:
            # 1. Ensure "who reopent" gets the email
            if actor_str:
                reopener_user = _safe_get_user(actor_str)
                if reopener_user and not _is_already_notified(reopener_user):
                    self._deliver_to_recipient(
                        db, event_id, reopener_user, event_type, ticket, "Reopened By",
                        title_override, message_override, extra_context
                    )
                    _record_notified(reopener_user)

            # 2. Ensure "who was working" gets the email
            worker_id = ticket.assigned_to_id or (extra_context.get("previous_worker_id") if extra_context else None) or getattr(ticket, "resolved_by", None)
            if worker_id:
                worker_user = _safe_get_user(worker_id)
                if worker_user and not _is_already_notified(worker_user):
                    self._deliver_to_recipient(
                        db, event_id, worker_user, event_type, ticket, "Assigned Agent",
                        title_override, message_override, extra_context
                    )
                    _record_notified(worker_user)

        # === 3. Manual Claim Queue Notification ===
        # Requirement 2: When Manual Claim routing is used and incident is unassigned,
        # ALL active agents in the group receive Mail + In-App notification to claim it.
        # Requirement 3: If Round Robin or Least Loaded is used, ticket is auto-assigned to an agent,
        # so ONLY that assigned agent receives the notification (handled under step 2).
        if event_type == NotificationEvent.INCIDENT_CREATED and ticket.assignment_group_id and not ticket.assigned_to_id:
            group = db.query(AssignmentGroup).filter(AssignmentGroup.id == ticket.assignment_group_id).first()
            routing_method = self._normalize_routing_method(
                getattr(group, "assignment_method", None) or extra_context.get("assignment_method")
            )
            if routing_method == "manual_claim":
                group_agents = self._get_group_members(db, ticket.assignment_group_id)
                for ga in group_agents:
                    if not _is_already_notified(ga) and str(ga.id) != actor_str:
                        if self._is_recipient_allowed_under_internal_support(ga, ticket, has_internal_support):
                            ctx_claim = dict(extra_context)
                            ctx_claim["assignment_group_name"] = group.name if group else "Service Desk"
                            self._deliver_to_recipient(
                                db, event_id, ga, event_type, ticket, "Group Agent",
                                title_override, message_override, ctx_claim
                            )
                            _record_notified(ga)

        # === 3B. Unassigned / General Incident Creation ===
        # Scenario 1: When an End User raises an incident that is unassigned or general.
        # Send email and in-app notifications to:
        # 1. All Managers (both organization managers and group managers).
        # 2. All Agents.
        # 3. The End User who raised the incident (handled in Step 1).
        grp_name_clean = str(ticket.assigned_group or "").strip().lower()
        is_general_or_unassigned = (not ticket.assigned_to_id) and (
            not ticket.assignment_group_id
            or not ticket.assigned_group
            or grp_name_clean in ("general", "unassigned", "none", "", "general support", "default")
        )
        if event_type == NotificationEvent.INCIDENT_CREATED and is_general_or_unassigned:
            # 1. Direct organization/tenant managers
            mgr_query = db.query(User).filter(
                User.is_active == True,
                User.is_deleted.isnot(True),
                func.lower(User.role).like("%manager%")
            )
            if ticket.customer_id and has_internal_support:
                mgr_query = mgr_query.filter(User.customer_id == ticket.customer_id)
            elif ticket.msp_id:
                mgr_query = mgr_query.filter(User.msp_id == ticket.msp_id, User.customer_id.is_(None))

            all_direct_managers = mgr_query.all()
            for mgr in all_direct_managers:
                if self._is_end_user_role(mgr):
                    continue
                if not _is_already_notified(mgr) and str(mgr.id) != actor_str:
                    if self._is_recipient_allowed_under_internal_support(mgr, ticket, has_internal_support):
                        self._deliver_to_recipient(
                            db, event_id, mgr, event_type, ticket, "Group Manager",
                            title_override, message_override, extra_context
                        )
                        _record_notified(mgr)

            # 2. Group managers from all groups
            grp_query = db.query(AssignmentGroup).filter(AssignmentGroup.is_deleted.isnot(True))
            if ticket.customer_id:
                if has_internal_support:
                    grp_query = grp_query.filter(AssignmentGroup.customer_id == ticket.customer_id)
                else:
                    grp_query = grp_query.filter(AssignmentGroup.msp_id == ticket.msp_id, AssignmentGroup.customer_id.is_(None))
            elif ticket.msp_id:
                grp_query = grp_query.filter(AssignmentGroup.msp_id == ticket.msp_id, AssignmentGroup.customer_id.is_(None))

            all_groups = grp_query.all()
            for grp in all_groups:
                for mgr in self._get_group_managers(db, grp.id, ticket=ticket):
                    if not _is_already_notified(mgr) and str(mgr.id) != actor_str:
                        if self._is_recipient_allowed_under_internal_support(mgr, ticket, has_internal_support):
                            self._deliver_to_recipient(
                                db, event_id, mgr, event_type, ticket, "Group Manager",
                                title_override, message_override, extra_context
                            )
                            _record_notified(mgr)

            # 3. All active Agents in relevant org (role-normalized + group members)
            org_users_query = db.query(User).filter(
                User.is_active == True,
                User.is_deleted.isnot(True),
            )
            if ticket.customer_id and has_internal_support:
                org_users_query = org_users_query.filter(User.customer_id == ticket.customer_id)
            elif ticket.msp_id:
                org_users_query = org_users_query.filter(User.msp_id == ticket.msp_id, User.customer_id.is_(None))

            org_agents = [u for u in org_users_query.all() if self._is_agent_role(u)]
            seen_org_agent_ids = {u.id for u in org_agents}
            for grp in all_groups:
                for gm_user in self._get_group_members(db, grp.id):
                    if gm_user.id not in seen_org_agent_ids and self._is_agent_role(gm_user):
                        org_agents.append(gm_user)
                        seen_org_agent_ids.add(gm_user.id)

            for ag in org_agents:
                if not _is_already_notified(ag) and str(ag.id) != actor_str:
                    if self._is_recipient_allowed_under_internal_support(ag, ticket, has_internal_support):
                        self._deliver_to_recipient(
                            db, event_id, ag, event_type, ticket, "Agent",
                            title_override, message_override, extra_context
                        )
                        _record_notified(ag)

        # === 3C. Actor Notifications for On Hold and Request Information ===
        if event_type == NotificationEvent.ON_HOLD and actor_id:
            actor_user = db.query(User).filter(User.id == actor_id, User.is_active == True).first()
            if actor_user and not _is_already_notified(actor_user):
                if self._is_recipient_allowed_under_internal_support(actor_user, ticket, has_internal_support):
                    self._deliver_to_recipient(
                        db, event_id, actor_user, event_type, ticket, "Assigned Agent",
                        title_override, message_override, extra_context
                    )
                    _record_notified(actor_user)


        # === 3D. Incident Resolved MSP Admin Notification ===
        if event_type == NotificationEvent.INCIDENT_RESOLVED and actor_id:
            actor_user = db.query(User).filter(User.id == actor_id, User.is_active == True).first()
            if actor_user and not _is_already_notified(actor_user):
                norm_role = self._normalize_user_role(actor_user)
                if norm_role == "MSP Admin" or (not actor_user.customer_id and "admin" in (actor_user.role or "").lower()):
                    self._deliver_to_recipient(
                        db, event_id, actor_user, event_type, ticket, "MSP Admin",
                        title_override, message_override, extra_context
                    )
                    _record_notified(actor_user)

        # === 4. Resolving Agent Resolution (on Closure / Auto-Close) ===
        # When an incident is Closed or Auto-Closed, notify the agent who resolved it
        if event_type in (NotificationEvent.INCIDENT_CLOSED, NotificationEvent.INCIDENT_AUTO_CLOSED):
            resolver_id = getattr(ticket, "resolved_by", None) or ticket.assigned_to_id
            if resolver_id:
                resolver_user = db.query(User).filter(User.id == resolver_id, User.is_active == True).first()
                if resolver_user and not _is_already_notified(resolver_user):
                    if self._is_recipient_allowed_under_internal_support(resolver_user, ticket, has_internal_support):
                        self._deliver_to_recipient(
                            db, event_id, resolver_user, event_type, ticket, "Resolving Agent",
                            title_override, message_override, extra_context
                        )
                        _record_notified(resolver_user)

        # === 5. Group Transfers Resolution (Section 6) ===
        # Source Group Manager, Source Group Agent, Target Group Manager, Target Group Agent
        if event_type == NotificationEvent.INCIDENT_GROUP_TRANSFERRED:
            # A. Source Group Manager & Agent
            src_group_id = extra_context.get("source_group_id") or ticket.previous_assignment_group_id
            if src_group_id:
                src_managers = self._get_group_managers(db, src_group_id)
                for sm in src_managers:
                    if not _is_already_notified(sm) and self._is_recipient_allowed_under_internal_support(sm, ticket, has_internal_support):
                        self._deliver_to_recipient(
                            db, event_id, sm, event_type, ticket, "Source Group Manager",
                            title_override, message_override, extra_context
                        )
                        _record_notified(sm)

            src_agent_id = extra_context.get("source_agent_id") or extra_context.get("previous_assigned_to_id")
            if src_agent_id and isinstance(src_agent_id, str):
                try:
                    src_agent_id = UUID(src_agent_id)
                except Exception:
                    pass
            if src_agent_id:
                src_agent = db.query(User).filter(User.id == src_agent_id, User.is_active == True).first()
                if src_agent and not _is_already_notified(src_agent):
                    if self._is_recipient_allowed_under_internal_support(src_agent, ticket, has_internal_support):
                        self._deliver_to_recipient(
                            db, event_id, src_agent, event_type, ticket, "Source Group Agent",
                            title_override, message_override, extra_context
                        )
                        _record_notified(src_agent)

            # B. Target Group Agent / Pool Agents (Matrix Row 6: Source Group Manager only;
            #    Target Group Manager is not notified on Group Transfer unless Incident Creator/Initiator)
            tgt_group_id = extra_context.get("target_group_id") or ticket.assignment_group_id
            tgt_agent_id = extra_context.get("target_agent_id") or ticket.assigned_to_id
            if tgt_agent_id and isinstance(tgt_agent_id, str):
                try:
                    tgt_agent_id = UUID(tgt_agent_id)
                except Exception:
                    pass
            if tgt_agent_id:
                tgt_agent = db.query(User).filter(User.id == tgt_agent_id, User.is_active == True, User.is_deleted.isnot(True)).first()
                if tgt_agent and not _is_already_notified(tgt_agent):
                    if self._is_recipient_allowed_under_internal_support(tgt_agent, ticket, has_internal_support):
                        self._deliver_to_recipient(
                            db, event_id, tgt_agent, event_type, ticket, "Target Group Agent",
                            title_override, message_override, extra_context
                        )
                        _record_notified(tgt_agent)
            elif tgt_group_id:
                # If transferred to group without specific agent assigned, notify all eligible agents in newly assigned group
                tgt_members = self._get_group_members(db, tgt_group_id)
                for tm_agent in tgt_members:
                    if not _is_already_notified(tm_agent) and str(tm_agent.id) != actor_str:
                        if self._is_recipient_allowed_under_internal_support(tm_agent, ticket, has_internal_support):
                            self._deliver_to_recipient(
                                db, event_id, tm_agent, event_type, ticket, "Target Group Agent",
                                title_override, message_override, extra_context
                            )
                            _record_notified(tm_agent)

            # C. Transfer Initiator (Agent or MSP Admin who transferred)
            if actor_id:
                actor_user = db.query(User).filter(User.id == actor_id, User.is_active == True, User.is_deleted.isnot(True)).first()
                if actor_user and not _is_already_notified(actor_user):
                    init_label = "MSP Admin" if self._normalize_user_role(actor_user) == "MSP Admin" else "Transfer Initiator"
                    if init_label == "MSP Admin" or self._is_recipient_allowed_under_internal_support(actor_user, ticket, has_internal_support):
                        self._deliver_to_recipient(
                            db, event_id, actor_user, event_type, ticket, init_label,
                            title_override, message_override, extra_context
                        )
                        _record_notified(actor_user)

        # === 6. Standard Group Manager Resolution ===
        # Requirement 4: On creation, Group Manager gets M + N specifically when P1 / P2 incident is raised.
        # Other manager events: Escalation, SLA breach, SLA Warning (>=75%), Resolution, Closure, Reopen,
        # Hold, SLA Pause (Pending Customer), and SLA Resume (Work Resumed).
        resolved_group_id = ticket.assignment_group_id
        if not resolved_group_id and ticket.assigned_group:
            ag = db.query(AssignmentGroup).filter(
                func.lower(AssignmentGroup.name) == ticket.assigned_group.strip().lower(),
                AssignmentGroup.is_deleted.isnot(True)
            ).first()
            if ag:
                resolved_group_id = ag.id

        is_p1_p2 = False
        priority_str = str(getattr(ticket, "priority", "")).upper()
        if "P1" in priority_str or "P2" in priority_str or "CRITICAL" in priority_str or "HIGH" in priority_str or priority_str in ("1", "2"):
            is_p1_p2 = True

        should_notify_manager = False
        if event_type == NotificationEvent.INCIDENT_CREATED:
            should_notify_manager = is_p1_p2
        elif event_type in (
            NotificationEvent.INCIDENT_ASSIGNED,
            NotificationEvent.INCIDENT_REASSIGNED,
            NotificationEvent.ON_HOLD,
            NotificationEvent.WORK_RESUMED,
            NotificationEvent.INCIDENT_RESOLVED,
            NotificationEvent.INCIDENT_CLOSED,
            NotificationEvent.INCIDENT_AUTO_CLOSED,
            NotificationEvent.INCIDENT_ESCALATED,
            NotificationEvent.SLA_BREACHED,
        ):
            should_notify_manager = True
        elif event_type == NotificationEvent.SLA_WARNING:
            pct_val = extra_context.get("threshold") or extra_context.get("sla_percent") or 0
            if isinstance(pct_val, str):
                pct_val = int(pct_val.replace("%", "").strip()) if pct_val.replace("%", "").strip().isdigit() else 0
            should_notify_manager = (pct_val >= 75)

        if should_notify_manager:
            managers = self._get_group_managers(db, resolved_group_id, ticket=ticket)
            for mgr in managers:
                is_mgr_confirmation = event_type in (
                    NotificationEvent.INCIDENT_ASSIGNED,
                    NotificationEvent.INCIDENT_REASSIGNED,
                    NotificationEvent.INCIDENT_RESOLVED,
                    NotificationEvent.INCIDENT_CLOSED,
                )
                if not _is_already_notified(mgr) and (str(mgr.id) != actor_str or is_mgr_confirmation or is_p1_p2):
                    if self._is_recipient_allowed_under_internal_support(mgr, ticket, has_internal_support):
                        self._deliver_to_recipient(
                            db, event_id, mgr, event_type, ticket, "Group Manager",
                            title_override, message_override, extra_context
                        )
                        _record_notified(mgr)

        # === 6. MSP Admin & Customer Admin Resolution (for Escalations & Breaches per policy) ===
        if event_type in (NotificationEvent.INCIDENT_ESCALATED, NotificationEvent.SLA_BREACHED):
            # 1. Deliver to Customer Administrators
            if ticket.customer_id:
                cust_admin_filters = [
                    User.customer_id == ticket.customer_id,
                    User.is_active == True,
                    User.is_deleted.isnot(True),
                    or_(
                        func.lower(User.role).in_(["customer_admin", "admin", "administrator"]),
                        func.lower(User.role).like("%admin%")
                    ),
                ]
                if ticket.msp_id:
                    cust_admin_filters.append(User.msp_id == ticket.msp_id)
                cust_admins = db.query(User).filter(*cust_admin_filters).all()
                for ca in cust_admins:
                    if not self._is_admin_role(ca):
                        continue
                    if not _is_already_notified(ca) and str(ca.id) != actor_str:
                        self._deliver_to_recipient(
                            db, event_id, ca, event_type, ticket, "Customer Admin",
                            title_override, message_override, extra_context
                        )
                        _record_notified(ca)

            # 2. Deliver to MSP Administrators
            is_msp_transition = extra_context.get("is_msp_escalation") or ticket.waiting_for_msp or (not ticket.customer_id) or ticket.is_escalated
            if is_msp_transition or ticket.msp_id:
                msp_admins = db.query(User).filter(
                    User.msp_id == ticket.msp_id,
                    User.customer_id.is_(None),
                    User.is_active == True,
                    User.is_deleted.isnot(True),
                    or_(
                        func.lower(User.role).in_(["msp_admin", "admin", "administrator", "super_admin"]),
                        func.lower(User.role).like("%admin%")
                    )
                ).all()
                for ma in msp_admins:
                    if not self._is_admin_role(ma):
                        continue
                    if not _is_already_notified(ma) and str(ma.id) != actor_str:
                        self._deliver_to_recipient(
                            db, event_id, ma, event_type, ticket, "MSP Admin",
                            title_override, message_override, extra_context
                        )
                        _record_notified(ma)

            # 3. Deliver to Previous Group Manager if transferred/escalated across groups
            prev_grp_id = getattr(ticket, "previous_assignment_group_id", None) or (extra_context.get("source_group_id") if extra_context else None)
            if prev_grp_id and (not resolved_group_id or str(resolved_group_id) != str(prev_grp_id)):
                try:
                    g_uuid = UUID(str(prev_grp_id)) if not isinstance(prev_grp_id, UUID) else prev_grp_id
                except Exception:
                    g_uuid = prev_grp_id
                for pm in self._get_group_managers(db, g_uuid, ticket=ticket):
                    if not _is_already_notified(pm) and (str(pm.id) != actor_str or event_type == NotificationEvent.INCIDENT_ESCALATED):
                        if self._is_recipient_allowed_under_internal_support(pm, ticket, has_internal_support):
                            self._deliver_to_recipient(
                                db, event_id, pm, event_type, ticket, "Group Manager",
                                title_override, message_override, extra_context
                            )
                            _record_notified(pm)

            # 4. Deliver to Previous Assigned Agent if transferred/escalated
            prev_agent_id = (extra_context.get("source_agent_id") or extra_context.get("previous_agent_id")) if extra_context else None
            if prev_agent_id and (not ticket.assigned_to_id or str(ticket.assigned_to_id) != str(prev_agent_id)):
                try:
                    a_uuid = UUID(str(prev_agent_id)) if not isinstance(prev_agent_id, UUID) else prev_agent_id
                except Exception:
                    a_uuid = prev_agent_id
                pa = db.query(User).filter(User.id == a_uuid, User.is_active == True, User.is_deleted.isnot(True)).first()
                if pa and not _is_already_notified(pa) and (str(pa.id) != actor_str or event_type == NotificationEvent.INCIDENT_ESCALATED):
                    if self._is_recipient_allowed_under_internal_support(pa, ticket, has_internal_support):
                        self._deliver_to_recipient(
                            db, event_id, pa, event_type, ticket, "Assigned Agent",
                            title_override, message_override, extra_context
                        )
                        _record_notified(pa)

        # === 6B. Incident Assigned to a Group (Action 2) ===
        # Trigger: When an incident is assigned or routed to an assignment group.
        # Recipients:
        # - Agents belonging to the assigned group
        # - Manager of the assigned group
        # - Agent who raised the incident (handled in Step 6H)
        if ticket.assignment_group_id and not ticket.assigned_to_id and event_type in (
            NotificationEvent.INCIDENT_ASSIGNED,
            NotificationEvent.INCIDENT_REASSIGNED,
            NotificationEvent.INCIDENT_CREATED
        ):
            group_members = self._get_group_members(db, ticket.assignment_group_id)
            for gm in group_members:
                if not _is_already_notified(gm):
                    if self._is_recipient_allowed_under_internal_support(gm, ticket, has_internal_support):
                        self._deliver_to_recipient(
                            db, event_id, gm, event_type, ticket, "Group Agent",
                            title_override, message_override, extra_context
                        )
                        _record_notified(gm)

            if event_type != NotificationEvent.INCIDENT_CREATED:
                group_managers = self._get_group_managers(db, ticket.assignment_group_id, ticket=ticket)
                for mgr in group_managers:
                    if not _is_already_notified(mgr):
                        if self._is_recipient_allowed_under_internal_support(mgr, ticket, has_internal_support):
                            self._deliver_to_recipient(
                                db, event_id, mgr, event_type, ticket, "Group Manager",
                                title_override, message_override, extra_context
                            )
                            _record_notified(mgr)

        # === 6C. Incident Manager Transfer (Action 5) ===
        # Trigger: When an incident is transferred or reassigned to another manager.
        # Recipients:
        # - Previous incident manager
        # - New incident manager
        # - Relevant admin
        # - All agents currently working on the incident
        # - Agent who raised the incident (handled in Step 6H)
        if event_type == NotificationEvent.INCIDENT_MANAGER_TRANSFERRED:
            # 1. Previous incident manager
            prev_mgr_id = extra_context.get("previous_manager_id") or extra_context.get("source_manager_id")
            if prev_mgr_id:
                try:
                    pm_uuid = UUID(str(prev_mgr_id)) if not isinstance(prev_mgr_id, UUID) else prev_mgr_id
                    prev_mgr = db.query(User).filter(User.id == pm_uuid, User.is_active == True, User.is_deleted == False).first()
                    if prev_mgr and not _is_already_notified(prev_mgr):
                        if self._is_recipient_allowed_under_internal_support(prev_mgr, ticket, has_internal_support):
                            self._deliver_to_recipient(
                                db, event_id, prev_mgr, event_type, ticket, "Previous Manager",
                                title_override, message_override, extra_context
                            )
                            _record_notified(prev_mgr)
                except Exception as ex:
                    logger.warning(f"Error notifying previous manager: {ex}")

            # 2. New incident manager
            new_mgr_id = extra_context.get("new_manager_id") or extra_context.get("target_manager_id")
            if new_mgr_id:
                try:
                    nm_uuid = UUID(str(new_mgr_id)) if not isinstance(new_mgr_id, UUID) else new_mgr_id
                    new_mgr = db.query(User).filter(User.id == nm_uuid, User.is_active == True, User.is_deleted == False).first()
                    if new_mgr and not _is_already_notified(new_mgr):
                        if self._is_recipient_allowed_under_internal_support(new_mgr, ticket, has_internal_support):
                            self._deliver_to_recipient(
                                db, event_id, new_mgr, event_type, ticket, "New Manager",
                                title_override, message_override, extra_context
                            )
                            _record_notified(new_mgr)
                except Exception as ex:
                    logger.warning(f"Error notifying new manager: {ex}")
            elif ticket.assignment_group_id:
                for mgr in self._get_group_managers(db, ticket.assignment_group_id, ticket=ticket):
                    if not _is_already_notified(mgr):
                        if self._is_recipient_allowed_under_internal_support(mgr, ticket, has_internal_support):
                            self._deliver_to_recipient(
                                db, event_id, mgr, event_type, ticket, "New Manager",
                                title_override, message_override, extra_context
                            )
                            _record_notified(mgr)

            # 3. Relevant admin (Customer Admin or MSP Admin)
            if ticket.customer_id:
                cust_admins = db.query(User).filter(
                    User.customer_id == ticket.customer_id,
                    User.is_active == True,
                    User.is_deleted == False,
                    or_(
                        func.lower(User.role).in_(["customer_admin", "admin", "administrator"]),
                        func.lower(User.role).like("%admin%")
                    )
                ).all()
                for ca in cust_admins:
                    if not _is_already_notified(ca):
                        self._deliver_to_recipient(
                            db, event_id, ca, event_type, ticket, "Customer Admin",
                            title_override, message_override, extra_context
                        )
                        _record_notified(ca)
            if ticket.msp_id:
                msp_admins = db.query(User).filter(
                    User.msp_id == ticket.msp_id,
                    User.customer_id.is_(None),
                    User.is_active == True,
                    User.is_deleted == False,
                    or_(
                        func.lower(User.role).in_(["msp_admin", "admin", "administrator", "super_admin"]),
                        func.lower(User.role).like("%admin%")
                    )
                ).all()
                for ma in msp_admins:
                    if not _is_already_notified(ma):
                        self._deliver_to_recipient(
                            db, event_id, ma, event_type, ticket, "MSP Admin",
                            title_override, message_override, extra_context
                        )
                        _record_notified(ma)

            # 4. Working agents on the incident
            for wa in self._get_working_agents(db, ticket, extra_context):
                if not _is_already_notified(wa) and str(wa.id) != actor_str:
                    self._deliver_to_recipient(
                        db, event_id, wa, event_type, ticket, "Assigned Agent",
                        title_override, message_override, extra_context
                    )
                    _record_notified(wa)

        # === 6D. Request for Information (Action 6) ===
        # Trigger: When a working agent requests additional information from the incident requester.
        # Direct notification is sent only to the original customer requester (handled in Step 1).
        # Unrelated MSP users and customer admins are not notified.
        if event_type in (NotificationEvent.PENDING_CUSTOMER, NotificationEvent.INFORMATION_REQUESTED):
            pass

        # === 6E. Incident Comment and Attachment (Action 7) ===
        # Trigger: Whenever a comment is added or a document/attachment is uploaded.
        # Recipients:
        # - All agents currently working on the incident
        # - Agent who raised the incident (handled in Step 6H)
        if event_type in (
            NotificationEvent.PUBLIC_COMMENT_ADDED,
            NotificationEvent.COMMENT_WITH_ATTACHMENTS,
            NotificationEvent.WORK_NOTE_ADDED
        ):
            for wa in self._get_working_agents(db, ticket, extra_context):
                wa_email = (wa.email or "").strip().lower()
                is_wa_author = bool((actor_str and str(wa.id) == actor_str) or (author_email and wa_email == author_email))
                if not _is_already_notified(wa) and not is_wa_author:
                    self._deliver_to_recipient(
                        db, event_id, wa, event_type, ticket, "Assigned Agent",
                        title_override, message_override, extra_context
                    )
                    _record_notified(wa)

            if not ticket.assigned_to_id and resolved_group_id:
                for mgr in self._get_group_managers(db, resolved_group_id, ticket=ticket):
                    mgr_email = (mgr.email or "").strip().lower()
                    is_mgr_author = bool((actor_str and str(mgr.id) == actor_str) or (author_email and mgr_email == author_email))
                    if not _is_already_notified(mgr) and not is_mgr_author:
                        if self._is_recipient_allowed_under_internal_support(mgr, ticket, has_internal_support):
                            self._deliver_to_recipient(
                                db, event_id, mgr, event_type, ticket, "Group Manager",
                                title_override, message_override, extra_context
                            )
                            _record_notified(mgr)

        # === 6F. Incident Resolved (Action 8) ===
        # Trigger: When an agent resolves an incident.
        # Recipients:
        # - Managers of the relevant assignment group
        # - All agents currently working on the incident
        # - MSP Admin ONLY if MSP Admin resolved it
        # - Agent who raised the incident (handled in Step 6H)
        if event_type == NotificationEvent.INCIDENT_RESOLVED:
            # 1. Managers of the relevant assignment group
            if resolved_group_id:
                for mgr in self._get_group_managers(db, resolved_group_id, ticket=ticket):
                    if not _is_already_notified(mgr):
                        if self._is_recipient_allowed_under_internal_support(mgr, ticket, has_internal_support):
                            self._deliver_to_recipient(
                                db, event_id, mgr, event_type, ticket, "Group Manager",
                                title_override, message_override, extra_context
                            )
                            _record_notified(mgr)

            # 2. All agents currently working on the incident
            for wa in self._get_working_agents(db, ticket, extra_context):
                if not _is_already_notified(wa) and str(wa.id) != actor_str:
                    self._deliver_to_recipient(
                        db, event_id, wa, event_type, ticket, "Assigned Agent",
                        title_override, message_override, extra_context
                    )
                    _record_notified(wa)

            # 3. MSP Admin ONLY if MSP Admin resolved the incident
            resolver_actor = _safe_get_user(actor_id or getattr(ticket, "resolved_by", None))
            if resolver_actor and self._normalize_user_role(resolver_actor) == "MSP Admin" and not _is_already_notified(resolver_actor):
                self._deliver_to_recipient(
                    db, event_id, resolver_actor, event_type, ticket, "MSP Admin",
                    title_override, message_override, extra_context
                )
                _record_notified(resolver_actor)

        # === 6G. Incident Closed (Action 9) ===
        # Trigger: When an incident is officially closed.
        # Recipients:
        # - Agent who closed the incident
        # - Agent who resolved the incident
        # - Managers of the relevant assignment group
        # - Agent who raised the incident (handled in Step 6H)
        if event_type in (NotificationEvent.INCIDENT_CLOSED, NotificationEvent.INCIDENT_AUTO_CLOSED):
            # 1. Agent who closed the incident
            closer_id = getattr(ticket, "closed_by", None) or actor_id
            if closer_id:
                try:
                    c_uuid = UUID(str(closer_id)) if not isinstance(closer_id, UUID) else closer_id
                    closer = db.query(User).filter(User.id == c_uuid, User.is_active == True, User.is_deleted.isnot(True)).first()
                    if closer and not _is_already_notified(closer):
                        if self._is_recipient_allowed_under_internal_support(closer, ticket, has_internal_support):
                            self._deliver_to_recipient(
                                db, event_id, closer, event_type, ticket, "Closing Agent",
                                title_override, message_override, extra_context
                            )
                            _record_notified(closer)
                except Exception as ex:
                    logger.warning(f"Error notifying closing agent: {ex}")

            # 2. Agent who resolved the incident
            resolver_id = getattr(ticket, "resolved_by", None)
            if resolver_id:
                try:
                    r_uuid = UUID(str(resolver_id)) if not isinstance(resolver_id, UUID) else resolver_id
                    resolver = db.query(User).filter(User.id == r_uuid, User.is_active == True, User.is_deleted.isnot(True)).first()
                    if resolver and not _is_already_notified(resolver):
                        if self._is_recipient_allowed_under_internal_support(resolver, ticket, has_internal_support):
                            self._deliver_to_recipient(
                                db, event_id, resolver, event_type, ticket, "Resolving Agent",
                                title_override, message_override, extra_context
                            )
                            _record_notified(resolver)
                except Exception as ex:
                    logger.warning(f"Error notifying resolving agent: {ex}")

            # 3. Managers of the relevant assignment group
            if resolved_group_id:
                for mgr in self._get_group_managers(db, resolved_group_id, ticket=ticket):
                    if not _is_already_notified(mgr):
                        if self._is_recipient_allowed_under_internal_support(mgr, ticket, has_internal_support):
                            self._deliver_to_recipient(
                                db, event_id, mgr, event_type, ticket, "Group Manager",
                                title_override, message_override, extra_context
                            )
                            _record_notified(mgr)

        # === 6H. Universal Staff Creator Delivery (Rule 10.2) ===
        # Staff who raised the incident receive applicable lifecycle notifications (excl. actor),
        # NEVER WORK_NOTE_ADDED, and End User creators never receive internal transfer/escalation.
        applicable_creator_events = {
            NotificationEvent.INCIDENT_CREATED,
            NotificationEvent.INCIDENT_ASSIGNED,
            NotificationEvent.INCIDENT_REASSIGNED,
            NotificationEvent.INCIDENT_ESCALATED,
            NotificationEvent.INCIDENT_GROUP_TRANSFERRED,
            NotificationEvent.INCIDENT_MANAGER_TRANSFERRED,
            NotificationEvent.PENDING_CUSTOMER,
            NotificationEvent.INFORMATION_REQUESTED,
            NotificationEvent.ON_HOLD,
            NotificationEvent.WORK_RESUMED,
            NotificationEvent.PUBLIC_COMMENT_ADDED,
            NotificationEvent.COMMENT_WITH_ATTACHMENTS,
            NotificationEvent.INCIDENT_RESOLVED,
            NotificationEvent.INCIDENT_CLOSED,
            NotificationEvent.INCIDENT_AUTO_CLOSED,
        }
        if event_type in applicable_creator_events:
            creator_user = self._get_ticket_creator(db, ticket)
            if creator_user:
                is_internal_only_event = event_type in (
                    NotificationEvent.INCIDENT_ESCALATED,
                    NotificationEvent.INCIDENT_GROUP_TRANSFERRED,
                    NotificationEvent.INCIDENT_MANAGER_TRANSFERRED,
                )
                if not (is_internal_only_event and self._is_end_user_role(creator_user)):
                    cr_email = (creator_user.email or "").strip().lower()
                    is_cr_author = bool((actor_str and str(creator_user.id) == actor_str) or (author_email and cr_email == author_email))
                    if not _is_already_notified(creator_user) and not is_cr_author:
                        self._deliver_to_recipient(
                            db, event_id, creator_user, event_type, ticket, "Incident Creator",
                            title_override, message_override, extra_context
                        )
                        _record_notified(creator_user)

        # Update Outbox status
        if outbox_id:
            try:
                ob = db.query(NotificationOutbox).filter(NotificationOutbox.id == outbox_id).first()
                if ob:
                    ob.status = "PROCESSED"
                    ob.processed_at = datetime.utcnow()
                    db.add(ob)
                    db.commit()
            except Exception as e:
                logger.warning(f"[OUTBOX] Error marking outbox {outbox_id} processed: {e}")

    def recover_pending_outbox(self, db: Session, max_age_seconds: int = 45, batch_limit: int = 20) -> int:
        """
        Retries stale PENDING NotificationOutbox entries that were interrupted by
        transient DB/network errors or worker restarts. Deduplication in NotificationAuditLog
        guarantees no duplicate deliveries.
        """
        from app.models.ticket import Ticket as TicketModel
        cutoff = datetime.utcnow() - timedelta(seconds=max_age_seconds)
        stale_rows = (
            db.query(NotificationOutbox)
            .filter(
                NotificationOutbox.status == "PENDING",
                NotificationOutbox.created_at <= cutoff,
                or_(NotificationOutbox.attempts.is_(None), NotificationOutbox.attempts < 3),
            )
            .order_by(NotificationOutbox.created_at.asc())
            .limit(batch_limit)
            .all()
        )
        recovered = 0
        for ob in stale_rows:
            ob.attempts = (ob.attempts or 0) + 1
            db.add(ob)
            db.commit()
            if not ob.ticket_id:
                ob.status = "FAILED"
                db.add(ob)
                db.commit()
                continue
            ticket = db.query(TicketModel).filter(TicketModel.id == ob.ticket_id).first()
            if not ticket:
                ob.status = "FAILED"
                db.add(ob)
                db.commit()
                continue
            try:
                ctx = dict(ob.payload or {})
                self._process_dispatch(
                    db=db,
                    event_id=ob.event_id,
                    event_type=ob.event_type,
                    ticket=ticket,
                    actor_id=ob.actor_id,
                    actor_role=ob.actor_role or "System",
                    title_override=None,
                    message_override=None,
                    extra_context=ctx,
                    outbox_id=ob.id,
                )
                recovered += 1
            except Exception as ex:
                logger.warning(f"[OUTBOX] Recovery retry failed for {ob.id}: {ex}")
                if (ob.attempts or 0) >= 3:
                    ob.status = "FAILED"
                    ob.error_message = str(ex)[:500]
                    db.add(ob)
                    db.commit()
        return recovered

    def _check_customer_internal_support(self, db: Session, ticket: Ticket) -> bool:
        """Reads authoritative customer internal-support availability configuration."""
        if ticket.support_team_available is not None:
            return bool(ticket.support_team_available)
        if ticket.customer_id:
            cust = db.query(Customer).filter(Customer.id == ticket.customer_id).first()
            if cust and cust.support_team_available is not None:
                return bool(cust.support_team_available)
        return True

    def _is_recipient_allowed_under_internal_support(
        self,
        recipient: User,
        ticket: Ticket,
        has_internal_support: bool
    ) -> bool:
        """
        Enforces Section 8:
        If internal support is disabled, exclude customer-internal support recipients.
        Only MSP agents, MSP managers, and customer requesters may receive notifications.
        """
        # Strict MSP tenant isolation
        if ticket.msp_id and recipient.msp_id and str(ticket.msp_id) != str(recipient.msp_id):
            return False

        if not has_internal_support:
            # Internal support is disabled:
            # Allow the requester, ticket creator, and assigned working agent:
            req_id = getattr(ticket, "requester_id", None)
            creator_id = getattr(ticket, "created_by_user_id", None) or getattr(ticket, "created_by", None)
            assigned_id = getattr(ticket, "assigned_to_id", None)
            recip_id_str = str(recipient.id)

            if recip_id_str in [str(req_id), str(creator_id), str(assigned_id)]:
                return True

            if recipient.customer_id:
                # If recipient is another agent or manager of the customer organization, exclude!
                if self._is_agent_role(recipient) or self._is_manager_role(recipient):
                    return False
        return True

    def _get_group_managers(self, db: Session, group_id: Optional[UUID], ticket: Optional[Ticket] = None) -> List[User]:
        """
        Resolves active group managers for an assignment group with comprehensive multi-tier fallback:
        1. From GroupManager association table (both relationship and direct query by manager_id)
        2. From User table with assignment_group_id == group_id and manager role
        3. If group_id was missing but ticket.assigned_group (name string) is set, resolve group by name
        4. If group has no manager, check assigned agent's direct/GroupMember groups & reporting manager
        5. Final fallback for assigned incidents: active tenant managers matching active ownership scope
        """
        if not group_id and ticket:
            group_id = ticket.assignment_group_id
            raw_grp_name = (getattr(ticket, "assigned_group", None) or "").strip()
            if not group_id and raw_grp_name and raw_grp_name.lower() not in (
                "general", "general queue", "unassigned", "pending msp", "none", ""
            ):
                ag_q = db.query(AssignmentGroup).filter(
                    func.lower(AssignmentGroup.name) == raw_grp_name.lower(),
                    AssignmentGroup.is_deleted.isnot(True)
                )
                if getattr(ticket, "msp_id", None):
                    ag_q = ag_q.filter(AssignmentGroup.msp_id == ticket.msp_id)
                ag = ag_q.first()
                if ag:
                    group_id = ag.id

        managers: List[User] = []
        seen_ids: Set[UUID] = set()
        seen_emails: Set[str] = set()

        def _add_mgr(u: Optional[User]):
            if not u or not u.is_active or getattr(u, "is_deleted", False) or self._is_hidden_problem_role(u):
                return
            m_email = (u.email or "").strip().lower()
            if u.id not in seen_ids and (not m_email or m_email not in seen_emails):
                managers.append(u)
                seen_ids.add(u.id)
                if m_email:
                    seen_emails.add(m_email)

        def _collect_managers_for_group(target_gid: UUID):
            # 1. From GroupManager records
            gm_filters = [GroupManager.group_id == target_gid]
            if hasattr(GroupManager, "is_deleted"):
                gm_filters.append(GroupManager.is_deleted.isnot(True))
            gm_records = db.query(GroupManager).filter(*gm_filters).all()
            for gm in gm_records:
                mgr = gm.manager or db.query(User).filter(User.id == gm.manager_id).first()
                _add_mgr(mgr)

            # 2. From User table with matching assignment_group_id and manager role
            direct_managers = db.query(User).filter(
                User.assignment_group_id == target_gid,
                func.lower(User.role).like("%manager%"),
                User.is_active == True,
                User.is_deleted.isnot(True)
            ).all()
            for dm in direct_managers:
                _add_mgr(dm)

        if group_id and isinstance(group_id, str):
            try:
                group_id = UUID(group_id)
            except Exception:
                pass

        if group_id:
            _collect_managers_for_group(group_id)

        # 3. Fallback: Only when group has no configured manager, check assigned engineer's
        # direct/GroupMember groups and reporting manager.
        agent = None
        if not managers and ticket and ticket.assigned_to_id:
            agent = db.query(User).filter(User.id == ticket.assigned_to_id).first()
            if agent:
                agent_group_ids: List[UUID] = []
                if getattr(agent, "assignment_group_id", None) and agent.assignment_group_id != group_id:
                    agent_group_ids.append(agent.assignment_group_id)
                try:
                    gm_q = db.query(GroupMember).filter(GroupMember.user_id == agent.id)
                    if hasattr(GroupMember, "is_deleted"):
                        gm_q = gm_q.filter(GroupMember.is_deleted.isnot(True))
                    for mem in gm_q.all():
                        if mem.group_id and mem.group_id != group_id and mem.group_id not in agent_group_ids:
                            agent_group_ids.append(mem.group_id)
                except Exception:
                    pass

                for ag_id in agent_group_ids:
                    ag_obj = db.query(AssignmentGroup).filter(
                        AssignmentGroup.id == ag_id,
                        AssignmentGroup.is_deleted.isnot(True),
                        AssignmentGroup.is_active == True,
                    ).first()
                    if not ag_obj:
                        continue
                    if getattr(ticket, "msp_id", None) and getattr(ag_obj, "msp_id", None) and str(ag_obj.msp_id) != str(ticket.msp_id):
                        continue
                    _collect_managers_for_group(ag_obj.id)

                if not managers:
                    rep_id = getattr(agent, "reports_to_user_id", None) or getattr(agent, "manager_id", None)
                    if rep_id:
                        rep_mgr = db.query(User).filter(User.id == rep_id, User.is_active == True, User.is_deleted.isnot(True)).first()
                        _add_mgr(rep_mgr)

        # 4. Final fallback for assigned incidents when no group/reporting manager exists
        if not managers and ticket and ticket.assigned_to_id:
            has_internal = self._check_customer_internal_support(db, ticket)
            org_mgr_q = db.query(User).filter(
                User.is_active == True,
                User.is_deleted.isnot(True),
                func.lower(User.role).like("%manager%"),
            )
            use_customer_scope = bool(
                ticket.customer_id
                and has_internal
                and not getattr(ticket, "waiting_for_msp", False)
                and (agent is None or getattr(agent, "customer_id", None) is not None)
            )
            if use_customer_scope:
                org_mgr_q = org_mgr_q.filter(User.customer_id == ticket.customer_id)
                if ticket.msp_id:
                    org_mgr_q = org_mgr_q.filter(User.msp_id == ticket.msp_id)
            elif ticket.msp_id:
                org_mgr_q = org_mgr_q.filter(User.msp_id == ticket.msp_id, User.customer_id.is_(None))
            else:
                org_mgr_q = None

            if org_mgr_q is not None:
                for om in org_mgr_q.all():
                    if not self._is_end_user_role(om):
                        _add_mgr(om)

        return managers

    def _deliver_to_recipient(
        self,
        db: Session,
        event_id: str,
        recipient: User,
        event_type: str,
        ticket: Optional[Ticket],
        role_label: str,
        title_override: Optional[str],
        message_override: Optional[str],
        extra_context: Dict[str, Any]
    ):
        """
        Evaluates permissions, deduplicates, and delivers In-App and Email notifications.
        Logs audit record for each channel attempt.
        """
        if getattr(recipient, "notifications_enabled", True) is False:
            return
        raw_mode = getattr(recipient, "notification_mode", None)
        mode = str(raw_mode).strip().lower() if raw_mode else "all"
        if mode not in ("all", "email_only", "in_app_only", "none"):
            mode = "all"
        if mode == "none":
            return

        # Never send comment or work note notifications to the person who wrote them
        norm_ev = str(event_type).lower().replace(".", "_")
        if (
            event_type in (NotificationEvent.PUBLIC_COMMENT_ADDED, NotificationEvent.COMMENT_WITH_ATTACHMENTS, NotificationEvent.WORK_NOTE_ADDED, NotificationEvent.CUSTOMER_REPLIED)
            or "comment" in norm_ev
            or "note" in norm_ev
            or "attachment" in norm_ev
        ):
            recip_id_str = str(getattr(recipient, "id", "") or "").strip().lower()
            recip_email_str = str(getattr(recipient, "email", "") or "").strip().lower()
            recip_name_str = str(getattr(recipient, "full_name", "") or "").strip().lower()
            act_id = str(extra_context.get("actor_id") or "").strip().lower() if extra_context else ""
            act_email = str(extra_context.get("author_email") or extra_context.get("actor_email") or "").strip().lower() if extra_context else ""
            act_name = str(extra_context.get("author_name") or extra_context.get("actor_name") or "").strip().lower() if extra_context else ""
            if (act_id and recip_id_str == act_id) or (act_email and recip_email_str == act_email) or (act_name and recip_name_str and act_name == recip_name_str):
                logger.info(f"[NOTIFICATION] Suppressing notification to author: id={recip_id_str}")
                return

        # Channel Matrix & Activity Restrictions
        in_app_enabled, email_enabled = self._resolve_channel_eligibility(
            db, role_label, event_type, recipient, extra_context
        )

        title, message = self._build_event_content(
            event_type, ticket, role_label, title_override, message_override, extra_context, db=db
        )

        ticket_id = ticket.id if ticket else None
        ticket_number = ticket.ticket_number if ticket else "SYSTEM"
        msp_id = ticket.msp_id if ticket else recipient.msp_id
        customer_id = ticket.customer_id if ticket else recipient.customer_id

        # ── 1. Deliver In-App Notification ────────────────────────────────────
        if in_app_enabled:
            # Deduplication check in audit log
            existing_audit = db.query(NotificationAuditLog).filter(
                NotificationAuditLog.event_id == event_id,
                or_(
                    NotificationAuditLog.recipient_id == recipient.id,
                    func.lower(NotificationAuditLog.recipient_email) == (recipient.email or "").strip().lower()
                ),
                NotificationAuditLog.notification_channel == "in_app"
            ).first()

            if not existing_audit:
                try:
                    notif = InAppNotification(
                        user_id=recipient.id,
                        title=title,
                        message=message,
                        ticket_id=ticket_id,
                        ticket_number=ticket_number,
                        notification_type=event_type,
                        is_read=False,
                        msp_id=msp_id,
                        customer_id=customer_id
                    )
                    db.add(notif)

                    audit = NotificationAuditLog(
                        event_id=event_id,
                        incident_id=ticket_id,
                        ticket_number=ticket_number,
                        recipient_id=recipient.id,
                        recipient_email=recipient.email,
                        recipient_role=role_label,
                        notification_channel="in_app",
                        notification_type=event_type,
                        delivery_status="SENT",
                        attempt_count=1,
                        sent_at=datetime.utcnow(),
                        msp_id=msp_id,
                        customer_id=customer_id
                    )
                    db.add(audit)
                    db.commit()
                except Exception as e:
                    db.rollback()
                    logger.warning(f"[NOTIFICATION] In-app delivery error for {recipient.id}: {e}")

        # ── 2. Deliver Email Notification ─────────────────────────────────────
        if email_enabled and recipient.email:
            existing_audit = db.query(NotificationAuditLog).filter(
                NotificationAuditLog.event_id == event_id,
                or_(
                    NotificationAuditLog.recipient_id == recipient.id,
                    func.lower(NotificationAuditLog.recipient_email) == recipient.email.strip().lower()
                ),
                NotificationAuditLog.notification_channel == "email"
            ).first()

            if not existing_audit:
                delivery_status = "SENT"
                err_msg = None
                ctx = dict(extra_context)
                ctx["recipient_role"] = role_label
                ctx["recipient_id"] = str(recipient.id)
                ctx["recipient_customer_id"] = str(recipient.customer_id) if getattr(recipient, "customer_id", None) else None
                ctx["recipient_user_role"] = getattr(recipient, "role", None)
                ctx["recipient_is_end_user"] = self._is_end_user_role(recipient)
                if ticket and not ctx.get("incident_url"):
                    try:
                        from app.services.url_service import UrlService
                        ctx["incident_url"] = UrlService.get_incident_url(
                            ticket,
                            portal_base_url=ctx.get("portal_base_url"),
                            recipient_user=recipient,
                            db=db,
                        )
                    except Exception:
                        pass
                try:
                    success = email_service.send_event_notification_email(
                        recipient_email=recipient.email,
                        recipient_name=recipient.full_name or recipient.email,
                        event_type=event_type,
                        title=title,
                        message=message,
                        ticket=ticket,
                        extra_context=ctx,
                        recipient_role=role_label
                    )
                    if not success:
                        delivery_status = "FAILED"
                        err_msg = "Email service returned False"
                except Exception as ex:
                    delivery_status = "FAILED"
                    err_msg = str(ex)
                    logger.warning(f"[NOTIFICATION] Email delivery error for recipient {recipient.id}: {ex}")

                try:
                    audit = NotificationAuditLog(
                        event_id=event_id,
                        incident_id=ticket_id,
                        ticket_number=ticket_number,
                        recipient_id=recipient.id,
                        recipient_email=recipient.email,
                        recipient_role=role_label,
                        notification_channel="email",
                        notification_type=event_type,
                        delivery_status=delivery_status,
                        attempt_count=1,
                        error_details=err_msg,
                        sent_at=datetime.utcnow() if delivery_status == "SENT" else None,
                        msp_id=msp_id,
                        customer_id=customer_id
                    )
                    db.add(audit)
                    db.commit()
                except Exception as ae:
                    db.rollback()
                    logger.warning(f"[NOTIFICATION] Audit log error for email to recipient {recipient.id}: {ae}")

    def _resolve_channel_eligibility(
        self,
        db: Session,
        role_label: str,
        event_type: str,
        recipient: User,
        extra_context: Dict[str, Any]
    ) -> tuple[bool, bool]:
        """
        Evaluates Section 3 and Section 9 channel restrictions + user preferences.
        Returns: (in_app_enabled, email_enabled)
        """
        if getattr(recipient, "notifications_enabled", True) is False:
            return False, False

        raw_mode = getattr(recipient, "notification_mode", None)
        mode = str(raw_mode).strip().lower() if raw_mode else "all"
        if mode not in ("all", "email_only", "in_app_only", "none"):
            mode = "all"
        if mode == "none":
            return False, False
        pref_in_app = (getattr(recipient, "in_app_notifications_enabled", True) is not False) and (mode in ("all", "in_app_only"))
        pref_email = (getattr(recipient, "email_notifications_enabled", True) is not False) and (mode in ("all", "email_only"))

        # Default allowances
        allow_in_app = pref_in_app
        allow_email = pref_email

        # ── Section 3 Activity Table Rules ────────────────────────────────────
        # 1. Public comment added -> Both In-App and Email enabled for Assigned Agent, Group Manager, and End User
        if event_type in (NotificationEvent.PUBLIC_COMMENT_ADDED, NotificationEvent.COMMENT_WITH_ATTACHMENTS):
            pass

        # 2. Internal work note added -> IN-APP ONLY for working agents / unassigned group manager;
        #    NEVER notify End Users, Customer Admins, MSP Admins, or unrelated creators
        if event_type == NotificationEvent.WORK_NOTE_ADDED:
            if (
                role_label in ("Requester", "Affected User", "Incident Creator", "Customer Admin", "MSP Admin")
                or self._is_end_user_role(recipient)
                or self._is_admin_role(recipient)
            ):
                return False, False
            allow_email = False      # In-app only for staff

        # 3. Routine incident field updated -> In-app only if relevant
        if event_type == "incident.field_updated":
            allow_email = False

        # 4. Work resumed -> Requester, Affected User, Assigned Agent, Group Manager (Mail + In-App)
        if event_type == NotificationEvent.WORK_RESUMED:
            pass

        # 5. SLA Warning at 50% -> In-App only for Assigned Agent
        if event_type == NotificationEvent.SLA_WARNING:
            pct_val = extra_context.get("threshold") or extra_context.get("sla_percent") or 0
            if isinstance(pct_val, str):
                pct_val = int(pct_val.replace("%", "").strip()) if pct_val.replace("%", "").strip().isdigit() else 0
            if pct_val < 75:
                allow_email = False

        # 6. Group Manager at Creation -> Email and in-app enabled
        if event_type == NotificationEvent.INCIDENT_CREATED and role_label == "Group Manager":
            pass

        return allow_in_app, allow_email

    def _build_event_content(
        self,
        event_type: str,
        ticket: Optional[Ticket],
        role_label: str,
        title_override: Optional[str],
        message_override: Optional[str],
        extra_context: Dict[str, Any],
        db: Optional[Session] = None
    ) -> tuple[str, str]:
        """Constructs human-friendly concise in-app messages and titles."""
        if title_override and message_override:
            return title_override, message_override

        num = ticket.ticket_number if ticket else "SYSTEM"
        t_title = ticket.title if ticket else "System Event"

        if event_type == NotificationEvent.INCIDENT_CREATED:
            prio = getattr(ticket, "priority", "P3 - Moderate") or "P3 - Moderate"
            raw_grp = (
                extra_context.get("assignment_group_name")
                or getattr(getattr(ticket, "assignment_group", None), "name", None)
                or getattr(ticket, "assigned_group", None)
                or "General Queue"
            )
            grp_display = "Unassigned (General Queue)" if not getattr(ticket, "assignment_group_id", None) or str(raw_grp).strip().lower() in ("general", "unassigned", "none", "") else raw_grp
            reporter_display = extra_context.get("reported_by_name") or extra_context.get("actor_name") or "User"
            assignee_display = extra_context.get("assigned_agent_name") or getattr(getattr(ticket, "assigned_to", None), "full_name", None) or "Unassigned"
            status_display = getattr(ticket, "status", "New") or "New"

            if role_label == "Affected User":
                req_name = extra_context.get("requester_name") or reporter_display
                return (
                    f"Incident Logged On Your Behalf: {num}",
                    f"Incident {num} ('{t_title}', {prio}) has been created on your behalf by {req_name}. Queue: {grp_display}."
                )
            elif role_label == "Assigned Agent":
                return (
                    f"Incident Assigned to You: {num}",
                    f"Incident {num} ('{t_title}', {prio}) created by {reporter_display} has been assigned to you in {grp_display}."
                )
            elif role_label == "Group Agent":
                grp_name = extra_context.get("assignment_group_name") or getattr(getattr(ticket, "assignment_group", None), "name", "Service Desk")
                return (
                    f"New Incident in Queue: {num}",
                    f"Incident {num} ('{t_title}', {prio}) reported by {reporter_display} has arrived in group '{grp_name}' for manual claim."
                )
            elif role_label == "Group Manager":
                grp_name = getattr(getattr(ticket, "assignment_group", None), "name", None)
                if not grp_name or not ticket.assignment_group_id or str(grp_name).strip().lower() in ("general", "unassigned", "none", ""):
                    return (
                        f"New Unassigned Incident: {num}",
                        f"New Incident {num} ('{t_title}', {prio}) reported by {reporter_display} is waiting in the unassigned queue."
                    )
                return (
                    f"🚨 Priority {prio} Incident Alert: {num}",
                    f"High-priority Incident {num} ('{t_title}', {prio}) reported by {reporter_display} has been logged in your group '{grp_name or 'Service Desk'}'."
                )
            elif role_label == "Agent":
                return (
                    f"New Unassigned Incident: {num}",
                    f"New Incident {num} ('{t_title}', {prio}) reported by {reporter_display} is in the unassigned queue."
                )
            return (
                f"Incident Created: {num}",
                f"Incident {num} ('{t_title}', {prio}) has been logged in {grp_display} | Status: {status_display} | Assignee: {assignee_display}."
            )
        elif event_type in (NotificationEvent.INCIDENT_ASSIGNED, NotificationEvent.INCIDENT_REASSIGNED):
            assignee = (
                getattr(getattr(ticket, "assigned_to", None), "full_name", None)
                or getattr(getattr(ticket, "assigned_to_user", None), "full_name", None)
                or getattr(ticket, "assigned_to_name", None)
                or extra_context.get("new_agent_name")
                or "an engineer"
            )
            if role_label == "Assigned Agent":
                return (
                    f"Incident Assigned to You: {num}",
                    f"Incident {num} ('{t_title}') has been assigned to you."
                )
            elif role_label == "Group Agent":
                grp_name = extra_context.get("target_group_name") or getattr(getattr(ticket, "assignment_group", None), "name", "Assigned Group")
                return (
                    f"Incident Assigned to Group: {num}",
                    f"Incident {num} ('{t_title}') has been assigned to group '{grp_name}' (Engineer: {assignee})."
                )
            elif role_label == "Group Manager":
                return (
                    f"Incident Assigned in Your Group: {num}",
                    f"Incident {num} ('{t_title}') has been assigned to {assignee}."
                )
            elif role_label == "Incident Creator":
                return (
                    f"Incident Assigned: {num}",
                    f"Your Incident {num} ('{t_title}') has been assigned to {assignee}."
                )
            elif role_label == "Affected User":
                return (
                    f"Incident Assigned: {num}",
                    f"Incident {num} ('{t_title}') reported on your behalf has been assigned to {assignee}."
                )
            elif role_label == "Requester":
                return (
                    f"Incident Assigned: {num}",
                    f"Your Incident {num} ('{t_title}') has been assigned to {assignee}."
                )
            return (
                f"Incident Assigned: {num}",
                f"Incident {num} ('{t_title}') has been assigned to {assignee}."
            )
        elif event_type == NotificationEvent.INCIDENT_GROUP_TRANSFERRED:
            src_g = extra_context.get("source_group_name") or "Previous Group"
            tgt_g = extra_context.get("target_group_name") or getattr(getattr(ticket, "assignment_group", None), "name", "Target Group")
            init_name = extra_context.get("initiator_name") or extra_context.get("actor_name") or "Staff"
            init_role = extra_context.get("initiator_role") or extra_context.get("actor_role") or "Staff"
            reason = extra_context.get("transfer_reason") or "Operational transfer"
            if role_label in ("Transfer Initiator", "MSP Admin"):
                return (
                    f"Incident Transferred: {num}",
                    f"Incident {num} ('{t_title}') was successfully transferred from '{src_g}' to '{tgt_g}'."
                )
            elif role_label == "Incident Creator":
                return (
                    f"Incident Transferred: {num}",
                    f"Your Incident {num} ('{t_title}') was transferred from '{src_g}' to '{tgt_g}'. Reason: {reason}."
                )
            return (
                f"Incident Transferred: {num}",
                f"Incident {num} ('{t_title}') was transferred from '{src_g}' to '{tgt_g}' by {init_name} ({init_role}). Reason: {reason}."
            )
        elif event_type == NotificationEvent.INCIDENT_MANAGER_TRANSFERRED:
            prev_m = extra_context.get("previous_manager_name") or "Previous Manager"
            new_m = extra_context.get("new_manager_name") or "New Manager"
            reason = extra_context.get("transfer_reason") or "Management reassignment"
            if role_label == "Incident Creator":
                return (
                    f"Incident Manager Transferred: {num}",
                    f"Your Incident {num} ('{t_title}') manager was transferred from {prev_m} to {new_m}."
                )
            return (
                f"Incident Manager Transferred: {num}",
                f"Incident {num} ('{t_title}') manager was transferred from {prev_m} to {new_m}. Reason: {reason}."
            )
        elif event_type == NotificationEvent.INCIDENT_RESOLVED:
            res_summary = (getattr(ticket, "resolution_summary", None) or "Resolved by support team").strip().rstrip(".")
            res_code = getattr(ticket, "resolution_code", None) or "Solved"
            resolver_disp = extra_context.get("actor_name") or getattr(getattr(ticket, "resolver", None), "full_name", None) or "Support Team"
            if role_label == "Incident Creator":
                return (
                    f"Incident Resolved: {num}",
                    f"Your Incident {num} ('{t_title}') has been resolved by {resolver_disp} ({res_code}). Summary: {res_summary}."
                )
            return (
                f"Incident Resolved: {num}",
                f"Incident {num} ('{t_title}') has been resolved by {resolver_disp} ({res_code}). Summary: {res_summary}."
            )
        elif event_type == NotificationEvent.INCIDENT_CLOSED:
            if role_label == "Incident Creator":
                return (
                    f"Incident Closed: {num}",
                    f"Your Incident {num} ('{t_title}') has been officially closed."
                )
            elif role_label == "Closing Agent":
                return (
                    f"Incident Closed: {num}",
                    f"Incident {num} ('{t_title}') closed successfully."
                )
            elif role_label == "Resolving Agent":
                return (
                    f"Resolved Incident Closed: {num}",
                    f"Incident {num} ('{t_title}') that you resolved has been officially closed."
                )
            return (
                f"Incident Closed: {num}",
                f"Incident {num} ('{t_title}') has been officially closed."
            )
        elif event_type == NotificationEvent.INCIDENT_AUTO_CLOSED:
            return (
                f"Incident Auto-Closed: {num}",
                f"Incident {num} ('{t_title}') has been automatically closed by the system."
            )
        elif event_type == NotificationEvent.INCIDENT_REOPENED:
            reason = extra_context.get("reopen_reason") or getattr(ticket, "reopen_reason", "") or "User requested reopen"
            return (
                f"Incident Reopened: {num}",
                f"Incident {num} ('{t_title}') has been reopened. Reason: {reason}."
            )
        elif event_type == NotificationEvent.INCIDENT_ESCALATED:
            esc_lvl = extra_context.get("escalation_level") or getattr(ticket, "escalation_level", 1) or 1
            reason = extra_context.get("escalation_reason") or getattr(ticket, "escalation_reason", "") or "Priority/SLA escalation"
            is_msp = extra_context.get("is_msp_escalation") or str(esc_lvl).upper() == "MSP" or getattr(ticket, "waiting_for_msp", False)
            if is_msp:
                if role_label == "Customer Admin":
                    return (
                        f"Incident Escalated to MSP: {num}",
                        f"Incident {num} ('{t_title}') has been escalated to MSP Support. Reason: {reason}."
                    )
                elif role_label == "MSP Admin":
                    return (
                        f"New Incident Escalated from Customer: {num}",
                        f"Incident {num} ('{t_title}') has been escalated to MSP. Reason: {reason}."
                    )
            if role_label == "Incident Creator":
                return (
                    f"Incident Escalated (Level {esc_lvl}): {num}",
                    f"Your Incident {num} ('{t_title}') has been escalated. Reason: {reason}."
                )
            return (
                f"Incident Escalated (Level {esc_lvl}): {num}",
                f"Incident {num} ('{t_title}') has been escalated to Level {esc_lvl}. Reason: {reason}."
            )
        elif event_type == NotificationEvent.SLA_WARNING:
            pct = extra_context.get("sla_percent") or f"{extra_context.get('threshold', '80')}%"
            return (
                f"SLA Warning ({pct}): {num}",
                f"Incident {num} ('{t_title}') has reached {pct} of its SLA target time."
            )
        elif event_type == NotificationEvent.SLA_BREACHED:
            target = extra_context.get("sla_target", "SLA")
            return (
                f"🚨 SLA Breached Alert: {num}",
                f"CRITICAL: {target} SLA deadline has breached for Incident {num} ('{t_title}')."
            )
        elif event_type == NotificationEvent.PENDING_CUSTOMER:
            if role_label in ("Group Manager", "Manager"):
                return (
                    f"Customer Info Requested (SLA Paused): {num}",
                    f"Incident {num} ('{t_title}') has been placed in 'Waiting for Customer' and SLA tracking is paused."
                )
            elif role_label in ("Assigned Agent", "Agent"):
                return (
                    f"Information Requested: {num}",
                    f"Information request for Incident {num} ('{t_title}') has been submitted to the requester."
                )
            elif role_label == "Incident Creator":
                return (
                    f"Information Requested: {num}",
                    f"Additional information was requested for Incident {num} ('{t_title}')."
                )
            return (
                f"Action Required: Additional Info Requested: {num}",
                f"Additional information has been requested for Incident {num} ('{t_title}')."
            )
        elif event_type == NotificationEvent.ON_HOLD:
            reason = getattr(ticket, "hold_reason", "") or "Pending dependency"
            if role_label in ("Group Manager", "Manager"):
                return (
                    f"Incident Placed On Hold (SLA Paused): {num}",
                    f"Incident {num} ('{t_title}') has been placed On Hold ({reason}). SLA tracking is paused."
                )
            elif role_label in ("Assigned Agent", "Agent"):
                return (
                    f"Incident Placed On Hold: {num}",
                    f"Incident {num} ('{t_title}') has been placed On Hold. Reason: {reason}."
                )
            return (
                f"Incident On Hold: {num}",
                f"Incident {num} has been placed on hold ({reason})."
            )
        elif event_type == NotificationEvent.WORK_RESUMED:
            if role_label in ("Group Manager", "Manager"):
                return (
                    f"Work Resumed (SLA Active): {num}",
                    f"Work on Incident {num} ('{t_title}') has resumed to In Progress. SLA tracking is now active."
                )
            return (
                f"Work Resumed: {num}",
                f"Work on Incident {num} ('{t_title}') has resumed and is now active."
            )
        elif event_type == NotificationEvent.PUBLIC_COMMENT_ADDED:
            author = extra_context.get("author_name", "Support")
            return (
                f"New Comment on Incident: {num}",
                f"{author} added a comment on Incident {num} ('{t_title}')."
            )
        elif event_type == NotificationEvent.COMMENT_WITH_ATTACHMENTS:
            author = extra_context.get("author_name", "Support")
            return (
                f"New Comment on Incident: {num}",
                f"{author} added an update on Incident {num} ('{t_title}'). Please view the incident details in the portal."
            )
        elif event_type == NotificationEvent.WORK_NOTE_ADDED:
            author = extra_context.get("author_name", "Staff")
            return (
                f"Internal Work Note: {num}",
                f"{author} added an internal work note on Incident {num}."
            )

        return (
            f"Update on Incident: {num}",
            f"Update recorded on Incident {num} ('{t_title}')."
        )


notification_engine = NotificationEngine()
