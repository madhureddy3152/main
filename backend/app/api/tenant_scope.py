from typing import Optional, Any
from uuid import UUID
from dataclasses import dataclass
from fastapi import HTTPException, status
from sqlalchemy.orm import Query
from sqlalchemy import or_
from app.models.user import User

@dataclass
class TenantScope:
    is_customer_user: bool
    msp_id: Optional[UUID]
    customer_id: Optional[UUID]
    scope_type: str  # "CUSTOMER", "MSP_INTERNAL", "ALL_CUSTOMERS", "SPECIFIC_CUSTOMER"


@dataclass
class TenantContext:
    user_id: UUID
    workspace_user_id: Optional[str]
    msp_id: Optional[UUID]
    customer_id: Optional[UUID]
    role: str
    customer_code: Optional[str]
    msp_code: Optional[str]
    is_customer_user: bool
    is_msp_user: bool
    is_customer_admin: bool
    is_msp_admin: bool
    is_super_admin: bool
    scope_type: str  # "CUSTOMER", "MSP_INTERNAL", "ALL_CUSTOMERS", "SPECIFIC_CUSTOMER"


def resolve_tenant_scope(
    current_user: User,
    requested_customer_id: Optional[str] = None,
    db: Optional[Any] = None
) -> TenantScope:
    """
    Standardized multi-tenant scope resolver across all backend modules.
    
    Rules:
    1. Customer users (current_user.customer_id is set):
       - STRICTLY locked to current_user.customer_id and current_user.msp_id.
       - Any query parameter or frontend state passed attempting to switch customer is rejected or ignored.
       - Cannot view, query, or mutate records outside their customer_id.
    
    2. MSP users (current_user.customer_id is None):
       - Scope derived from requested_customer_id:
         - "msp_internal": Queries MSP internal records (customer_id IS NULL) under current_user.msp_id.
         - specific UUID or customer name: Queries records belonging to that customer under current_user.msp_id.
         - "all" / None / empty: Queries all records under current_user.msp_id.
    """
    if current_user.customer_id:
        if requested_customer_id and str(requested_customer_id).lower() not in ("all", "msp_internal", "none", "", "null", "undefined"):
            try:
                req_uuid = UUID(str(requested_customer_id))
                if req_uuid != current_user.customer_id:
                    raise HTTPException(
                        status_code=status.HTTP_403_FORBIDDEN,
                        detail="Access Denied: Cross-tenant parameter access is strictly prohibited."
                    )
            except ValueError:
                pass

        return TenantScope(
            is_customer_user=True,
            msp_id=current_user.msp_id,
            customer_id=current_user.customer_id,
            scope_type="CUSTOMER"
        )

    msp_id = current_user.msp_id
    if requested_customer_id and str(requested_customer_id).lower().strip() in ("msp_internal", "internal", "msp"):
        return TenantScope(
            is_customer_user=False,
            msp_id=msp_id,
            customer_id=None,
            scope_type="MSP_INTERNAL"
        )

    if requested_customer_id and str(requested_customer_id).lower().strip() in ("customer_escalated", "escalated", "customer_only", "external_customers"):
        return TenantScope(
            is_customer_user=False,
            msp_id=msp_id,
            customer_id="CUSTOMER_ESCALATED",
            scope_type="CUSTOMER_ESCALATED"
        )

    if requested_customer_id and str(requested_customer_id).lower().strip() not in ("all", "none", "", "null", "undefined"):
        clean_id = str(requested_customer_id).strip()
        try:
            cust_uuid = UUID(clean_id)
            if db is not None and msp_id:
                from app.models.customer import Customer
                valid_cust = db.query(Customer.id).filter(
                    Customer.id == cust_uuid,
                    Customer.msp_id == msp_id,
                    Customer.is_deleted == False
                ).first()
                if not valid_cust:
                    import uuid
                    return TenantScope(
                        is_customer_user=False,
                        msp_id=msp_id,
                        customer_id=uuid.uuid4(),
                        scope_type="SPECIFIC_CUSTOMER"
                    )
            return TenantScope(
                is_customer_user=False,
                msp_id=msp_id,
                customer_id=cust_uuid,
                scope_type="SPECIFIC_CUSTOMER"
            )
        except (ValueError, TypeError):
            if db is not None:
                from app.models.customer import Customer
                cust_q = db.query(Customer).filter(
                    Customer.is_deleted == False,
                    or_(
                        Customer.name.ilike(clean_id),
                        Customer.code.ilike(clean_id)
                    )
                )
                if msp_id:
                    cust_q = cust_q.filter(Customer.msp_id == msp_id)
                cust = cust_q.first()
                if cust:
                    return TenantScope(
                        is_customer_user=False,
                        msp_id=msp_id,
                        customer_id=cust.id,
                        scope_type="SPECIFIC_CUSTOMER"
                    )
                else:
                    import uuid
                    return TenantScope(
                        is_customer_user=False,
                        msp_id=msp_id,
                        customer_id=uuid.uuid4(),
                        scope_type="SPECIFIC_CUSTOMER"
                    )

    return TenantScope(
        is_customer_user=False,
        msp_id=msp_id,
        customer_id=None,
        scope_type="ALL_CUSTOMERS"
    )

get_tenant_scope = resolve_tenant_scope


def get_current_tenant_context(
    current_user: User,
    requested_customer_id: Optional[str] = None
) -> TenantContext:
    """
    Returns an authoritative, centralized TenantContext object derived strictly from the authenticated user.
    """
    scope = resolve_tenant_scope(current_user, requested_customer_id)
    role_lower = (current_user.role or "").lower().strip()
    is_cust_admin = bool(current_user.customer_id and role_lower in ["admin", "customer_admin", "administrator"])
    is_msp_adm = bool(not current_user.customer_id and role_lower in ["admin", "msp_admin", "administrator"])
    is_msp_usr = bool(not current_user.customer_id and bool(current_user.msp_id))

    cust_code = getattr(current_user, "customer_code", None)
    if not cust_code and getattr(current_user, "customer", None):
        cust_code = getattr(current_user.customer, "code", None)

    msp_code = getattr(current_user, "msp_code", None)
    if not msp_code and getattr(current_user, "msp", None):
        msp_code = getattr(current_user.msp, "code", None)

    return TenantContext(
        user_id=current_user.id,
        workspace_user_id=getattr(current_user, "workspace_user_id", None),
        msp_id=current_user.msp_id,
        customer_id=current_user.customer_id,
        role=current_user.role or "user",
        customer_code=cust_code,
        msp_code=msp_code,
        is_customer_user=bool(current_user.customer_id),
        is_msp_user=is_msp_usr,
        is_customer_admin=is_cust_admin,
        is_msp_admin=is_msp_adm,
        is_super_admin=False,
        scope_type=scope.scope_type
    )
