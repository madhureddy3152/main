
from typing import Generator, Optional
from fastapi import Depends, HTTPException, status
from fastapi.security import OAuth2PasswordBearer
from jose import jwt, JWTError
from sqlalchemy.orm import Session
from uuid import UUID
from app.db.session import SessionLocal
from app.core.config import settings
from app.models.user import User
from app.api.tenant_scope import (
    TenantContext, TenantScope, get_current_tenant_context,
    resolve_tenant_scope, get_tenant_scope
)

oauth2_scheme = OAuth2PasswordBearer(tokenUrl=f"{settings.API_V1_STR}/auth/login")

def get_db() -> Generator:
    try:
        db = SessionLocal()
        yield db
    finally:
        db.close()

def get_current_user(
    db: Session = Depends(get_db),
    token: str = Depends(oauth2_scheme)
) -> User:
    credentials_exception = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Could not validate credentials",
        headers={"WWW-Authenticate": "Bearer"},
    )
    is_itsm_token = False
    payload = {}
    user = None
    try:
        payload = jwt.decode(token, settings.SECRET_KEY, algorithms=[settings.ALGORITHM])
        user_id_str: Optional[str] = payload.get("sub")
        if user_id_str:
            user_id = UUID(user_id_str)  # Cast string → UUID for PostgreSQL UUID column
            user = db.query(User).filter(User.id == user_id, User.is_deleted == False).first()
            if user:
                is_itsm_token = True
    except (JWTError, ValueError):
        pass

    # Seamless Fallback: Direct Scaloz Workspace SSO Token support
    if user is None:
        try:
            from app.modules.auth.sso import verify_scaloz_workspace_token
            from sqlalchemy import or_
            sso_data = verify_scaloz_workspace_token(token)
            clean_email = sso_data.get("email") or sso_data.get("raw_email")
            ws_user_id = str(sso_data.get("workspace_user_id") or "")
            cand_filters = []
            if clean_email:
                cand_filters.append(User.email.ilike(clean_email.strip()))
            if ws_user_id:
                cand_filters.append(User.workspace_user_id == ws_user_id)
            if cand_filters:
                user = db.query(User).filter(User.is_deleted == False, or_(*cand_filters)).first()
        except Exception:
            user = None

    if user is None:
        raise credentials_exception

    # Enforce User Active Status
    if not user.is_active or user.activation_status in ("Disabled", "Inactive", "Deactivated"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Inactive or deactivated user account. Access disabled."
        )

    # Authoritative session context strictly derived from signed JWT claims
    # Using set_committed_value guarantees in-memory session tenant scoping without dirtying the ORM instance
    if is_itsm_token:
        from sqlalchemy.orm import attributes

        if "customer_id" in payload:
            raw_cust = payload.get("customer_id")
            if raw_cust and str(raw_cust).lower() not in ("none", "null", ""):
                try:
                    attributes.set_committed_value(user, "customer_id", UUID(str(raw_cust)))
                except Exception:
                    pass
            else:
                # Explicitly MSP or Platform session: user is not locked to a single customer
                attributes.set_committed_value(user, "customer_id", None)
        elif payload.get("customer_id"):
            try:
                attributes.set_committed_value(user, "customer_id", UUID(str(payload.get("customer_id"))))
            except Exception:
                pass

        if "msp_id" in payload and payload.get("msp_id"):
            try:
                attributes.set_committed_value(user, "msp_id", UUID(str(payload.get("msp_id"))))
            except Exception:
                pass

        if "role" in payload and payload.get("role") and not (getattr(user, "role", None) and str(user.role).strip()):
            attributes.set_committed_value(user, "role", payload.get("role"))

    # Enforce Customer Organization Active Status
    if user.customer_id:
        from app.models.customer import Customer
        cust = db.query(Customer).filter(Customer.id == user.customer_id).first()
        if not cust or cust.is_deleted or cust.is_active is False or cust.status in ("inactive", "deactivated", "suspended"):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Access denied: Your customer organization account is currently inactive or deleted."
            )

    return user

def get_current_active_user(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
) -> User:
    if not current_user.is_active or current_user.activation_status in ("Disabled", "Inactive", "Deactivated"):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Inactive user account")

    if current_user.customer_id:
        from app.models.customer import Customer
        cust = db.query(Customer).filter(Customer.id == current_user.customer_id).first()
        if not cust or cust.is_deleted or cust.is_active is False or cust.status in ("inactive", "deactivated", "suspended"):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Access denied: Your customer organization account is currently inactive or deleted."
            )

    return current_user

oauth2_scheme_optional = OAuth2PasswordBearer(tokenUrl=f"{settings.API_V1_STR}/auth/login", auto_error=False)

def get_current_user_optional(
    db: Session = Depends(get_db),
    header_token: Optional[str] = Depends(oauth2_scheme_optional)
) -> Optional[User]:
    if not header_token or header_token == "*****" or len(header_token) < 10:
        return None
    try:
        payload = jwt.decode(header_token, settings.SECRET_KEY, algorithms=[settings.ALGORITHM])
        user_id_str: Optional[str] = payload.get("sub")
        if user_id_str:
            user_id = UUID(user_id_str)
            user = db.query(User).filter(User.id == user_id, User.is_deleted == False).first()
            if user:
                return user
    except Exception:
        pass

    # Seamless Fallback: Workspace SSO token
    try:
        from app.modules.auth.sso import verify_scaloz_workspace_token
        from sqlalchemy import or_
        sso_data = verify_scaloz_workspace_token(header_token)
        clean_email = sso_data.get("email") or sso_data.get("raw_email")
        ws_user_id = str(sso_data.get("workspace_user_id") or "")
        cand_filters = []
        if clean_email:
            cand_filters.append(User.email.ilike(clean_email.strip()))
        if ws_user_id:
            cand_filters.append(User.workspace_user_id == ws_user_id)
        if cand_filters:
            return db.query(User).filter(User.is_deleted == False, or_(*cand_filters)).first()
    except Exception:
        pass

    return None

def get_current_active_user_optional(
    db: Session = Depends(get_db),
    current_user: Optional[User] = Depends(get_current_user_optional)
) -> Optional[User]:
    if not current_user:
        return None
    if not current_user.is_active or current_user.activation_status in ("Disabled", "Inactive", "Deactivated"):
        return None
    return current_user

def get_current_user_with_token_param(
    token: Optional[str] = None,
    db: Session = Depends(get_db),
    header_token: Optional[str] = Depends(oauth2_scheme_optional)
) -> User:
    auth_token = header_token or token
    if not auth_token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Could not validate credentials",
            headers={"WWW-Authenticate": "Bearer"},
        )
    try:
        payload = jwt.decode(auth_token, settings.SECRET_KEY, algorithms=[settings.ALGORITHM])
        user_id_str: Optional[str] = payload.get("sub")
        if user_id_str is None:
            raise HTTPException(status_code=401, detail="Could not validate credentials")
        user_id = UUID(user_id_str)
    except (JWTError, ValueError):
        raise HTTPException(status_code=401, detail="Could not validate credentials")

    user = db.query(User).filter(User.id == user_id, User.is_deleted == False).first()
    if (
        user is None
        or not user.is_active
        or getattr(user, "is_deleted", False)
        or getattr(user, "activation_status", None) in ("Disabled", "Inactive", "Deactivated")
    ):
        raise HTTPException(status_code=401, detail="User inactive or not found")
    return user

def require_role(*roles: str):
    """Dependency factory that enforces role-based access control with alias support (case-insensitive)."""
    ROLE_ALIASES = {
        "admin": ["admin", "administrator", "customer_admin", "customer admin", "customeradmin", "msp_admin", "msp admin", "super_admin", "superuser", "it_admin"],
        "administrator": ["admin", "administrator", "customer_admin", "customer admin", "customeradmin", "msp_admin", "msp admin", "super_admin", "superuser", "it_admin"],
        "customer_admin": ["customer_admin", "customer admin", "customeradmin"],
        "msp_admin": ["admin", "administrator", "msp_admin", "msp admin", "super_admin", "superuser"],
        "user": ["user", "employee", "end_user"],
        "employee": ["user", "employee", "end_user"],
        "l1_agent": ["l1_agent", "agent", "customer_agent", "l1", "technician", "support_agent"],
        "agent": ["l1_agent", "agent", "customer_agent", "l1", "technician", "support_agent"],
        "l2_engineer": ["l2_engineer", "manager", "l2", "agent_l2"],
        "manager": ["l2_engineer", "manager", "l2", "l3_engineer", "msp_manager", "msp manager"],
        "msp_manager": ["l2_engineer", "manager", "l2", "l3_engineer", "msp_manager", "msp manager"],
    }

    allowed_set = set()
    for r in roles:
        r_clean = str(r).lower().strip()
        aliases = ROLE_ALIASES.get(r_clean, [r_clean])
        for a in aliases:
            allowed_set.add(a.lower())

    _EXACT_ADMIN_ROLES = {
        "admin", "administrator", "msp_admin", "msp admin",
        "customer_admin", "customer admin", "customeradmin",
        "super_admin", "superadmin", "superuser", "it_admin", "org_admin",
    }

    def role_checker(current_user: User = Depends(get_current_active_user)) -> User:
        if getattr(current_user, "is_superuser", False):
            return current_user
        user_role_lower = (current_user.role or "user").lower().strip()
        if getattr(current_user, "is_primary_admin", False) and user_role_lower in _EXACT_ADMIN_ROLES:
            return current_user
        if user_role_lower in allowed_set:
            return current_user
        # Dynamic check: only recognized admin roles qualify when an admin role is required
        if any(a in ("admin", "administrator", "msp_admin", "customer_admin") for a in allowed_set) and user_role_lower in _EXACT_ADMIN_ROLES:
            return current_user
        # Dynamic check: if manager is required and user has manager in their role
        if any(m in ("manager", "msp_manager") for m in allowed_set) and "manager" in user_role_lower:
            return current_user
        # Dynamic check: if agent is required and user has agent/engineer in their role or dynamic support tier
        if any(ag in ("agent", "l1_agent", "customer_agent") for ag in allowed_set) and (
            user_role_lower.startswith("incident_agent_") or
            user_role_lower.startswith("problem_agent_") or
            any(k in user_role_lower for k in ("agent", "engineer", "technician", "servicedesk", "support"))
        ):
            return current_user
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Access denied. Required role: {list(roles)}"
        )
    return role_checker


def require_itsm_access(
    current_user: User = Depends(get_current_active_user)
) -> User:
    """Ensures user has ITSM application access."""
    r = (current_user.role or "").lower().strip()
    if not r or r in ("none", ""):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access denied. User does not have ITSM application access."
        )
    return current_user


class TenantScope:
    def __init__(self, msp_id: Optional[UUID], customer_id: Optional[UUID], is_customer_user: bool):
        self.msp_id = msp_id
        self.customer_id = customer_id
        self.is_customer_user = is_customer_user

from dataclasses import dataclass

@dataclass
class TenantContext:
    tenant_id: Optional[UUID]  # MSP / Tenant ID
    customer_id: Optional[UUID]  # Child Customer ID
    workspace_user_id: Optional[str]
    user_id: Optional[UUID]
    role: str
    is_msp_user: bool
    is_customer_user: bool

def get_tenant_context(
    request_customer_id: Optional[UUID] = None,
    current_user: User = Depends(get_current_active_user)
) -> TenantContext:
    """
    Central Multi-Tenant Security Dependency.
    Strictly isolates MSP (tenant_id) and Customer (customer_id) scope.
    """
    is_cust_user = bool(current_user.customer_id)
    cust_id = current_user.customer_id if is_cust_user else request_customer_id

    return TenantContext(
        tenant_id=current_user.msp_id,
        customer_id=cust_id,
        workspace_user_id=getattr(current_user, "workspace_user_id", None),
        user_id=current_user.id,
        role=current_user.role or "user",
        is_msp_user=not is_cust_user,
        is_customer_user=is_cust_user,
    )

def get_tenant_scope(
    request_customer_id: Optional[UUID] = None,
    current_user: User = Depends(get_current_active_user)
) -> TenantScope:
    """
    Derives strict tenant isolation context.
    - Customer users: customer_id is ALWAYS current_user.customer_id (request_customer_id is ignored).
    - MSP users: customer_id can be request_customer_id (if provided), but msp_id is ALWAYS current_user.msp_id.
    """
    if current_user.customer_id:
        return TenantScope(
            msp_id=current_user.msp_id,
            customer_id=current_user.customer_id,
            is_customer_user=True
        )
    else:
        return TenantScope(
            msp_id=current_user.msp_id,
            customer_id=request_customer_id,
            is_customer_user=False
        )



