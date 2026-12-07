import json
import logging
from datetime import datetime, timedelta
from typing import List, Dict, Any, Optional
from sqlalchemy.orm import Session
from sqlalchemy import or_, and_

logger = logging.getLogger("escalation_engine")

from app.db.base import Ticket, EscalationRule, AssignmentGroup, GroupMember, User, TicketTimeline, Site
from app.services.notification_engine import notification_engine
from app.services.email_service import email_service, format_ist_string

PRIORITY_ELEVATION_MAP = {
    "P4 - Low": "P3 - Moderate",
    "P3 - Moderate": "P2 - High",
    "P2 - High": "P1 - Critical",
    "P1 - Critical": "P1 - Critical"
}


def _to_naive_utc(dt: Optional[datetime]) -> Optional[datetime]:
    """Normalize a datetime to naive UTC for consistent comparisons across SQLite/Postgres."""
    if dt is None:
        return None
    return dt.replace(tzinfo=None) if getattr(dt, "tzinfo", None) else dt


def _get_sla_targets_for_engine(db: Session, priority: str, customer_id=None, msp_id=None, is_escalated_to_msp=False):
    """Resolve SLA target minutes for a ticket using unified hierarchical SLA resolver."""
    from app.modules.incident.service import _get_sla_targets
    resp_m, res_m, _ = _get_sla_targets(db, priority, customer_id, msp_id, is_escalated_to_msp=is_escalated_to_msp)
    return resp_m, res_m

def _calculate_sla_consumed(ticket: Ticket, now_utc: datetime) -> Dict[str, Any]:
    """Calculate SLA elapsed percentages and remaining minutes for a ticket."""
    resp_remaining_mins = 999999.0
    res_remaining_mins = 999999.0
    resp_pct = 0.0
    res_pct = 0.0

    t_created = ticket.created_at.replace(tzinfo=None) if getattr(ticket.created_at, "tzinfo", None) else ticket.created_at
    is_esc = ticket.status == "Pending MSP" or getattr(ticket, "waiting_for_msp", False) or getattr(ticket, "is_escalated", False)
    t_esc = ticket.escalated_at.replace(tzinfo=None) if getattr(ticket.escalated_at, "tzinfo", None) else ticket.escalated_at
    start_fallback = (t_esc if is_esc and t_esc else None) or t_created

    t_resp_start = (ticket.response_sla_start.replace(tzinfo=None) if getattr(ticket.response_sla_start, "tzinfo", None) else ticket.response_sla_start) or start_fallback
    t_res_start = (ticket.resolution_sla_start.replace(tzinfo=None) if getattr(ticket.resolution_sla_start, "tzinfo", None) else ticket.resolution_sla_start) or start_fallback
    t_resp_due = ticket.response_sla_due.replace(tzinfo=None) if getattr(ticket.response_sla_due, "tzinfo", None) else ticket.response_sla_due
    t_res_due = ticket.resolution_sla_due.replace(tzinfo=None) if getattr(ticket.resolution_sla_due, "tzinfo", None) else ticket.resolution_sla_due
    t_group_assigned = ticket.group_assigned_at.replace(tzinfo=None) if getattr(ticket.group_assigned_at, "tzinfo", None) else ticket.group_assigned_at
    t_updated = ticket.updated_at.replace(tzinfo=None) if getattr(ticket.updated_at, "tzinfo", None) else ticket.updated_at

    # Account for SLA pause
    extra_paused_seconds = ticket.total_paused_seconds or 0
    if ticket.sla_paused and ticket.sla_paused_at:
        p_at = ticket.sla_paused_at.replace(tzinfo=None) if getattr(ticket.sla_paused_at, "tzinfo", None) else ticket.sla_paused_at
        current_pause_delta = (now_utc - p_at).total_seconds()
        if current_pause_delta > 0:
            extra_paused_seconds += int(current_pause_delta)

    # Response SLA % & Remaining (Only active if response has not been fulfilled yet)
    # Align with frontend SLA badges: fulfilled if acknowledged, accepted, assigned to engineer, or in-progress/reopened
    is_response_fulfilled = bool(
        ticket.acknowledged_at or
        ticket.accepted_at or
        ticket.assigned_to_id or
        ticket.reopened_at or
        ticket.status in [
            "Assigned", "In Progress", "Work In Progress",
            "Waiting for Customer", "Pending Customer", "Pending Vendor",
            "On Hold", "Resolved", "Closed", "Reopened"
        ]
    )
    if not is_response_fulfilled and t_resp_start and t_resp_due:
        effective_resp_due = t_resp_due + timedelta(seconds=extra_paused_seconds)
        total_resp_sec = (effective_resp_due - t_resp_start).total_seconds()
        if total_resp_sec > 0:
            elapsed_resp_sec = max(0.0, (now_utc - t_resp_start).total_seconds() - extra_paused_seconds)
            resp_pct = max(0.0, min(100.0, (elapsed_resp_sec / total_resp_sec) * 100.0))
            resp_remaining_mins = max(0.0, (effective_resp_due - now_utc).total_seconds() / 60.0)

    # Resolution SLA % & Remaining
    if t_res_start and t_res_due:
        effective_res_due = t_res_due + timedelta(seconds=extra_paused_seconds)
        total_res_sec = (effective_res_due - t_res_start).total_seconds()
        if total_res_sec > 0:
            elapsed_res_sec = max(0.0, (now_utc - t_res_start).total_seconds() - extra_paused_seconds)
            res_pct = max(0.0, (elapsed_res_sec / total_res_sec) * 100.0)
            res_remaining_mins = max(0.0, (effective_res_due - now_utc).total_seconds() / 60.0)

    # Unassigned Time (Minutes)
    unassigned_mins = 0.0
    ref_time = t_group_assigned or t_created
    if not ticket.assigned_to_id and ref_time:
        unassigned_mins = max(0.0, (now_utc - ref_time).total_seconds() / 60.0)

    # Inactivity Time (Minutes)
    inactivity_mins = 0.0
    activity_timestamps = [t for t in [t_updated, t_group_assigned, t_created] if t is not None]
    ref_activity = max(activity_timestamps) if activity_timestamps else None
    if ref_activity:
        inactivity_mins = max(0.0, (now_utc - ref_activity).total_seconds() / 60.0)

    return {
        "resp_pct": resp_pct,
        "res_pct": res_pct,
        "resp_remaining_mins": resp_remaining_mins,
        "res_remaining_mins": res_remaining_mins,
        "unassigned_mins": unassigned_mins,
        "inactivity_mins": inactivity_mins,
        "is_response_fulfilled": is_response_fulfilled
    }


def _auto_assign_engineer(db: Session, group_id: Any, strategy: str) -> Optional[User]:
    """Auto assign an engineer from group members based on selected assignment strategy."""
    if not group_id:
        return None
    clean = str(strategy or "").replace("-", " ").replace("_", " ").strip().lower()
    if clean in ("manual claim", "manualclaim", ""):
        return None

    from app.modules.assignment_group.repository import assignment_group_repo
    if clean in ("least loaded", "leastloaded", "load balancing", "loadbalancing"):
        return assignment_group_repo.get_least_loaded_user(db, group_id)
    else:
        return assignment_group_repo.get_next_round_robin_user(db, group_id)


def auto_close_expired_resolved_tickets(db: Session) -> int:
    """
    Finds all tickets in 'Resolved' status whose reopen & auto-close window (in hours)
    has elapsed since ticket.resolved_at, and automatically transitions them to 'Closed'.
    """
    from app.models.ticket import Ticket
    from app.models.sla import SLA
    from app.modules.incident.service import _get_sla_policy
    from app.modules.incident.repository import incident_repo

    now_utc = datetime.utcnow()
    resolved_tickets = db.query(Ticket).filter(
        Ticket.status == "Resolved",
        Ticket.resolved_at.isnot(None),
        Ticket.is_deleted == False
    ).all()

    closed_count = 0
    for ticket in resolved_tickets:
        sla_policy = None
        if ticket.sla_id:
            sla_policy = db.query(SLA).filter(SLA.id == ticket.sla_id).first()
        if not sla_policy:
            sla_policy = _get_sla_policy(db, ticket.priority or "P4 - Low", ticket.customer_id, ticket.msp_id)

        reopen_hours = getattr(sla_policy, "reopen_window_hours", None)
        if not reopen_hours and getattr(sla_policy, "auto_close_days", None):
            reopen_hours = sla_policy.auto_close_days * 24
        if not reopen_hours:
            reopen_hours = 48

        resolved_at = ticket.resolved_at.replace(tzinfo=None) if getattr(ticket.resolved_at, "tzinfo", None) else ticket.resolved_at
        elapsed_hours = (now_utc - resolved_at).total_seconds() / 3600.0

        if elapsed_hours >= reopen_hours:
            ticket.status = "Closed"
            ticket.closed_at = now_utc
            if ticket.sla_paused and ticket.sla_paused_at:
                p_at = ticket.sla_paused_at.replace(tzinfo=None) if getattr(ticket.sla_paused_at, "tzinfo", None) else ticket.sla_paused_at
                delta = max(0, int((now_utc - p_at).total_seconds()))
                ticket.total_paused_seconds = (ticket.total_paused_seconds or 0) + delta
            ticket.sla_paused = False
            ticket.sla_paused_at = None
            db.add(ticket)

            total_mins = round(reopen_hours * 60)
            saved_unit = (getattr(sla_policy, "reopen_window_unit", None) or "").strip().lower()
            if saved_unit in ("mins", "min", "minutes"):
                window_str = f"{total_mins} minute{'s' if total_mins != 1 else ''}"
            elif saved_unit in ("hrs", "hr", "hours"):
                hrs_val = int(round(reopen_hours)) if float(reopen_hours).is_integer() else round(reopen_hours, 2)
                window_str = f"{hrs_val} hour{'s' if hrs_val != 1 else ''}"
            elif saved_unit in ("days", "day"):
                days_val = int(round(total_mins / 1440)) if (total_mins % 1440 == 0) else round(total_mins / 1440, 2)
                window_str = f"{days_val} day{'s' if days_val != 1 else ''}"
            else:
                window_str = f"{total_mins} minute{'s' if total_mins != 1 else ''}" if total_mins < 60 else (f"{total_mins // 1440} day{'s' if (total_mins // 1440) != 1 else ''}" if total_mins % 1440 == 0 else f"{round(reopen_hours, 1)} hours")
            incident_repo.log_timeline(
                db,
                ticket.id,
                "Closed",
                f"Auto-closed: Reopen & auto-close window ({window_str}) has expired."
            )
            incident_repo.log_audit(
                db,
                "TICKET_AUTO_CLOSED",
                "Ticket",
                ticket.id,
                actor=None,
                details=f"Ticket automatically closed after exceeding {reopen_hours}h reopen window."
            )
            closed_count += 1

            # Dispatch Incident Auto-Closed notification per Section 4
            try:
                from app.services.notification_engine import notification_engine, NotificationEvent
                notification_engine.dispatch_event(
                    db,
                    event_type=NotificationEvent.INCIDENT_AUTO_CLOSED,
                    ticket=ticket,
                    actor_id=None,
                    extra_context={
                        "actor_name": "System",
                        "actor_role": "System",
                        "closed_by": "System (Automatic System Action)",
                        "closure_reason": f"Resolution confirmation window ({reopen_hours}h) expired",
                        "resolution_summary": ticket.resolution_summary or "Issue verified and resolved."
                    }
                )
            except Exception as ne:
                logger.warning(f"Error dispatching INCIDENT_AUTO_CLOSED notification for ticket {ticket.ticket_number}: {ne}")

    if closed_count > 0:
        db.commit()
        logger.info(f"Auto-closed {closed_count} resolved tickets exceeding reopen window.")
    return closed_count


def evaluate_escalation_rules(db: Session) -> Dict[str, Any]:
    """
    Evaluates all active escalation rules against active tickets.
    Supports cascading multi-tier escalations (L1 -> L2 -> L3...).
    Triggers automated group transfers, auto-assignments, SLA notifications,
    priority elevations, and timeline audit logs.
    """
    now_utc = datetime.utcnow()

    # 1. Automatically close any resolved tickets that have exceeded their reopen & auto-close window (in hours)
    try:
        auto_close_expired_resolved_tickets(db)
    except Exception as e:
        logger.error(f"Error in auto_close_expired_resolved_tickets: {e}")

    active_rules = db.query(EscalationRule).filter(
        EscalationRule.is_active == True,
        getattr(EscalationRule, "is_deleted", False) == False if hasattr(EscalationRule, "is_deleted") else True
    ).all()
    if not active_rules:
        return {"evaluated_tickets": 0, "triggered_escalations": 0, "message": "No active escalation rules defined."}

    # Evaluate active unclosed tickets in controlled batches
    BATCH_LIMIT = 1000
    active_tickets = db.query(Ticket).filter(
        ~Ticket.status.in_(["Resolved", "Closed", "Cancelled"]),
        Ticket.is_deleted == False
    ).order_by(Ticket.created_at.desc()).limit(BATCH_LIMIT).all()

    if not active_tickets:
        return {"evaluated_tickets": 0, "triggered_escalations": 0, "message": "No active tickets to evaluate."}

    # Pre-fetch all assignment groups into a dict to avoid per-loop DB queries
    all_groups = {str(g.id): g for g in db.query(AssignmentGroup).all()}

    # Pre-fetch all escalation timeline markers for this batch of tickets in one query
    ticket_ids = [t.id for t in active_tickets]
    existing_markers_raw = db.query(TicketTimeline.ticket_id, TicketTimeline.description).filter(
        TicketTimeline.ticket_id.in_(ticket_ids),
        or_(
            TicketTimeline.action_type.in_(["TICKET_ESCALATED", "TICKET_TRANSFERRED", "TICKET_ASSIGNED"]),
            TicketTimeline.description.like("%[Rule-ID:%"),
            TicketTimeline.description.like("%[Rule Executed:%")
        )
    ).all()
    # Build a set of (ticket_id, rule_marker_fragment) for O(1) lookups
    existing_markers: set = set()
    for row in existing_markers_raw:
        existing_markers.add((str(row.ticket_id), row.description or ""))

    evaluated_count = len(active_tickets)
    triggered_count = 0
    actions_log = []

    for ticket in active_tickets:
        sla_metrics = _calculate_sla_consumed(ticket, now_utc)

        for rule in active_rules:
            # 0. Tenant Filter Check: Customer-specific rules must match ticket customer
            if rule.customer_id and ticket.customer_id and str(rule.customer_id) != str(ticket.customer_id):
                continue
            if rule.msp_id and ticket.msp_id and str(rule.msp_id) != str(ticket.msp_id):
                continue

            # Strict Separation of Customer Internal vs MSP Escalation
            # When internal support is enabled and ticket is NOT escalated to MSP:
            # Only customer internal escalation rules apply. Never evaluate MSP rules.
            ticket_is_with_internal_support = bool(ticket.support_team_available and not ticket.waiting_for_msp and ticket.customer_id)
            rule_is_customer_internal = bool(getattr(rule, "owner_type", None) == "CUSTOMER" or rule.customer_id)
            if ticket_is_with_internal_support and not rule_is_customer_internal:
                continue
            if not ticket_is_with_internal_support and getattr(rule, "owner_type", None) == "CUSTOMER":
                continue

            # Escalation Rule Change Guard:
            # When an escalation rule is changed, toggled, or created, prior incidents created before the rule change
            # must NOT be modified or escalated. Only new upcoming incidents created after the rule change are eligible.
            rule_created = _to_naive_utc(rule.created_at)
            rule_updated = _to_naive_utc(rule.updated_at)
            rule_effective_time = max(
                [dt for dt in (rule_created, rule_updated) if dt is not None],
                default=None,
            )
            if rule_effective_time:
                t_created = _to_naive_utc(ticket.created_at)
                if t_created and t_created < rule_effective_time:
                    continue

            # 1. Filter Check: Priority
            if rule.priority and rule.priority not in ["All", "all", "ALL", "*", ""]:
                r_p_code = rule.priority.split("-")[0].strip().upper() if "-" in rule.priority else rule.priority.strip().upper()
                t_p_code = ticket.priority.split("-")[0].strip().upper() if (ticket.priority and "-" in ticket.priority) else (ticket.priority or "").strip().upper()
                if rule.priority.lower() != (ticket.priority or "").lower() and r_p_code != t_p_code:
                    continue

            # 2. Filter Check: Category & Subcategory
            if rule.category and rule.category not in ["*", "All", "all", "ALL", ""]:
                rule_cat_str = rule.category.strip()
                t_cat = (ticket.category or "").strip().lower()
                t_sub = (getattr(ticket, "subcategory", None) or "").strip().lower()

                if " > " in rule_cat_str or " → " in rule_cat_str:
                    sep = " > " if " > " in rule_cat_str else " → "
                    parts = [p.strip().lower() for p in rule_cat_str.split(sep, 1)]
                    cat_part = parts[0]
                    sub_part = parts[1] if len(parts) > 1 else ""
                    if t_cat != cat_part:
                        continue
                    if sub_part and t_sub != sub_part:
                        continue
                else:
                    target_lower = rule_cat_str.lower()
                    if target_lower != t_cat and target_lower != t_sub:
                        continue

            # 3. Filter Check: Source Assignment Group & Target Group Guard
            # Do NOT trigger a rule whose target group is the group the ticket is already in
            if rule.target_group_id and ticket.assignment_group_id and str(rule.target_group_id) == str(ticket.assignment_group_id):
                continue
            if rule.target_group_id and not ticket.assignment_group_id and ticket.assigned_group:
                tgt_g = all_groups.get(str(rule.target_group_id))
                if tgt_g and tgt_g.name and tgt_g.name.strip().lower() == ticket.assigned_group.strip().lower():
                    # Only skip if it's genuinely the same owner side (e.g. both MSP or both Customer)
                    tgt_is_msp = (getattr(tgt_g, "owner_type", None) == "MSP" or getattr(tgt_g, "customer_id", None) is None)
                    ticket_is_msp = bool(ticket.waiting_for_msp or not ticket.customer_id)
                    if tgt_is_msp == ticket_is_msp:
                        continue

            if rule.source_group_id:
                id_matches = ticket.assignment_group_id and (str(ticket.assignment_group_id) == str(rule.source_group_id))
                name_matches = False
                if not id_matches and ticket.assigned_group:
                    src_grp = all_groups.get(str(rule.source_group_id))
                    if src_grp and src_grp.name and src_grp.name.strip().lower() == ticket.assigned_group.strip().lower():
                        name_matches = True
                if not (id_matches or name_matches):
                    continue
            elif rule.name and (" to " in rule.name.lower() or " -> " in rule.name.lower()):
                # If source_group_id is None but rule name indicates a source -> target flow
                sep = " to " if " to " in rule.name.lower() else " -> "
                src_name_hint = rule.name.lower().split(sep)[0].strip()
                current_grp = (ticket.assigned_group or "").strip().lower()
                if src_name_hint and src_name_hint not in current_grp:
                    continue

            # 4. Trigger Condition Evaluation
            is_triggered = False
            trigger_reason = ""

            raw_type = (rule.trigger_type or "unassigned_time").lower().strip()
            val = float(rule.trigger_value if rule.trigger_value is not None else 30)
            sla_scope = (getattr(rule, "sla_scope", None) or "both").lower().strip()

            # Condition 1: Unassigned Time / Time Based
            if raw_type in ["unassigned_time", "unassigned", "unassigned time", "unassigned time (minutes)"]:
                if not ticket.assigned_to_id and sla_metrics["unassigned_mins"] >= val:
                    is_triggered = True
                    trigger_reason = f"Unassigned for {int(sla_metrics['unassigned_mins'])} mins (threshold: {int(val)} mins)"
            elif raw_type in ["time_based", "time based"]:
                if not ticket.assigned_to_id and sla_metrics["unassigned_mins"] >= val:
                    is_triggered = True
                    trigger_reason = f"Unassigned for {int(sla_metrics['unassigned_mins'])} mins (threshold: {int(val)} mins)"
                elif sla_metrics["inactivity_mins"] >= val:
                    is_triggered = True
                    trigger_reason = f"Inactive/Elapsed for {int(sla_metrics['inactivity_mins'])} mins (threshold: {int(val)} mins)"

            # Condition 2: Inactivity Time
            elif raw_type in ["inactivity_time", "inactivity", "inactive_time", "inactivity time", "inactivity time (minutes)"]:
                if sla_metrics["inactivity_mins"] >= val:
                    is_triggered = True
                    trigger_reason = f"Inactive for {int(sla_metrics['inactivity_mins'])} mins (threshold: {int(val)} mins)"

            # Condition 3: Time Before Resolution Breach (% of SLA)
            elif raw_type in ["time_before_breach", "before_breach", "time before breach", "time before breach (minutes)", "sla_time_before_breach", "time before resolution breach (minutes)", "time_before_resolution_breach", "time before resolution breach (% of sla)", "time before resolution breach (%)"]:
                res_rem = sla_metrics["res_remaining_mins"]
                res_rem_pct = max(0.0, 100.0 - sla_metrics["res_pct"])
                # Percentage of SLA remaining before breach (e.g. 20% remaining threshold)
                if val <= 100:
                    if (res_rem_pct <= val or res_rem <= 0) and res_rem < 999999.0:
                        is_triggered = True
                        trigger_reason = f"Resolution SLA: {int(res_rem_pct)}% remaining ({max(0, int(res_rem))}m left, threshold: {int(val)}% before breach)"
                else:
                    # Legacy fallback if threshold was configured as fixed minutes > 100m
                    if res_rem <= val and res_rem < 999999.0:
                        is_triggered = True
                        trigger_reason = f"Resolution SLA: {max(0, int(res_rem))}m remaining (threshold: {int(val)}m before breach)"

            # Other SLA conditions: SLA Consumed %
            elif raw_type in ["sla_percent", "sla_consumed"]:
                resp_pct = sla_metrics["resp_pct"]
                res_pct = sla_metrics["res_pct"]
                if sla_scope == "response":
                    if resp_pct >= val:
                        is_triggered = True
                        trigger_reason = f"Response SLA consumed {int(resp_pct)}% (threshold: {int(val)}%)"
                elif sla_scope == "resolution":
                    if res_pct >= val:
                        is_triggered = True
                        trigger_reason = f"Resolution SLA consumed {int(res_pct)}% (threshold: {int(val)}%)"
                else:
                    if resp_pct >= val or res_pct >= val:
                        is_triggered = True
                        which = []
                        if resp_pct >= val:
                            which.append(f"Response {int(resp_pct)}%")
                        if res_pct >= val:
                            which.append(f"Resolution {int(res_pct)}%")
                        trigger_reason = f"SLA consumed: {', '.join(which)} (threshold: {int(val)}%)"

            # Other SLA conditions: SLA Breached
            elif raw_type in ["sla_breached", "breached"]:
                t_resp_due = _to_naive_utc(ticket.response_sla_due)
                t_res_due = _to_naive_utc(ticket.resolution_sla_due)
                resp_breached = bool(ticket.response_breached or (t_resp_due and now_utc > t_resp_due))
                res_breached = bool(ticket.resolution_breached or (t_res_due and now_utc > t_res_due))
                if sla_scope == "response":
                    if resp_breached:
                        is_triggered = True
                        trigger_reason = "Response SLA breached"
                elif sla_scope == "resolution":
                    if res_breached:
                        is_triggered = True
                        trigger_reason = "Resolution SLA breached"
                else:
                    if resp_breached or res_breached:
                        is_triggered = True
                        parts = []
                        if resp_breached:
                            parts.append("Response SLA")
                        if res_breached:
                            parts.append("Resolution SLA")
                        trigger_reason = f"{' & '.join(parts)} breached"

            if not is_triggered:
                continue

            # Safety Guard: Cap max escalation level to prevent infinite escalation loops
            MAX_ESCALATION_LEVEL = 5
            curr_level = ticket.escalation_level or 0
            if curr_level >= MAX_ESCALATION_LEVEL:
                continue

            # Check if this rule has already executed on this ticket
            rule_marker_name = f"[Rule Executed: {rule.name}"
            rule_marker_id = f"[Rule-ID: {rule.id}"

            # Use pre-fetched markers set instead of per-pair DB query
            ticket_id_str = str(ticket.id)
            already_executed = any(
                rule_marker_name in desc or rule_marker_id in desc
                for (tid, desc) in existing_markers
                if tid == ticket_id_str
            )
            if already_executed:
                continue

            # --- EXECUTE ESCALATION ACTIONS ---
            triggered_count += 1
            action_desc_parts = [f"Rule '{rule.name}' triggered: {trigger_reason}"]

            previous_group_id = ticket.assignment_group_id
            previous_group_name = ticket.assigned_group or "Unassigned Group"
            previous_agent_id = ticket.assigned_to_id
            previous_agent_name = getattr(getattr(ticket, "assigned_to", None), "full_name", None)
            target_group = None

            # Action A: Group Transfer / Next Assignment Group
            old_group_name = previous_group_name
            is_transition_to_msp = False
            is_msp_target = False
            has_group_transferred = False

            # 1. Resolve target group from rule if configured
            if rule.target_group_id and str(rule.target_group_id) != str(ticket.assignment_group_id or ""):
                target_group = db.query(AssignmentGroup).filter(
                    AssignmentGroup.id == rule.target_group_id,
                    AssignmentGroup.is_deleted == False
                ).first()

            # 2. If target group is not in rule, but ticket belongs to a customer and rule triggers escalation (MSP-owned only):
            if not target_group and ticket.customer_id and not ticket.support_team_available:
                # Check Customer's configured MSP escalation group
                from app.models.customer import Customer
                cust_rec = db.query(Customer).filter(Customer.id == ticket.customer_id).first()
                if cust_rec and cust_rec.escalation_group_id:
                    target_group = db.query(AssignmentGroup).filter(
                        AssignmentGroup.id == cust_rec.escalation_group_id,
                        AssignmentGroup.is_deleted == False
                    ).first()
                # Check Routing Rules for this customer / MSP intake
                if not target_group and cust_rec:
                    from app.models.routing_rule import AssignmentRoutingRule
                    r_rule = db.query(AssignmentRoutingRule).filter(
                        AssignmentRoutingRule.customer_id == ticket.customer_id,
                        AssignmentRoutingRule.owner_type == "MSP",
                        AssignmentRoutingRule.is_active == True,
                        AssignmentRoutingRule.is_deleted == False
                    ).order_by(AssignmentRoutingRule.priority_order.asc()).first()
                    if r_rule and r_rule.target_assignment_group_id:
                        target_group = db.query(AssignmentGroup).filter(
                            AssignmentGroup.id == r_rule.target_assignment_group_id,
                            AssignmentGroup.is_deleted == False
                        ).first()
                # Fallback to first available active MSP assignment group
                if not target_group:
                    msp_id_to_check = ticket.msp_id or (cust_rec.msp_id if cust_rec else None)
                    q_msp = db.query(AssignmentGroup).filter(
                        AssignmentGroup.owner_type == "MSP",
                        AssignmentGroup.is_deleted == False
                    )
                    if msp_id_to_check:
                        q_msp = q_msp.filter((AssignmentGroup.msp_id == msp_id_to_check) | (AssignmentGroup.msp_id.is_(None)))
                    target_group = q_msp.order_by(AssignmentGroup.created_at.asc()).first()

            if target_group and (str(target_group.id) != str(ticket.assignment_group_id or "") or not ticket.waiting_for_msp):
                has_group_transferred = True
                was_with_msp = bool(
                    ticket.waiting_for_msp or
                    (ticket.current_owner and "MSP" in ticket.current_owner) or
                    (old_group_name and "MSP" in old_group_name) or
                    (ticket.assignment_group and getattr(ticket.assignment_group, "owner_type", None) == "MSP") or
                    not ticket.customer_id
                )

                # Distinguish Customer internal escalation (e.g. L1 -> L2 within company) vs MSP escalation
                # A group is Customer internal ONLY if it explicitly has owner_type == "CUSTOMER" or belongs to this customer
                is_customer_internal = (
                    getattr(target_group, "owner_type", None) == "CUSTOMER" or
                    (ticket.customer_id is not None and getattr(target_group, "customer_id", None) == ticket.customer_id and getattr(target_group, "owner_type", None) != "MSP")
                )
                is_msp_target = (
                    target_group.name == "Pending MSP" or
                    getattr(target_group, "owner_type", None) == "MSP" or
                    getattr(target_group, "customer_id", None) is None or
                    not is_customer_internal
                )

                is_transition_to_msp = (not was_with_msp) and is_msp_target and (ticket.customer_id is not None)

                ticket.previous_assignment_group_id = previous_group_id
                ticket.previous_assigned_group_name = old_group_name
                ticket.previous_assigned_to_id = previous_agent_id
                ticket.assignment_group_id = target_group.id
                ticket.assigned_group = target_group.name
                ticket.group_assigned_at = now_utc
                ticket.assigned_to_id = None
                ticket.assigned_to = None
                ticket.escalation_level = curr_level + 1
                action_desc_parts.append(f"Auto-transferred from '{old_group_name}' to '{target_group.name}'")

                if is_msp_target:
                    ticket.waiting_for_msp = True
                    ticket.is_escalated = bool(getattr(ticket, "is_escalated", False) or is_transition_to_msp)
                    if is_transition_to_msp:
                        ticket.escalated_at = now_utc
                    ticket.status = "New"
                    ticket.current_owner = f"MSP ({target_group.name})"

                    # Ensure ticket.msp_id is populated from customer if missing
                    if ticket.customer_id and not ticket.msp_id:
                        from app.models.customer import Customer
                        cust_obj = db.query(Customer).filter(Customer.id == ticket.customer_id).first()
                        if cust_obj and cust_obj.msp_id:
                            ticket.msp_id = cust_obj.msp_id

                    if is_transition_to_msp or (getattr(rule, "sla_behavior", None) in ("reset", "fresh")):
                        # FRESH SLA start based on SLA Policy when escalated to MSP or rule configured to reset
                        from app.modules.incident.service import _get_sla_policy
                        from app.services.sla_calculator import calculate_sla_due_date
                        from app.models.notification import SLAWarningLog
                        sla_policy = _get_sla_policy(db, ticket.priority, ticket.customer_id, ticket.msp_id, is_escalated_to_msp=True)
                        resp_m = None
                        res_m = None
                        if sla_policy:
                            resp_m = sla_policy.response_time_minutes
                            res_m = sla_policy.resolution_time_minutes
                            ticket.response_sla_start = now_utc
                            ticket.resolution_sla_start = now_utc
                            ticket.response_sla_due = calculate_sla_due_date(
                                now_utc,
                                resp_m,
                                business_hours_mode=getattr(sla_policy, "business_hours_mode", "24x7"),
                                business_hours_text=getattr(sla_policy, "business_hours_text", None),
                                business_days=getattr(sla_policy, "business_days", None),
                                business_hours_start=getattr(sla_policy, "business_hours_start", None),
                                business_hours_end=getattr(sla_policy, "business_hours_end", None),
                                timezone_str=getattr(sla_policy, "timezone", None),
                            )
                            ticket.resolution_sla_due = calculate_sla_due_date(
                                now_utc,
                                res_m,
                                business_hours_mode=getattr(sla_policy, "business_hours_mode", "24x7"),
                                business_hours_text=getattr(sla_policy, "business_hours_text", None),
                                business_days=getattr(sla_policy, "business_days", None),
                                business_hours_start=getattr(sla_policy, "business_hours_start", None),
                                business_hours_end=getattr(sla_policy, "business_hours_end", None),
                                timezone_str=getattr(sla_policy, "timezone", None),
                            )
                            ticket.sla_due_at = ticket.resolution_sla_due or ticket.response_sla_due
                            ticket.resolution_remaining = (res_m * 60) if res_m else None
                            ticket.sla_id = sla_policy.id
                        else:
                            resp_m, res_m = _get_sla_targets_for_engine(db, ticket.priority, ticket.customer_id, ticket.msp_id, is_escalated_to_msp=True)
                            if resp_m is not None and res_m is not None:
                                ticket.response_sla_start = now_utc
                                ticket.response_sla_due = now_utc + timedelta(minutes=resp_m)
                                ticket.resolution_sla_start = now_utc
                                ticket.resolution_sla_due = now_utc + timedelta(minutes=res_m)
                                ticket.sla_due_at = ticket.resolution_sla_due or ticket.response_sla_due
                                ticket.resolution_remaining = res_m * 60
                            else:
                                ticket.response_sla_start = None
                                ticket.resolution_sla_start = None
                                ticket.response_sla_due = None
                                ticket.resolution_sla_due = None
                                ticket.sla_due_at = None
                                ticket.sla_id = None
                                ticket.resolution_remaining = None

                        ticket.acknowledged_at = None
                        ticket.acknowledged_by_id = None
                        ticket.accepted_at = None
                        ticket.total_paused_seconds = 0
                        ticket.sla_paused = False
                        ticket.sla_paused_at = None
                        ticket.sla_breached_at = None
                        ticket.response_breached = False
                        ticket.resolution_breached = False
                        db.query(SLAWarningLog).filter(SLAWarningLog.ticket_id == ticket.id).delete(synchronize_session=False)
                        if ticket.response_sla_due or ticket.resolution_sla_due:
                            action_desc_parts.append(f"🔄 Fresh SLA Started ({resp_m or 15}m response, {res_m or 60}m resolution)")
                        else:
                            action_desc_parts.append("No SLA policy configured for target scope")
                    else:
                        # MSP INTERNAL TRANSFER (e.g. L1 -> L2 or L2 -> L3 in MSP): Existing SLA continues
                        action_desc_parts.append("✅ MSP Internal Transfer: Existing SLA timers continue unchanged")
                else:
                    ticket.waiting_for_msp = False
                    ticket.is_escalated = False
                    ticket.status = "New"
                    ticket.current_owner = f"Customer ({target_group.name})"

                    # INTERNAL TRANSFER: REMAIN SAME SLA
                    action_desc_parts.append("✅ Internal Transfer: Existing SLA timers continue unchanged")

            elif not target_group and ticket.customer_id:
                if ticket.support_team_available and not ticket.waiting_for_msp:
                    # When customer internal support is enabled, NEVER automatically transfer to MSP!
                    action_desc_parts.append(f"Internal escalation: No target group configured. Incident remains in customer internal support.")
                else:
                    was_with_msp = bool(
                        ticket.waiting_for_msp or
                        (ticket.current_owner and "MSP" in ticket.current_owner) or
                        (old_group_name and "MSP" in old_group_name) or
                        (ticket.assignment_group and getattr(ticket.assignment_group, "owner_type", None) == "MSP")
                    )
                    is_transition_to_msp = not was_with_msp
                    ticket.previous_assignment_group_id = previous_group_id
                    ticket.previous_assigned_group_name = old_group_name
                    ticket.previous_assigned_to_id = previous_agent_id
                    ticket.assigned_to_id = None
                    ticket.assigned_to = None
                    ticket.waiting_for_msp = True
                    ticket.is_escalated = True
                    ticket.escalated_at = now_utc
                    ticket.escalation_level = curr_level + 1
                    ticket.current_owner = "MSP Available Queue"
                    ticket.status = "New"
                    if not ticket.msp_id:
                        from app.models.customer import Customer
                        c_obj = db.query(Customer).filter(Customer.id == ticket.customer_id).first()
                        if c_obj and c_obj.msp_id:
                            ticket.msp_id = c_obj.msp_id
                    action_desc_parts.append("Auto-escalated to MSP Available Queue")

            # Action B: Auto Assignment Strategy
            # Only apply group assignment / reset-to-New when the rule transferred the
            # ticket to a different group, or when an unassigned ticket was created
            # after the group's last routing config update (never retroactively alter
            # prior incidents after group routing or strategy updates).
            if has_group_transferred or not ticket.assigned_to_id:
                tgt_grp = target_group or (
                    db.query(AssignmentGroup).filter(AssignmentGroup.id == ticket.assignment_group_id).first()
                    if ticket.assignment_group_id else None
                )
                allow_non_transfer_auto_assign = True
                if not has_group_transferred:
                    cf = ticket.custom_fields or {}
                    if cf.get("manual_claim") or cf.get("routing_method") == "Manual Claim":
                        allow_non_transfer_auto_assign = False
                    elif tgt_grp:
                        cutoff_dt = _to_naive_utc(
                            getattr(tgt_grp, "routing_method_updated_at", None)
                            or getattr(tgt_grp, "updated_at", None)
                            or getattr(tgt_grp, "created_at", None)
                        )
                        t_created_dt = _to_naive_utc(ticket.created_at)
                        if cutoff_dt and t_created_dt and t_created_dt < cutoff_dt:
                            allow_non_transfer_auto_assign = False

                strat = rule.assignment_strategy or "Manual Claim"
                if strat == "Manual Claim" and ticket.assignment_group_id and tgt_grp:
                    if tgt_grp.assignment_method and tgt_grp.assignment_method != "Manual Claim":
                        strat = tgt_grp.assignment_method

                if ticket.assignment_group_id and strat != "Manual Claim" and (has_group_transferred or allow_non_transfer_auto_assign):
                    assigned_user = _auto_assign_engineer(db, ticket.assignment_group_id, strat)
                    if assigned_user:
                        ticket.assigned_to_id = assigned_user.id
                        ticket.assigned_to = assigned_user
                        ticket.status = "In Progress"
                        action_desc_parts.append(f"Auto-assigned to {assigned_user.full_name or assigned_user.email} ({strat})")
                    elif has_group_transferred:
                        ticket.assigned_to_id = None
                        ticket.assigned_to = None
                        ticket.status = "New"
                        action_desc_parts.append(f"Auto-assignment ({strat}): All engineers at capacity. Routed to Available Queue unassigned.")
                elif has_group_transferred:
                    ticket.assigned_to_id = None
                    ticket.assigned_to = None
                    ticket.status = "New"

            # Action C: Elevate Priority
            if rule.increase_priority or rule.action_type == "raise_priority":
                old_prio = ticket.priority
                new_prio = PRIORITY_ELEVATION_MAP.get(old_prio, old_prio)
                if new_prio != old_prio:
                    ticket.priority = new_prio
                    if is_msp_target or ticket.waiting_for_msp or (not ticket.customer_id) or not ticket.support_team_available:
                        ticket.is_escalated = True
                        ticket.escalated_at = now_utc
                    action_desc_parts.append(f"Priority elevated from {old_prio} to {new_prio}")

                    # Recalculate SLA targets for elevated priority
                    from app.modules.incident.service import _get_sla_policy
                    from app.services.sla_calculator import calculate_sla_due_date
                    elevated_policy = _get_sla_policy(
                        db,
                        new_prio,
                        ticket.customer_id,
                        ticket.msp_id,
                        is_escalated_to_msp=bool(ticket.waiting_for_msp or (ticket.current_owner and "MSP" in ticket.current_owner) or not ticket.support_team_available)
                    )
                    if elevated_policy:
                        r_start = ticket.response_sla_start or ticket.created_at or now_utc
                        res_start = ticket.resolution_sla_start or ticket.created_at or now_utc
                        ticket.response_sla_due = calculate_sla_due_date(
                            r_start,
                            elevated_policy.response_time_minutes,
                            business_hours_mode=getattr(elevated_policy, "business_hours_mode", "24x7"),
                            business_hours_text=getattr(elevated_policy, "business_hours_text", None),
                            business_days=getattr(elevated_policy, "business_days", None),
                            business_hours_start=getattr(elevated_policy, "business_hours_start", None),
                            business_hours_end=getattr(elevated_policy, "business_hours_end", None),
                            timezone_str=getattr(elevated_policy, "timezone", None),
                        )
                        ticket.resolution_sla_due = calculate_sla_due_date(
                            res_start,
                            elevated_policy.resolution_time_minutes,
                            business_hours_mode=getattr(elevated_policy, "business_hours_mode", "24x7"),
                            business_hours_text=getattr(elevated_policy, "business_hours_text", None),
                            business_days=getattr(elevated_policy, "business_days", None),
                            business_hours_start=getattr(elevated_policy, "business_hours_start", None),
                            business_hours_end=getattr(elevated_policy, "business_hours_end", None),
                            timezone_str=getattr(elevated_policy, "timezone", None),
                        )

            # Action D: Timeline Audit Log
            human_summary = ". ".join(action_desc_parts)
            summary_text = human_summary + f". [Rule Executed: {rule.name}] [Rule-ID: {rule.id}]"
            if is_transition_to_msp or (rule.action_type == "raise_priority"):
                timeline_action_type = "TICKET_ESCALATED"
            elif has_group_transferred:
                timeline_action_type = "TICKET_TRANSFERRED"
            elif "Auto-assigned to" in human_summary:
                timeline_action_type = "TICKET_ASSIGNED"
            else:
                timeline_action_type = "TICKET_ESCALATED"
            timeline_entry = TicketTimeline(
                ticket_id=ticket.id,
                action_type=timeline_action_type,
                description=f"[SLA Escalation Engine] {summary_text}"
            )
            db.add(timeline_entry)
            existing_markers.add((ticket_id_str, timeline_entry.description))

            # Action E: Notifications Dispatch
            notify_roles = []
            if rule.notify_roles_json:
                try:
                    notify_roles = json.loads(rule.notify_roles_json)
                except Exception:
                    pass

            # Action E: Notifications Dispatch
            from app.services.notification_engine import NotificationEvent
            is_msp_esc = bool(is_transition_to_msp or ticket.waiting_for_msp or getattr(rule, "action_type", "") == "escalate_to_msp")
            notify_event_type = NotificationEvent.INCIDENT_ESCALATED if (is_msp_esc or getattr(rule, "action_type", "") == "raise_priority") else NotificationEvent.TEAM_TRANSFER
            notification_engine.dispatch_event(
                db,
                event_type=notify_event_type,
                ticket=ticket,
                title_override=f"SLA Escalation Triggered ({rule.name})" if is_msp_esc else f"SLA Transfer Triggered ({rule.name})",
                message_override=f"[SLA Escalation Engine] {human_summary}",
                extra_context={
                    "actor_name": "SLA Escalation Engine",
                    "actor_role": "System",
                    "escalation_level": getattr(ticket, "escalation_level", 1) or 1,
                    "escalation_reason": trigger_reason or rule.name,
                    "is_msp_escalation": is_msp_esc,
                    "source_group_id": str(previous_group_id) if previous_group_id else None,
                    "source_group_name": previous_group_name,
                    "target_group_id": str(target_group.id) if target_group else None,
                    "target_group_name": target_group.name if target_group else None,
                    "source_agent_id": str(previous_agent_id) if previous_agent_id else None,
                    "previous_agent_name": previous_agent_name,
                    "next_action": "Immediate review and response by escalated support tier."
                }
            )

            actions_log.append({
                "ticket_number": ticket.ticket_number,
                "rule_name": rule.name,
                "action_summary": summary_text
            })

            # Break inner rule loop for this ticket so that subsequent tier rules (e.g. L2 -> L3)
            # will evaluate on subsequent scheduler ticks once conditions in the new tier are met.
            break

    db.commit()

    # Automatically assign any waiting tickets from Available Queue if capacity is available
    try:
        from app.modules.incident.service import incident_service
        incident_service.auto_assign_available_queue_tickets(db)
    except Exception as e:
        logger.error(f"Error auto-assigning from Available Queue in escalation engine: {e}")

    return {
        "evaluated_tickets": evaluated_count,
        "triggered_escalations": triggered_count,
        "actions_log": actions_log,
        "timestamp": now_utc.isoformat()
    }


def evaluate_sla_warnings_and_breaches(db: Session) -> Dict[str, Any]:
    """
    ServiceNow-style SLA Warning and Breach Monitoring Engine.
    Evaluates SLA consumption on all active unclosed incidents.
    Supports configurable thresholds (50%, 75%, 80%, 90%) and breach alerts.
    Deduplicates against SLAWarningLog table to prevent repeat notifications.
    """
    from app.models.ticket import Ticket
    from app.models.notification import SLAWarningLog
    from app.services.notification_engine import notification_engine, NotificationEvent

    now_utc = datetime.utcnow()
    active_tickets = db.query(Ticket).filter(
        ~Ticket.status.in_(["Resolved", "Closed", "Cancelled", "On Hold", "Paused", "Waiting for Customer", "Pending Customer", "Pending Vendor"]),
        Ticket.is_deleted == False,
        or_(Ticket.sla_paused == False, Ticket.sla_paused.is_(None)),
        or_(Ticket.response_sla_due.isnot(None), Ticket.resolution_sla_due.isnot(None)),
    ).all()

    if not active_tickets:
        return {
            "evaluated_tickets": 0,
            "warnings_sent": 0,
            "breaches_sent": 0,
            "timestamp": now_utc.isoformat(),
        }

    # Pre-fetch existing warning logs in a single query to avoid N+1 per-ticket DB queries
    active_ticket_ids = [t.id for t in active_tickets]
    logged_keys = {
        (str(row.ticket_id), row.sla_target, row.threshold_percent)
        for row in db.query(
            SLAWarningLog.ticket_id,
            SLAWarningLog.sla_target,
            SLAWarningLog.threshold_percent,
        ).filter(SLAWarningLog.ticket_id.in_(active_ticket_ids)).all()
    }

    warning_count = 0
    breach_count = 0
    has_db_changes = False
    pending_notifications = []

    for ticket in active_tickets:
        metrics = _calculate_sla_consumed(ticket, now_utc)
        t_id_str = str(ticket.id)

        # ── 1. Response SLA Evaluation ────────────────────────────────────────
        if not metrics.get("is_response_fulfilled") and not ticket.sla_paused:
            resp_pct = metrics.get("resp_pct", 0.0)
            t_resp_due = _to_naive_utc(ticket.response_sla_due)
            extra_paused = ticket.total_paused_seconds or 0
            effective_resp_due = (t_resp_due + timedelta(seconds=extra_paused)) if t_resp_due else None

            # Check Response SLA Breach (100% or now_utc > effective due date)
            if effective_resp_due and (resp_pct >= 100.0 or now_utc > effective_resp_due):
                if not ticket.response_breached:
                    ticket.response_breached = True
                    db.add(ticket)
                    has_db_changes = True

                if (t_id_str, "response", 100) not in logged_keys:
                    w_log = SLAWarningLog(
                        ticket_id=ticket.id,
                        sla_target="response",
                        threshold_percent=100,
                        is_breach=True,
                        msp_id=ticket.msp_id,
                        customer_id=ticket.customer_id
                    )
                    db.add(w_log)
                    logged_keys.add((t_id_str, "response", 100))
                    has_db_changes = True
                    breach_count += 1
                    pending_notifications.append((
                        NotificationEvent.SLA_BREACHED,
                        ticket,
                        {
                            "sla_target": "Response",
                            "sla_type": "Response SLA",
                            "breached_by": f"{int((now_utc - effective_resp_due).total_seconds() / 60)} mins" if effective_resp_due else "Overdue"
                        }
                    ))
            elif effective_resp_due:
                # Check configurable warning thresholds (50%, 75%, 80%, 90%)
                for threshold in [50, 75, 80, 90]:
                    if resp_pct >= threshold and (t_id_str, "response", threshold) not in logged_keys:
                        w_log = SLAWarningLog(
                            ticket_id=ticket.id,
                            sla_target="response",
                            threshold_percent=threshold,
                            is_breach=False,
                            msp_id=ticket.msp_id,
                            customer_id=ticket.customer_id
                        )
                        db.add(w_log)
                        logged_keys.add((t_id_str, "response", threshold))
                        has_db_changes = True
                        warning_count += 1
                        pending_notifications.append((
                            NotificationEvent.SLA_WARNING,
                            ticket,
                            {
                                "sla_target": "Response",
                                "sla_type": "Response SLA",
                                "threshold": threshold,
                                "sla_percent": f"{threshold}%",
                                "time_remaining": f"{int(metrics.get('resp_remaining_mins', 0))} mins",
                                "sla_due_at": format_ist_string(effective_resp_due) if effective_resp_due else ""
                            }
                        ))

        # ── 2. Resolution SLA Evaluation ──────────────────────────────────────
        if not ticket.sla_paused:
            res_pct = metrics.get("res_pct", 0.0)
            t_res_due = _to_naive_utc(ticket.resolution_sla_due)
            extra_paused = ticket.total_paused_seconds or 0
            effective_res_due = (t_res_due + timedelta(seconds=extra_paused)) if t_res_due else None

            # Check Resolution SLA Breach (100% or now_utc > effective due date)
            if effective_res_due and (res_pct >= 100.0 or now_utc > effective_res_due):
                if not ticket.resolution_breached:
                    ticket.resolution_breached = True
                    ticket.sla_breached_at = ticket.sla_breached_at or now_utc
                    db.add(ticket)
                    has_db_changes = True

                if (t_id_str, "resolution", 100) not in logged_keys:
                    w_log = SLAWarningLog(
                        ticket_id=ticket.id,
                        sla_target="resolution",
                        threshold_percent=100,
                        is_breach=True,
                        msp_id=ticket.msp_id,
                        customer_id=ticket.customer_id
                    )
                    db.add(w_log)
                    logged_keys.add((t_id_str, "resolution", 100))
                    has_db_changes = True
                    breach_count += 1
                    pending_notifications.append((
                        NotificationEvent.SLA_BREACHED,
                        ticket,
                        {
                            "sla_target": "Resolution",
                            "sla_type": "Resolution SLA",
                            "breached_by": f"{int((now_utc - effective_res_due).total_seconds() / 60)} mins" if effective_res_due else "Overdue"
                        }
                    ))
            elif effective_res_due:
                # Check configurable warning thresholds (50%, 75%, 80%, 90%)
                for threshold in [50, 75, 80, 90]:
                    if res_pct >= threshold and (t_id_str, "resolution", threshold) not in logged_keys:
                        w_log = SLAWarningLog(
                            ticket_id=ticket.id,
                            sla_target="resolution",
                            threshold_percent=threshold,
                            is_breach=False,
                            msp_id=ticket.msp_id,
                            customer_id=ticket.customer_id
                        )
                        db.add(w_log)
                        logged_keys.add((t_id_str, "resolution", threshold))
                        has_db_changes = True
                        warning_count += 1
                        pending_notifications.append((
                            NotificationEvent.SLA_WARNING,
                            ticket,
                            {
                                "sla_target": "Resolution",
                                "sla_type": "Resolution SLA",
                                "threshold": threshold,
                                "sla_percent": f"{threshold}%",
                                "time_remaining": f"{int(metrics.get('res_remaining_mins', 0))} mins",
                                "sla_due_at": format_ist_string(effective_res_due) if effective_res_due else ""
                            }
                        ))

    if has_db_changes:
        db.commit()

    for event_type, ticket, extra_ctx in pending_notifications:
        try:
            notification_engine.dispatch_event(
                db,
                event_type=event_type,
                ticket=ticket,
                extra_context=extra_ctx,
            )
        except Exception as ne:
            logger.warning(f"Error dispatching SLA notification for ticket {ticket.ticket_number}: {ne}")

    return {
        "evaluated_tickets": len(active_tickets),
        "warnings_sent": warning_count,
        "breaches_sent": breach_count,
        "timestamp": now_utc.isoformat()
    }
