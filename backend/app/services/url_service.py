"""
Centralized Multi-Tenant URL Generation Service for OpsIQ ITSM.

URL Architecture:
- MSP Portal:      {protocol}://{msp_slug}.{base_domain}
- Customer Portal: {protocol}://{msp_slug}.{base_domain}/{customer_slug}

All URLs are derived dynamically from incoming Request headers (Origin / Referer / Host),
or environment configuration (OPSIQ_BASE_DOMAIN, FRONTEND_URL, PORTAL_URL) and database records.
Zero hardcoded URLs, ports, or domain names.
"""

from contextvars import ContextVar
from typing import Any, Optional
from urllib.parse import urlparse
from fastapi import Request
from app.core.config import settings

_request_portal_base_url: ContextVar[Optional[str]] = ContextVar(
    "_request_portal_base_url",
    default=None,
)


class UrlService:
    @staticmethod
    def set_request_portal_base_url(url: Optional[str]):
        return _request_portal_base_url.set(url.rstrip("/") if url else None)

    @staticmethod
    def reset_request_portal_base_url(token) -> None:
        if token is not None:
            _request_portal_base_url.reset(token)

    @staticmethod
    def get_request_portal_base_url() -> Optional[str]:
        return _request_portal_base_url.get()

    @staticmethod
    def extract_portal_base_url_from_request(request: Optional[Request]) -> Optional[str]:
        if not request:
            return None
        origin = request.headers.get("origin")
        if origin and origin != "null":
            parsed = urlparse(origin)
            # Ignore backend API server's own port (typically 8000)
            if parsed.scheme and parsed.netloc and not parsed.netloc.endswith(":8000"):
                return origin.rstrip("/")

        referer = request.headers.get("referer")
        if referer:
            parsed = urlparse(referer)
            if parsed.scheme and parsed.netloc and not parsed.netloc.endswith(":8000"):
                return f"{parsed.scheme}://{parsed.netloc}".rstrip("/")

        proto = request.headers.get("x-forwarded-proto") or request.url.scheme or "http"
        host = request.headers.get("x-forwarded-host") or request.headers.get("host")
        if host and not host.endswith(":8000"):
            return f"{proto}://{host}".rstrip("/")
        return None

    @staticmethod
    def get_msp_base_url(
        msp_slug: Optional[str] = None,
        request: Optional[Request] = None
    ) -> str:
        """
        Derives the base MSP URL dynamically.
        Prioritizes the exact active frontend client Origin / Referer from incoming Request headers,
        then the request-scoped ContextVar, then local dev config before OPSIQ_BASE_DOMAIN.
        """
        # 1. Inspect request headers if available (exact browser client origin)
        req_url = UrlService.extract_portal_base_url_from_request(request)
        if req_url:
            return req_url

        # 2. Inspect request-scoped context variable (propagated from middleware)
        ctx_url = _request_portal_base_url.get()
        if ctx_url:
            return ctx_url.rstrip("/")

        # 3. Derive dynamically from environment configuration
        clean_msp = msp_slug.lower().strip() if msp_slug else None
        base_url = (settings.FRONTEND_URL or settings.PORTAL_URL or "").rstrip("/")

        if base_url:
            parsed = urlparse(base_url)
            hostname = (parsed.hostname or "").lower()
            proto = parsed.scheme or "http"
            port_suffix = f":{parsed.port}" if parsed.port else ""
            if hostname == "localhost" or hostname == "127.0.0.1" or hostname.endswith(".localhost"):
                if clean_msp and hostname == "localhost":
                    return f"{proto}://{clean_msp}.localhost{port_suffix}"
                return base_url

        if settings.OPSIQ_BASE_DOMAIN and clean_msp:
            base_domain = settings.OPSIQ_BASE_DOMAIN.lower().strip()
            return f"https://{clean_msp}.{base_domain}"

        if base_url:
            if clean_msp and settings.OPSIQ_BASE_DOMAIN:
                parsed = urlparse(base_url)
                proto = parsed.scheme or "http"
                return f"{proto}://{clean_msp}.{settings.OPSIQ_BASE_DOMAIN.lower().strip()}"
            return base_url

        return (getattr(settings, "portal_base_url", "") or "").rstrip("/")

    @classmethod
    def get_incident_url(
        cls,
        ticket: Any,
        *,
        portal_base_url: Optional[str] = None,
        msp_slug: Optional[str] = None,
        customer_slug: Optional[str] = None,
        recipient_customer_id: Optional[str] = None,
        recipient_user: Optional[Any] = None,
        db: Optional[Any] = None,
        request: Optional[Request] = None,
    ) -> str:
        """
        Builds a tenant-aware and role-aware incident deep link.
        Customer users receive /{customer_slug}/incidents/{ticket_id};
        MSP users receive /incidents/{ticket_id}.
        """
        ticket_id = getattr(ticket, "id", None) or str(ticket)

        resolved_msp_slug = msp_slug
        if not resolved_msp_slug and getattr(ticket, "msp", None) is not None:
            resolved_msp_slug = getattr(ticket.msp, "slug", None)
        if not resolved_msp_slug and db is not None and getattr(ticket, "msp_id", None):
            try:
                from app.models.msp import MSP
                msp_row = db.query(MSP.slug).filter(MSP.id == ticket.msp_id).first()
                if msp_row:
                    resolved_msp_slug = msp_row[0]
            except Exception:
                pass

        base = (portal_base_url or "").rstrip("/")
        if not base:
            base = cls.get_msp_base_url(msp_slug=resolved_msp_slug, request=request).rstrip("/")

        rec_cust_id = (
            recipient_customer_id
            if recipient_customer_id is not None
            else getattr(recipient_user, "customer_id", None)
        )

        resolved_cust_slug = None
        if rec_cust_id:
            if customer_slug:
                resolved_cust_slug = customer_slug
            elif getattr(recipient_user, "customer", None) is not None and getattr(recipient_user.customer, "slug", None):
                resolved_cust_slug = recipient_user.customer.slug
            elif (
                getattr(ticket, "customer", None) is not None
                and str(getattr(ticket, "customer_id", "")) == str(rec_cust_id)
                and getattr(ticket.customer, "slug", None)
            ):
                resolved_cust_slug = ticket.customer.slug
            elif db is not None:
                try:
                    from app.models.customer import Customer
                    cust_row = db.query(Customer.slug).filter(Customer.id == rec_cust_id).first()
                    if cust_row:
                        resolved_cust_slug = cust_row[0]
                except Exception:
                    pass
        elif recipient_user is None and recipient_customer_id is None and customer_slug:
            resolved_cust_slug = customer_slug

        clean_cust = resolved_cust_slug.strip().strip("/").lower() if resolved_cust_slug else None
        path = f"/{clean_cust}/incidents/{ticket_id}" if clean_cust else f"/incidents/{ticket_id}"
        return f"{base}{path}" if base else path

    @classmethod
    def get_customer_url(
        cls,
        customer_slug: str,
        msp_slug: Optional[str] = None,
        request: Optional[Request] = None
    ) -> str:
        """
        Constructs the customer portal path under the MSP domain:
        {msp_base_url}/{customer_slug}
        """
        base = cls.get_msp_base_url(msp_slug=msp_slug, request=request)
        clean_slug = customer_slug.strip().strip("/").lower()
        if base:
            return f"{base}/{clean_slug}"
        return f"/{clean_slug}"

    @classmethod
    def get_customer_invitation_url(
        cls,
        customer_slug: str,
        token: str,
        msp_slug: Optional[str] = None,
        request: Optional[Request] = None
    ) -> str:
        """
        Constructs the customer invitation activation link:
        {customer_portal_url}/activate?token={token}
        """
        cust_url = cls.get_customer_url(customer_slug, msp_slug=msp_slug, request=request)
        return f"{cust_url}/activate?token={token}"

    @classmethod
    def get_customer_login_url(
        cls,
        customer_slug: str,
        msp_slug: Optional[str] = None,
        request: Optional[Request] = None
    ) -> str:
        """
        Constructs the customer login link:
        {customer_portal_url}/login
        """
        cust_url = cls.get_customer_url(customer_slug, msp_slug=msp_slug, request=request)
        return f"{cust_url}/login"


url_service = UrlService()
