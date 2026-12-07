import logging
import uuid
from typing import List, Optional
from uuid import UUID
from datetime import datetime
from sqlalchemy.orm import Session
from sqlalchemy import or_, and_

from app.models.problem_sla import ProblemSLAPolicy
from app.models.customer import Customer
from app.modules.problem_sla.schemas import ProblemSLAPolicyCreate, ProblemSLAPolicyUpdate

logger = logging.getLogger("problem_sla_service")


class ProblemSLAService:

    @staticmethod
    def list_policies(
        db: Session,
        msp_id: UUID,
        customer_id: Optional[str] = None,
        include_inactive: bool = True
    ) -> List[dict]:
        """
        List Problem SLA policies for the MSP, optionally filtered by customer or MSP internal scope.
        """
        query = db.query(ProblemSLAPolicy).filter(
            ProblemSLAPolicy.msp_id == msp_id,
            ProblemSLAPolicy.is_deleted == False
        )

        if not include_inactive:
            query = query.filter(ProblemSLAPolicy.is_active == True)

        if customer_id and customer_id not in ("all", "undefined"):
            if customer_id == "msp_internal":
                query = query.filter(ProblemSLAPolicy.customer_id == None)
            else:
                try:
                    c_uuid = UUID(customer_id)
                    query = query.filter(ProblemSLAPolicy.customer_id == c_uuid)
                except ValueError:
                    pass

        query = query.order_by(
            ProblemSLAPolicy.customer_id.asc(),
            ProblemSLAPolicy.is_default.desc(),
            ProblemSLAPolicy.name.asc()
        )
        policies = query.all()

        results = []
        for p in policies:
            cust_name = None
            if p.customer_id:
                cust = db.query(Customer).filter(Customer.id == p.customer_id).first()
                cust_name = cust.name if cust else None

            p_dict = {
                "id": p.id,
                "msp_id": p.msp_id,
                "customer_id": p.customer_id,
                "customer_name": cust_name,
                "name": p.name,
                "description": p.description,
                "is_active": p.is_active,
                "is_default": p.is_default,
                "business_hours_mode": p.business_hours_mode or "24x7",
                "business_hours_text": p.business_hours_text,
                "business_days": p.business_days,
                "business_hours_start": p.business_hours_start or "09:00",
                "business_hours_end": p.business_hours_end or "18:00",
                "timezone": p.timezone or "IST (+5:30)",
                "p1_assessment_minutes": p.p1_assessment_minutes,
                "p2_assessment_minutes": p.p2_assessment_minutes,
                "p3_assessment_minutes": p.p3_assessment_minutes,
                "p4_assessment_minutes": p.p4_assessment_minutes,
                "p1_rca_minutes": p.p1_rca_minutes,
                "p2_rca_minutes": p.p2_rca_minutes,
                "p3_rca_minutes": p.p3_rca_minutes,
                "p4_rca_minutes": p.p4_rca_minutes,
                "p1_resolution_minutes": p.p1_resolution_minutes,
                "p2_resolution_minutes": p.p2_resolution_minutes,
                "p3_resolution_minutes": p.p3_resolution_minutes,
                "p4_resolution_minutes": p.p4_resolution_minutes,
                "allow_pause": p.allow_pause,
                "max_pause_days": p.max_pause_days,
                "pause_reasons": p.pause_reasons,
                "created_at": p.created_at,
                "updated_at": p.updated_at
            }
            results.append(p_dict)
        return results

    @staticmethod
    def get_policy(db: Session, policy_id: UUID, msp_id: Optional[UUID] = None) -> Optional[ProblemSLAPolicy]:
        q = db.query(ProblemSLAPolicy).filter(
            ProblemSLAPolicy.id == policy_id,
            ProblemSLAPolicy.is_deleted == False
        )
        if msp_id:
            q = q.filter(ProblemSLAPolicy.msp_id == msp_id)
        return q.first()

    @staticmethod
    def create_policy(
        db: Session,
        data: ProblemSLAPolicyCreate,
        msp_id: UUID,
        current_user_id: Optional[UUID] = None
    ) -> ProblemSLAPolicy:
        """Create a new Problem SLA policy."""
        # If set as default for this scope, unset other defaults
        if data.is_default:
            db.query(ProblemSLAPolicy).filter(
                ProblemSLAPolicy.msp_id == msp_id,
                ProblemSLAPolicy.customer_id == data.customer_id,
                ProblemSLAPolicy.is_default == True,
                ProblemSLAPolicy.is_deleted == False
            ).update({"is_default": False})

        policy = ProblemSLAPolicy(
            id=uuid.uuid4(),
            msp_id=msp_id,
            customer_id=data.customer_id,
            name=data.name.strip(),
            description=data.description.strip() if data.description else None,
            is_active=data.is_active,
            is_default=data.is_default,
            business_hours_mode=data.business_hours_mode,
            business_hours_text=data.business_hours_text,
            business_days=data.business_days,
            business_hours_start=data.business_hours_start,
            business_hours_end=data.business_hours_end,
            timezone=data.timezone,
            p1_assessment_minutes=data.p1_assessment_minutes,
            p2_assessment_minutes=data.p2_assessment_minutes,
            p3_assessment_minutes=data.p3_assessment_minutes,
            p4_assessment_minutes=data.p4_assessment_minutes,
            p1_rca_minutes=data.p1_rca_minutes,
            p2_rca_minutes=data.p2_rca_minutes,
            p3_rca_minutes=data.p3_rca_minutes,
            p4_rca_minutes=data.p4_rca_minutes,
            p1_resolution_minutes=data.p1_resolution_minutes,
            p2_resolution_minutes=data.p2_resolution_minutes,
            p3_resolution_minutes=data.p3_resolution_minutes,
            p4_resolution_minutes=data.p4_resolution_minutes,
            allow_pause=data.allow_pause,
            max_pause_days=data.max_pause_days,
            pause_reasons=data.pause_reasons,
            created_by=current_user_id,
            created_at=datetime.utcnow(),
            updated_at=datetime.utcnow()
        )
        db.add(policy)
        db.commit()
        db.refresh(policy)
        return policy

    @staticmethod
    def update_policy(
        db: Session,
        policy: ProblemSLAPolicy,
        data: ProblemSLAPolicyUpdate
    ) -> ProblemSLAPolicy:
        """Update an existing Problem SLA policy."""
        # If set as default for this scope, unset other defaults
        if data.is_default:
            db.query(ProblemSLAPolicy).filter(
                ProblemSLAPolicy.msp_id == policy.msp_id,
                ProblemSLAPolicy.customer_id == (data.customer_id if data.customer_id is not None else policy.customer_id),
                ProblemSLAPolicy.id != policy.id,
                ProblemSLAPolicy.is_default == True,
                ProblemSLAPolicy.is_deleted == False
            ).update({"is_default": False})

        update_dict = data.model_dump(exclude_unset=True)
        for field, value in update_dict.items():
            if hasattr(policy, field):
                setattr(policy, field, value)

        policy.updated_at = datetime.utcnow()
        db.commit()
        db.refresh(policy)
        return policy

    @staticmethod
    def toggle_active(db: Session, policy: ProblemSLAPolicy) -> ProblemSLAPolicy:
        policy.is_active = not policy.is_active
        policy.updated_at = datetime.utcnow()
        db.commit()
        db.refresh(policy)
        return policy

    @staticmethod
    def delete_policy(db: Session, policy: ProblemSLAPolicy) -> bool:
        policy.is_deleted = True
        policy.updated_at = datetime.utcnow()
        db.commit()
        return True

    @staticmethod
    def get_applicable_policy(
        db: Session,
        msp_id: UUID,
        customer_id: Optional[UUID] = None
    ) -> Optional[ProblemSLAPolicy]:
        """
        Resolves the applicable Problem SLA Policy based on customer or MSP Internal scope.
        1. If customer_id provided, look for active policy assigned to that customer.
        2. Fall back to active MSP Internal policy (customer_id = None).
        3. Fall back to default policy.
        """
        if customer_id:
            cust_policy = db.query(ProblemSLAPolicy).filter(
                ProblemSLAPolicy.msp_id == msp_id,
                ProblemSLAPolicy.customer_id == customer_id,
                ProblemSLAPolicy.is_active == True,
                ProblemSLAPolicy.is_deleted == False
            ).order_by(ProblemSLAPolicy.is_default.desc()).first()
            if cust_policy:
                return cust_policy

        # Fall back to MSP Internal
        internal_policy = db.query(ProblemSLAPolicy).filter(
            ProblemSLAPolicy.msp_id == msp_id,
            ProblemSLAPolicy.customer_id == None,
            ProblemSLAPolicy.is_active == True,
            ProblemSLAPolicy.is_deleted == False
        ).order_by(ProblemSLAPolicy.is_default.desc()).first()

        if internal_policy:
            return internal_policy

        # Fall back to any active policy in MSP
        return db.query(ProblemSLAPolicy).filter(
            ProblemSLAPolicy.msp_id == msp_id,
            ProblemSLAPolicy.is_active == True,
            ProblemSLAPolicy.is_deleted == False
        ).first()


problem_sla_service = ProblemSLAService()

