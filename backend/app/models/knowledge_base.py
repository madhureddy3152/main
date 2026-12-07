from sqlalchemy import Column, String, Text, Boolean, Integer, ForeignKey
from sqlalchemy.dialects.postgresql import UUID
from app.db.base_class import Base
from app.models.mixins import TenantMixin

class KnowledgeArticle(Base, TenantMixin):
    __tablename__ = "knowledge_articles"

    title = Column(String, index=True, nullable=False)
    category = Column(String, index=True, nullable=False, default="General") # "Network", "Software", "Hardware", "Security"
    content = Column(Text, nullable=False)
    author_id = Column(UUID(as_uuid=True), ForeignKey("user.id", ondelete="SET NULL"), nullable=True)
    is_published = Column(Boolean, default=True)
    status = Column(String, default="Draft")
    visibility = Column(String, default="public") # "internal", "customer", "selected_customers", "public"
    views = Column(Integer, default=0)
    helpful_count = Column(Integer, default=0)
    unhelpful_count = Column(Integer, default=0)
