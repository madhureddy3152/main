from typing import List, Optional
from uuid import UUID
from sqlalchemy.orm import Session
from sqlalchemy import asc, or_, and_
from app.models.support_level import SupportLevel
from app.models.assignment_group import AssignmentGroup
from app.modules.support_level.schemas import SupportLevelCreate, SupportLevelUpdate

class SupportLevelRepository:
    def get_by_id(self, db: Session, level_id: UUID, msp_id: Optional[UUID] = None, customer_id: Optional[UUID] = None) -> Optional[SupportLevel]:
        query = db.query(SupportLevel).filter(SupportLevel.id == level_id)
        if customer_id:
            query = query.filter(SupportLevel.customer_id == customer_id)
            if msp_id:
                query = query.filter(SupportLevel.msp_id == msp_id)
        elif msp_id:
            query = query.filter(SupportLevel.customer_id.is_(None), SupportLevel.msp_id == msp_id)
        return query.first()

    def get_by_code(self, db: Session, code: str, msp_id: Optional[UUID] = None, customer_id: Optional[UUID] = None) -> Optional[SupportLevel]:
        query = db.query(SupportLevel).filter(SupportLevel.level_code.ilike(code.strip()))
        if customer_id:
            query = query.filter(SupportLevel.customer_id == customer_id)
            if msp_id:
                query = query.filter(SupportLevel.msp_id == msp_id)
        elif msp_id:
            query = query.filter(SupportLevel.customer_id.is_(None), SupportLevel.msp_id == msp_id)
        return query.first()

    def get_by_name(self, db: Session, name: str, msp_id: Optional[UUID] = None, customer_id: Optional[UUID] = None) -> Optional[SupportLevel]:
        query = db.query(SupportLevel).filter(SupportLevel.level_name.ilike(name.strip()))
        if customer_id:
            query = query.filter(SupportLevel.customer_id == customer_id)
            if msp_id:
                query = query.filter(SupportLevel.msp_id == msp_id)
        elif msp_id:
            query = query.filter(SupportLevel.customer_id.is_(None), SupportLevel.msp_id == msp_id)
        return query.first()

    def get_all(self, db: Session, active_only: bool = False, msp_id: Optional[UUID] = None, customer_id: Optional[UUID] = None) -> List[SupportLevel]:
        query = db.query(SupportLevel)
        if customer_id:
            query = query.filter(SupportLevel.customer_id == customer_id)
            if msp_id:
                query = query.filter(SupportLevel.msp_id == msp_id)
        elif msp_id:
            query = query.filter(SupportLevel.customer_id.is_(None), SupportLevel.msp_id == msp_id)
            
        if active_only:
            query = query.filter(SupportLevel.is_active == True)
        return query.order_by(asc(SupportLevel.level_code)).all()

    def create(self, db: Session, level_in: SupportLevelCreate, msp_id: Optional[UUID] = None, customer_id: Optional[UUID] = None) -> SupportLevel:
        clean_code = (level_in.level_code or "").strip()
        clean_name = (level_in.level_name or "").strip()
        if not clean_code:
            raise ValueError("Support Level Code cannot be empty.")
        if not clean_name:
            raise ValueError("Support Level Name cannot be empty.")
        db_obj = SupportLevel(
            level_code=clean_code,
            level_name=clean_name,
            description=level_in.description.strip() if level_in.description else None,
            display_order=level_in.display_order if level_in.display_order is not None else 0,
            badge_color=level_in.badge_color or "#3B82F6",
            is_active=level_in.is_active,
            msp_id=msp_id,
            customer_id=customer_id
        )
        db.add(db_obj)
        db.commit()
        db.refresh(db_obj)
        return db_obj

    def update(self, db: Session, db_obj: SupportLevel, level_in: SupportLevelUpdate) -> SupportLevel:
        update_data = level_in.model_dump(exclude_unset=True)
        if "level_code" in update_data:
            clean_code = (update_data["level_code"] or "").strip()
            if not clean_code:
                raise ValueError("Support Level Code cannot be empty.")
            update_data["level_code"] = clean_code
        if "level_name" in update_data:
            clean_name = (update_data["level_name"] or "").strip()
            if not clean_name:
                raise ValueError("Support Level Name cannot be empty.")
            update_data["level_name"] = clean_name
        if "description" in update_data and update_data["description"]:
            update_data["description"] = update_data["description"].strip()
        if "badge_color" in update_data:
            update_data["badge_color"] = update_data["badge_color"] or db_obj.badge_color or "#3B82F6"

        for field, value in update_data.items():
            setattr(db_obj, field, value)

        db.commit()
        db.refresh(db_obj)
        return db_obj

    def delete(self, db: Session, level_id: UUID, msp_id: Optional[UUID] = None, customer_id: Optional[UUID] = None) -> bool:
        db_obj = self.get_by_id(db, level_id, msp_id=msp_id, customer_id=customer_id)
        if not db_obj:
            return False
        db.delete(db_obj)
        db.commit()
        return True

    def get_assigned_groups_count(self, db: Session, level_id: UUID, msp_id: Optional[UUID] = None, customer_id: Optional[UUID] = None) -> int:
        sl = self.get_by_id(db, level_id, msp_id=msp_id, customer_id=customer_id)
        if not sl:
            return 0
        query = db.query(AssignmentGroup).filter(
            AssignmentGroup.is_deleted == False,
            or_(
                AssignmentGroup.support_level_id == level_id,
                and_(
                    AssignmentGroup.support_level_id.is_(None),
                    AssignmentGroup.support_level.ilike(sl.level_code.strip())
                )
            )
        )
        if customer_id:
            query = query.filter(
                AssignmentGroup.owner_type == "CUSTOMER",
                AssignmentGroup.customer_id == customer_id
            )
            if msp_id:
                query = query.filter(AssignmentGroup.msp_id == msp_id)
        elif msp_id:
            query = query.filter(
                AssignmentGroup.owner_type == "MSP",
                AssignmentGroup.customer_id.is_(None),
                AssignmentGroup.msp_id == msp_id
            )
        return query.count()

support_level_repo = SupportLevelRepository()
