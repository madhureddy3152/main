from __future__ import annotations
from typing import Optional, List
from sqlalchemy.orm import Session
from app.models.organization import Organization
from app.modules.organization.schemas import OrganizationCreate, OrganizationUpdate
from uuid import UUID
from datetime import datetime

class OrganizationRepository:
    def get(self, db: Session, id: UUID) -> Optional[Organization]:
        return db.query(Organization).filter(Organization.id == id, Organization.is_deleted == False).first()

    def get_by_domain(self, db: Session, domain: str) -> Optional[Organization]:
        return db.query(Organization).filter(Organization.domain == domain, Organization.is_deleted == False).first()

    def get_multi(self, db: Session, skip: int = 0, limit: int = 100) -> List[Organization]:
        return db.query(Organization).filter(Organization.is_deleted == False).offset(skip).limit(limit).all()

    def create(self, db: Session, obj_in: OrganizationCreate, created_by: UUID = None) -> Organization:
        db_obj = Organization(
            name=obj_in.name,
            domain=obj_in.domain,
            is_active=obj_in.is_active,
            created_by=created_by
        )
        db.add(db_obj)
        db.commit()
        db.refresh(db_obj)
        return db_obj

    def update(self, db: Session, db_obj: Organization, obj_in: OrganizationUpdate, updated_by: UUID = None) -> Organization:
        update_data = obj_in.model_dump(exclude_unset=True)
        for field, value in update_data.items():
            setattr(db_obj, field, value)
        if updated_by:
            db_obj.updated_by = updated_by
        db.add(db_obj)
        db.commit()
        db.refresh(db_obj)
        return db_obj

    def remove(self, db: Session, id: UUID, deleted_by: UUID = None) -> Optional[Organization]:
        db_obj = db.query(Organization).filter(Organization.id == id).first()
        if db_obj:
            db_obj.is_deleted = True
            db_obj.deleted_at = datetime.utcnow()
            if deleted_by:
                db_obj.updated_by = deleted_by
            db.add(db_obj)
            db.commit()
        return db_obj

organization_repo = OrganizationRepository()
