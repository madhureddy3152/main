from sqlalchemy.orm import Session
from app.modules.organization.repository import organization_repo
from app.modules.organization.schemas import OrganizationCreate, OrganizationUpdate
from uuid import UUID
from fastapi import HTTPException

class OrganizationService:
    def get_organization(self, db: Session, org_id: UUID):
        org = organization_repo.get(db, org_id)
        if not org:
            raise HTTPException(status_code=404, detail="Organization not found")
        return org

    def get_organizations(self, db: Session, skip: int = 0, limit: int = 100,
                           msp_id=None, customer_id=None):
        orgs = organization_repo.get_multi(db, skip=skip, limit=limit)
        # Apply tenant filter in-memory if the repository doesn't support it
        # (this is safe since organizations are not high-volume)
        if msp_id is not None:
            orgs = [o for o in orgs if getattr(o, "msp_id", None) == msp_id or getattr(o, "msp_id", None) is None]
        if customer_id is not None:
            orgs = [o for o in orgs if getattr(o, "customer_id", None) == customer_id or getattr(o, "customer_id", None) is None]
        return orgs

    def create_organization(self, db: Session, org_in: OrganizationCreate, user_id: UUID = None):
        existing_org = organization_repo.get_by_domain(db, domain=org_in.domain)
        if existing_org:
            raise HTTPException(status_code=400, detail="Organization with this domain already exists")
        return organization_repo.create(db, obj_in=org_in, created_by=user_id)

    def update_organization(self, db: Session, org_id: UUID, org_in: OrganizationUpdate, user_id: UUID = None):
        org = self.get_organization(db, org_id)
        if org_in.domain and org_in.domain != org.domain:
            existing_org = organization_repo.get_by_domain(db, domain=org_in.domain)
            if existing_org:
                raise HTTPException(status_code=400, detail="Organization with this domain already exists")
        return organization_repo.update(db, db_obj=org, obj_in=org_in, updated_by=user_id)

    def delete_organization(self, db: Session, org_id: UUID, user_id: UUID = None):
        org = self.get_organization(db, org_id)
        return organization_repo.remove(db, id=org_id, deleted_by=user_id)

organization_service = OrganizationService()
