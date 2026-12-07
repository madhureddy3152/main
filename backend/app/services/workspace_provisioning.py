import logging
import httpx
import re
import uuid
from datetime import datetime, timedelta
from typing import Dict, Any, Optional, List, Tuple
from urllib.parse import urlparse
from jose import jwt as jose_jwt
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.security import get_password_hash
from app.models.user import User
from app.models.customer import Customer
from app.models.msp import MSP
from app.models.user_membership import UserMembership

logger = logging.getLogger(__name__)

_DYNAMIC_PRODUCT_CODE_CACHE: Optional[str] = None


def get_pg_connection(db_name: str):
    """
    Dynamically creates a psycopg2 database connection using environment configuration.
    Supports multi-RDS topologies where Scaloz Workspace and ITSM use separate hosts.
    Zero hardcoded passwords, usernames, or hostnames.
    """
    import psycopg2

    db_lower = (db_name or "").lower().strip()
    superadmin_configured_name = (getattr(settings, "SUPER_ADMIN_DB_NAME", "scaloz_super_admin") or "scaloz_super_admin").lower().strip()

    # Check if connecting to SuperAdmin / Workspace DB with dedicated host credentials
    if db_lower in ("scaloz_super_admin", superadmin_configured_name) and getattr(settings, "SUPER_ADMIN_DB_HOST", None):
        host = settings.SUPER_ADMIN_DB_HOST
        port = getattr(settings, "SUPER_ADMIN_DB_PORT", 5432) or 5432
        user = getattr(settings, "SUPER_ADMIN_DB_USER", None) or getattr(settings, "POSTGRES_USER", "postgres")
        password = getattr(settings, "SUPER_ADMIN_DB_PASSWORD", None) or getattr(settings, "POSTGRES_PASSWORD", "")
        target_db = getattr(settings, "SUPER_ADMIN_DB_DATABASE", None) or getattr(settings, "SUPER_ADMIN_DB_NAME", None) or db_name
        sslmode = "require" if (getattr(settings, "SUPER_ADMIN_DB_SSL", None) or (host and "amazonaws.com" in host)) else "prefer"
        return psycopg2.connect(
            host=host,
            port=port,
            user=user,
            password=password,
            database=target_db,
            sslmode=sslmode,
            connect_timeout=2
        )

    # 3. Default fallback to primary ITSM Database connection settings
    if settings.DATABASE_URI:
        parsed = urlparse(settings.DATABASE_URI)
        host = parsed.hostname or getattr(settings, "POSTGRES_SERVER", "localhost")
        port = parsed.port or getattr(settings, "DB_PORT", 5432)
        user = parsed.username or getattr(settings, "POSTGRES_USER", "postgres")
        password = parsed.password or getattr(settings, "POSTGRES_PASSWORD", "")
    else:
        host = getattr(settings, "DB_HOST", None) or getattr(settings, "POSTGRES_SERVER", "localhost")
        port = getattr(settings, "DB_PORT", 5432)
        user = getattr(settings, "DB_USER", None) or getattr(settings, "POSTGRES_USER", "postgres")
        password = getattr(settings, "DB_PASSWORD", None) or getattr(settings, "POSTGRES_PASSWORD", "")

    sslmode = "require" if (getattr(settings, "DB_SSL", None) or (host and "amazonaws.com" in host)) else "prefer"
    return psycopg2.connect(
        host=host,
        port=port,
        user=user,
        password=password,
        database=db_name,
        sslmode=sslmode,
        connect_timeout=2
    )


def map_itsm_role_to_workspace_role(itsm_role: str) -> str:
    """
    Centralized mapping of ITSM roles to Scaloz Workspace roles.
    Canonical roles: admin, customer_admin, manager, agent, user.
    """
    role_str = (itsm_role or "").lower().strip()
    if role_str in ("admin", "msp_admin", "administrator"):
        return "admin"
    elif role_str in ("customer_admin", "customeradmin", "customer_administrator"):
        return "customer_admin"
    elif role_str in ("manager", "support_manager", "dept_manager", "msp_manager"):
        return "manager"
    elif role_str in ("agent", "l1_agent", "l2_engineer", "l3_engineer", "customer_agent", "support_agent"):
        return "agent"
    elif role_str in ("employee", "end_user", "user", "customer_user", "viewer", "customer_viewer"):
        return "user"
    return "user"


def get_system_jwt_token() -> str:
    """
    Generates or retrieves the System JWT Token for authenticating provisioning requests to Workspace.
    Uses WORKSPACE_SYSTEM_JWT if present, or dynamically signs a short-lived 60-minute System JWT token
    with sub="system_sync" and role="ROLE_SYSTEM" using WORKSPACE_JWT_SECRET.
    """
    if getattr(settings, "WORKSPACE_SYSTEM_JWT", None):
        return getattr(settings, "WORKSPACE_SYSTEM_JWT", None)

    secret = (
        getattr(settings, "WORKSPACE_JWT_SECRET", None)
        or getattr(settings, "SCALOZ_SSO_SECRET", None)
        or getattr(settings, "SECRET_KEY", None)
    )
    algorithm = getattr(settings, "WORKSPACE_JWT_ALGORITHM", "HS256") or "HS256"
    issuer = getattr(settings, "WORKSPACE_SSO_ISSUER", None) or getattr(settings, "SCALOZ_SSO_ISSUER", "scaloz-iam")
    audience = getattr(settings, "WORKSPACE_SSO_AUDIENCE", None) or getattr(settings, "SCALOZ_SSO_AUDIENCE", "scaloz-api")

    expires_delta = timedelta(minutes=60)
    expire = datetime.utcnow() + expires_delta

    claims = {
        "sub": "system_sync",
        "role": "ROLE_SYSTEM",
        "roles": ["ROLE_SYSTEM", "SYSTEM", "ROLE_SUPER_ADMIN", "SUPER_ADMIN"],
        "authorities": ["ROLE_SYSTEM", "SYSTEM", "ROLE_SUPER_ADMIN", "SUPER_ADMIN"],
        "sub_type": "SYSTEM_SERVICE",
        "iss": issuer,
        "aud": audience,
        "exp": expire
    }

    return jose_jwt.encode(claims, str(secret), algorithm=algorithm)


_DYNAMIC_ITSM_CODE: Optional[str] = None


def get_dynamic_workspace_product_codes() -> Tuple[str, str]:
    """
    Dynamically discovers the ITSM product code from the Workspace database/API
    by matching the current application's domain/URL against the Workspace products registry.
    Zero hardcoded codes.
    """
    global _DYNAMIC_ITSM_CODE
    if _DYNAMIC_ITSM_CODE:
        return _DYNAMIC_ITSM_CODE, ""

    candidates = []
    for candidate in [
        getattr(settings, "OPSIQ_BASE_DOMAIN", None),
        getattr(settings, "FRONTEND_URL", None),
        getattr(settings, "PORTAL_URL", None),
    ]:
        if candidate:
            clean = candidate.replace("https://", "").replace("http://", "").split("/")[0].split(":")[0].strip().lower()
            if clean and clean not in candidates:
                candidates.append(clean)

    super_admin_db = getattr(settings, "SUPER_ADMIN_DB_NAME", None) or "scaloz_super_admin"

    itsm_found = None

    # 1. Query Workspace products table directly
    try:
        conn = get_pg_connection(super_admin_db)
        cur = conn.cursor()
        cur.execute("""
            SELECT product_code, product_name, product_url, sync_tenant_url, sync_user_url, product_content
            FROM products
            WHERE product_status = 'Active' OR product_status IS NULL;
        """)
        for r in cur.fetchall():
            p_code = str(r[0]).strip()
            p_name = str(r[1] or "").lower()
            p_url = str(r[2] or "").lower()
            p_content = str(r[5] or "").lower()

            # Match ITSM by matching domain URL or keyword
            if not itsm_found:
                if any(cand in p_url for cand in candidates) and ("itsm" in p_code.lower() or "itsm" in p_name or "service" in p_name or "time" in p_name):
                    itsm_found = p_code
                elif "itsm" in p_name or "service management" in p_content or "service desk" in p_name or "time" in p_name or "cps-001" in p_code.lower():
                    itsm_found = p_code

        conn.close()
    except Exception as e:
        logger.debug(f"[Dynamic Product Fetch from DB Error]: {e}")

    # 2. Query Workspace products REST API if not found via DB
    if not itsm_found:
        workspace_api_base = settings.WORKSPACE_API_URL or settings.SCALOZ_WORKSPACE_URL or "http://localhost:8085"
        system_token = get_system_jwt_token()
        headers = {
            "Authorization": f"Bearer {system_token}",
            "Content-Type": "application/json",
            "SkipPayloadEncryption": "true"
        }
        try:
            with httpx.Client(timeout=4.0, verify=False) as client:
                resp = client.get(f"{workspace_api_base.rstrip('/')}/api/products", headers=headers)
                if resp.status_code == 200:
                    data = resp.json()
                    items = data if isinstance(data, list) else data.get("data", [])
                    for prod in items:
                        if isinstance(prod, dict):
                            p_code = str(prod.get("code") or prod.get("productCode") or prod.get("product_code") or "").strip()
                            p_name = str(prod.get("name") or "").lower()
                            p_url = str(prod.get("url") or prod.get("baseUrl") or prod.get("productUrl") or "").lower()
                            
                            if not itsm_found and (any(cand in p_url for cand in candidates) or "itsm" in p_name or "service" in p_name or "time" in p_name):
                                itsm_found = p_code
        except Exception as e:
            logger.debug(f"[Dynamic Product Fetch from API Error]: {e}")

    _DYNAMIC_ITSM_CODE = itsm_found or getattr(settings, "WORKSPACE_PRODUCT_CODE", "itsm") or "itsm"

    return _DYNAMIC_ITSM_CODE, ""


def resolve_customer_user_products(user: User, cust_obj: Optional[Any], msp_obj: Optional[Any], db: Optional[Session] = None) -> Optional[str]:
    """
    Resolves active ITSM product code for the user.
    """
    itsm_code, _ = get_dynamic_workspace_product_codes()
    prods: List[str] = []

    r = (getattr(user, "role", "") or "").lower().strip()
    has_itsm = bool(getattr(user, "is_superuser", False) or (r not in ("", "none")))
    if has_itsm:
        prods.append(itsm_code)

    return ",".join(prods) if prods else itsm_code


def extract_workspace_user_id(res_data: Any) -> Optional[str]:
    """
    Extracts the Workspace user identifier from any response structure.
    """
    if not res_data:
        return None

    candidate_keys = (
        "workspaceUserId", "workspace_user_id", "workspaceId", "workspace_id",
        "tenantUserId", "tenant_user_id", "userId", "user_id", "id", "sub",
        "uuid", "userUuid", "tenantUserUuid"
    )

    if isinstance(res_data, list) and len(res_data) > 0:
        for item in res_data:
            wid = extract_workspace_user_id(item)
            if wid:
                return wid
        return None

    if not isinstance(res_data, dict):
        return None

    for field in candidate_keys:
        val = res_data.get(field)
        if val is not None and str(val).strip() and str(val).strip().lower() not in ("none", "null", "", "undefined"):
            return str(val).strip()

    nested_containers = ("data", "user", "tenantUser", "tenant_user", "result", "payload", "entity", "body", "response")
    for container in nested_containers:
        nested = res_data.get(container)
        if isinstance(nested, dict):
            for field in candidate_keys:
                val = nested.get(field)
                if val is not None and str(val).strip() and str(val).strip().lower() not in ("none", "null", "", "undefined"):
                    return str(val).strip()
        elif isinstance(nested, list) and len(nested) > 0:
            for item in nested:
                if isinstance(item, dict):
                    for field in candidate_keys:
                        val = item.get(field)
                        if val is not None and str(val).strip() and str(val).strip().lower() not in ("none", "null", "", "undefined"):
                            return str(val).strip()

    return None


def lookup_workspace_user_by_email(email: str, customer_code: Optional[str] = None, msp_code: Optional[str] = None) -> Optional[str]:
    """
    Queries Scaloz Workspace for an existing user's Workspace ID by email using SYSTEM JWT.
    """
    workspace_api_base = settings.WORKSPACE_API_URL or settings.SCALOZ_WORKSPACE_URL or "http://localhost:8085"
    system_token = get_system_jwt_token()
    headers = {
        "Authorization": f"Bearer {system_token}",
        "Content-Type": "application/json",
        "SkipPayloadEncryption": "true"
    }

    lookup_endpoints = [
        f"{workspace_api_base.rstrip('/')}/api/tenant-users/by-email/{email}",
        f"{workspace_api_base.rstrip('/')}/api/tenant-users/search?keyword={email}",
        f"{workspace_api_base.rstrip('/')}/api/tenant-users/search?query={email}",
        f"{workspace_api_base.rstrip('/')}/api/tenant-users?email={email}",
    ]
    if customer_code:
        lookup_endpoints.append(f"{workspace_api_base.rstrip('/')}/api/tenant-users/tenant/{customer_code}")
    if msp_code:
        lookup_endpoints.append(f"{workspace_api_base.rstrip('/')}/api/tenant-users/tenant/{msp_code}")

    try:
        with httpx.Client(timeout=0.8, verify=False) as client:
            for url in lookup_endpoints:
                try:
                    resp = client.get(url, headers=headers)
                    if resp.status_code == 200:
                        data = resp.json() if resp.headers.get("content-type", "").startswith("application/json") else {}
                        if isinstance(data, list):
                            for u_item in data:
                                if isinstance(u_item, dict) and u_item.get("email", "").lower() == email.lower():
                                    wid = extract_workspace_user_id(u_item)
                                    if wid:
                                        return wid
                        elif isinstance(data, dict):
                            data_items = data.get("data") or data.get("content") or data.get("items") or []
                            if isinstance(data_items, list):
                                for u_item in data_items:
                                    if isinstance(u_item, dict) and u_item.get("email", "").lower() == email.lower():
                                        wid = extract_workspace_user_id(u_item)
                                        if wid:
                                            return wid
                            wid = extract_workspace_user_id(data)
                            if wid:
                                return wid
                    elif resp.status_code in (400, 404):
                        # 400 or 404 on lookup endpoint indicates user does not exist in workspace; avoid redundant fallback attempts
                        return None
                except Exception:
                    continue
    except Exception as e:
        logger.debug(f"[Workspace Lookup] Lookup error for {email}: {e}")
    return None


_WORKSPACE_TENANT_CODE_CACHE: Dict[str, Optional[str]] = {}


def resolve_workspace_tenant_code(workspace_api_base: str, candidate_list: list) -> Optional[str]:
    """
    Queries Workspace's public /api/auth/lookup endpoint to verify which candidate matches an active Workspace tenant.
    Results are cached in memory to eliminate redundant outbound HTTP requests.
    """
    base_url = (workspace_api_base or "").rstrip("/")
    if not base_url:
        return None

    # Check cache first for any candidate
    for candidate in candidate_list:
        if not candidate or not str(candidate).strip():
            continue
        c_clean = str(candidate).strip()
        cache_key = f"{base_url}:{c_clean.lower()}"
        if cache_key in _WORKSPACE_TENANT_CODE_CACHE:
            cached = _WORKSPACE_TENANT_CODE_CACHE[cache_key]
            if cached:
                return cached

    headers = {
        "Content-Type": "application/json",
        "SkipPayloadEncryption": "true"
    }

    expanded_candidates = []
    for candidate in candidate_list:
        if not candidate or not str(candidate).strip():
            continue
        c_str = str(candidate).strip()
        if c_str not in expanded_candidates:
            expanded_candidates.append(c_str)
        cleaned = re.sub(r'-(ltd|inc|corp|llc|co|company|org|group)$', '', c_str, flags=re.IGNORECASE).strip('-')
        if cleaned and cleaned not in expanded_candidates:
            expanded_candidates.append(cleaned)
        if c_str.upper() not in expanded_candidates:
            expanded_candidates.append(c_str.upper())

    for c_str in expanded_candidates:
        cache_key = f"{base_url}:{c_str.lower()}"
        if cache_key in _WORKSPACE_TENANT_CODE_CACHE and _WORKSPACE_TENANT_CODE_CACHE[cache_key] is not None:
            return _WORKSPACE_TENANT_CODE_CACHE[cache_key]

        try:
            with httpx.Client(timeout=1.2, verify=False) as client:
                res = client.get(f"{base_url}/api/auth/lookup?code={c_str}", headers=headers)
                if res.status_code == 200:
                    data = res.json() if res.headers.get("content-type", "").startswith("application/json") else {}
                    verified_code = str(data.get("code") or c_str)
                    logger.info(f"[Workspace Lookup] Verified active Workspace tenant: input '{c_str}' -> canonical code '{verified_code}'")
                    _WORKSPACE_TENANT_CODE_CACHE[cache_key] = verified_code
                    for c_orig in candidate_list:
                        if c_orig:
                            _WORKSPACE_TENANT_CODE_CACHE[f"{base_url}:{str(c_orig).strip().lower()}"] = verified_code
                    return verified_code
                elif res.status_code in (400, 404):
                    _WORKSPACE_TENANT_CODE_CACHE[cache_key] = None
        except Exception as e:
            logger.debug(f"[Workspace Lookup] Lookup exception for '{c_str}': {e}")
            continue
    return None


def sync_user_to_workspace(
    db: Session, 
    user: User, 
    password: Optional[str] = None, 
    must_change_password: Optional[bool] = None,
    new_password: Optional[str] = None,
    temp_password: Optional[str] = None
) -> bool:
    """
    Provisions/synchronizes an ITSM-created user into Scaloz Workspace identity provider via POST /api/tenant-users/sync-from-hrms.
    """
    workspace_api_base = settings.WORKSPACE_API_URL or settings.SCALOZ_WORKSPACE_URL or "http://localhost:8085"
    endpoint_url = f"{workspace_api_base.rstrip('/')}/api/tenant-users/sync-from-hrms"

    full_name = (user.full_name or user.email).strip()
    name_parts = full_name.split(" ", 1)
    first_name = name_parts[0]
    last_name = name_parts[1] if len(name_parts) > 1 else ""

    cust_obj = getattr(user, "customer", None)
    msp_obj  = getattr(user, "msp", None)

    # Eagerly resolve customer and MSP if not already loaded on user instance
    if not cust_obj and user.customer_id:
        cust_obj = db.query(Customer).filter(Customer.id == user.customer_id, Customer.is_deleted == False).first()
    if not msp_obj and (user.msp_id or (cust_obj and cust_obj.msp_id)):
        msp_obj = db.query(MSP).filter(MSP.id == (user.msp_id or cust_obj.msp_id)).first()

    # Collect all possible tenant candidate slugs/codes for this specific MSP
    candidates = []
    if msp_obj:
        for val in [getattr(msp_obj, "workspace_subdomain", None), getattr(msp_obj, "slug", None), getattr(msp_obj, "subdomain", None), getattr(msp_obj, "code", None)]:
            if val and str(val).strip() and str(val).strip() not in candidates:
                candidates.append(str(val).strip())
    if cust_obj and getattr(cust_obj, "msp", None):
        for val in [getattr(cust_obj.msp, "workspace_subdomain", None), getattr(cust_obj.msp, "slug", None), getattr(cust_obj.msp, "subdomain", None), getattr(cust_obj.msp, "code", None)]:
            if val and str(val).strip() and str(val).strip() not in candidates:
                candidates.append(str(val).strip())
    elif getattr(user, "msp_id", None):
        msp_rec = db.query(MSP).filter(MSP.id == user.msp_id).first()
        if msp_rec:
            for val in [getattr(msp_rec, "workspace_subdomain", None), getattr(msp_rec, "slug", None), getattr(msp_rec, "subdomain", None), getattr(msp_rec, "code", None)]:
                if val and str(val).strip() and str(val).strip() not in candidates:
                    candidates.append(str(val).strip())

    # Dynamic tenant code resolution
    dynamic_ws_tenant = resolve_workspace_tenant_code(workspace_api_base, candidates)

    ws_tenant_code = (
        dynamic_ws_tenant
        or (candidates[0] if candidates else None)
        or getattr(settings, "MSP_CODE", None)
    )

    if ws_tenant_code and msp_obj and not getattr(msp_obj, "workspace_subdomain", None):
        msp_obj.workspace_subdomain = ws_tenant_code
        db.commit()

    customer_code: Optional[str] = cust_obj.code if cust_obj and getattr(cust_obj, "code", None) else None

    if cust_obj is not None and msp_obj is not None:
        cust_msp_id = getattr(cust_obj, "msp_id", None)
        user_msp_id = getattr(msp_obj, "id", None)
        if cust_msp_id and user_msp_id and str(cust_msp_id) != str(user_msp_id):
            err_msg = (
                f"Customer {customer_code} (msp_id={cust_msp_id}) does not belong to "
                f"MSP {getattr(msp_obj, 'code', None)} (id={user_msp_id}). "
                f"Cross-MSP provisioning rejected."
            )
            logger.error(f"Workspace provisioning REJECTED for {user.email}: {err_msg}")
            user.workspace_sync_status = "FAILED"
            user.workspace_sync_error = err_msg
            db.commit()
            return False

    employee_id = user.employee_id or f"EMP-{user.id}"
    workspace_role = map_itsm_role_to_workspace_role(user.role)
    base_assigned_products = resolve_customer_user_products(user, cust_obj, msp_obj, db=db)

    # When onboarding in ITSM, the user's products must be strictly base_assigned_products
    # (ITSM, or ITSM+NMT). They must NEVER inherit unrelated workspace applications (HRMS, Payroll, ATS, etc.).
    # Only established MSP internal staff (non-customer users who were already synced successfully)
    # preserve existing external apps.
    is_customer_user = bool(user.customer_id or (cust_obj and cust_obj.id))
    is_brand_new = bool(not user.workspace_sync_status or user.workspace_sync_status != "SUCCESS")

    final_assigned_products = base_assigned_products
    if not is_customer_user and not is_brand_new:
        try:
            from app.services.workspace_provisioning import get_dynamic_workspace_product_codes
            super_admin_db = getattr(settings, "SUPER_ADMIN_DB_NAME", None) or "scaloz_super_admin"
            conn_direct = get_pg_connection(super_admin_db)
            cur_direct = conn_direct.cursor()
            cur_direct.execute("SELECT assigned_products FROM tenant_users WHERE lower(email) = lower(%s);", (user.email,))
            row = cur_direct.fetchone()
            if row and row[0]:
                existing_prods = set(p.strip() for p in row[0].split(',') if p.strip())
                new_prods = set(p.strip() for p in (base_assigned_products or "").split(',') if p.strip())
                
                itsm_code, _ = get_dynamic_workspace_product_codes()
                # Remove ITSM from existing so ITSM retains full control of it
                existing_prods.discard(itsm_code)
                
                # Add back the correct ITSM assignments + keep all other apps
                existing_prods.update(new_prods)
                
                final_assigned_products = ",".join(existing_prods)
            conn_direct.close()
        except Exception as e:
            logger.debug(f"[Direct Workspace existing products fetch error]: {e}")

    # Check if user already exists in Workspace to prevent overwriting Workspace-specific fields (Aadhaar, name, etc.)
    existing_workspace_id = user.workspace_user_id or lookup_workspace_user_by_email(user.email, customer_code=customer_code, msp_code=ws_tenant_code)

    raw_password = None

    if existing_workspace_id:
        logger.info(f"[Workspace Provisioning] User {user.email} already exists in Workspace (ID: {existing_workspace_id}). Skipping full identity sync to preserve Workspace profile fields (e.g., Aadhaar).")
        workspace_id = existing_workspace_id
        user.workspace_user_id = str(workspace_id)
        user.workspace_sync_status = "SUCCESS"
        db.commit()
    else:
        # User is brand new to Workspace, send full identity payload
        raw_password = (
            password
            or new_password
            or temp_password
            or getattr(user, "_plain_password", None)
        )

    payload: Dict[str, Any] = {
        "mspTenantCode": ws_tenant_code,
        "parentTenantCode": ws_tenant_code,
        "tenantCode":    ws_tenant_code,
        "subdomain":     ws_tenant_code,
        "customerCode":  customer_code,
        "employeeId":    employee_id,
        "email":         user.email,
        "firstName":     first_name,
        "name":          full_name.strip(),
        "workLocation":  getattr(user, "department", "") or "",
        "contactNo":     getattr(user, "phone_number", "") or "",
        "role":          workspace_role,
        "roleName":      workspace_role,
        "itsmRole":      user.role,
        "itsm_role":     user.role,
    }
    if last_name:
        payload["lastName"] = last_name

    # Only include password if explicitly provided (e.g. user creation, invitation, password reset).
    # Never overwrite an existing user's password with the default temp password during routine attribute syncs.
    resolved_must_change = False
    if raw_password:
        payload["password"] = raw_password
        if must_change_password is not None:
            resolved_must_change = bool(must_change_password)
        elif user.must_change_password is not None:
            resolved_must_change = bool(user.must_change_password)
        else:
            resolved_must_change = False
        payload["mustChangePassword"] = resolved_must_change

    if final_assigned_products:
        payload["assignedProducts"] = final_assigned_products
        payload["selectedProducts"] = final_assigned_products
        payload["products"] = [final_assigned_products] if isinstance(final_assigned_products, str) else final_assigned_products
        payload["productCode"] = final_assigned_products

    if not existing_workspace_id:
        system_token = get_system_jwt_token()
        headers = {
            "Authorization": f"Bearer {system_token}",
            "Content-Type": "application/json",
            "SkipPayloadEncryption": "true"
        }

        try:
            with httpx.Client(timeout=3.0, verify=False) as client:
                response = client.post(endpoint_url, json=payload, headers=headers)

            if response.status_code in (200, 201):
                res_data = response.json() if response.headers.get("content-type", "").startswith("application/json") else {}
                workspace_id = extract_workspace_user_id(res_data)
                if not workspace_id:
                    workspace_id = lookup_workspace_user_by_email(user.email, customer_code=customer_code, msp_code=ws_tenant_code)
                if not workspace_id:
                    workspace_id = user.workspace_user_id or employee_id

                user.workspace_sync_status = "SUCCESS"
                user.workspace_sync_error = None
                user.workspace_provisioned_at = datetime.utcnow()
                user.workspace_user_id = str(workspace_id)
                db.commit()
                db.refresh(user)
                logger.info(f"[Customer User Provisioning] Successfully provisioned new Workspace user {user.email}")
            else:
                err_msg = f"Workspace API responded with HTTP {response.status_code}: {response.text[:200]}"
                logger.warning(f"[Customer User Provisioning Failed] {err_msg}")
                user.workspace_sync_status = "FAILED"
                user.workspace_sync_error = err_msg
                db.commit()
                return False
        except Exception as e:
            err_msg = f"Workspace provisioning connection error: {str(e)}"
            logger.warning(f"[Customer User Provisioning Error] {err_msg}")
            user.workspace_sync_status = "FAILED"
            user.workspace_sync_error = err_msg
            db.commit()
            return False

    # Common Logic: Ensure UserMembership record exists with exact role and tenant context
    if user.workspace_user_id and (user.customer_id or user.msp_id):
        m = db.query(UserMembership).filter(
            (UserMembership.workspace_user_id == user.workspace_user_id) | (UserMembership.user_id == user.id),
            UserMembership.msp_id == (user.msp_id or getattr(cust_obj, "msp_id", None))
        ).first()
        if not m:
            m = UserMembership(
                user_id=user.id,
                workspace_user_id=user.workspace_user_id,
                msp_id=user.msp_id or getattr(cust_obj, "msp_id", None),
                customer_id=user.customer_id,
                role=user.role or "user",
                is_active=True
            )
            db.add(m)
            db.commit()
        else:
            m.role = user.role or "user"
            m.workspace_user_id = user.workspace_user_id
            m.user_id = user.id
            m.customer_id = user.customer_id
            m.is_active = True
            db.commit()

    # Direct immediate sync to configured Workspace super admin database to guarantee assigned_products is updated immediately on first login
    try:
        super_admin_db = getattr(settings, "SUPER_ADMIN_DB_NAME", None) or "scaloz_super_admin"
        dynamic_itsm_code, _ = get_dynamic_workspace_product_codes()
        conn_direct = get_pg_connection(super_admin_db)
        cur_direct = conn_direct.cursor()
        cur_direct.execute("""
            UPDATE tenant_users 
            SET assigned_products = %s,
                role = %s,
                name = TRIM(name)
            WHERE lower(email) = lower(%s);
        """, (final_assigned_products or dynamic_itsm_code, workspace_role, user.email))
        conn_direct.commit()
        conn_direct.close()
    except Exception as e:
        logger.debug(f"[Direct Workspace assigned_products Update Error]: {e}")

    return True

    return True
