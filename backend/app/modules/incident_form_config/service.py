import json
import math
from typing import List, Optional, Union, Dict, Any
from uuid import UUID
from fastapi import HTTPException, status
from sqlalchemy.orm import Session
from sqlalchemy import and_, or_, func
from app.models.incident_form_config import (
    IncidentFormField, IncidentConditionalRule,
    IncidentPriorityMatrix, IncidentReportedForOption
)

DEFAULT_FIELDS = [
    # (field_name, label, field_type, section, order, visible, required, width, placeholder)
    ("reported_for",   "Reported For",   "select",     "requester", 1,  True,  True,  "full", None),
    ("requester_name", "Requester Name", "text",       "requester", 2,  True,  False, "half", "Search employee..."),
    ("customer_name",  "Customer Name",  "text",       "requester", 3,  False, False, "half", "Full customer name"),
    ("customer_email", "Customer Email", "email",      "requester", 4,  False, False, "half", "customer@example.com"),
    ("organization",   "Organization",   "text",       "requester", 5,  False, False, "half", "Organization name"),
    ("title",          "Title",          "text",       "details",   6,  True,  True,  "full", "Short summary of the issue"),
    ("description",    "Description",    "textarea",   "details",   7,  True,  True,  "full", "Describe the issue in detail"),
    ("category",       "Category",       "select",     "details",   8,  True,  True,  "half", None),
    ("subcategory",    "Sub Category",   "select",     "details",   9,  True,  False, "half", None),
    ("impact",         "Impact",         "select",     "priority",  10, True,  True,  "half", None),
    ("urgency",        "Urgency",        "select",     "priority",  11, True,  True,  "half", None),
    ("priority",       "Priority",       "calculated", "priority",  12, True,  False, "half", None),
    ("attachment",     "Attachment",     "file",       "details",   13, True,  False, "full", "Upload file (max 25MB)"),
]

DEFAULT_RULES = [
    ("Show Customer Name when Reported For = Customer",   "reported_for", "customer",          "customer_name",  "show"),
    ("Show Customer Email when Reported For = Customer",  "reported_for", "customer",          "customer_email", "show"),
    ("Show Requester Search when Reported For = Another", "reported_for", "another_employee",  "requester_name", "show"),
    ("Hide Customer Name when Reported For = Myself",     "reported_for", "myself",            "customer_name",  "hide"),
    ("Hide Customer Email when Reported For = Myself",    "reported_for", "myself",            "customer_email", "hide"),
    ("Hide Organization when Reported For = Myself",      "reported_for", "myself",            "organization",   "hide"),
    ("Hide Requester Search when Reported For = Myself",  "reported_for", "myself",            "requester_name", "hide"),
]

DEFAULT_PRIORITY_MATRIX = [
    ("High",   "High",   "P1 - Critical",  "P1", "red"),
    ("High",   "Medium", "P2 - High",      "P2", "orange"),
    ("High",   "Low",    "P3 - Moderate",  "P3", "yellow"),
    ("Medium", "High",   "P2 - High",      "P2", "orange"),
    ("Medium", "Medium", "P3 - Moderate",  "P3", "yellow"),
    ("Medium", "Low",    "P4 - Low",       "P4", "gray"),
    ("Low",    "High",   "P3 - Moderate",  "P3", "yellow"),
    ("Low",    "Medium", "P4 - Low",       "P4", "gray"),
    ("Low",    "Low",    "P4 - Low",       "P4", "gray"),
]

DEFAULT_REPORTED_FOR = [
    ("myself",            "Myself",            "User",       1, True),
    ("another_employee",  "Another Employee",  "Users",      2, True),
    ("customer",          "Customer",          "Building2",  3, True),
]


class IncidentFormConfigService:
    # ── Auto-seeding per MSP ──────────────────────────────────────────
    def seed_defaults_for_msp(self, db: Session, msp_id: Optional[UUID]):
        if not msp_id:
            return

        # 1. Seed Fields
        field_count = db.query(IncidentFormField).filter(
            IncidentFormField.msp_id == msp_id,
            IncidentFormField.customer_id.is_(None),
            IncidentFormField.is_deleted == False
        ).count()
        if field_count == 0:
            for (fn, fl, ft, sec, order, vis, req, width, ph) in DEFAULT_FIELDS:
                db.add(IncidentFormField(
                    msp_id=msp_id,
                    customer_id=None,
                    field_name=fn,
                    field_label=fl,
                    field_type=ft,
                    section=sec,
                    display_order=order,
                    is_visible=vis,
                    is_required=req,
                    width=width,
                    placeholder=ph
                ))
            db.commit()

        # 2. Seed Rules
        rule_count = db.query(IncidentConditionalRule).filter(
            IncidentConditionalRule.msp_id == msp_id,
            IncidentConditionalRule.customer_id.is_(None),
            IncidentConditionalRule.is_deleted == False
        ).count()
        if rule_count == 0:
            for i, (name, tf, tv, tgt, act) in enumerate(DEFAULT_RULES):
                db.add(IncidentConditionalRule(
                    msp_id=msp_id,
                    customer_id=None,
                    rule_name=name,
                    trigger_field=tf,
                    trigger_value=tv,
                    target_field=tgt,
                    action=act,
                    priority_order=i + 1,
                    is_active=True
                ))
            db.commit()

        # 3. Seed Priority Matrix
        matrix_count = db.query(IncidentPriorityMatrix).filter(
            IncidentPriorityMatrix.msp_id == msp_id,
            IncidentPriorityMatrix.customer_id.is_(None)
        ).count()
        if matrix_count == 0:
            for (imp, urg, pri, code, color) in DEFAULT_PRIORITY_MATRIX:
                db.add(IncidentPriorityMatrix(
                    msp_id=msp_id,
                    customer_id=None,
                    impact=imp,
                    urgency=urg,
                    priority=pri,
                    priority_code=code,
                    color=color
                ))
            db.commit()

        # 4. Seed Reported For Options
        for (key, label, icon, order, active) in DEFAULT_REPORTED_FOR:
            existing = db.query(IncidentReportedForOption).filter(
                IncidentReportedForOption.msp_id == msp_id,
                IncidentReportedForOption.customer_id.is_(None),
                IncidentReportedForOption.option_key == key
            ).first()
            if not existing:
                db.add(IncidentReportedForOption(
                    msp_id=msp_id,
                    customer_id=None,
                    option_key=key,
                    option_label=label,
                    option_icon=icon,
                    display_order=order,
                    is_active=active
                ))
        db.commit()

    # ── Auto-seeding per Customer ─────────────────────────────────────
    def seed_defaults_for_customer(self, db: Session, msp_id: Optional[UUID], customer_id: UUID):
        if not customer_id:
            return

        # 1. Seed Fields
        field_count = db.query(IncidentFormField).filter(
            IncidentFormField.customer_id == customer_id,
            IncidentFormField.is_deleted == False
        ).count()
        if field_count == 0:
            for (fn, fl, ft, sec, order, vis, req, width, ph) in DEFAULT_FIELDS:
                db.add(IncidentFormField(
                    msp_id=msp_id,
                    customer_id=customer_id,
                    field_name=fn,
                    field_label=fl,
                    field_type=ft,
                    section=sec,
                    display_order=order,
                    is_visible=vis,
                    is_required=req,
                    width=width,
                    placeholder=ph
                ))
            db.commit()

        # 2. Seed Rules
        rule_count = db.query(IncidentConditionalRule).filter(
            IncidentConditionalRule.customer_id == customer_id,
            IncidentConditionalRule.is_deleted == False
        ).count()
        if rule_count == 0:
            for i, (name, tf, tv, tgt, act) in enumerate(DEFAULT_RULES):
                db.add(IncidentConditionalRule(
                    msp_id=msp_id,
                    customer_id=customer_id,
                    rule_name=name,
                    trigger_field=tf,
                    trigger_value=tv,
                    target_field=tgt,
                    action=act,
                    priority_order=i + 1,
                    is_active=True
                ))
            db.commit()

        # 3. Seed Priority Matrix
        matrix_count = db.query(IncidentPriorityMatrix).filter(
            IncidentPriorityMatrix.customer_id == customer_id,
            IncidentPriorityMatrix.is_deleted == False
        ).count()
        if matrix_count == 0:
            for (imp, urg, pri, code, color) in DEFAULT_PRIORITY_MATRIX:
                db.add(IncidentPriorityMatrix(
                    msp_id=msp_id,
                    customer_id=customer_id,
                    impact=imp,
                    urgency=urg,
                    priority=pri,
                    priority_code=code,
                    color=color
                ))
            db.commit()

        # 4. Seed Reported For Options
        for (key, label, icon, order, active) in DEFAULT_REPORTED_FOR:
            existing = db.query(IncidentReportedForOption).filter(
                IncidentReportedForOption.customer_id == customer_id,
                IncidentReportedForOption.option_key == key,
                IncidentReportedForOption.is_deleted == False
            ).first()
            if not existing:
                db.add(IncidentReportedForOption(
                    msp_id=msp_id,
                    customer_id=customer_id,
                    option_key=key,
                    option_label=label,
                    option_icon=icon,
                    display_order=order,
                    is_active=active
                ))
        db.commit()

    # ── Fields ────────────────────────────────────────────────────────
    def get_fields(
        self,
        db: Session,
        msp_id: Optional[UUID] = None,
        customer_id: Optional[UUID] = None,
        page: Optional[int] = None,
        page_size: Optional[int] = None,
        search: Optional[str] = None
    ) -> Union[List[IncidentFormField], Dict[str, Any]]:
        if customer_id:
            self.seed_defaults_for_customer(db, msp_id, customer_id)
            q = db.query(IncidentFormField).filter(
                IncidentFormField.customer_id == customer_id,
                IncidentFormField.is_deleted == False
            )
        elif msp_id:
            self.seed_defaults_for_msp(db, msp_id)
            q = db.query(IncidentFormField).filter(
                IncidentFormField.msp_id == msp_id,
                IncidentFormField.customer_id.is_(None),
                IncidentFormField.is_deleted == False
            )
        else:
            if page is not None:
                return {"items": [], "total": 0, "page": page, "page_size": page_size or 10, "total_pages": 0}
            return []

        if search and search.strip():
            s = f"%{search.strip()}%"
            q = q.filter(
                or_(
                    IncidentFormField.field_name.ilike(s),
                    IncidentFormField.field_label.ilike(s),
                    IncidentFormField.section.ilike(s)
                )
            )

        q = q.order_by(IncidentFormField.display_order.asc())

        if page is not None:
            p_size = max(1, page_size or 10)
            p_num = max(1, page)
            total = q.count()
            total_pages = math.ceil(total / p_size) if total > 0 else 1
            items = q.offset((p_num - 1) * p_size).limit(p_size).all()
            return {
                "items": items,
                "total": total,
                "page": p_num,
                "page_size": p_size,
                "total_pages": total_pages
            }

        return q.all()

    def create_field(self, db: Session, data: dict, msp_id: Optional[UUID] = None, customer_id: Optional[UUID] = None) -> IncidentFormField:
        field_name = data.get("field_name")
        field_label = data.get("field_label")
        options = data.pop("options", None)
        options_json = json.dumps(options) if options else None

        # Check if field already exists for this tenant (case-insensitive check for field_name and field_label)
        if field_name:
            norm_name = field_name.strip().lower()
            q = db.query(IncidentFormField).filter(
                func.lower(IncidentFormField.field_name) == norm_name
            )
            if customer_id:
                q = q.filter(IncidentFormField.customer_id == customer_id)
            elif msp_id:
                q = q.filter(IncidentFormField.msp_id == msp_id, IncidentFormField.customer_id.is_(None))
            else:
                q = q.filter(IncidentFormField.msp_id.is_(None), IncidentFormField.customer_id.is_(None))

            existing = q.first()
            if existing:
                if not existing.is_deleted:
                    raise HTTPException(
                        status_code=status.HTTP_400_BAD_REQUEST,
                        detail="Field name already exists."
                    )
                existing.is_deleted = False
                existing.is_visible = True
                existing.is_active = True
                existing.field_label = data.get("field_label", existing.field_label)
                existing.field_type = data.get("field_type", existing.field_type)
                if options_json is not None:
                    existing.options_json = options_json
                db.commit()
                db.refresh(existing)
                return existing

        if field_label:
            norm_label = field_label.strip().lower()
            q_label = db.query(IncidentFormField).filter(
                func.lower(IncidentFormField.field_label) == norm_label,
                IncidentFormField.is_deleted == False
            )
            if customer_id:
                q_label = q_label.filter(IncidentFormField.customer_id == customer_id)
            elif msp_id:
                q_label = q_label.filter(IncidentFormField.msp_id == msp_id, IncidentFormField.customer_id.is_(None))
            else:
                q_label = q_label.filter(IncidentFormField.msp_id.is_(None), IncidentFormField.customer_id.is_(None))

            if q_label.first():
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Field name already exists."
                )

        q_count = db.query(IncidentFormField)
        if customer_id:
            q_count = q_count.filter(IncidentFormField.customer_id == customer_id)
        elif msp_id:
            q_count = q_count.filter(IncidentFormField.msp_id == msp_id, IncidentFormField.customer_id.is_(None))
        max_order = q_count.count()

        display_order = data.pop("display_order", None) or (max_order + 1)
        data.setdefault("is_custom", True)

        valid_cols = {c.name for c in IncidentFormField.__table__.columns}
        create_kwargs = {k: v for k, v in data.items() if k in valid_cols}
        create_kwargs["msp_id"] = msp_id
        create_kwargs["customer_id"] = customer_id
        create_kwargs["display_order"] = display_order
        create_kwargs["options_json"] = options_json

        field = IncidentFormField(**create_kwargs)
        db.add(field)
        db.commit()
        db.refresh(field)
        return field

    def update_field(self, db: Session, field_id: UUID, data: dict, msp_id: Optional[UUID] = None, customer_id: Optional[UUID] = None) -> Optional[IncidentFormField]:
        if not customer_id and not msp_id:
            return None
        q = db.query(IncidentFormField).filter(IncidentFormField.id == field_id, IncidentFormField.is_deleted == False)
        if customer_id:
            q = q.filter(IncidentFormField.customer_id == customer_id)
        elif msp_id:
            q = q.filter(IncidentFormField.msp_id == msp_id, IncidentFormField.customer_id.is_(None))

        field = q.first()
        if not field:
            return None

        options = data.pop("options", None)
        if options is not None:
            field.options_json = json.dumps(options)

        for k, v in data.items():
            if v is not None and hasattr(field, k) and k not in ("id", "msp_id", "customer_id"):
                setattr(field, k, v)
        db.commit()
        db.refresh(field)
        return field

    def delete_field(self, db: Session, field_id: UUID, msp_id: Optional[UUID] = None, customer_id: Optional[UUID] = None) -> bool:
        if not customer_id and not msp_id:
            return False
        q = db.query(IncidentFormField).filter(IncidentFormField.id == field_id)
        if customer_id:
            q = q.filter(IncidentFormField.customer_id == customer_id)
        elif msp_id:
            q = q.filter(IncidentFormField.msp_id == msp_id, IncidentFormField.customer_id.is_(None))

        field = q.first()
        if not field:
            return False
        field.is_deleted = True
        db.commit()
        return True

    def reorder_fields(self, db: Session, field_ids: List[UUID], msp_id: Optional[UUID] = None, customer_id: Optional[UUID] = None) -> List[IncidentFormField]:
        if not customer_id and not msp_id:
            return []
        for index, f_id in enumerate(field_ids):
            q = db.query(IncidentFormField).filter(IncidentFormField.id == f_id)
            if customer_id:
                q = q.filter(IncidentFormField.customer_id == customer_id)
            elif msp_id:
                q = q.filter(IncidentFormField.msp_id == msp_id, IncidentFormField.customer_id.is_(None))
            field = q.first()
            if field:
                field.display_order = index + 1
        db.commit()
        return self.get_fields(db, msp_id=msp_id, customer_id=customer_id)

    # ── Conditional Rules ──────────────────────────────────────────────
    def get_conditional_rules(
        self,
        db: Session,
        msp_id: Optional[UUID] = None,
        customer_id: Optional[UUID] = None,
        page: Optional[int] = None,
        page_size: Optional[int] = None,
        search: Optional[str] = None
    ) -> Union[List[IncidentConditionalRule], Dict[str, Any]]:
        if customer_id:
            self.seed_defaults_for_customer(db, msp_id, customer_id)
            q = db.query(IncidentConditionalRule).filter(
                IncidentConditionalRule.customer_id == customer_id,
                IncidentConditionalRule.is_deleted == False
            )
        elif msp_id:
            self.seed_defaults_for_msp(db, msp_id)
            q = db.query(IncidentConditionalRule).filter(
                IncidentConditionalRule.msp_id == msp_id,
                IncidentConditionalRule.customer_id.is_(None),
                IncidentConditionalRule.is_deleted == False
            )
        else:
            if page is not None:
                return {"items": [], "total": 0, "page": page, "page_size": page_size or 10, "total_pages": 0}
            return []

        if search and search.strip():
            s = f"%{search.strip()}%"
            q = q.filter(
                or_(
                    IncidentConditionalRule.rule_name.ilike(s),
                    IncidentConditionalRule.trigger_field.ilike(s),
                    IncidentConditionalRule.target_field.ilike(s)
                )
            )

        # Never return organization rule for customer profile
        q = q.filter(
            ~and_(
                IncidentConditionalRule.trigger_field == "reported_for",
                IncidentConditionalRule.trigger_value == "customer",
                IncidentConditionalRule.target_field.in_(["organization", "customer_organization"])
            )
        )

        q = q.order_by(IncidentConditionalRule.priority_order.asc())

        if page is not None:
            p_size = max(1, page_size or 10)
            p_num = max(1, page)
            total = q.count()
            total_pages = math.ceil(total / p_size) if total > 0 else 1
            items = q.offset((p_num - 1) * p_size).limit(p_size).all()
            return {
                "items": items,
                "total": total,
                "page": p_num,
                "page_size": p_size,
                "total_pages": total_pages
            }

        return q.all()

    def create_conditional_rule(self, db: Session, data: dict, msp_id: Optional[UUID] = None, customer_id: Optional[UUID] = None) -> IncidentConditionalRule:
        rule = IncidentConditionalRule(
            msp_id=msp_id,
            customer_id=customer_id,
            **data
        )
        db.add(rule)
        db.commit()
        db.refresh(rule)
        return rule

    def update_conditional_rule(self, db: Session, rule_id: UUID, data: dict, msp_id: Optional[UUID] = None, customer_id: Optional[UUID] = None) -> Optional[IncidentConditionalRule]:
        if not customer_id and not msp_id:
            return None
        q = db.query(IncidentConditionalRule).filter(IncidentConditionalRule.id == rule_id, IncidentConditionalRule.is_deleted == False)
        if customer_id:
            q = q.filter(IncidentConditionalRule.customer_id == customer_id)
        elif msp_id:
            q = q.filter(IncidentConditionalRule.msp_id == msp_id, IncidentConditionalRule.customer_id.is_(None))
        rule = q.first()
        if not rule:
            return None
        for k, v in data.items():
            if v is not None and hasattr(rule, k) and k not in ("id", "msp_id", "customer_id"):
                setattr(rule, k, v)
        db.commit()
        db.refresh(rule)
        return rule

    def delete_conditional_rule(self, db: Session, rule_id: UUID, msp_id: Optional[UUID] = None, customer_id: Optional[UUID] = None) -> bool:
        if not customer_id and not msp_id:
            return False
        q = db.query(IncidentConditionalRule).filter(IncidentConditionalRule.id == rule_id)
        if customer_id:
            q = q.filter(IncidentConditionalRule.customer_id == customer_id)
        elif msp_id:
            q = q.filter(IncidentConditionalRule.msp_id == msp_id, IncidentConditionalRule.customer_id.is_(None))
        rule = q.first()
        if not rule:
            return False
        rule.is_deleted = True
        db.commit()
        return True

    # ── Priority Matrix ────────────────────────────────────────────────
    def get_priority_matrix(self, db: Session, msp_id: Optional[UUID] = None, customer_id: Optional[UUID] = None) -> List[IncidentPriorityMatrix]:
        if customer_id:
            self.seed_defaults_for_customer(db, msp_id, customer_id)
            return db.query(IncidentPriorityMatrix).filter(
                IncidentPriorityMatrix.customer_id == customer_id,
                IncidentPriorityMatrix.is_deleted == False
            ).all()

        if msp_id:
            self.seed_defaults_for_msp(db, msp_id)
            return db.query(IncidentPriorityMatrix).filter(
                IncidentPriorityMatrix.msp_id == msp_id,
                IncidentPriorityMatrix.customer_id.is_(None),
                IncidentPriorityMatrix.is_deleted == False
            ).all()

        # No msp_id and no customer_id — return empty list to prevent cross-tenant data leakage.
        return []

    def update_priority_matrix_cell(self, db: Session, matrix_id: UUID, data: dict, msp_id: Optional[UUID] = None, customer_id: Optional[UUID] = None) -> Optional[IncidentPriorityMatrix]:
        if not customer_id and not msp_id:
            return None
        q = db.query(IncidentPriorityMatrix).filter(IncidentPriorityMatrix.id == matrix_id)
        if customer_id:
            q = q.filter(IncidentPriorityMatrix.customer_id == customer_id)
        elif msp_id:
            q = q.filter(IncidentPriorityMatrix.msp_id == msp_id, IncidentPriorityMatrix.customer_id.is_(None))
        item = q.first()
        if not item:
            return None
        for k, v in data.items():
            if v is not None and hasattr(item, k) and k not in ("id", "msp_id", "customer_id"):
                setattr(item, k, v)
        db.commit()
        db.refresh(item)
        return item

    # ── Reported For Options ───────────────────────────────────────────
    def _deduplicate_reported_options(self, opts: List[IncidentReportedForOption]) -> List[IncidentReportedForOption]:
        seen = set()
        deduped = []
        for o in opts:
            if o.option_key not in seen:
                seen.add(o.option_key)
                deduped.append(o)
        return deduped

    def get_reported_for_options(
        self,
        db: Session,
        msp_id: Optional[UUID] = None,
        customer_id: Optional[UUID] = None,
        page: Optional[int] = None,
        page_size: Optional[int] = None,
        search: Optional[str] = None
    ) -> Union[List[IncidentReportedForOption], Dict[str, Any]]:
        if customer_id:
            self.seed_defaults_for_customer(db, msp_id, customer_id)
            q = db.query(IncidentReportedForOption).filter(
                IncidentReportedForOption.customer_id == customer_id,
                IncidentReportedForOption.is_deleted == False
            )
        elif msp_id:
            self.seed_defaults_for_msp(db, msp_id)
            q = db.query(IncidentReportedForOption).filter(
                IncidentReportedForOption.msp_id == msp_id,
                IncidentReportedForOption.customer_id.is_(None),
                IncidentReportedForOption.is_deleted == False
            )
        else:
            if page is not None:
                return {"items": [], "total": 0, "page": page, "page_size": page_size or 10, "total_pages": 0}
            return []

        if search and search.strip():
            s = f"%{search.strip()}%"
            q = q.filter(
                or_(
                    IncidentReportedForOption.option_key.ilike(s),
                    IncidentReportedForOption.option_label.ilike(s)
                )
            )

        q = q.order_by(IncidentReportedForOption.display_order.asc())
        all_opts = self._deduplicate_reported_options(q.all())

        if page is not None:
            p_size = max(1, page_size or 10)
            p_num = max(1, page)
            total = len(all_opts)
            total_pages = math.ceil(total / p_size) if total > 0 else 1
            items = all_opts[(p_num - 1) * p_size : p_num * p_size]
            return {
                "items": items,
                "total": total,
                "page": p_num,
                "page_size": p_size,
                "total_pages": total_pages
            }

        return all_opts

    def update_reported_for_option(self, db: Session, option_id: UUID, data: dict, msp_id: Optional[UUID] = None, customer_id: Optional[UUID] = None) -> Optional[IncidentReportedForOption]:
        if not customer_id and not msp_id:
            return None
        q = db.query(IncidentReportedForOption).filter(IncidentReportedForOption.id == option_id)
        if customer_id:
            q = q.filter(IncidentReportedForOption.customer_id == customer_id)
        elif msp_id:
            q = q.filter(IncidentReportedForOption.msp_id == msp_id, IncidentReportedForOption.customer_id.is_(None))
        option = q.first()
        if not option:
            return None

        if "option_label" in data and data["option_label"]:
            new_label = data["option_label"].strip().lower()
            from sqlalchemy import func
            from fastapi import HTTPException
            dup_q = db.query(IncidentReportedForOption).filter(
                IncidentReportedForOption.id != option_id,
                IncidentReportedForOption.is_deleted == False
            )
            if customer_id:
                dup_q = dup_q.filter(IncidentReportedForOption.customer_id == customer_id)
            elif msp_id:
                dup_q = dup_q.filter(IncidentReportedForOption.msp_id == msp_id, IncidentReportedForOption.customer_id.is_(None))
            if dup_q.filter(func.lower(IncidentReportedForOption.option_label) == new_label).first():
                raise HTTPException(
                    status_code=400,
                    detail=f"A profile with name '{data['option_label']}' already exists."
                )

        for k, v in data.items():
            if v is not None and hasattr(option, k) and k not in ("id", "msp_id", "customer_id"):
                setattr(option, k, v)
        db.commit()
        db.refresh(option)
        return option

    def create_reported_for_option(self, db: Session, data: dict, msp_id: Optional[UUID] = None, customer_id: Optional[UUID] = None) -> IncidentReportedForOption:
        key = (data.get("option_key") or "").strip().lower()
        label = (data.get("option_label") or "").strip().lower()

        from sqlalchemy import or_, func
        from fastapi import HTTPException

        dup_q = db.query(IncidentReportedForOption).filter(IncidentReportedForOption.is_deleted == False)
        if customer_id:
            dup_q = dup_q.filter(IncidentReportedForOption.customer_id == customer_id)
        elif msp_id:
            dup_q = dup_q.filter(IncidentReportedForOption.msp_id == msp_id, IncidentReportedForOption.customer_id.is_(None))

        existing = dup_q.filter(
            or_(
                func.lower(IncidentReportedForOption.option_key) == key,
                func.lower(IncidentReportedForOption.option_label) == label
            )
        ).first()

        if existing or label in ("myself", "another employee", "customer") or key in ("myself", "another_employee", "customer"):
            raise HTTPException(
                status_code=400,
                detail=f"A profile with name '{data.get('option_label')}' already exists."
            )

        resolved_display_order = data.get("display_order")
        if resolved_display_order is None:
            max_order = dup_q.with_entities(func.max(IncidentReportedForOption.display_order)).scalar() or 0
            resolved_display_order = int(max_order) + 1

        option = IncidentReportedForOption(
            option_key=data.get("option_key"),
            option_label=data.get("option_label"),
            option_icon=data.get("option_icon") or "User",
            is_active=data.get("is_active", True),
            display_order=resolved_display_order,
            role_visibility=data.get("role_visibility"),
            msp_id=msp_id,
            customer_id=customer_id
        )
        db.add(option)
        db.commit()
        db.refresh(option)
        return option

    def delete_reported_for_option(self, db: Session, option_id: UUID, msp_id: Optional[UUID] = None, customer_id: Optional[UUID] = None) -> bool:
        if not customer_id and not msp_id:
            return False
        q = db.query(IncidentReportedForOption).filter(IncidentReportedForOption.id == option_id)
        if customer_id:
            q = q.filter(IncidentReportedForOption.customer_id == customer_id)
        elif msp_id:
            q = q.filter(IncidentReportedForOption.msp_id == msp_id, IncidentReportedForOption.customer_id.is_(None))
        option = q.first()
        if not option:
            return False
        opt_key = option.option_key
        db.delete(option)
        # Cascade delete conditional rules for this option_key within the same tenant
        rules_q = db.query(IncidentConditionalRule).filter(
            IncidentConditionalRule.trigger_field == "reported_for",
            IncidentConditionalRule.trigger_value == opt_key
        )
        if customer_id:
            rules_q = rules_q.filter(IncidentConditionalRule.customer_id == customer_id)
        elif msp_id:
            rules_q = rules_q.filter(IncidentConditionalRule.msp_id == msp_id, IncidentConditionalRule.customer_id.is_(None))
        rules_q.delete(synchronize_session=False)
        db.commit()
        return True

    # ── Combined Bundle Configuration (Single Fetch API) ──────────────
    def get_full_config(
        self,
        db: Session,
        msp_id: Optional[UUID] = None,
        customer_id: Optional[UUID] = None,
    ) -> Dict[str, Any]:
        """Returns fields, conditional rules, priority matrix, and profile cards in one call."""
        if customer_id:
            self.seed_defaults_for_customer(db, msp_id, customer_id)
            fields = (
                db.query(IncidentFormField)
                .filter(IncidentFormField.customer_id == customer_id, IncidentFormField.is_deleted == False)
                .order_by(IncidentFormField.display_order.asc())
                .all()
            )
            rules = (
                db.query(IncidentConditionalRule)
                .filter(IncidentConditionalRule.customer_id == customer_id, IncidentConditionalRule.is_deleted == False)
                .order_by(IncidentConditionalRule.priority_order.asc())
                .all()
            )
            matrix = (
                db.query(IncidentPriorityMatrix)
                .filter(IncidentPriorityMatrix.customer_id == customer_id, IncidentPriorityMatrix.is_deleted == False)
                .all()
            )
            opts = (
                db.query(IncidentReportedForOption)
                .filter(IncidentReportedForOption.customer_id == customer_id, IncidentReportedForOption.is_deleted == False)
                .order_by(IncidentReportedForOption.display_order.asc())
                .all()
            )
            reported_for_options = self._deduplicate_reported_options(opts)
        elif msp_id:
            self.seed_defaults_for_msp(db, msp_id)
            fields = (
                db.query(IncidentFormField)
                .filter(
                    IncidentFormField.msp_id == msp_id,
                    IncidentFormField.customer_id.is_(None),
                    IncidentFormField.is_deleted == False,
                )
                .order_by(IncidentFormField.display_order.asc())
                .all()
            )
            rules = (
                db.query(IncidentConditionalRule)
                .filter(
                    IncidentConditionalRule.msp_id == msp_id,
                    IncidentConditionalRule.customer_id.is_(None),
                    IncidentConditionalRule.is_deleted == False,
                )
                .order_by(IncidentConditionalRule.priority_order.asc())
                .all()
            )
            matrix = (
                db.query(IncidentPriorityMatrix)
                .filter(
                    IncidentPriorityMatrix.msp_id == msp_id,
                    IncidentPriorityMatrix.customer_id.is_(None),
                    IncidentPriorityMatrix.is_deleted == False,
                )
                .all()
            )
            opts = (
                db.query(IncidentReportedForOption)
                .filter(
                    IncidentReportedForOption.msp_id == msp_id,
                    IncidentReportedForOption.customer_id.is_(None),
                    IncidentReportedForOption.is_deleted == False,
                )
                .order_by(IncidentReportedForOption.display_order.asc())
                .all()
            )
            reported_for_options = self._deduplicate_reported_options(opts)
        else:
            return {
                "fields": [],
                "conditional_rules": [],
                "priority_matrix": [],
                "reported_for_options": [],
            }

        return {
            "fields": fields,
            "conditional_rules": rules,
            "priority_matrix": matrix,
            "reported_for_options": reported_for_options,
        }


incident_form_config_service = IncidentFormConfigService()

