from sqlalchemy import Column, String
from app.db.base_class import Base
from app.models.mixins import TenantMixin

class Site(Base, TenantMixin):
    name = Column(String, index=True, nullable=False)
    address = Column(String)
    city = Column(String)
    country = Column(String)
