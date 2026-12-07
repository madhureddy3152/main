import json
import logging
from typing import List, Optional, Tuple, Dict, Any
from uuid import UUID
from sqlalchemy.orm import Session
from sqlalchemy import asc, desc
from app.models.routing_rule import AssignmentRoutingRule, RoutingRuleAuditLog
from app.models.assignment_group import AssignmentGroup
from app.models.user import User
from app.modules.routing_engine.schemas import TestRoutingRequest, TestRoutingResponse

logger = logging.getLogger(__name__)

class RoutingEngineService:

    def log_audit(self, db: Session, rule_id: Optional[UUID], rule_name: str, action_type: str, user: User, changes: Dict[str, Any]):
        """Insert an audit log entry using raw SQL to avoid UUID::NULL cast issues from CustomBase."""
        try:
            from sqlalchemy import text
            import uuid as _uuid
            log_id = _uuid.uuid4()
            now = __import__("datetime").datetime.utcnow()
            changed_by_id_val = str(user.id) if user and user.id else None
            changed_by_name_val = (user.full_name if hasattr(user, "full_name") and user.full_name else "System Admin") if user else "System Admin"
            rule_id_val = str(rule_id) if rule_id else None

            msp_id_val = str(user.msp_id) if user and getattr(user, "msp_id", None) else None
            customer_id_val = str(user.customer_id) if user and getattr(user, "customer_id", None) else None

            db.execute(text("""
                INSERT INTO routing_rule_audit_log
                    (id, rule_id, rule_name, action_type, changed_by_id, changed_by_name,
                     changes_json, timestamp, created_at, updated_at,
                     is_deleted, msp_id, customer_id)
                VALUES
                    (:id, :rule_id, :rule_name, :action_type, :changed_by_id, :changed_by_name,
                     :changes_json, :timestamp, :timestamp, :timestamp,
                     FALSE, :msp_id, :customer_id)
            """), {
                "id": log_id,
                "rule_id": rule_id_val,
                "rule_name": rule_name,
                "action_type": action_type,
                "changed_by_id": changed_by_id_val,
                "changed_by_name": changed_by_name_val,
                "changes_json": json.dumps(changes, default=str),
                "timestamp": now,
                "msp_id": msp_id_val,
                "customer_id": customer_id_val
            })
            db.commit()
        except Exception as e:
            db.rollback()
            logger.error(f"Failed to log routing rule audit: {e}")

    def evaluate_routing_rules(
        self, 
        db: Session, 
        ticket_data: Dict[str, Any],
        scope: str = "ALL",
        customer_id: Optional[UUID] = None,
        msp_id: Optional[UUID] = None
    ) -> Tuple[Optional[AssignmentRoutingRule], List[str]]:
        """
        Priority-ordered evaluation of active routing rules.
        Supports strict scope isolation:
        - 'CUSTOMER': Evaluates ONLY rules explicitly owned by/matching the specified customer_id.
        - 'MSP': Evaluates ONLY global MSP rules (customer_id is NULL) for the specified MSP tenant.
        """
        from sqlalchemy import case, or_, and_
        query = db.query(AssignmentRoutingRule).filter(
            AssignmentRoutingRule.is_active == True,
            AssignmentRoutingRule.is_deleted == False,
            or_(
                AssignmentRoutingRule.module_type == "incident",
                AssignmentRoutingRule.module_type.is_(None)
            )
        )

        ticket_msp_id = msp_id or ticket_data.get("msp_id")
        ticket_cust_id = customer_id or ticket_data.get("customer_id")
        ticket_cust_name = str(ticket_data.get("customer_name") or "").strip().lower()

        # Strict MSP Tenant boundary
        if ticket_msp_id:
            query = query.filter(
                or_(
                    AssignmentRoutingRule.msp_id == ticket_msp_id,
                    AssignmentRoutingRule.msp_id.is_(None)
                )
            )

        if scope == "CUSTOMER":
            # Internal Support Mode: Evaluate customer-scoped rules
            if ticket_cust_id:
                query = query.join(
                    AssignmentGroup,
                    AssignmentRoutingRule.target_assignment_group_id == AssignmentGroup.id
                ).filter(
                    AssignmentRoutingRule.customer_id == ticket_cust_id,
                    AssignmentGroup.is_deleted == False,
                    AssignmentGroup.is_active == True
                )
                if ticket_msp_id:
                    query = query.filter(or_(AssignmentGroup.msp_id == ticket_msp_id, AssignmentGroup.msp_id.is_(None)))
            elif ticket_cust_name:
                query = query.join(
                    AssignmentGroup,
                    AssignmentRoutingRule.target_assignment_group_id == AssignmentGroup.id
                ).filter(
                    AssignmentRoutingRule.customer_name.ilike(f"%{ticket_cust_name}%"),
                    AssignmentGroup.is_deleted == False,
                    AssignmentGroup.is_active == True,
                    or_(AssignmentRoutingRule.owner_type == "CUSTOMER", AssignmentGroup.owner_type == "CUSTOMER")
                )
                if ticket_msp_id:
                    query = query.filter(or_(AssignmentGroup.msp_id == ticket_msp_id, AssignmentGroup.msp_id.is_(None)))
            else:
                query = query.filter(AssignmentRoutingRule.id.is_(None))
        elif scope == "MSP":
            # Direct to MSP Mode or MSP Internal tickets: Evaluate MSP intake and global rules
            query = query.join(
                AssignmentGroup,
                AssignmentRoutingRule.target_assignment_group_id == AssignmentGroup.id
            ).filter(
                AssignmentRoutingRule.owner_type == "MSP",
                AssignmentGroup.is_deleted == False,
                AssignmentGroup.is_active == True
            )
            if ticket_msp_id:
                query = query.filter(or_(AssignmentGroup.msp_id == ticket_msp_id, AssignmentGroup.msp_id.is_(None)))
            if ticket_cust_id:
                query = query.filter(
                    or_(
                        AssignmentRoutingRule.customer_id == ticket_cust_id,
                        AssignmentRoutingRule.customer_id.is_(None)
                    )
                )
            else:
                query = query.filter(AssignmentRoutingRule.customer_id.is_(None))
        else:
            if ticket_cust_id:
                query = query.filter(
                    or_(
                        AssignmentRoutingRule.customer_id == ticket_cust_id,
                        AssignmentRoutingRule.customer_id.is_(None)
                    )
                )
            else:
                query = query.filter(AssignmentRoutingRule.customer_id.is_(None))

        rules = query.order_by(
            case((AssignmentRoutingRule.owner_type == "CUSTOMER", 0), else_=1),
            case((and_(
                AssignmentRoutingRule.category_name.isnot(None),
                AssignmentRoutingRule.category_name != "*",
                AssignmentRoutingRule.category_name != ""
            ), 0), else_=1),
            desc(AssignmentRoutingRule.created_at),
            asc(AssignmentRoutingRule.priority_order)
        ).all()

        logs = []
        if not rules:
            logs.append(f"No active routing rules found in database for scope '{scope}'.")
            return None, logs

        category = (ticket_data.get("category") or "*").strip()
        subcategory = (ticket_data.get("subcategory") or "*").strip()
        priority = (ticket_data.get("priority") or "*").strip()
        impact = (ticket_data.get("impact") or "*").strip()
        urgency = (ticket_data.get("urgency") or "*").strip()
        site_name = (ticket_data.get("site_name") or "*").strip()
        department = (ticket_data.get("department") or "*").strip()
        asset_type = (ticket_data.get("asset_type") or "*").strip()
        business_service = (ticket_data.get("business_service") or "*").strip()
        is_vip = ticket_data.get("is_vip_user")

        source_raw = str(ticket_data.get("source") or ticket_data.get("incident_source") or "").strip()
        ticket_canonical_source = (source_raw or "ITSM").upper()

        for rule in rules:
            rule_logs = [f"Evaluating Priority {rule.priority_order}: '{rule.rule_name}'"]
            
            # Check if target assignment group exists and is not soft-deleted
            if rule.target_assignment_group_id:
                grp = db.query(AssignmentGroup).filter(
                    AssignmentGroup.id == rule.target_assignment_group_id,
                    AssignmentGroup.is_deleted == False
                ).first()
                if not grp:
                    rule.is_deleted = True
                    db.commit()
                    logs.append(f"Rule '{rule.rule_name}': Target group is deleted. Auto-deleting rule.")
                    continue
                if not grp.is_active:
                    logs.append(f"Rule '{rule.rule_name}': Target group '{grp.name}' is inactive. Skipping rule.")
                    continue

            matches = []

            # 0. Incident Source Match (* matches all sources)
            rule_src_raw = str(getattr(rule, "incident_source", None) or "*").strip()
            if rule_src_raw and rule_src_raw not in ("*", "All Sources", "* (All Sources)", "all", "ALL", "None"):
                rule_canonical_source = rule_src_raw.upper()
                if rule_canonical_source != ticket_canonical_source:
                    logs.append(f"Rule '{rule.rule_name}': Incident Source mismatch (Rule: '{rule_src_raw}' != Ticket: '{source_raw or 'ITSM'}')")
                    continue
                matches.append(f"Source: {rule_src_raw}")

            # 1. Category Match
            if rule.category_name and rule.category_name != "*":
                allowed_cats = [c.strip().lower() for c in rule.category_name.split(",") if c.strip()]
                t_cat = category.lower().strip()
                if allowed_cats and "*" not in allowed_cats and t_cat not in allowed_cats:
                    logs.append(f"Rule '{rule.rule_name}': Category mismatch ('{rule.category_name}' != '{category}')")
                    continue
                matches.append(f"Category: {category}")

            # 2. Subcategory Match
            if rule.subcategory_name and rule.subcategory_name != "*":
                allowed_subcats = [s.strip().lower() for s in rule.subcategory_name.split(",") if s.strip()]
                t_subcat = subcategory.lower().strip()
                if allowed_subcats and "*" not in allowed_subcats and t_subcat not in allowed_subcats:
                    logs.append(f"Rule '{rule.rule_name}': Subcategory mismatch ('{rule.subcategory_name}' != '{subcategory}')")
                    continue
                matches.append(f"Subcategory: {subcategory}")

            # 3. Priority Match
            if rule.priority and rule.priority != "*":
                allowed_prios = [p.strip().lower() for p in rule.priority.split(",") if p.strip()]
                t_prio = priority.lower().strip()
                def _prio_matches(rule_p: str, ticket_p: str) -> bool:
                    if rule_p in ("*", "all", "all priorities", "* (all priorities)"):
                        return True
                    if rule_p == ticket_p or rule_p in ticket_p or ticket_p in rule_p:
                        return True
                    # Check prefix code like p1, p2, p3, p4
                    rule_code = rule_p.split()[0].replace("-", "").strip()
                    ticket_code = ticket_p.split()[0].replace("-", "").strip()
                    if rule_code and ticket_code and rule_code == ticket_code:
                        return True
                    return False

                if allowed_prios and "*" not in allowed_prios and not any(_prio_matches(p, t_prio) for p in allowed_prios):
                    logs.append(f"Rule '{rule.rule_name}': Priority mismatch ('{rule.priority}' != '{priority}')")
                    continue
                matches.append(f"Priority: {priority}")

            # 4. Impact Match
            if rule.impact and rule.impact != "*":
                if rule.impact.lower() != impact.lower():
                    logs.append(f"Rule '{rule.rule_name}': Impact mismatch ('{rule.impact}' != '{impact}')")
                    continue
                matches.append(f"Impact: {impact}")

            # 5. Urgency Match
            if rule.urgency and rule.urgency != "*":
                if rule.urgency.lower() != urgency.lower():
                    logs.append(f"Rule '{rule.rule_name}': Urgency mismatch ('{rule.urgency}' != '{urgency}')")
                    continue
                matches.append(f"Urgency: {urgency}")

            # 6. Site / Location Match
            if rule.site_name and rule.site_name != "*":
                if rule.site_name.lower() != site_name.lower():
                    logs.append(f"Rule '{rule.rule_name}': Location mismatch ('{rule.site_name}' != '{site_name}')")
                    continue
                matches.append(f"Location: {site_name}")

            # 7. Department Match
            if rule.department and rule.department != "*":
                if rule.department.lower() not in department.lower():
                    logs.append(f"Rule '{rule.rule_name}': Department mismatch ('{rule.department}' != '{department}')")
                    continue
                matches.append(f"Department: {department}")

            # 8. Asset Type Match
            if rule.asset_type and rule.asset_type != "*":
                if rule.asset_type.lower() != asset_type.lower():
                    logs.append(f"Rule '{rule.rule_name}': Asset Type mismatch ('{rule.asset_type}' != '{asset_type}')")
                    continue
                matches.append(f"Asset Type: {asset_type}")

            # 9. Business Service Match
            if rule.business_service and rule.business_service != "*":
                if rule.business_service.lower() != business_service.lower():
                    logs.append(f"Rule '{rule.rule_name}': Business Service mismatch ('{rule.business_service}' != '{business_service}')")
                    continue
                matches.append(f"Business Service: {business_service}")

            # 10. VIP User Match
            if rule.is_vip_user is not None:
                if rule.is_vip_user != is_vip:
                    logs.append(f"Rule '{rule.rule_name}': VIP status mismatch ({rule.is_vip_user} != {is_vip})")
                    continue
                matches.append(f"VIP User: {is_vip}")

            # 11. Customer Match (Skip if scope == 'CUSTOMER' as query is already scoped to customer rules)
            if scope != "CUSTOMER" and (rule.customer_id or (rule.customer_name and rule.customer_name != "*")):
                ticket_cust_id_str = str(ticket_data.get("customer_id") or "")
                ticket_cust_name_str = str(ticket_data.get("customer_name") or ticket_data.get("department") or "").strip().lower()
                rule_cust_id_str = str(rule.customer_id or "")
                rule_cust_name_str = str(rule.customer_name or "").strip().lower()

                allowed_names = [c.strip().lower() for c in rule_cust_name_str.split(",") if c.strip()]
                id_matches = bool(rule_cust_id_str and rule_cust_id_str == ticket_cust_id_str)
                name_matches = bool(allowed_names and "*" not in allowed_names and any((c == ticket_cust_name_str or c in ticket_cust_name_str or ticket_cust_name_str in c) for c in allowed_names))

                if not (id_matches or name_matches):
                    logs.append(f"Rule '{rule.rule_name}': Customer mismatch (Rule customer: '{rule.customer_name or rule.customer_id}' != Ticket customer: '{ticket_data.get('customer_name') or ticket_data.get('customer_id')}')")
                    continue
                matches.append(f"Customer: {rule.customer_name or rule.customer_id}")

            # MATCH FOUND!
            logs.append(f"MATCH SUCCESS: Rule Priority {rule.priority_order} ('{rule.rule_name}') matched! Target: '{rule.target_assignment_group_name}'")
            return rule, logs

        logs.append("No active routing rules matched the ticket conditions.")
        return None, logs

    def test_routing(self, db: Session, test_req: TestRoutingRequest) -> TestRoutingResponse:
        """Dry-run interactive simulator for testing routing rules."""
        ticket_data = test_req.model_dump()
        matched_rule, logs = self.evaluate_routing_rules(db, ticket_data)

        if matched_rule:
            matched_conds = []
            if getattr(matched_rule, "incident_source", "*") and matched_rule.incident_source != "*":
                matched_conds.append(f"Incident Source = {matched_rule.incident_source}")
            if matched_rule.category_name != "*": matched_conds.append(f"Category = {matched_rule.category_name}")
            if matched_rule.subcategory_name != "*": matched_conds.append(f"Subcategory = {matched_rule.subcategory_name}")
            if matched_rule.priority != "*": matched_conds.append(f"Priority = {matched_rule.priority}")
            if matched_rule.impact != "*": matched_conds.append(f"Impact = {matched_rule.impact}")
            if matched_rule.urgency != "*": matched_conds.append(f"Urgency = {matched_rule.urgency}")
            if matched_rule.site_name != "*": matched_conds.append(f"Location = {matched_rule.site_name}")
            if matched_rule.department != "*": matched_conds.append(f"Department = {matched_rule.department}")

            from app.modules.routing_engine.schemas import TargetGroupItem
            return TestRoutingResponse(
                matched=True,
                matched_rule_id=matched_rule.id,
                matched_rule_name=matched_rule.rule_name,
                target_assignment_group_id=matched_rule.target_assignment_group_id,
                target_assignment_group_name=matched_rule.target_assignment_group_name,
                target_groups=[TargetGroupItem(**g) for g in matched_rule.target_groups],
                enable_auto_assignment=matched_rule.enable_auto_assignment,
                assignment_strategy=matched_rule.assignment_strategy,
                matched_conditions=matched_conds if matched_conds else ["Wildcard Match All (*)"],
                evaluation_logs=logs
            )

        return TestRoutingResponse(
            matched=False,
            matched_conditions=[],
            evaluation_logs=logs
        )

    def evaluate_problem_routing(
        self,
        db: Session,
        problem_data: Dict[str, Any],
        msp_id: Optional[UUID] = None,
        customer_id: Optional[UUID] = None
    ) -> Tuple[Optional[AssignmentRoutingRule], List[str]]:
        """
        Evaluates active Problem Routing Rules (module_type == 'problem') against incoming Problem attributes.
        """
        from sqlalchemy import or_, asc
        query = db.query(AssignmentRoutingRule).filter(
            AssignmentRoutingRule.is_active == True,
            AssignmentRoutingRule.is_deleted == False,
            AssignmentRoutingRule.module_type == "problem"
        )

        prob_msp_id = msp_id or problem_data.get("msp_id")
        prob_cust_id = customer_id or problem_data.get("customer_id")

        if prob_msp_id:
            query = query.filter(
                or_(
                    AssignmentRoutingRule.msp_id == prob_msp_id,
                    AssignmentRoutingRule.msp_id.is_(None)
                )
            )

        rules = query.order_by(
            desc(AssignmentRoutingRule.created_at),
            asc(AssignmentRoutingRule.priority_order)
        ).all()

        prob_type = str(problem_data.get("problem_type") or "").strip().lower()
        prob_category = str(problem_data.get("category") or problem_data.get("category_name") or "").strip().lower()
        prob_priority = str(problem_data.get("priority") or "").strip().lower()

        logs = []
        for rule in rules:
            rule_cust_id = str(rule.customer_id) if rule.customer_id else None
            if rule_cust_id and prob_cust_id and rule_cust_id != str(prob_cust_id):
                continue

            # Match problem_type
            if rule.problem_type and rule.problem_type != "*":
                rule_types = [t.strip().lower() for t in rule.problem_type.split(",")]
                if prob_type and prob_type not in rule_types:
                    continue

            # Match category
            if rule.category_name and rule.category_name != "*":
                rule_cats = [c.strip().lower() for c in rule.category_name.split(",")]
                if prob_category and prob_category not in rule_cats:
                    continue

            # Match priority
            if rule.priority and rule.priority != "*":
                rule_prios = [p.strip().lower() for p in rule.priority.split(",")]
                matched_prio = False
                for rp in rule_prios:
                    if rp in prob_priority or prob_priority in rp:
                        matched_prio = True
                        break
                if not matched_prio:
                    continue

            logs.append(f"Matched Problem Routing Rule '{rule.rule_name}' (Priority {rule.priority_order})")
            return rule, logs

        return None, ["No matching Problem Routing Rule found."]

    def reorder_rules(self, db: Session, rule_ids: List[UUID], current_user: User) -> List[AssignmentRoutingRule]:
        """Update priority_order sequences for rules."""
        rules = db.query(AssignmentRoutingRule).filter(
            AssignmentRoutingRule.id.in_(rule_ids)
        ).all()

        rule_map = {r.id: r for r in rules}
        updated_list = []
        changes = []

        for index, r_id in enumerate(rule_ids, start=1):
            if r_id in rule_map:
                r = rule_map[r_id]
                old_prio = r.priority_order
                r.priority_order = index
                updated_list.append(r)
                changes.append({"rule_id": str(r.id), "name": r.rule_name, "old_order": old_prio, "new_order": index})

        db.commit()
        self.log_audit(db, None, "Bulk Reorder Priority Rules", "REORDER", current_user, {"reordered_count": len(updated_list), "details": changes})
        return sorted(updated_list, key=lambda x: x.priority_order)


routing_engine_service = RoutingEngineService()
routing_engine = routing_engine_service
