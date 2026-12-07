"""
Centralized Tenant Resolution for OpsIQ Multi-Tenant Architecture.

Security rules:
  1. JWT is ALWAYS the source of truth for authorization.
  2. URL (subdomain/path) is resolved for context/logging only — never for authorization.
  3. If URL tenant != JWT tenant: 403 Forbidden.
  4. Super Admins bypass tenant cross-validation (they can access any tenant).
  5. Customer users are ALWAYS locked to their JWT customer_id — URL cannot change this.

URL Architecture:
  opsiq.scaloz.com               → Super Admin portal
  <msp-slug>.opsiq.scaloz.com    → MSP portal
  <msp-slug>.opsiq.scaloz.com/<customer> → Customer portal under MSP
"""

from dataclasses import dataclass, field
from typing import Optional
from uuid import UUID
import logging

from fastapi import Depends, HTTPException, Request, status
from sqlalchemy.orm import Session

from app.api.deps import get_current_active_user, get_db
from app.core.config import settings
from app.models.user import User

logger = logging.getLogger(__name__)


@dataclass
class TenantContext:
    """
    Fully resolved and cross-validated tenant identity for a request.
    All fields are derived from the authenticated JWT — never from raw URL alone.
    """
    user_id: UUID
    role: str
    is_superuser: bool

    # Authenticated tenant identity (from JWT / DB)
    msp_id: Optional[UUID] = None
    customer_id: Optional[UUID] = None

    # Resolved MSP/Customer slugs (informational — for logging/response headers)
    msp_slug: Optional[str] = None
    customer_slug: Optional[str] = None

    # Scope classification
    scope_type: str = "UNKNOWN"  # SUPER_ADMIN | MSP | CUSTOMER | EMPLOYEE

    @property
    def is_super_admin(self) -> bool:
        return False

    @property
    def is_msp_user(self) -> bool:
        return self.msp_id is not None and self.customer_id is None

    @property
    def is_customer_user(self) -> bool:
        return self.customer_id is not None

    def require_msp_id(self) -> UUID:
        """Raise 403 if no msp_id in context (used by MSP-scoped endpoints)."""
        if not self.msp_id:
            raise HTTPException(status_code=403, detail="MSP context required.")
        return self.msp_id  # type: ignore

    def require_customer_id(self) -> UUID:
        """Raise 403 if no customer_id in context."""
        if not self.customer_id:
            raise HTTPException(status_code=403, detail="Customer context required.")
        return self.customer_id


def _resolve_msp_from_host(request: Request, db: Session) -> Optional["_MSPSlugResult"]:
    """
    Parse the Host header and resolve the MSP from the subdomain.
    e.g. xevyte.opsiq.scaloz.com → MSP(slug="xevyte")

    Returns None for:
    - Super admin portal (opsiq.scaloz.com — no subdomain)
    - Local development (localhost, 127.0.0.1)
    - Unknown/unresolvable hosts (let JWT auth decide)
    """
    host = request.headers.get("host", "").split(":")[0].lower()
    base_domain = (settings.OPSIQ_BASE_DOMAIN or "").lower()

    # Local dev plain localhost — no host-based resolution
    if host in ("localhost", "127.0.0.1", ""):
        return None

    # Exact match = Super Admin portal, no subdomain
    if host in (base_domain, "opsiq.local"):
        return None

    # Extract subdomain from xevyte.opsiq.scaloz.com, xevyte.local, xevyte.itsm.scaloz.com
    if host.endswith(f".{base_domain}"):
        msp_slug = host[: -(len(base_domain) + 1)]
        if msp_slug:
            return _MSPSlugResult(slug=msp_slug)

    # Allow custom local domain formats like xevyte.local or xevyte.itsm.scaloz.com
    if "." in host:
        parts = host.split(".")
        if len(parts) >= 2 and parts[0] not in ("www", "localhost"):
            return _MSPSlugResult(slug=parts[0])

    return None


@dataclass
class _MSPSlugResult:
    slug: str


def get_tenant_context(
    request: Request,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user),
) -> TenantContext:
    """
    FastAPI dependency that returns a fully resolved and cross-validated TenantContext.

    Security guarantee:
    - The JWT (current_user) is always the authorization source.
    - URL subdomain/path is resolved for informational context and cross-validation.
    - If the URL indicates a different tenant than the JWT, return 403.
    - Super Admins bypass URL cross-validation.

    Usage in endpoints:
        @router.get("/incidents")
        def list_incidents(tenant: TenantContext = Depends(get_tenant_context)):
            incidents = db.query(Ticket).filter(
                Ticket.msp_id == tenant.msp_id,
                Ticket.customer_id == tenant.customer_id
            ).all()
    """
    is_super_admin = False

    # ── Classify scope from authenticated user ──────────────────────────────
    if current_user.customer_id:
        scope_type = "CUSTOMER"
    elif current_user.msp_id:
        scope_type = "MSP"
    else:
        scope_type = "EMPLOYEE"

    # ── Resolve MSP slug from Host header (informational only) ──────────────
    url_msp_slug: Optional[str] = None
    url_msp_slug_result = _resolve_msp_from_host(request, db)
    if url_msp_slug_result:
        url_msp_slug = url_msp_slug_result.slug

    # ── Resolve Customer slug from path (informational only) ────────────────
    # Pattern: /{customer_slug}/... where customer_slug is not a known API prefix
    url_customer_slug: Optional[str] = None
    path = request.url.path
    API_PATH_PREFIXES = {
        "api", "docs", "redoc", "openapi.json", "health", "static", "favicon.ico"
    }
    path_parts = [p for p in path.strip("/").split("/") if p]
    if path_parts and path_parts[0].lower() not in API_PATH_PREFIXES:
        url_customer_slug = path_parts[0].lower()

    # ── Cross-validation: URL tenant vs JWT tenant ──────────────────────────
    if url_msp_slug and current_user.msp_id:
        # Look up the MSP by slug to get its ID for comparison
        try:
            from app.models.msp import MSP
            url_msp = db.query(MSP).filter(
                MSP.slug == url_msp_slug,
                MSP.is_active == True
            ).first()
            if url_msp and str(url_msp.id) != str(current_user.msp_id):
                logger.warning(
                    f"Tenant mismatch: user {current_user.email} (msp={current_user.msp_id}) "
                    f"attempted access to MSP slug '{url_msp_slug}' (msp={url_msp.id})"
                )
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Access denied: you are not authorized for this MSP."
                )
        except HTTPException:
            raise
        except Exception:
            pass  # Slug lookup failed — let JWT auth continue

    # Cross-validate customer slug if provided
    header_cust_slug = request.headers.get("x-customer-slug") or request.query_params.get("customer_slug") or url_customer_slug
    if header_cust_slug and header_cust_slug.lower() not in API_PATH_PREFIXES:
        try:
            from app.models.customer import Customer
            target_slug = header_cust_slug.lower().strip()
            url_cust = db.query(Customer).filter(
                (Customer.slug == target_slug) | (Customer.code.ilike(target_slug))
            ).first()
            if url_cust:
                # Check MSP boundary
                if current_user.msp_id and url_cust.msp_id and str(url_cust.msp_id) != str(current_user.msp_id):
                    raise HTTPException(
                        status_code=status.HTTP_403_FORBIDDEN,
                        detail="Access denied: Customer does not belong to authorized MSP."
                    )
                # Check Customer boundary for customer users
                if current_user.customer_id and str(url_cust.id) != str(current_user.customer_id):
                    logger.warning(
                        f"Customer mismatch: user {current_user.email} (customer={current_user.customer_id}) "
                        f"attempted access to Customer slug '{target_slug}' (customer={url_cust.id})"
                    )
                    raise HTTPException(
                        status_code=status.HTTP_403_FORBIDDEN,
                        detail="Access denied: you are not authorized to access this customer organization."
                    )
        except HTTPException:
            raise
        except Exception:
            pass

    # ── Resolve slugs for context (read from DB if MSP/Customer exists) ─────
    msp_slug: Optional[str] = None
    customer_slug: Optional[str] = None

    if current_user.msp_id:
        try:
            from app.models.msp import MSP
            msp_obj = db.query(MSP).filter(MSP.id == current_user.msp_id).first()
            if msp_obj:
                msp_slug = msp_obj.slug or (msp_obj.code or "").lower()
        except Exception:
            pass

    if current_user.customer_id:
        try:
            from app.models.customer import Customer
            cust_obj = db.query(Customer).filter(Customer.id == current_user.customer_id).first()
            if cust_obj:
                customer_slug = cust_obj.slug or (cust_obj.code or "").lower()
        except Exception:
            pass

    return TenantContext(
        user_id=current_user.id,
        role=current_user.role or "user",
        is_superuser=False,
        msp_id=current_user.msp_id,
        customer_id=current_user.customer_id,
        msp_slug=msp_slug,
        customer_slug=customer_slug,
        scope_type=scope_type,
    )


def require_super_admin(current_user: User = Depends(get_current_active_user)) -> User:
    """Dependency: platform/super admin does not exist in this application."""
    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="Super Admin does not exist in this system."
    )


def require_msp_admin(current_user: User = Depends(get_current_active_user)) -> User:
    """Dependency: ensures the current user is at least an MSP Admin."""
    if not current_user.msp_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="MSP Admin privileges required."
        )
    if (current_user.role or "").lower() not in ["admin", "administrator", "msp_admin"]:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="MSP Admin privileges required."
        )
    return current_user
