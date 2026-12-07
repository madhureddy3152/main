from sqlalchemy import Column, String, Boolean
from app.db.base_class import Base

class Organization(Base):
    name = Column(String, index=True, nullable=False)
    domain = Column(String, unique=True, index=True, nullable=False)
    is_active = Column(Boolean, default=True)
