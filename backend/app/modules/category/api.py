from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.responses import JSONResponse
from sqlalchemy.orm import Session
from sqlalchemy import or_, and_, func
from typing import List, Optional, Union
import uuid

from app.api.deps import get_db, get_current_active_user, get_current_active_user_optional
from app.models.user import User
from app.models.category import Category, SubCategory
from app.modules.category.schemas import (
    CategoryResponse, CategoryCreate, CategoryUpdate,
    SubCategoryResponse, SubCategoryCreate, SubCategoryUpdate,
    PaginatedCategoryResponse
)
from app.api.tenant_scope import resolve_tenant_scope

router = APIRouter(prefix="/categories", tags=["categories"])

ALLOWED_CAT_ADMIN_ROLES = {
    "admin", "customer_admin", "customer admin", "customeradmin",
    "msp_admin", "msp admin", "administrator", "super_admin", "superuser"
}

def _require_admin(current_user: User):
    if getattr(current_user, "is_superuser", False):
        return
    user_role = (current_user.role or "").lower().strip()
    if user_role not in ALLOWED_CAT_ADMIN_ROLES:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Admin privileges required to manage categories."
        )

@router.get("", response_model=Union[PaginatedCategoryResponse, List[CategoryResponse]])
@router.get("/", response_model=Union[PaginatedCategoryResponse, List[CategoryResponse]])
def get_categories(
    include_inactive: bool = False,
    customer_id: Optional[str] = None,
    search: Optional[str] = None,
    page: Optional[int] = None,
    page_size: Optional[int] = None,
    limit: Optional[int] = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    query = db.query(Category)
    scope = resolve_tenant_scope(current_user, customer_id)

    if scope.is_customer_user or scope.scope_type == "SPECIFIC_CUSTOMER":
        # Customer users see ONLY their customer organization's categories
        query = query.filter(Category.customer_id == scope.customer_id)
    elif scope.scope_type == "MSP_INTERNAL":
        query = query.filter(
            Category.customer_id.is_(None),
            or_(Category.msp_id == scope.msp_id, Category.msp_id.is_(None))
        )
    else:
        # Default MSP View: ONLY MSP internal categories, never show customer categories
        if scope.msp_id:
            query = query.filter(
                Category.customer_id.is_(None),
                or_(Category.msp_id == scope.msp_id, Category.msp_id.is_(None))
            )
        elif current_user.is_superuser:
            query = query.filter(Category.customer_id.is_(None))
        else:
            query = query.filter(Category.id == None)

    user_role = (current_user.role or "").lower().strip()
    if not include_inactive and user_role not in ALLOWED_CAT_ADMIN_ROLES and not current_user.is_superuser:
        query = query.filter(Category.is_active == True)
    
    if search and search.strip():
        term = f"%{search.strip()}%"
        query = query.filter(
            or_(
                Category.name.ilike(term),
                Category.code.ilike(term),
                Category.description.ilike(term)
            )
        )

    results = query.order_by(Category.display_order, Category.name).all()

    # Deduplicate categories by case-insensitive name so options never repeat
    seen_names = set()
    unique_categories = []
    for c in results:
        norm = c.name.strip().lower()
        if norm not in seen_names:
            seen_names.add(norm)
            unique_categories.append(c)

    if page is not None:
        p = max(1, page)
        ps = max(1, min(100, page_size or 10))
        total = len(unique_categories)
        total_pages = max(1, (total + ps - 1) // ps)
        start_idx = (p - 1) * ps
        items = unique_categories[start_idx : start_idx + ps]
        return PaginatedCategoryResponse(
            items=items,
            total=total,
            page=p,
            page_size=ps,
            total_pages=total_pages
        )

    if limit and limit > 0:
        unique_categories = unique_categories[:limit]

    return unique_categories

@router.post("", response_model=CategoryResponse, status_code=status.HTTP_201_CREATED)
@router.post("/", response_model=CategoryResponse, status_code=status.HTTP_201_CREATED)
def create_category(
    payload: CategoryCreate,
    customer_id: Optional[str] = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    _require_admin(current_user)
    
    cat_name = (payload.name or "").strip() if payload.name is not None else ""
    if not cat_name:
        return JSONResponse(
            status_code=status.HTTP_400_BAD_REQUEST,
            content={
                "status": 400,
                "error": "Bad Request",
                "message": "category should cannot be empty"
            }
        )
    if len(cat_name) < 2:
        return JSONResponse(
            status_code=status.HTTP_400_BAD_REQUEST,
            content={
                "status": 400,
                "error": "Bad Request",
                "message": "category length should be minimum 2 charectors"
            }
        )
    if len(cat_name) > 100:
        return JSONResponse(
            status_code=status.HTTP_400_BAD_REQUEST,
            content={
                "status": 400,
                "error": "Bad Request",
                "message": "category length should be only 100 charectors"
            }
        )

    scope = resolve_tenant_scope(current_user, customer_id)
    target_msp_id = current_user.msp_id
    if scope.is_customer_user or scope.scope_type == "SPECIFIC_CUSTOMER":
        target_customer_id = scope.customer_id
    elif current_user.customer_id:
        target_customer_id = current_user.customer_id
    else:
        target_customer_id = None

    # Enforce case-insensitive uniqueness within organization tenant isolation
    dup_query = db.query(Category).filter(
        func.lower(func.trim(Category.name)) == cat_name.lower()
    )
    if target_customer_id:
        dup_query = dup_query.filter(Category.customer_id == target_customer_id)
    else:
        dup_query = dup_query.filter(
            Category.customer_id.is_(None),
            or_(Category.msp_id == target_msp_id, Category.msp_id.is_(None))
        )

    if dup_query.first():
        return JSONResponse(
            status_code=status.HTTP_400_BAD_REQUEST,
            content={
                "status": 400,
                "error": "Bad Request",
                "message": "A category with this name already exists."
            }
        )

    data = payload.model_dump(exclude_unset=True) if hasattr(payload, "model_dump") else payload.dict()
    valid_cols = {c.name for c in Category.__table__.columns}
    create_kwargs = {k: v for k, v in data.items() if k in valid_cols and v is not None}
    create_kwargs["name"] = cat_name
    create_kwargs["msp_id"] = target_msp_id
    create_kwargs["customer_id"] = target_customer_id

    cat = Category(**create_kwargs)
    db.add(cat)
    db.commit()
    db.refresh(cat)
    return cat

@router.put("/{category_id}", response_model=CategoryResponse)
def update_category(
    category_id: uuid.UUID,
    payload: CategoryUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    _require_admin(current_user)
    
    query = db.query(Category).filter(Category.id == category_id)
    if current_user.customer_id:
        query = query.filter(Category.customer_id == current_user.customer_id)
    elif current_user.msp_id and not current_user.is_superuser:
        query = query.filter(
            Category.customer_id.is_(None),
            or_(Category.msp_id == current_user.msp_id, Category.msp_id.is_(None))
        )

    cat = query.first()
    if not cat:
        raise HTTPException(status_code=404, detail="Category not found")
    
    if payload.name is not None:
        cat_name = payload.name.strip()
        if not cat_name:
            return JSONResponse(
                status_code=status.HTTP_400_BAD_REQUEST,
                content={
                    "status": 400,
                    "error": "Bad Request",
                    "message": "category should cannot be empty"
                }
            )
        if len(cat_name) < 2:
            return JSONResponse(
                status_code=status.HTTP_400_BAD_REQUEST,
                content={
                    "status": 400,
                    "error": "Bad Request",
                    "message": "category length should be minimum 2 charectors"
                }
            )
        if len(cat_name) > 100:
            return JSONResponse(
                status_code=status.HTTP_400_BAD_REQUEST,
                content={
                    "status": 400,
                    "error": "Bad Request",
                    "message": "category length should be only 100 charectors"
                }
            )
        
        dup_query = db.query(Category).filter(
            Category.id != cat.id,
            func.lower(func.trim(Category.name)) == cat_name.lower()
        )
        if cat.customer_id:
            dup_query = dup_query.filter(Category.customer_id == cat.customer_id)
        else:
            dup_query = dup_query.filter(
                Category.customer_id.is_(None),
                or_(Category.msp_id == cat.msp_id, Category.msp_id.is_(None))
            )

        if dup_query.first():
            return JSONResponse(
                status_code=status.HTTP_400_BAD_REQUEST,
                content={
                    "status": 400,
                    "error": "Bad Request",
                    "message": "A category with this name already exists."
                }
            )
        cat.name = cat_name

    for field, val in payload.dict(exclude_unset=True).items():
        if field != "name":
            setattr(cat, field, val)
    
    db.commit()
    db.refresh(cat)
    return cat

@router.delete("/{category_id}")
def delete_category(
    category_id: uuid.UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    _require_admin(current_user)
    
    query = db.query(Category).filter(Category.id == category_id)
    if current_user.customer_id:
        query = query.filter(Category.customer_id == current_user.customer_id)
    elif current_user.msp_id and not current_user.is_superuser:
        query = query.filter(
            Category.customer_id.is_(None),
            or_(Category.msp_id == current_user.msp_id, Category.msp_id.is_(None))
        )

    cat = query.first()
    if not cat:
        raise HTTPException(status_code=404, detail="Category not found")

    # Check if any non-deleted incidents use this category
    from app.models.ticket import Ticket

    incidents_q = db.query(Ticket).filter(
        Ticket.is_deleted == False,
        func.lower(func.trim(Ticket.category)) == cat.name.strip().lower()
    )
    total_incidents = incidents_q.count()
    if total_incidents > 0:
        active_incidents = incidents_q.filter(
            ~Ticket.status.in_(["Closed", "Cancelled"])
        ).count()
        count_text = f"{active_incidents} active" if active_incidents > 0 else f"{total_incidents}"
        return JSONResponse(
            status_code=status.HTTP_400_BAD_REQUEST,
            content={
                "status": 400,
                "error": "Bad Request",
                "message": f"Cannot delete category '{cat.name}' because {count_text} incident(s) are associated with it. Please change the category of these incidents before deleting this category."
            }
        )

    cat_name = cat.name
    db.delete(cat)
    db.commit()
    return {
        "success": True,
        "message": f"Category '{cat_name}' deleted successfully",
        "data": {
            "id": str(category_id),
            "name": cat_name,
            "deleted": True
        }
    }

@router.get("/{category_id}/subcategories", response_model=List[SubCategoryResponse])
def get_subcategories(
    category_id: uuid.UUID,
    include_inactive: bool = False,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    query = db.query(SubCategory).filter(SubCategory.category_id == category_id)
    if current_user.customer_id:
        query = query.filter(SubCategory.customer_id == current_user.customer_id)
    elif current_user.msp_id:
        query = query.filter(SubCategory.customer_id.is_(None))
        query = query.filter(or_(SubCategory.msp_id == current_user.msp_id, SubCategory.msp_id.is_(None)))
    elif not current_user.is_superuser:
        query = query.filter(SubCategory.id == None)

    user_role = (current_user.role or "").lower().strip()
    if not include_inactive and user_role not in ALLOWED_CAT_ADMIN_ROLES and not current_user.is_superuser:
        query = query.filter(SubCategory.is_active == True)
    
    return query.order_by(SubCategory.display_order, SubCategory.name).all()

@router.post("/{category_id}/subcategories", response_model=SubCategoryResponse, status_code=status.HTTP_201_CREATED)
def create_subcategory(
    category_id: uuid.UUID,
    payload: SubCategoryCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    _require_admin(current_user)
    
    # Validate parent category existence and tenant ownership
    parent_cat_q = db.query(Category).filter(Category.id == category_id)
    if current_user.customer_id:
        parent_cat_q = parent_cat_q.filter(Category.customer_id == current_user.customer_id)
    elif current_user.msp_id and not current_user.is_superuser:
        parent_cat_q = parent_cat_q.filter(Category.customer_id.is_(None), or_(Category.msp_id == current_user.msp_id, Category.msp_id.is_(None)))
    parent_cat = parent_cat_q.first()
    if not parent_cat:
        raise HTTPException(status_code=404, detail="Parent category not found.")

    sub_name = (payload.name or "").strip() if payload.name is not None else ""
    if not sub_name:
        return JSONResponse(
            status_code=status.HTTP_400_BAD_REQUEST,
            content={
                "status": 400,
                "error": "Bad Request",
                "message": "subcategory should cannot be empty"
            }
        )
    if len(sub_name) < 2:
        return JSONResponse(
            status_code=status.HTTP_400_BAD_REQUEST,
            content={
                "status": 400,
                "error": "Bad Request",
                "message": "subcategory length should be minimum 2 charectors"
            }
        )
    if len(sub_name) > 100:
        return JSONResponse(
            status_code=status.HTTP_400_BAD_REQUEST,
            content={
                "status": 400,
                "error": "Bad Request",
                "message": "subcategory length should be only 100 charectors"
            }
        )

    data = payload.dict()
    data["name"] = sub_name
    data["category_id"] = category_id
    data["msp_id"] = current_user.msp_id
    if current_user.customer_id:
        data["customer_id"] = current_user.customer_id

    sub = SubCategory(**data)
    db.add(sub)
    db.commit()
    db.refresh(sub)
    return sub

@router.put("/subcategories/{subcategory_id}", response_model=SubCategoryResponse)
def update_subcategory(
    subcategory_id: uuid.UUID,
    payload: SubCategoryUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    _require_admin(current_user)
    
    query = db.query(SubCategory).filter(SubCategory.id == subcategory_id)
    if current_user.customer_id:
        query = query.filter(SubCategory.customer_id == current_user.customer_id)
    elif current_user.msp_id and not current_user.is_superuser:
        query = query.filter(SubCategory.customer_id.is_(None), or_(SubCategory.msp_id == current_user.msp_id, SubCategory.msp_id.is_(None)))

    sub = query.first()
    if not sub:
        raise HTTPException(status_code=404, detail="Subcategory not found")
    
    if payload.name is not None:
        sub_name = payload.name.strip()
        if not sub_name:
            return JSONResponse(
                status_code=status.HTTP_400_BAD_REQUEST,
                content={
                    "status": 400,
                    "error": "Bad Request",
                    "message": "subcategory should cannot be empty"
                }
            )
        if len(sub_name) < 2:
            return JSONResponse(
                status_code=status.HTTP_400_BAD_REQUEST,
                content={
                    "status": 400,
                    "error": "Bad Request",
                    "message": "subcategory length should be minimum 2 charectors"
                }
            )
        if len(sub_name) > 100:
            return JSONResponse(
                status_code=status.HTTP_400_BAD_REQUEST,
                content={
                    "status": 400,
                    "error": "Bad Request",
                    "message": "subcategory length should be only 100 charectors"
                }
            )
        setattr(sub, "name", sub_name)

    for field, val in payload.dict(exclude_unset=True).items():
        if field != "name":
            setattr(sub, field, val)
    
    db.commit()
    db.refresh(sub)
    return sub

@router.delete("/subcategories/{subcategory_id}")
def delete_subcategory(
    subcategory_id: uuid.UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    _require_admin(current_user)
    
    query = db.query(SubCategory).filter(SubCategory.id == subcategory_id)
    if current_user.customer_id:
        query = query.filter(SubCategory.customer_id == current_user.customer_id)
    elif current_user.msp_id and not current_user.is_superuser:
        query = query.filter(SubCategory.customer_id.is_(None), or_(SubCategory.msp_id == current_user.msp_id, SubCategory.msp_id.is_(None)))

    sub = query.first()
    if not sub:
        raise HTTPException(status_code=404, detail="Subcategory not found")

    from app.models.ticket import Ticket
    incidents_q = db.query(Ticket).filter(
        Ticket.is_deleted == False,
        func.lower(func.trim(Ticket.subcategory)) == sub.name.strip().lower()
    )
    total_incidents = incidents_q.count()
    if total_incidents > 0:
        active_incidents = incidents_q.filter(
            ~Ticket.status.in_(["Closed", "Cancelled"])
        ).count()
        count_text = f"{active_incidents} active" if active_incidents > 0 else f"{total_incidents}"
        return JSONResponse(
            status_code=status.HTTP_400_BAD_REQUEST,
            content={
                "status": 400,
                "error": "Bad Request",
                "message": f"Cannot delete subcategory '{sub.name}' because {count_text} incident(s) are associated with it. Please change the subcategory of these incidents before deleting."
            }
        )

    sub_name = sub.name
    db.delete(sub)
    db.commit()
    return {
        "success": True,
        "message": f"Subcategory '{sub_name}' deleted successfully",
        "data": {
            "id": str(subcategory_id),
            "name": sub_name,
            "deleted": True
        }
    }
