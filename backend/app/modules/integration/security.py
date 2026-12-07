import time
import secrets
import logging
import hmac
import hashlib
from typing import Dict, List, Optional, Tuple, Any
from uuid import UUID
from datetime import datetime, timedelta
from collections import defaultdict
from jose import jwt, JWTError

from app.core.config import settings
from app.core.security import pwd_context

logger = logging.getLogger("integration_security")

SCOPE_INCIDENTS_CREATE = "incidents:create"
SCOPE_INCIDENTS_READ = "incidents:read"
SCOPE_INCIDENTS_UPDATE = "incidents:update"
SCOPE_INCIDENTS_COMMENTS_CREATE = "incidents:comments:create"
SCOPE_INTEGRATIONS_EVENTS_READ = "integrations:events:read"
SCOPE_INTEGRATIONS_HEALTH_READ = "integrations:health:read"

SUPPORTED_SCOPES = [
    SCOPE_INCIDENTS_CREATE,
    SCOPE_INCIDENTS_READ,
    SCOPE_INCIDENTS_UPDATE,
    SCOPE_INCIDENTS_COMMENTS_CREATE,
    SCOPE_INTEGRATIONS_EVENTS_READ,
    SCOPE_INTEGRATIONS_HEALTH_READ,
    "*"
]

# In-memory sliding window rate limiter: credential_id -> list of timestamps
_RATE_LIMIT_CACHE: Dict[str, List[float]] = defaultdict(list)

SENSITIVE_HEADER_KEYS = {
    "authorization",
    "x-api-key",
    "x-itsm-api-key",
    "x-webhook-secret",
    "cookie",
    "set-cookie",
    "token",
    "secret"
}


def generate_api_key(prefix_length: int = 8) -> Tuple[str, str, str]:
    """
    Generates a cryptographically secure, high-entropy machine API key.
    Returns:
      (raw_api_key, key_prefix, hashed_secret)
    Example:
      raw_api_key: 'itsm_live_a1b2c3d4_k8s7d6f5g4h3j2k1l0'
      key_prefix: 'itsm_live_a1b2c3d4'
      hashed_secret: bcrypt hash of raw_api_key
    """
    random_prefix = secrets.token_hex(prefix_length // 2)
    random_secret = secrets.token_urlsafe(32)
    key_prefix = f"itsm_live_{random_prefix}"
    raw_api_key = f"{key_prefix}_{random_secret}"
    hashed_secret = pwd_context.hash(raw_api_key)
    return raw_api_key, key_prefix, hashed_secret


def verify_api_key(raw_api_key: str, hashed_secret: str) -> bool:
    """Safely verifies a candidate raw key against the stored bcrypt hash."""
    if not raw_api_key or not hashed_secret:
        return False
    try:
        return pwd_context.verify(raw_api_key, hashed_secret)
    except Exception as e:
        logger.warning(f"Error during API key verification: {e}")
        return False


def extract_key_prefix(raw_api_key: Optional[str]) -> Optional[str]:
    """
    Extracts the key prefix to allow fast O(1) indexed database lookups.
    Example: 'itsm_live_a1b2c3d4_xyz' -> 'itsm_live_a1b2c3d4'
    """
    if not raw_api_key:
        return None
    cleaned = raw_api_key.strip()
    if cleaned.lower().startswith("bearer "):
        cleaned = cleaned[7:].strip()
    
    parts = cleaned.split("_")
    # Format: itsm_live_<prefix>_<secret>
    if len(parts) >= 4 and parts[0] == "itsm" and parts[1] == "live":
        return f"itsm_live_{parts[2]}"
    elif len(parts) >= 2 and parts[0] == "itsm":
        return f"itsm_{parts[1]}"
    return None


def has_scope(granted_scopes: Optional[List[str]], required_scope: str) -> bool:
    """
    Checks if a credential has permission for the required scope.
    Supports wildcards:
      - '*' grants all scopes
      - 'incidents:*' grants 'incidents:create', 'incidents:read', etc.
    """
    if not granted_scopes:
        return False

    req_scope_clean = required_scope.lower().strip()

    for scope in granted_scopes:
        scope_clean = str(scope).lower().strip()
        if scope_clean == "*":
            return True
        if scope_clean == req_scope_clean:
            return True
        if scope_clean.endswith(":*"):
            base_category = scope_clean[:-2]
            if req_scope_clean.startswith(f"{base_category}:"):
                return True

    return False


def sanitize_headers(headers: Any) -> Dict[str, str]:
    """
    Redacts sensitive authorization tokens and cookies from headers dictionary
    before writing to audit logs or error responses.
    """
    sanitized: Dict[str, str] = {}
    if not headers:
        return sanitized

    header_dict = dict(headers) if hasattr(headers, "items") else {}
    for k, v in header_dict.items():
        k_str = str(k).lower()
        if k_str in SENSITIVE_HEADER_KEYS:
            sanitized[str(k)] = "[REDACTED]"
        else:
            sanitized[str(k)] = str(v)[:250]  # truncate long header values

    return sanitized


def check_rate_limit(credential_id: UUID, limit_per_minute: int = 120) -> bool:
    """
    In-memory 60-second sliding window rate limiter per credential.
    Returns True if allowed, False if rate limit exceeded.
    """
    if limit_per_minute <= 0:
        return True

    now = time.time()
    cutoff = now - 60.0
    key_str = str(credential_id)

    timestamps = _RATE_LIMIT_CACHE[key_str]
    # Prune timestamps older than 60 seconds
    _RATE_LIMIT_CACHE[key_str] = [t for t in timestamps if t > cutoff]

    if len(_RATE_LIMIT_CACHE[key_str]) >= limit_per_minute:
        return False

    _RATE_LIMIT_CACHE[key_str].append(now)
    return True


# ==============================================================================
# OAUTH2 CLIENT CREDENTIALS TOKEN ENGINE
# ==============================================================================

def generate_oauth2_token(
    client_id: str,
    integration_id: UUID,
    scopes: List[str],
    expires_in_seconds: int = 3600,
    msp_id: Optional[UUID] = None,
    customer_id: Optional[UUID] = None
) -> Tuple[str, int, str]:
    """
    Issues a short-lived, signed JWT access token bound to one specific integration and scopes.
    Returns: (access_token, expires_in, scope_string)
    """
    now_ts = int(time.time())
    expire_ts = now_ts + expires_in_seconds
    scope_str = " ".join(scopes)

    claims = {
        "sub": client_id,
        "integration_id": str(integration_id),
        "scopes": scopes,
        "token_use": "machine_integration",
        "msp_id": str(msp_id) if msp_id else None,
        "customer_id": str(customer_id) if customer_id else None,
        "iat": now_ts,
        "exp": expire_ts,
    }

    access_token = jwt.encode(claims, settings.SECRET_KEY, algorithm=settings.ALGORITHM)
    return access_token, expires_in_seconds, scope_str


def verify_oauth2_token(token_str: str) -> Optional[Dict[str, Any]]:
    """
    Verifies and decodes a short-lived machine OAuth2 JWT token.
    Ensures correct signature, token_use, and expiration.
    """
    if not token_str:
        return None
    try:
        payload = jwt.decode(token_str, settings.SECRET_KEY, algorithms=[settings.ALGORITHM])
        if payload.get("token_use") != "machine_integration":
            logger.warning("JWT rejected: token_use is not 'machine_integration'.")
            return None
        return payload
    except JWTError as e:
        logger.warning(f"OAuth2 JWT validation error: {e}")
        return None


# ==============================================================================
# INBOUND HMAC-SHA256 SIGNATURE VERIFICATION
# ==============================================================================

def verify_inbound_hmac(
    request_headers: Dict[str, Any],
    body_bytes: bytes,
    hmac_config: Optional[Dict[str, Any]]
) -> Tuple[bool, Optional[str]]:
    """
    Cryptographically verifies the inbound request payload against a configured HMAC secret.
    Includes replay attack protection by validating the request timestamp header.
    Returns: (is_valid, error_reason)
    """
    if not hmac_config or not hmac_config.get("enabled"):
        # HMAC verification not enabled for this integration
        return True, None

    secret = hmac_config.get("secret")
    if not secret:
        return False, "Integration configuration error: HMAC is enabled but no secret is configured."

    # Look up headers case-insensitively
    headers_lower = {str(k).lower(): str(v) for k, v in request_headers.items()}

    sig_header_name = hmac_config.get("header_name", "X-ITSM-Signature").lower()
    candidate_sig = headers_lower.get(sig_header_name)

    # Fallback common signature headers
    if not candidate_sig:
        for fallback in ["x-itsm-signature", "x-signature", "x-hub-signature-256", "x-signature-sha256"]:
            if fallback in headers_lower:
                candidate_sig = headers_lower[fallback]
                break

    if not candidate_sig:
        return False, f"Missing required HMAC signature header '{hmac_config.get('header_name', 'X-ITSM-Signature')}'."

    # Timestamp verification for replay protection
    ts_header_name = hmac_config.get("timestamp_header", "X-ITSM-Timestamp").lower()
    candidate_ts = headers_lower.get(ts_header_name)
    if not candidate_ts:
        for fallback in ["x-itsm-timestamp", "x-timestamp", "date"]:
            if fallback in headers_lower:
                candidate_ts = headers_lower[fallback]
                break

    tolerance = int(hmac_config.get("tolerance_seconds", 300))
    if candidate_ts:
        try:
            # Check if timestamp is epoch or ISO 8601
            if candidate_ts.isdigit():
                req_time = float(candidate_ts)
            else:
                from dateutil import parser
                req_time = parser.parse(candidate_ts).timestamp()
            
            now_epoch = time.time()
            if abs(now_epoch - req_time) > tolerance:
                return False, f"Request timestamp expired or replay detected. Drift exceeds {tolerance}s tolerance."
        except Exception as e:
            logger.warning(f"Failed to parse HMAC timestamp header '{candidate_ts}': {e}")
            return False, "Invalid timestamp format in HMAC verification header."

    # Normalize candidate signature (strip 'sha256=' prefix if sent)
    clean_sig = candidate_sig.strip()
    if clean_sig.lower().startswith("sha256="):
        clean_sig = clean_sig[7:].strip()
    elif clean_sig.lower().startswith("sha1="):
        clean_sig = clean_sig[5:].strip()

    # Compute expected signature
    mac = hmac.new(secret.encode("utf-8"), msg=body_bytes, digestmod=hashlib.sha256)
    expected_hex = mac.hexdigest()

    if not hmac.compare_digest(clean_sig.lower(), expected_hex.lower()):
        return False, "Invalid HMAC signature. Payload has been tampered with or secret is incorrect."

    return True, None

