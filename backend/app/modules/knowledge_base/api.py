from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session
from typing import List, Optional
from uuid import UUID
from sqlalchemy import or_, and_

from app.api.deps import get_db, get_current_active_user
from app.models.user import User
from app.models.ticket import Ticket
from app.models.knowledge_base import KnowledgeArticle
from app.modules.knowledge_base.schemas import ArticleCreate, ArticleUpdate, ArticleResponse

router = APIRouter()

STAFF_ROLES = [
    "admin", "administrator", "msp_admin",
    "manager", "msp_manager",
    "agent", "l1_agent", "l2_engineer", "l3_engineer", "engineer", "service_desk",
    "customer_admin"
]

@router.get("", response_model=List[ArticleResponse])
@router.get("/", response_model=List[ArticleResponse])
def search_articles(
    query: Optional[str] = None,
    category: Optional[str] = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    """Search and filter published knowledge articles."""
    q = db.query(KnowledgeArticle).filter(KnowledgeArticle.is_deleted == False)

    # Exclude workarounds from Knowledge Base
    q = q.filter(~KnowledgeArticle.category.ilike("%workaround%"))
    q = q.filter(~KnowledgeArticle.title.ilike("Workaround:%"))

    is_staff = (
        current_user.is_superuser or
        (current_user.role and current_user.role.lower() in STAFF_ROLES)
    )

    if current_user.customer_id:
        # Strict isolation: Customer users ONLY access articles belonging to their own customer organization
        q = q.filter(KnowledgeArticle.customer_id == current_user.customer_id)
        # Customer users only see published articles
        q = q.filter(
            or_(
                KnowledgeArticle.status == "Published",
                KnowledgeArticle.is_published == True
            )
        )
    elif current_user.msp_id:
        # MSP staff/agents ONLY see MSP articles (customer_id is None)
        q = q.filter(
            KnowledgeArticle.customer_id.is_(None),
            or_(KnowledgeArticle.msp_id == current_user.msp_id, KnowledgeArticle.msp_id.is_(None))
        )
        # Non-staff can only see published
        if not is_staff:
            q = q.filter(
                or_(
                    KnowledgeArticle.status == "Published",
                    KnowledgeArticle.is_published == True
                )
            )
    elif not current_user.is_superuser:
        q = q.filter(KnowledgeArticle.id == None)

    if category and category != "All":
        if "workaround" in category.lower():
            return []
        q = q.filter(KnowledgeArticle.category == category)

    if query and query.strip():
        search_pattern = f"%{query.strip()}%"
        q = q.filter(
            or_(
                KnowledgeArticle.title.ilike(search_pattern),
                KnowledgeArticle.content.ilike(search_pattern),
                KnowledgeArticle.category.ilike(search_pattern)
            )
        )

    return q.order_by(KnowledgeArticle.created_at.desc()).all()


@router.post("", response_model=ArticleResponse, status_code=status.HTTP_201_CREATED)
@router.post("/", response_model=ArticleResponse, status_code=status.HTTP_201_CREATED)
def create_article(
    article_in: ArticleCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    """Create a new KB article (Staff/Admin)."""
    user_role = (current_user.role or "").lower()
    if not current_user.is_superuser and user_role not in STAFF_ROLES:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only support staff and administrators can create knowledge articles.")

    data = article_in.model_dump()
    if data.get("category") and "workaround" in data["category"].lower():
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Workarounds cannot be published to the Knowledge Base. Workarounds must be managed exclusively within Problem Management & KEDB."
        )
    data["msp_id"] = current_user.msp_id
    if current_user.customer_id:
        data["customer_id"] = current_user.customer_id

    # Align status and is_published
    art_status = data.get("status") or "Published"
    data["status"] = art_status
    data["is_published"] = True if art_status == "Published" else False
    if "visibility" not in data or not data["visibility"]:
        data["visibility"] = "public"

    valid_cols = {c.name for c in KnowledgeArticle.__table__.columns}
    create_kwargs = {k: v for k, v in data.items() if k in valid_cols}
    create_kwargs["author_id"] = current_user.id

    article = KnowledgeArticle(**create_kwargs)
    db.add(article)
    db.commit()
    db.refresh(article)
    return article


@router.get("/{id}", response_model=ArticleResponse)
def get_article(
    id: UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    """Get single article and increment view counter."""
    article = db.query(KnowledgeArticle).filter(KnowledgeArticle.id == id, KnowledgeArticle.is_deleted == False).first()
    if not article:
        raise HTTPException(status_code=404, detail="Article not found")
    if (article.category and "workaround" in article.category.lower()) or (article.title and article.title.lower().startswith("workaround:")):
        raise HTTPException(status_code=404, detail="Article not found")

    is_staff = (
        current_user.is_superuser or
        (current_user.role and current_user.role.lower() in STAFF_ROLES)
    )

    # Customer user access controls
    if current_user.customer_id:
        # Strict isolation: Customer users cannot access MSP articles or other customers' articles
        if not article.customer_id or article.customer_id != current_user.customer_id:
            raise HTTPException(status_code=404, detail="Article not found")
        # Internal only articles are forbidden for customer users
        if article.visibility == "internal":
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Customer users cannot access Internal Only knowledge articles")
        # Non-published articles are not visible to customer users
        if article.status != "Published" and not article.is_published:
            raise HTTPException(status_code=404, detail="Article not found")
    else:
        # MSP isolation: MSP users cannot see customer articles
        if article.customer_id is not None and not current_user.is_superuser:
            raise HTTPException(status_code=404, detail="Article not found")
        if current_user.msp_id and article.msp_id and article.msp_id != current_user.msp_id and not current_user.is_superuser:
            raise HTTPException(status_code=404, detail="Article not found")

    article.views = (article.views or 0) + 1
    db.add(article)
    db.commit()
    db.refresh(article)
    return article


@router.put("/{id}", response_model=ArticleResponse)
def update_article(
    id: UUID,
    article_in: ArticleUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    """Update a KB article."""
    user_role = (current_user.role or "").lower()
    if not current_user.is_superuser and user_role not in STAFF_ROLES:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only support staff and administrators can update knowledge articles.")

    article = db.query(KnowledgeArticle).filter(KnowledgeArticle.id == id, KnowledgeArticle.is_deleted == False).first()
    if not article:
        raise HTTPException(status_code=404, detail="Article not found")
    if (article.category and "workaround" in article.category.lower()) or (article.title and article.title.lower().startswith("workaround:")):
        raise HTTPException(status_code=404, detail="Article not found")
    if current_user.customer_id and article.customer_id != current_user.customer_id:
        raise HTTPException(status_code=404, detail="Article not found")
    if current_user.msp_id and article.msp_id and article.msp_id != current_user.msp_id and not current_user.is_superuser:
        raise HTTPException(status_code=404, detail="Article not found")
    
    update_data = article_in.model_dump(exclude_unset=True)
    if "status" in update_data and update_data["status"]:
        new_status = update_data["status"]
        if new_status == "Published":
            update_data["is_published"] = True
        elif new_status in ["Draft", "Under Review", "Archived"]:
            update_data["is_published"] = False
    elif "is_published" in update_data and "status" not in update_data:
        if update_data["is_published"]:
            update_data["status"] = "Published"
        elif article.status == "Published":
            update_data["status"] = "Draft"

    for k, v in update_data.items():
        setattr(article, k, v)

    db.add(article)
    db.commit()
    db.refresh(article)
    return article


@router.post("/from-incident/{incident_id}", response_model=ArticleResponse, status_code=status.HTTP_201_CREATED)
@router.post("/from-ticket/{incident_id}", response_model=ArticleResponse, status_code=status.HTTP_201_CREATED)
def convert_incident_to_kb(
    incident_id: UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    """Convert a resolved ticket summary into a draft KB article (MSP Staff / Agent)."""
    user_role = (current_user.role or "").lower()
    if not current_user.is_superuser and user_role not in STAFF_ROLES:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only authorized support agents can convert incidents to KB articles.")

    ticket = db.query(Ticket).filter(Ticket.id == incident_id, Ticket.is_deleted == False).first()
    if not ticket:
        raise HTTPException(status_code=404, detail=f"Incident {incident_id} not found")

    if not current_user.is_superuser:
        if current_user.customer_id and ticket.customer_id != current_user.customer_id:
            raise HTTPException(status_code=404, detail=f"Incident {incident_id} not found")
        if current_user.msp_id and ticket.msp_id and ticket.msp_id != current_user.msp_id:
            raise HTTPException(status_code=404, detail=f"Incident {incident_id} not found")

    content = ticket.resolution_summary or ticket.description or f"Resolution details for ticket {ticket.ticket_number}"
    title = f"Knowledge: {ticket.title}"
    category = ticket.category or "General"

    article = KnowledgeArticle(
        title=title,
        content=content,
        category=category,
        status="Draft",
        is_published=False,
        visibility="internal",
        author_id=current_user.id,
        msp_id=ticket.msp_id or current_user.msp_id,
        customer_id=ticket.customer_id
    )
    db.add(article)
    db.commit()
    db.refresh(article)
    return article


@router.post("/{id}/rate", response_model=ArticleResponse)
def rate_article(
    id: UUID,
    helpful: bool,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    """Record helpfulness feedback for an article."""
    article = db.query(KnowledgeArticle).filter(KnowledgeArticle.id == id, KnowledgeArticle.is_deleted == False).first()
    if not article:
        raise HTTPException(status_code=404, detail="Article not found")
    if (article.category and "workaround" in article.category.lower()) or (article.title and article.title.lower().startswith("workaround:")):
        raise HTTPException(status_code=404, detail="Article not found")
    if current_user.customer_id and article.customer_id and article.customer_id != current_user.customer_id:
        raise HTTPException(status_code=404, detail="Article not found")
    
    if helpful:
        article.helpful_count = (article.helpful_count or 0) + 1
    else:
        article.unhelpful_count = (article.unhelpful_count or 0) + 1

    db.add(article)
    db.commit()
    db.refresh(article)
    return article


@router.delete("/{id}")
def delete_article(
    id: UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    """Soft delete an article."""
    user_role = (current_user.role or "").lower()
    if not current_user.is_superuser and user_role not in STAFF_ROLES:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only support staff and administrators can delete knowledge articles.")

    article = db.query(KnowledgeArticle).filter(KnowledgeArticle.id == id).first()
    if not article:
        raise HTTPException(status_code=404, detail="Article not found")
    if current_user.customer_id and article.customer_id != current_user.customer_id:
        raise HTTPException(status_code=404, detail="Article not found")
    if current_user.msp_id and article.msp_id and article.msp_id != current_user.msp_id and not current_user.is_superuser:
        raise HTTPException(status_code=404, detail="Article not found")
    
    art_title = article.title
    article.is_deleted = True
    db.add(article)
    db.commit()
    return {
        "success": True,
        "message": f"Knowledge article '{art_title}' deleted successfully",
        "data": {
            "id": str(id),
            "title": art_title,
            "deleted": True
        }
    }
