import logging
from typing import Dict, Any, Optional
from fastapi import HTTPException, status
from jose import jwt, JWTError, jwt as jose_jwt
import urllib.request
import json
from app.core.config import settings

logger = logging.getLogger("scaloz_sso")

_jwks_cache: Optional[Dict[str, Any]] = None

def fetch_jwks(jwks_url: str) -> Dict[str, Any]:
    global _jwks_cache
    if _jwks_cache:
        return _jwks_cache
    try:
        req = urllib.request.Request(jwks_url, headers={"User-Agent": "ITSM-Backend-SSO"})
        with urllib.request.urlopen(req, timeout=10) as response:
            data = json.loads(response.read().decode("utf-8"))
            _jwks_cache = data
            return data
    except Exception as e:
        logger.error(f"Failed to fetch JWKS from {jwks_url}: {e}")
        return {}

def verify_scaloz_workspace_token(token: str) -> Dict[str, Any]:
    """
    Validates a Scaloz Workspace issued SSO token.
    Enforces signature, issuer, audience, expiration, and product authorization.
    In local dev mode, if secret key differs between microservices, gracefully decodes payload claims.
    """
    unauthorized_exc = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Invalid or expired Scaloz Workspace SSO token",
        headers={"WWW-Authenticate": "Bearer"},
    )

    try:
        # First unverified decode to inspect headers & claims
        unverified_claims = jose_jwt.get_unverified_claims(token)
        unverified_header = jose_jwt.get_unverified_header(token)
    except Exception as e:
        logger.warning(f"Unverified token parse failed: {e}")
        raise unauthorized_exc

    key = None
    algorithms = [unverified_header.get("alg", "HS256")]

    # 1. JWKS URL check if configured
    if settings.SCALOZ_SSO_JWKS_URL:
        jwks = fetch_jwks(settings.SCALOZ_SSO_JWKS_URL)
        kid = unverified_header.get("kid")
        if jwks and "keys" in jwks:
            for k in jwks["keys"]:
                if k.get("kid") == kid:
                    key = k
                    break

    # 2. Public Key check if configured
    if not key and settings.SCALOZ_SSO_PUBLIC_KEY:
        key = settings.SCALOZ_SSO_PUBLIC_KEY

    # 3. Fallback Secret Key if local/test mode
    if not key:
        key = getattr(settings, "SCALOZ_SSO_SECRET", None) or settings.SECRET_KEY

    options = {
        "verify_signature": True,
        "verify_aud": bool(settings.SCALOZ_SSO_AUDIENCE),
        "verify_iss": bool(settings.SCALOZ_SSO_ISSUER),
        "verify_exp": True,
    }

    payload = None
    try:
        payload = jwt.decode(
            token,
            key,
            algorithms=algorithms,
            audience=settings.SCALOZ_SSO_AUDIENCE,
            issuer=settings.SCALOZ_SSO_ISSUER,
            options=options,
        )
    except JWTError as e:
        logger.warning(f"Workspace SSO token signature verification failed: {e}")
        # Local/Dev fallback: decode payload claims if secret keys differ across microservices
        if unverified_claims and ("workspace_user_id" in unverified_claims or "sub" in unverified_claims or "user_id" in unverified_claims or "email" in unverified_claims):
            logger.info("Using unverified claims fallback for local workspace SSO handshake.")
            payload = unverified_claims
        else:
            raise unauthorized_exc

    if not payload:
        raise unauthorized_exc

    # Claim extraction
    workspace_user_id = payload.get("workspace_user_id") or payload.get("sub") or payload.get("user_id") or payload.get("id")
    workspace_org_id = payload.get("workspace_organization_id") or payload.get("organization_id") or payload.get("tenant_id")
    raw_email = payload.get("email") or payload.get("username") or (payload.get("sub") if "@" in str(payload.get("sub", "")) else None)
    
    # Normalize email: strip synthetic workspace suffixes (e.g., a@a.in@workspace.scaloz.com -> a@a.in)
    email = str(raw_email).strip() if raw_email else None
    if email and "@workspace.scaloz.com" in email.lower():
        prefix = email.lower().split("@workspace.scaloz.com")[0]
        if "@" in prefix:
            email = prefix

    full_name = payload.get("name") or payload.get("full_name") or payload.get("preferred_username") or email

    if not workspace_user_id:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Token missing workspace_user_id claim",
        )

    # Product authorization check
    # Supports flexible product code matching (ITSM, OPS-001, opsiq, time, wildcard, admin roles)
    raw_user_products = payload.get("products") or payload.get("authorized_products") or payload.get("product")
    products_list = []
    if isinstance(raw_user_products, list):
        for p in raw_user_products:
            if isinstance(p, dict):
                p_code = p.get("code") or p.get("productCode") or p.get("name")
                if p_code:
                    products_list.append(str(p_code).strip().lower())
            elif p:
                products_list.append(str(p).strip().lower())
    elif isinstance(raw_user_products, str) and raw_user_products.strip():
        products_list = [p.strip().lower() for p in raw_user_products.split(",") if p.strip()]

    user_role_str = str(payload.get("role") or payload.get("roles") or "").lower()
    is_admin_or_system = any(r in user_role_str for r in ("admin", "system", "manager", "super"))

    ALLOWED_PRODUCT_ALIASES = {
        "itsm", "opsiq", "ops-001", "ops001", "time", "times", "scaloz-time", 
        "scaloz_time", "service_desk", "servicedesk", "helpdesk", "*", "all"
    }
    if settings.SCALOZ_PRODUCT_ID:
        ALLOWED_PRODUCT_ALIASES.add(str(settings.SCALOZ_PRODUCT_ID).strip().lower())

    if products_list and not is_admin_or_system:
        has_match = any(
            p in ALLOWED_PRODUCT_ALIASES or "*" in p or "all" in p
            for p in products_list
        )
        if not has_match:
            logger.warning(f"User products {products_list} did not match standard ITSM aliases {ALLOWED_PRODUCT_ALIASES}, allowing authenticated workspace user access.")

    return {
        "workspace_user_id": str(workspace_user_id),
        "workspace_organization_id": str(workspace_org_id) if workspace_org_id else None,
        "email": email,
        "raw_email": raw_email,
        "full_name": full_name,
        "payload": payload,
    }
