import re
import secrets
import hashlib
import logging
from typing import Optional, List, Dict, Any, Tuple
from datetime import datetime, timedelta
from fastapi import APIRouter, Depends, HTTPException, status, Request
from fastapi.security import OAuth2PasswordRequestForm
from pydantic import BaseModel
from sqlalchemy import or_, and_, func
from sqlalchemy.orm import Session
from app.api.deps import get_db, get_current_active_user

logger = logging.getLogger(__name__)
from app.core.config import settings
from app.core.security import create_access_token, verify_password, get_password_hash
from app.models.user import User
from app.models.audit_log import AuditLog
from app.models.password_reset import PasswordResetToken
from app.modules.auth.schemas import (
    Token, UserCreate, UserUpdate, UserResponse, ChangePasswordRequest, PreferencesUpdate,
    ForgotPasswordRequest, ResetPasswordRequest, ValidateTokenResponse
)
from app.services.email_service import email_service

from app.modules.auth.sso import verify_scaloz_workspace_token
from app.models.user_membership import UserMembership
from app.models.msp import MSP
from app.models.deleted_user_registry import DeletedUserRegistry

router = APIRouter()

class SSOLoginRequest(BaseModel):
    token: str

PUBLIC_EMAIL_DOMAINS = {
    "gmail.com", "yahoo.com", "outlook.com", "hotmail.com", "icloud.com", 
    "protonmail.com", "mail.com", "scaloz.com", "opsiq.com",
    "spam4.me", "guerrillamail.com", "guerrillamailblock.com", "sharklasers.com", 
    "grr.la", "inbox.test", "tempmail.com", "dispostable.com", "mailinator.com", 
    "10minutemail.com", "yopmail.com", "example.com", "test.com", "testmail.com",
    "throwawaymail.com", "getairmail.com", "maildrop.cc", "10minutemail.net"
}

_TENANT_NAME_CACHE: dict[str, Optional[str]] = {}


def _is_placeholder_msp_name(msp: Optional[MSP]) -> bool:
    """Returns True when MSP.name appears auto-generated from code/slug instead of a real tenant name."""
    if not msp:
        return True
    name_clean = (getattr(msp, "name", None) or "").strip().lower()
    if not name_clean or name_clean in ("msp", "test msp"):
        return True
    candidates = {
        (getattr(msp, "code", None) or "").strip().lower(),
        (getattr(msp, "slug", None) or "").strip().lower(),
        (getattr(msp, "subdomain", None) or "").strip().lower(),
        (getattr(msp, "workspace_subdomain", None) or "").strip().lower(),
    }
    candidates.discard("")
    expanded = set(candidates)
    for c in list(candidates):
        expanded.add(c.replace("-", " ").replace("_", " ").strip())
    for c in list(expanded):
        if name_clean == c or name_clean == f"{c} msp":
            return True
    return False


def _lookup_workspace_tenant_name(candidates: list[str], fallback_email: Optional[str] = None) -> Optional[str]:
    """Looks up real tenant_name from scaloz_super_admin.tenants with an in-memory cache."""
    import os
    if os.environ.get("TESTING") == "1":
        return None
    clean_cands = []
    for c in candidates:
        s = (c or "").strip().lower()
        if s and s not in clean_cands:
            clean_cands.append(s)
    email_clean = (fallback_email or "").strip().lower()
    cache_key = "|".join(clean_cands) + f"::{email_clean}"
    if cache_key in _TENANT_NAME_CACHE:
        return _TENANT_NAME_CACHE[cache_key]

    resolved_name: Optional[str] = None
    try:
        from app.services.workspace_provisioning import get_pg_connection
        super_admin_db = getattr(settings, "SUPER_ADMIN_DB_NAME", None) or "scaloz_super_admin"
        conn = get_pg_connection(super_admin_db)
        cur = conn.cursor()
        name_cands = [c.replace("-", " ").replace("_", " ").strip() for c in clean_cands]
        cur.execute(
            """
            SELECT tenant_name
            FROM tenants
            WHERE (cardinality(%s::text[]) > 0 AND (lower(tenant_code) = ANY(%s) OR lower(tenant_name) = ANY(%s)))
               OR (%s != '' AND (lower(admin_email) = %s OR lower(company_email) = %s))
            LIMIT 1;
            """,
            (clean_cands, clean_cands, name_cands, email_clean, email_clean, email_clean),
        )
        row = cur.fetchone()
        conn.close()
        if row and row[0] and str(row[0]).strip():
            resolved_name = str(row[0]).strip()
    except Exception:
        resolved_name = None

    _TENANT_NAME_CACHE[cache_key] = resolved_name
    return resolved_name


def _resolve_or_create_msp(db: Session, tenant_hint: Optional[str], fallback_email: Optional[str] = None, company_name: Optional[str] = None) -> Optional[MSP]:
    """
    Robustly resolves or provisions an MSP record matching any format (e.g. apex-innovations, apexinnovations, apex_innovations).
    Prevents cross-tenant contamination by prioritizing explicit tenant hints over email domain heuristics.
    """
    import re
    clean_tenant = str(tenant_hint or "").strip()
    compact = clean_tenant.replace("-", "").replace("_", "").lower() if clean_tenant else ""
    with_hyphen = clean_tenant.replace("_", "-").lower() if clean_tenant else ""
    with_underscore = clean_tenant.replace("-", "_").lower() if clean_tenant else ""
    
    email_domain = fallback_email.split("@")[1].strip().lower() if (fallback_email and "@" in fallback_email) else ""
    is_public_domain = email_domain in PUBLIC_EMAIL_DOMAINS
    domain_prefix = email_domain.split(".")[0] if (email_domain and not is_public_domain) else ""

    def _sync_real_msp_name(msp_obj: Optional[MSP]) -> Optional[MSP]:
        if not msp_obj:
            return None
        candidate_name = (company_name or "").strip()
        if not candidate_name and _is_placeholder_msp_name(msp_obj):
            candidate_name = _lookup_workspace_tenant_name(
                [
                    clean_tenant, compact, with_hyphen, with_underscore,
                    getattr(msp_obj, "code", "") or "",
                    getattr(msp_obj, "slug", "") or "",
                    getattr(msp_obj, "subdomain", "") or "",
                    domain_prefix,
                ],
                fallback_email=fallback_email,
            ) or ""
        if candidate_name and _is_placeholder_msp_name(msp_obj):
            msp_obj.name = candidate_name
            try:
                db.add(msp_obj)
                db.commit()
                db.refresh(msp_obj)
            except Exception:
                db.rollback()
        return msp_obj
    
    # 0. If user already exists in database with this email and has an associated active MSP, check if it matches the tenant hint
    if fallback_email and "@" in fallback_email:
        existing_user = db.query(User).filter(
            User.email.ilike(fallback_email),
            User.is_deleted == False,
            User.is_active == True,
            User.msp_id.isnot(None)
        ).first()
        if existing_user and existing_user.msp_id:
            user_msp = db.query(MSP).filter(MSP.id == existing_user.msp_id, MSP.status == "active").first()
            if user_msp:
                if clean_tenant:
                    slug_match = (
                        (user_msp.slug and user_msp.slug.lower() in (clean_tenant.lower(), compact, with_hyphen, with_underscore)) or
                        (user_msp.code and user_msp.code.lower() in (clean_tenant.lower(), compact, with_underscore)) or
                        (user_msp.subdomain and user_msp.subdomain.lower() in (clean_tenant.lower(), compact)) or
                        (user_msp.name and user_msp.name.lower() == clean_tenant.lower())
                    )
                    if slug_match:
                        return _sync_real_msp_name(user_msp)
                else:
                    return _sync_real_msp_name(user_msp)

    # 1. Search existing MSP strictly by exact identifier match (slug, subdomain, code, exact name)
    if clean_tenant:
        exact_filters = [
            MSP.slug.ilike(clean_tenant),
            MSP.slug.ilike(compact),
            MSP.slug.ilike(with_hyphen),
            MSP.slug.ilike(with_underscore),
            MSP.subdomain.ilike(clean_tenant),
            MSP.subdomain.ilike(compact),
            MSP.workspace_subdomain.ilike(clean_tenant),
            MSP.workspace_subdomain.ilike(compact),
            MSP.code.ilike(clean_tenant),
            MSP.code.ilike(compact),
            MSP.code.ilike(with_underscore),
            MSP.name.ilike(clean_tenant),
        ]
        msp = db.query(MSP).filter(or_(*exact_filters), MSP.status == "active").first()
        if msp:
            return _sync_real_msp_name(msp)
        msp_any = db.query(MSP).filter(or_(*exact_filters)).first()
        if msp_any:
            return _sync_real_msp_name(msp_any)

        # Fallback to name containing compact ONLY if no exact identifier matched and string is not overly generic
        if len(compact) > 4 and compact not in ("admin", "portal", "cloud", "system", "test", "scaloz", "xevyte"):
            msp_fuzzy = db.query(MSP).filter(MSP.name.ilike(f"%{compact}%"), MSP.status == "active").first()
            if msp_fuzzy:
                return _sync_real_msp_name(msp_fuzzy)

    # Only if NO clean_tenant hint is provided, search by company email domain (corporate domain)
    elif email_domain and not is_public_domain and domain_prefix:
        domain_filters = [
            MSP.domain.ilike(email_domain),
            MSP.slug.ilike(domain_prefix),
            MSP.code.ilike(domain_prefix)
        ]
        msp = db.query(MSP).filter(or_(*domain_filters), MSP.status == "active").first()
        if msp:
            return _sync_real_msp_name(msp)
        msp_any = db.query(MSP).filter(or_(*domain_filters)).first()
        if msp_any:
            return _sync_real_msp_name(msp_any)

    # 2. If not found and tenant hint is provided, create new MSP safely
    if not clean_tenant and not domain_prefix:
        return None

    base_slug = clean_tenant or domain_prefix or "msp"
    clean_slug = re.sub(r'[^a-zA-Z0-9]+', '-', base_slug.lower()).strip('-')
    clean_code = re.sub(r'[^a-zA-Z0-9]+', '_', base_slug.upper()).strip('_')
    looked_up_name = _lookup_workspace_tenant_name([clean_tenant, compact, with_hyphen, with_underscore, clean_code, clean_slug, domain_prefix], fallback_email=fallback_email) if not company_name else None
    comp_name = (company_name or "").strip() or looked_up_name or f"{clean_slug.replace('-', ' ').title()} MSP"
    domain_val = f"{clean_slug}.com" if is_public_domain else (email_domain or f"{clean_slug}.com")

    try:
        new_msp = MSP(
            name=comp_name,
            code=clean_code,
            slug=clean_slug,
            subdomain=clean_slug,
            workspace_subdomain=clean_slug,
            domain=domain_val,
            status="active"
        )
        db.add(new_msp)
        db.commit()
        db.refresh(new_msp)
        return new_msp
    except Exception as e:
        db.rollback()
        return db.query(MSP).filter(
            or_(
                MSP.slug.ilike(clean_slug),
                MSP.code.ilike(clean_code),
                MSP.domain.ilike(domain_val),
                MSP.name.ilike(comp_name)
            )
        ).first()


def normalize_itsm_role(role_val: Optional[str], customer_id: Optional[Any] = None) -> Optional[str]:
    """
    Normalizes an ITSM role string into standard roles:
    - 'admin' (or 'customer_admin' if customer-scoped)
    - 'manager' (or 'incident_manager')
    - 'agent' (or custom 'incident_agent_*' / tier identifier)
    - 'employee' (default fallback for hidden Problem roles and any unrecognized/issue role)
    Returns None if role_val is empty, None, or 'none'.
    """
    if not role_val:
        return None
    r = str(role_val).strip().lower()
    if r in ("", "none", "null", "disabled", "false"):
        return None

    # 1. Admin roles
    if r in (
        "itsm admin", "itsm_admin", "admin", "administrator", "msp_admin",
        "super_admin", "superadmin", "platform_admin", "customer_admin",
        "customer admin", "customeradmin", "customer_administrator", "tenant_admin"
    ):
        return "customer_admin" if customer_id else "admin"

    # 2. Manager roles (MUST NEVER be converted to employee)
    if r in ("itsm manager", "itsm_manager", "manager", "support_manager", "dept_manager", "msp_manager"):
        return "manager"
    if r in ("incident_manager", "incident manager", "incidentmanager"):
        return "incident_manager"

    # 3. Agent roles (preserve incident_agent_<level> dynamic support tiers)
    if r in (
        "itsm agent", "itsm_agent", "agent", "customer_agent", "l1_agent",
        "l2_engineer", "l3_engineer", "technician", "support_agent", "servicedesk"
    ):
        return "agent"
    if (
        r.startswith("incident_agent_")
        or r in (
            "incident_agent", "incidentagent", "incident agent",
            "l1", "l2", "l3", "l1agent", "l2engineer", "l3engineer",
            "agentl1", "agentl2", "agentl3", "agent_l1", "agent_l2", "agent_l3"
        )
    ):
        return r

    # 4. Employee roles, hidden Problem roles, and fallback for any unrecognized/issue role
    return "employee"


def resolve_itsm_role_and_access(
    db: Session,
    user: Optional[User],
    membership: Optional[UserMembership],
    workspace_user_id: str,
    raw_payload: Dict[str, Any],
    canonical_email: str,
    msp_record: Optional[Any],
    customer_id: Optional[str],
    msp_id: Optional[str],
    assigned_prod_set: set,
    tenant_has_itsm: bool,
    itsm_keywords: tuple,
) -> Tuple[Optional[str], bool]:
    """
    Independently resolves ITSM access and ITSM role for the user.
    Maintains strict application-level isolation: NMT access/role NEVER affects ITSM.
    """
    # 1. Check explicit ITSM role in token claims
    token_itsm_role = (
        raw_payload.get("itsm_role") or 
        raw_payload.get("itsmRole") or 
        raw_payload.get("itsm_access_role")
    )
    if not token_itsm_role and isinstance(raw_payload.get("roles"), dict):
        token_itsm_role = raw_payload.get("roles", {}).get("itsm")

    # 2. Check ITSM database authority (membership, user)
    # The ITSM database is the authority for operational roles (e.g. Agent, Manager, Admin)
    # over generic Workspace-wide roles (which are often just 'Employee')
    db_membership_role = membership.role if (membership and membership.role) else None
    db_user_role = user.role if (user and user.role) else None

    # 3. Check generic payload role
    payload_role = raw_payload.get("role") or raw_payload.get("roles") or raw_payload.get("workspace_role")
    if isinstance(payload_role, list):
        payload_role = payload_role[0] if payload_role else None

    # Priority of ITSM role:
    # 1) Explicit token ITSM role (itsm_role claim)
    # 2) ITSM UserMembership role
    # 3) ITSM User record role
    # 4) Token payload generic role
    raw_role = token_itsm_role or db_membership_role or db_user_role or payload_role
    candidate_role = normalize_itsm_role(raw_role, customer_id=customer_id)

    # Check if the user is an administrator via multiple dynamic indicators:
    claim_admin = bool(
        raw_payload.get("is_tenant_admin")
        or raw_payload.get("isTenantAdmin")
        or raw_payload.get("isAdmin")
        or raw_payload.get("is_admin")
        or raw_payload.get("is_sub_admin")
        or raw_payload.get("isSubAdmin")
        or (str(payload_role or "").lower() in ("admin", "administrator", "tenant_admin", "msp_admin", "owner", "superadmin"))
    )

    is_tenant_owner_email = False
    if canonical_email:
        clean_c_email = canonical_email.strip().lower()
        if clean_c_email.startswith("admin@"):
            is_tenant_owner_email = True
        elif msp_record and getattr(msp_record, "admin_email", None) and str(msp_record.admin_email).strip().lower() == clean_c_email:
            is_tenant_owner_email = True
        else:
            try:
                from app.services.workspace_provisioning import get_pg_connection
                super_admin_db = getattr(settings, "SUPER_ADMIN_DB_NAME", None) or "scaloz_super_admin"
                conn_ws = get_pg_connection(super_admin_db)
                cur_ws = conn_ws.cursor()
                cur_ws.execute("""
                    SELECT id FROM tenants 
                    WHERE lower(admin_email) = lower(%s) 
                       OR lower(company_email) = lower(%s)
                    LIMIT 1;
                """, (clean_c_email, clean_c_email))
                if cur_ws.fetchone():
                    is_tenant_owner_email = True
                else:
                    cur_ws.execute("""
                        SELECT role FROM tenant_users 
                        WHERE lower(email) = lower(%s) 
                        LIMIT 1;
                    """, (clean_c_email,))
                    tu_row = cur_ws.fetchone()
                    if tu_row and str(tu_row[0] or "").lower() in ("admin", "tenant_admin", "owner", "administrator", "msp_admin"):
                        is_tenant_owner_email = True
                conn_ws.close()
            except Exception:
                pass

    is_cust_admin_email = False
    if customer_id and canonical_email:
        clean_c_email = canonical_email.strip().lower()
        from app.models.customer import Customer
        cust_check = db.query(Customer).filter(Customer.id == customer_id, Customer.is_deleted == False).first()
        if cust_check:
            if cust_check.contact_email and cust_check.contact_email.strip().lower() == clean_c_email:
                is_cust_admin_email = True
            elif getattr(cust_check, "admin_email", None) and str(cust_check.admin_email).strip().lower() == clean_c_email:
                is_cust_admin_email = True

    # Determine if user is considered an admin user in ITSM
    is_admin_user = bool(
        (user and user.is_superuser)
        or (db_membership_role and db_membership_role in ("admin", "customer_admin"))
        or (db_user_role and db_user_role in ("admin", "customer_admin"))
        or (token_itsm_role and token_itsm_role in ("admin", "customer_admin"))
        or (candidate_role and candidate_role in ("admin", "customer_admin"))
        or claim_admin
        or is_tenant_owner_email
        or is_cust_admin_email
    )

    # 4. Check ITSM application access independently
    token_claims_itsm = any(any(k in p for k in itsm_keywords) for p in assigned_prod_set) if assigned_prod_set else False
    has_explicit_access_claim = bool(raw_payload.get("has_itsm_access") or raw_payload.get("has_itsm"))

    has_itsm_access = bool(
        (user and user.is_superuser)
        or has_explicit_access_claim
        or token_claims_itsm
        or (db_membership_role and str(db_membership_role).lower() not in ("", "none", "null", "disabled"))
        or (db_user_role and str(db_user_role).lower() not in ("", "none", "null", "disabled"))
        or (is_admin_user and tenant_has_itsm)
        or (tenant_has_itsm and not assigned_prod_set)
    )

    if not has_itsm_access:
        return None, False

    # If user has ITSM access, finalize the ITSM role:
    if is_admin_user:
        target_admin_role = "customer_admin" if customer_id else "admin"
        if not candidate_role or candidate_role in ("employee", "user", "end_user", "viewer"):
            candidate_role = target_admin_role
    elif not candidate_role:
        candidate_role = "employee"

    return candidate_role, True


@router.post("/sso/login")
def sso_login(
    payload: SSOLoginRequest,
    request: Request,
    db: Session = Depends(get_db)
):
    """
    Consumes a Scaloz Workspace SSO token, verifies signature and claims,
    resolves/provisions local User & UserMembership, and returns an ITSM session JWT with role & tenant context.
    """
    sso_data = verify_scaloz_workspace_token(payload.token)
    workspace_user_id = str(sso_data["workspace_user_id"])
    raw_payload = sso_data.get("payload", {})
    raw_email = sso_data.get("raw_email") or sso_data.get("email") or ""
    clean_email = sso_data.get("email") or ""
    full_name = sso_data.get("full_name") or clean_email or raw_email

    # Build exhaustive list of candidate email variations to match existing users
    candidate_emails = set()
    for em_cand in [
        clean_email,
        raw_email,
        raw_payload.get("email"),
        raw_payload.get("username"),
        raw_payload.get("preferred_username"),
        raw_payload.get("sub") if "@" in str(raw_payload.get("sub", "")) else None,
    ]:
        if em_cand and isinstance(em_cand, str):
            c_str = em_cand.strip().lower()
            if "@workspace.scaloz.com" in c_str:
                prefix = c_str.split("@workspace.scaloz.com")[0]
                if "@" in prefix:
                    candidate_emails.add(prefix)
            candidate_emails.add(c_str)

    # Canonical email to use for this user
    canonical_email = clean_email
    if not canonical_email or "@workspace.scaloz.com" in canonical_email.lower():
        # Pick first clean candidate without @workspace.scaloz.com
        for c in candidate_emails:
            if "@workspace.scaloz.com" not in c and "@" in c:
                canonical_email = c
                break
    if not canonical_email:
        canonical_email = raw_email or f"{workspace_user_id}@workspace.scaloz.com"

    # 1. Resolve role from JWT payload if provided
    payload_role = raw_payload.get("role") or raw_payload.get("roles") or raw_payload.get("workspace_role")
    if isinstance(payload_role, list):
        payload_role = payload_role[0] if payload_role else None

    # 1. Resolve Tenant context & MSP from token claims FIRST, with fallback to request headers/subdomain
    header_tenant = (
        request.headers.get("x-tenant-slug") or
        request.headers.get("x-tenant-code") or
        request.headers.get("x-tenant")
    )
    if not header_tenant:
        host_header = request.headers.get("x-forwarded-host") or request.headers.get("host") or ""
        origin_header = request.headers.get("origin") or request.headers.get("referer") or ""
        for h in [host_header, origin_header]:
            if h:
                import urllib.parse
                h_clean = urllib.parse.urlparse(h).netloc if "://" in h else h.split(":")[0]
                parts = h_clean.split(".")
                if len(parts) >= 3 and parts[0].lower() not in ("www", "api", "app", "portal", "admin", "localhost", "127"):
                    header_tenant = parts[0].lower()
                    break

    tenant_claim = (
        raw_payload.get("tenant") or 
        raw_payload.get("company_slug") or 
        raw_payload.get("workspace_subdomain") or 
        raw_payload.get("tenant_slug") or
        raw_payload.get("tenantCode") or
        raw_payload.get("tenant_code") or
        raw_payload.get("tenantId") or
        raw_payload.get("msp_code") or
        raw_payload.get("mspCode") or
        header_tenant
    )
    comp_name_claim = (
        raw_payload.get("company_name")
        or raw_payload.get("companyName")
        or raw_payload.get("tenant_name")
        or raw_payload.get("tenantName")
        or raw_payload.get("organization_name")
        or raw_payload.get("org_name")
        or raw_payload.get("workspace_name")
        or raw_payload.get("msp_name")
    )
    msp_record = _resolve_or_create_msp(db, tenant_hint=tenant_claim, fallback_email=canonical_email, company_name=comp_name_claim)
    msp_id = str(msp_record.id) if msp_record else None
    customer_id = None

    # 2. Check Customer table by token customer claims (strictly within this MSP if msp_id resolved)
    from app.models.customer import Customer
    cust_hints = [
        raw_payload.get("customerCode"),
        raw_payload.get("customer_code"),
        raw_payload.get("customer_slug"),
        raw_payload.get("customerSlug"),
        raw_payload.get("customer"),
        raw_payload.get("organization"),
        raw_payload.get("org"),
        raw_payload.get("client")
    ]
    for ch in cust_hints:
        if not customer_id and ch and str(ch).strip():
            c_val = str(ch).strip()
            cust_q = db.query(Customer).filter(
                or_(
                    Customer.code.ilike(c_val),
                    Customer.slug.ilike(c_val),
                    Customer.name.ilike(c_val)
                ),
                Customer.is_deleted == False
            )
            if msp_id:
                cust_match = cust_q.filter(Customer.msp_id == msp_id).first()
            else:
                cust_match = cust_q.first()
            if cust_match:
                customer_id = str(cust_match.id)
                if not msp_id and cust_match.msp_id:
                    msp_id = str(cust_match.msp_id)
                break

    # If customer_id still not resolved, check Customer by contact_email or company domain (strictly within this MSP)
    if not customer_id and canonical_email:
        email_dom = canonical_email.split("@")[1].strip().lower() if "@" in canonical_email else ""
        cust_filters = [Customer.contact_email.ilike(canonical_email)]
        if email_dom and email_dom not in PUBLIC_EMAIL_DOMAINS:
            cust_filters.append(Customer.domain.ilike(email_dom))
        
        cust_q = db.query(Customer).filter(or_(*cust_filters), Customer.is_deleted == False)
        if msp_id:
            cust_match = cust_q.filter(Customer.msp_id == msp_id).first()
        else:
            cust_match = cust_q.first()
        if cust_match:
            customer_id = str(cust_match.id)
            if not msp_id and cust_match.msp_id:
                msp_id = str(cust_match.msp_id)

    # 2.5 Resolve existing active User from ITSM database scoped strictly to this tenant (msp_id / customer_id)
    emp_id = raw_payload.get("employeeId") or raw_payload.get("employee_id")
    email_filters = [User.email.ilike(em) for em in candidate_emails if em and "@" in em]

    # Priority 1: Match by workspace_user_id (strictly scoped to customer_id / msp_id if present)
    user = None
    if workspace_user_id:
        user_q = db.query(User).filter(
            User.workspace_user_id == workspace_user_id,
            User.is_deleted == False,
            or_(User.is_active == True, User.activation_status == "Pending Activation")
        )
        if customer_id:
            user = user_q.filter(User.customer_id == customer_id).first()
        if not user and msp_id:
            user = user_q.filter(User.msp_id == msp_id).first()
        elif not user:
            user = user_q.first()

    # Priority 2: Match by candidate emails within the same customer / MSP scope
    if not user and email_filters:
        email_q = db.query(User).filter(
            or_(*email_filters),
            User.is_deleted == False,
            or_(User.is_active == True, User.activation_status == "Pending Activation")
        )
        if customer_id:
            user = email_q.filter(User.customer_id == customer_id).first()
        if not user and msp_id:
            user = email_q.filter(User.msp_id == msp_id).first()
        elif not user:
            user = email_q.first()

    # Priority 3: Match by employee_id within the same customer / MSP scope
    if not user and emp_id:
        emp_q = db.query(User).filter(
            User.employee_id == str(emp_id).strip(),
            User.is_deleted == False,
            or_(User.is_active == True, User.activation_status == "Pending Activation")
        )
        if customer_id:
            user = emp_q.filter(User.customer_id == customer_id).first()
        elif msp_id:
            user = emp_q.filter(User.msp_id == msp_id).first()
        else:
            user = emp_q.first()

    # Fallback to active unbound user matching email ONLY if no MSP was previously associated
    if not user and email_filters and not msp_id:
        unbound_user = db.query(User).filter(
            or_(*email_filters),
            User.is_deleted == False,
            or_(User.is_active == True, User.activation_status == "Pending Activation"),
            User.msp_id.is_(None)
        ).first()
        if unbound_user:
            user = unbound_user

    # If active user is found, deactivate any stale tombstones left from past deletions
    if user:
        try:
            db.query(DeletedUserRegistry).filter(
                DeletedUserRegistry.is_active == True,
                or_(
                    DeletedUserRegistry.deleted_user_id == user.id,
                    func.lower(DeletedUserRegistry.email) == canonical_email.lower(),
                    *( [DeletedUserRegistry.workspace_user_id == str(workspace_user_id)] if workspace_user_id else [] )
                )
            ).update({"is_active": False}, synchronize_session=False)
            db.commit()
        except Exception:
            db.rollback()

        # If user account is marked deactivated / disabled, block login
        if (
            user.activation_status in ["Disabled", "Inactive", "Deactivated"]
            or (user.is_active is False and user.activation_status != "Pending Activation")
        ):
            client_ip = (
                request.headers.get("x-forwarded-for", "").split(",")[0].strip()
                if request and request.headers.get("x-forwarded-for")
                else (request.client.host if request and request.client else None)
            )
            audit = AuditLog(
                action="INACTIVE_ACCOUNT_LOGIN_BLOCKED",
                entity_type="User",
                entity_id=user.id,
                actor_email=canonical_email,
                ip_address=client_ip,
                details=f"SSO login blocked for inactive user {canonical_email} (MSP: {msp_id}, Cust: {customer_id})."
            )
            db.add(audit)
            db.commit()
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail={
                    "error_code": "ACCOUNT_INACTIVE",
                    "account_name": user.full_name or canonical_email,
                    "account_code": user.employee_id or "N/A",
                    "account_type": "user",
                    "message": f"The account “{user.full_name or canonical_email}” has been deactivated. Contact your administrator to restore access."
                }
            )

    # If NO active user was found, check if this user is a deleted or deactivated user strictly in this tenant
    else:
        # Check Durable Deletion Registry strictly scoped to tenant
        tombstone_filters = [
            func.lower(DeletedUserRegistry.email) == canonical_email.lower(),
            *[func.lower(DeletedUserRegistry.email) == em.lower() for em in candidate_emails if em and "@" in em]
        ]
        if workspace_user_id:
            tombstone_filters.append(DeletedUserRegistry.workspace_user_id == str(workspace_user_id))

        tomb_q = db.query(DeletedUserRegistry).filter(
            DeletedUserRegistry.is_active == True,
            or_(*tombstone_filters)
        )
        if customer_id:
            tombstone = tomb_q.filter(
                or_(
                    DeletedUserRegistry.customer_id == customer_id,
                    and_(DeletedUserRegistry.msp_id == msp_id, DeletedUserRegistry.customer_id.is_(None)) if msp_id else False
                )
            ).first()
        elif msp_id:
            tombstone = tomb_q.filter(DeletedUserRegistry.msp_id == msp_id).first()
        else:
            tombstone = None

        if tombstone:
            client_ip = (
                request.headers.get("x-forwarded-for", "").split(",")[0].strip()
                if request and request.headers.get("x-forwarded-for")
                else (request.client.host if request and request.client else None)
            )
            audit = AuditLog(
                action="DELETED_USER_LOGIN_BLOCKED",
                entity_type="User",
                entity_id=tombstone.deleted_user_id,
                actor_email=canonical_email,
                ip_address=client_ip,
                details=f"SSO login blocked by durable deletion registry for {canonical_email} (MSP: {msp_id}, Cust: {customer_id})."
            )
            db.add(audit)
            db.commit()
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail={
                    "error_code": "ACCOUNT_DELETED",
                    "account_name": canonical_email,
                    "account_type": "user",
                    "message": "This account was deleted from ITSM for this organization. Contact your administrator to restore access."
                }
            )

        # Check existing soft-deleted records in ITSM DB strictly scoped to tenant
        soft_del_filters = [
            User.email.ilike(canonical_email),
            User.email.ilike(f"deleted_%_{canonical_email}"),
            *[User.email.ilike(em) for em in candidate_emails if em and "@" in em],
            *[User.email.ilike(f"deleted_%_{em}") for em in candidate_emails if em and "@" in em]
        ]
        if workspace_user_id:
            soft_del_filters.append(User.workspace_user_id == str(workspace_user_id))

        del_user_q = db.query(User).filter(
            User.is_deleted == True,
            or_(*soft_del_filters)
        )
        if customer_id:
            deleted_user = del_user_q.filter(
                or_(
                    User.customer_id == customer_id,
                    and_(User.msp_id == msp_id, User.customer_id.is_(None)) if msp_id else False
                )
            ).first()
        elif msp_id:
            deleted_user = del_user_q.filter(User.msp_id == msp_id).first()
        else:
            deleted_user = None

        if deleted_user:
            try:
                reg_entry = DeletedUserRegistry(
                    workspace_user_id=workspace_user_id or deleted_user.workspace_user_id,
                    email=canonical_email.lower(),
                    msp_id=msp_id or deleted_user.msp_id,
                    customer_id=deleted_user.customer_id,
                    deleted_user_id=deleted_user.id,
                    deleted_by_email="system",
                    reason="Automatic sync from existing soft-deleted record",
                    is_active=True
                )
                db.add(reg_entry)
                db.commit()
            except Exception:
                db.rollback()

            client_ip = (
                request.headers.get("x-forwarded-for", "").split(",")[0].strip()
                if request and request.headers.get("x-forwarded-for")
                else (request.client.host if request and request.client else None)
            )
            audit = AuditLog(
                action="DELETED_USER_LOGIN_BLOCKED",
                entity_type="User",
                entity_id=deleted_user.id,
                actor_email=canonical_email,
                ip_address=client_ip,
                details=f"SSO login blocked for deleted user {canonical_email} (MSP: {msp_id}, Cust: {customer_id})."
            )
            db.add(audit)
            db.commit()
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail={
                    "error_code": "ACCOUNT_DELETED",
                    "account_name": canonical_email,
                    "account_type": "user",
                    "message": "This account was deleted from ITSM for this organization. Contact your administrator to restore access."
                }
            )

        # Check for inactive / deactivated ITSM users in this tenant
        inact_filters = [
            User.email.ilike(canonical_email),
            *[User.email.ilike(em) for em in candidate_emails if em and "@" in em]
        ]
        if workspace_user_id:
            inact_filters.append(User.workspace_user_id == str(workspace_user_id))

        inact_user_q = db.query(User).filter(
            or_(
                and_(User.is_active == False, User.activation_status != "Pending Activation"),
                User.activation_status.in_(["Disabled", "Inactive", "Deactivated"])
            ),
            User.is_deleted == False,
            or_(*inact_filters)
        )
        if customer_id:
            inactive_user = inact_user_q.filter(
                or_(
                    User.customer_id == customer_id,
                    and_(User.msp_id == msp_id, User.customer_id.is_(None)) if msp_id else False
                )
            ).first()
        elif msp_id:
            inactive_user = inact_user_q.filter(User.msp_id == msp_id).first()
        else:
            inactive_user = None

        if inactive_user:
            client_ip = (
                request.headers.get("x-forwarded-for", "").split(",")[0].strip()
                if request and request.headers.get("x-forwarded-for")
                else (request.client.host if request and request.client else None)
            )
            audit = AuditLog(
                action="INACTIVE_ACCOUNT_LOGIN_BLOCKED",
                entity_type="User",
                entity_id=inactive_user.id,
                actor_email=canonical_email,
                ip_address=client_ip,
                details=f"SSO login blocked for inactive user {canonical_email} (MSP: {msp_id}, Cust: {customer_id})."
            )
            db.add(audit)
            db.commit()
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail={
                    "error_code": "ACCOUNT_INACTIVE",
                    "account_name": inactive_user.full_name or canonical_email,
                    "account_code": inactive_user.employee_id or "N/A",
                    "account_type": "user",
                    "message": f"The account “{inactive_user.full_name or canonical_email}” has been deactivated. Contact your administrator to restore access."
                }
            )

    # If user not found in this MSP, check if they exist in a different MSP (cross-tenant attempt)
    if not user and msp_id:
        cross_filters = []
        if workspace_user_id:
            cross_filters.append(User.workspace_user_id == workspace_user_id)
        if email_filters:
            cross_filters.extend(email_filters)
        if cross_filters:
            foreign_user = db.query(User).filter(
                or_(*cross_filters),
                User.is_deleted == False,
                User.is_active == True,
                User.msp_id.isnot(None),
                User.msp_id != msp_id
            ).first()
            if foreign_user:
                logger.warning(
                    f"[Cross-Tenant Access Blocked] User {foreign_user.email} (msp={foreign_user.msp_id}) "
                    f"attempted to access foreign MSP {msp_id}."
                )
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail={
                        "error_code": "CROSS_TENANT_ACCESS_DENIED",
                        "message": "Access denied: your user account belongs to a different organization."
                    }
                )

    # Cross-tenant boundary verification if user found
    if user:
        if msp_id and user.msp_id and str(user.msp_id) != str(msp_id):
            logger.warning(
                f"[Cross-Tenant Access Blocked] User {user.email} (msp={user.msp_id}) "
                f"attempted to access MSP {msp_id}."
            )
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail={
                    "error_code": "CROSS_TENANT_ACCESS_DENIED",
                    "message": "Access denied: your user account belongs to a different organization."
                }
            )
        # If user is associated with a customer in ITSM, preserve that customer relationship
        if user.customer_id and not customer_id:
            customer_id = str(user.customer_id)
        elif customer_id and user.customer_id and str(user.customer_id) != str(customer_id):
            logger.warning(
                f"[Cross-Tenant Access Blocked] Customer User {user.email} (cust={user.customer_id}) "
                f"attempted to access Customer {customer_id}."
            )
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail={
                    "error_code": "CROSS_TENANT_ACCESS_DENIED",
                    "message": "Access denied: your user account belongs to a different customer organization."
                }
            )

    user_id_val = user.id if user else None

    # Check UserMembership strictly for tenant context
    membership = None
    if user_id_val or workspace_user_id:
        mem_q = db.query(UserMembership).filter(
            (UserMembership.workspace_user_id == workspace_user_id) | (UserMembership.user_id == user_id_val),
            UserMembership.is_active == True
        )
        if msp_id:
            membership = mem_q.filter(UserMembership.msp_id == msp_id).first()
        else:
            membership = mem_q.first()

    is_msp_level = bool(
        (user and (user.role and user.role.lower() in ("msp_admin", "admin", "administrator")))
        or (membership and membership.role and str(membership.role).lower() in ("msp_admin", "admin", "administrator"))
    )
    if membership:
        if not msp_id and membership.msp_id:
            msp_id = str(membership.msp_id)
        if not customer_id and membership.customer_id and not is_msp_level:
            customer_id = str(membership.customer_id)

    if user:
        if not msp_id and user.msp_id:
            msp_id = str(user.msp_id)
        if not customer_id and user.customer_id and not is_msp_level:
            customer_id = str(user.customer_id)

    # 1. Parse product assignments from Workspace SSO token
    # Collect all product and application claims across possible claim keys
    assigned_prod_set = set()
    product_keys = [
        "apps",
        "applications",
        "assigned_products",
        "assignedProducts",
        "products",
        "authorized_products",
        "selected_products",
        "selectedProducts",
        "tenant_products",
        "tenantProducts",
    ]
    for key in product_keys:
        val = raw_payload.get(key)
        if not val:
            continue
        if isinstance(val, str):
            for p in val.split(","):
                clean_p = p.split(":")[0].strip().lower()
                if clean_p:
                    assigned_prod_set.add(clean_p)
        elif isinstance(val, list):
            for item in val:
                if isinstance(item, dict):
                    c = item.get("code") or item.get("productCode") or item.get("name") or item.get("product_code")
                    if c:
                        assigned_prod_set.add(str(c).split(":")[0].strip().lower())
                elif item:
                    clean_item = str(item).split(":")[0].strip().lower()
                    if clean_item:
                        assigned_prod_set.add(clean_item)

    # Secondary check for module claims only if products/apps weren't specified
    if not assigned_prod_set:
        for m_key in ["modules", "subscribed_modules", "features"]:
            m_val = raw_payload.get(m_key)
            if not m_val:
                continue
            if isinstance(m_val, str):
                for m in m_val.split(","):
                    clean_m = m.split(":")[0].strip().lower()
                    if clean_m:
                        assigned_prod_set.add(clean_m)
            elif isinstance(m_val, list):
                for item in m_val:
                    if item:
                        assigned_prod_set.add(str(item).split(":")[0].strip().lower())

    # Discover dynamic ITSM product code
    try:
        from app.services.workspace_provisioning import get_dynamic_workspace_product_codes
        dyn_itsm_code, _ = get_dynamic_workspace_product_codes()
    except Exception:
        dyn_itsm_code = "itsm"

    dyn_itsm_lower = (dyn_itsm_code or "").lower().strip()

    itsm_keywords = ("itsm", "service", "opsiq", "desk", "cps-001", "cps001", "cps")
    if dyn_itsm_lower:
        itsm_keywords = itsm_keywords + (dyn_itsm_lower,)

    # Check if the tenant itself is entitled to ITSM in scaloz_super_admin
    tenant_has_itsm = any(any(k in p for k in itsm_keywords) for p in assigned_prod_set) if assigned_prod_set else True
    if not tenant_has_itsm:
        try:
            from app.services.workspace_provisioning import get_pg_connection
            super_admin_db = getattr(settings, "SUPER_ADMIN_DB_NAME", None) or "scaloz_super_admin"
            conn_ws = get_pg_connection(super_admin_db)
            cur_ws = conn_ws.cursor()
            cur_ws.execute(
                """
                SELECT selected_products 
                FROM tenants 
                WHERE lower(tenant_code) = lower(%s) 
                   OR lower(tenant_name) = lower(%s)
                   OR lower(admin_email) = lower(%s)
                   OR lower(company_email) = lower(%s)
                LIMIT 1;
                """,
                (tenant_claim or "", (tenant_claim or "").replace("-", " "), canonical_email, canonical_email)
            )
            t_row = cur_ws.fetchone()
            if t_row and t_row[0]:
                sel_prods = str(t_row[0]).lower()
                if any(x in sel_prods for x in itsm_keywords):
                    tenant_has_itsm = True
                    assigned_prod_set.add("itsm")
            conn_ws.close()
        except Exception as e:
            logger.debug(f"[Tenant ITSM entitlement lookup error]: {e}")

    # Resolve ITSM role & access independently
    resolved_role, has_itsm_access = resolve_itsm_role_and_access(
        db=db,
        user=user,
        membership=membership,
        workspace_user_id=workspace_user_id,
        raw_payload=raw_payload,
        canonical_email=canonical_email,
        msp_record=msp_record,
        customer_id=customer_id,
        msp_id=msp_id,
        assigned_prod_set=assigned_prod_set,
        tenant_has_itsm=tenant_has_itsm,
        itsm_keywords=itsm_keywords,
    )

    is_admin_user = bool(
        (user and user.is_superuser)
        or (resolved_role and resolved_role in ("admin", "customer_admin"))
        or bool(raw_payload.get("is_sub_admin") or raw_payload.get("isSubAdmin"))
        or (canonical_email and canonical_email.lower().startswith("admin@"))
    )

    applications = []
    if has_itsm_access:
        applications.append("ITSM")

    # Provision user if not existing
    if not user:
        is_authorized_to_provision = bool(
            (msp_record or customer_id)
            and tenant_has_itsm
            and (
                has_itsm_access
                or is_admin_user
                or bool(raw_payload.get("is_sub_admin") or raw_payload.get("isSubAdmin"))
                or str(payload_role or "").lower() in ("admin", "msp_admin", "customer_admin", "tenant_admin")
                or (canonical_email and canonical_email.lower().startswith("admin@"))
                or (getattr(msp_record, "admin_email", None) and str(getattr(msp_record, "admin_email", "")).lower() == canonical_email.lower())
            )
        )
        if is_authorized_to_provision:
            sso_dummy_hash = get_password_hash(secrets.token_urlsafe(32))
            user = User(
                workspace_user_id=workspace_user_id,
                email=canonical_email,
                full_name=full_name,
                hashed_password=sso_dummy_hash,
                is_active=True,
                activation_status="Active",
                must_change_password=False,
                role=resolved_role or ("customer_admin" if customer_id else "employee"),
                msp_id=msp_id,
                customer_id=customer_id
            )
            try:
                db.add(user)
                db.commit()
                db.refresh(user)
            except Exception as e:
                db.rollback()
                raise e
        else:
            logger.warning(
                f"[SSO Provisioning Blocked] User {canonical_email} (workspace_id={workspace_user_id}) "
                f"is not entitled to ITSM for organization {msp_id}. Automatic employee provisioning blocked."
            )
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail={
                    "error_code": "NO_ITSM_ACCESS",
                    "message": "Your user account does not have access to ITSM for this organization. Please contact your administrator to assign the ITSM product."
                }
            )
    else:
        # Update user attributes if role/workspace_user_id changed safely
        updated = False
        # If user was created with Pending Activation or is unactivated, activate them upon successful Workspace SSO login
        if user.activation_status == "Pending Activation" or not user.is_active:
            user.is_active = True
            user.activation_status = "Active"
            user.activation_token = None
            user.activation_token_expires_at = None
            updated = True
        # If authenticating via Workspace SSO, user has already authenticated with Workspace IdP
        if user.must_change_password:
            user.must_change_password = False
            updated = True
        if not user.workspace_user_id or user.workspace_user_id != workspace_user_id:
            user.workspace_user_id = workspace_user_id
            user.workspace_sync_status = "SUCCESS"
            updated = True
        if "@workspace.scaloz.com" in user.email.lower() and canonical_email and "@workspace.scaloz.com" not in canonical_email.lower():
            user.email = canonical_email
            updated = True
        # Only update role if explicitly higher/admin claim in token and not downgrading operational role
        if resolved_role and resolved_role != user.role:
            if not (user.role in ("agent", "manager", "customer_admin", "admin") and resolved_role == "employee"):
                user.role = resolved_role
                updated = True
        if is_admin_user and user.role in ("employee", "user", "end_user", "viewer"):
            user.role = "customer_admin" if (customer_id or user.customer_id) else "admin"
            updated = True
        if updated:
            db.commit()
            db.refresh(user)

    # Ensure UserMembership record exists and is synced
    effective_mem_msp = msp_id or user.msp_id
    effective_mem_cust = customer_id or user.customer_id
    if user and (effective_mem_cust or effective_mem_msp):
        if not membership:
            membership = UserMembership(
                user_id=user.id,
                workspace_user_id=workspace_user_id,
                msp_id=effective_mem_msp,
                customer_id=effective_mem_cust,
                role=resolved_role or getattr(user, "role", None) or "employee",
                is_active=True
            )
            db.add(membership)
            db.commit()
        else:
            mem_updated = False
            if resolved_role and membership.role != resolved_role:
                membership.role = resolved_role
                mem_updated = True
            elif not resolved_role and membership.role is not None and not has_itsm_access:
                membership.role = None
                mem_updated = True
            if not membership.workspace_user_id:
                membership.workspace_user_id = workspace_user_id
                mem_updated = True
            if mem_updated:
                db.commit()

    logger.info(
        f"SSO user resolved | workspace_user_id={workspace_user_id} | "
        f"membership_found={bool(membership)} | tenant_resolved={bool(msp_id or customer_id)} | "
        f"customer_id={customer_id} | role_resolved={resolved_role}"
    )

    # 3.5 Check Inactive Account Status (Block session/token issuance)
    if customer_id or (user and user.customer_id):
        target_cust_id = customer_id or user.customer_id
        from app.models.customer import Customer
        cust = db.query(Customer).filter(Customer.id == target_cust_id).first()
        if not cust or cust.is_deleted or cust.is_active is False or cust.status in ("inactive", "deactivated", "suspended"):
            client_ip = (
                request.headers.get("x-forwarded-for", "").split(",")[0].strip()
                if request and request.headers.get("x-forwarded-for")
                else (request.client.host if request and request.client else None)
            )
            audit = AuditLog(
                action="INACTIVE_ACCOUNT_LOGIN_BLOCKED",
                entity_type="Customer",
                entity_id=cust.id if cust else None,
                actor_email=user.email if user else canonical_email,
                ip_address=client_ip,
                details=f"SSO Login blocked: Customer organization '{cust.name if cust else 'Customer'}' (code {cust.code if cust else 'N/A'}) has been deactivated or deleted. User: {user.email if user else canonical_email}, IP: {client_ip}"
            )
            db.add(audit)
            db.commit()
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail={
                    "error_code": "ACCOUNT_INACTIVE",
                    "account_name": cust.name if cust else "Customer Organization",
                    "account_code": cust.code if cust else "N/A",
                    "account_type": "customer",
                    "message": f"The customer organization “{cust.name if cust else 'Customer'}” has been deactivated or deleted. Contact your administrator to restore access."
                }
            )

    if user and (
        (user.is_active is False and user.activation_status != "Pending Activation")
        or user.is_deleted
        or user.activation_status in ("Disabled", "Inactive", "Deactivated")
    ):
        client_ip = (
            request.headers.get("x-forwarded-for", "").split(",")[0].strip()
            if request and request.headers.get("x-forwarded-for")
            else (request.client.host if request and request.client else None)
        )
        audit = AuditLog(
            action="INACTIVE_ACCOUNT_LOGIN_BLOCKED",
            entity_type="User",
            entity_id=user.id,
            actor_email=user.email,
            ip_address=client_ip,
            details=f"SSO Login blocked: User account '{user.full_name or user.email}' has been deactivated or deleted. IP: {client_ip}"
        )
        db.add(audit)
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={
                "error_code": "ACCOUNT_INACTIVE",
                "account_name": user.full_name or user.email,
                "account_code": user.employee_id or "N/A",
                "account_type": "user",
                "message": f"The account “{user.full_name or user.email}” has been deactivated. Contact your administrator to restore access."
            }
        )

    # 4. Derive is_msp_admin / is_cust_admin from already-resolved clean role
    is_msp_admin = bool(
        not customer_id
        and (resolved_role and str(resolved_role).lower() in (
            "admin", "administrator", "msp_admin"
        ))
    )
    is_cust_admin = bool(
        customer_id
        and resolved_role
        and str(resolved_role).lower() in ("customer_admin", "customeradmin", "customer_administrator", "admin", "administrator")
    )
    role_type = (
        "customer" if customer_id else ("msp" if msp_id else "employee")
    )

    # 5. Create ITSM Access Token
    extra_claims = {
        "workspace_user_id": workspace_user_id,
        "role": resolved_role,
        "has_itsm_access": has_itsm_access,
        "applications": applications,
        "is_superuser": user.is_superuser,
        "msp_id": str(msp_id) if msp_id else (str(user.msp_id) if user and user.msp_id else None),
        "customer_id": str(customer_id) if customer_id else None,
        "role_type": role_type,
    }
    access_token_expires = timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES)
    access_token = create_access_token(
        subject=str(user.id),
        expires_delta=access_token_expires,
        extra_claims=extra_claims
    )

    # 6. Audit Log
    audit = AuditLog(
        action="Workspace SSO Login",
        entity_type="User",
        entity_id=user.id,
        actor_email=user.email,
        details=f"User {user.email} authenticated via Scaloz Workspace SSO token. Role: {resolved_role}, Applications: {applications}"
    )
    db.add(audit)
    db.commit()

    return {
        "access_token": access_token,
        "token_type": "bearer",
        "must_change_password": False,
        "workspace_user_id": workspace_user_id,
        "role": resolved_role,
        "has_itsm_access": has_itsm_access,
        "applications": applications,
        "msp_id": msp_id,
        "customer_id": customer_id,
        "role_type": role_type,
    }

def validate_strong_password(password: str) -> None:
    if len(password) < 8:
        raise HTTPException(status_code=400, detail="Password must be at least 8 characters long.")
    if not re.search(r"[A-Z]", password):
        raise HTTPException(status_code=400, detail="Password must contain at least one uppercase letter (A-Z).")
    if not re.search(r"[a-z]", password):
        raise HTTPException(status_code=400, detail="Password must contain at least one lowercase letter (a-z).")
    if not re.search(r"[0-9]", password):
        raise HTTPException(status_code=400, detail="Password must contain at least one number (0-9).")
    if not re.search(r"[!@#$%^&*()_+\-=\[\]{}|;:,.<>?]", password):
        raise HTTPException(status_code=400, detail="Password must contain at least one special character.")

@router.post("/login", response_model=Token)
def login(
    request: Request,
    db: Session = Depends(get_db),
    form_data: OAuth2PasswordRequestForm = Depends()
):
    """OAuth2 compatible login, get an access token for future requests."""
    # Support case-insensitive email login
    username_clean = (form_data.username or "").strip()

    user = db.query(User).filter(User.email.ilike(username_clean), User.is_deleted == False).first()
    if not user:
        # Check deletion registry
        tombstone = db.query(DeletedUserRegistry).filter(
            DeletedUserRegistry.is_active == True,
            func.lower(DeletedUserRegistry.email) == username_clean.lower()
        ).first()
        if tombstone:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail={
                    "error_code": "ACCOUNT_DELETED",
                    "message": "This account was deleted from ITSM for this organization. Contact your administrator to restore access."
                }
            )
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Incorrect email or password",
            headers={"WWW-Authenticate": "Bearer"},
        )
    else:
        # User is active; clear any stale tombstone in registry
        try:
            db.query(DeletedUserRegistry).filter(
                DeletedUserRegistry.is_active == True,
                or_(
                    DeletedUserRegistry.deleted_user_id == user.id,
                    func.lower(DeletedUserRegistry.email) == username_clean.lower()
                )
            ).update({"is_active": False}, synchronize_session=False)
            db.commit()
        except Exception:
            db.rollback()
    if not verify_password(form_data.password, user.hashed_password):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Incorrect email or password",
            headers={"WWW-Authenticate": "Bearer"},
        )

    client_ip = (
        request.headers.get("x-forwarded-for", "").split(",")[0].strip()
        if request and request.headers.get("x-forwarded-for")
        else (request.client.host if request and request.client else None)
    )

    # 1. Check if user account is deactivated/disabled
    if (user.is_active is False and user.activation_status != "Pending Activation") or user.activation_status in ("Disabled", "Inactive", "Deactivated"):
        audit = AuditLog(
            action="INACTIVE_ACCOUNT_LOGIN_BLOCKED",
            entity_type="User",
            entity_id=user.id,
            actor_email=user.email,
            ip_address=client_ip,
            details=f"Login blocked: User account '{user.full_name or user.email}' (code {user.employee_id or 'N/A'}) has been deactivated. IP: {client_ip}"
        )
        db.add(audit)
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={
                "error_code": "ACCOUNT_INACTIVE",
                "account_name": user.full_name or user.email,
                "account_code": user.employee_id or "N/A",
                "account_type": "user",
                "message": f"The account “{user.full_name or user.email}” (code {user.employee_id or 'N/A'}) has been deactivated. Contact your administrator to restore access."
            }
        )

    if not user.is_active or user.activation_status == "Pending Activation":
        if user.activation_status == "Pending Activation":
            # First valid login for pending activation
            user.is_active = True
            user.activation_status = "Active"
            user.activation_token = None
            user.activation_token_expires_at = None
            db.commit()
            db.refresh(user)
        elif user.activation_status == "Expired":
            raise HTTPException(
                status_code=400,
                detail="Activation link has expired (24 hours). Please contact your MSP Administrator to resend the activation email."
            )
        else:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail={
                    "error_code": "ACCOUNT_INACTIVE",
                    "account_name": user.full_name or user.email,
                    "account_code": user.employee_id or "N/A",
                    "account_type": "user",
                    "message": f"The account “{user.full_name or user.email}” has been deactivated. Contact your administrator to restore access."
                }
            )
    
    # 2. Check if user's Customer Organization is active
    if user.customer_id:
        from app.models.customer import Customer
        cust = db.query(Customer).filter(Customer.id == user.customer_id).first()
        if not cust or cust.is_deleted or cust.is_active is False or cust.status in ("inactive", "deactivated", "suspended"):
            audit = AuditLog(
                action="INACTIVE_ACCOUNT_LOGIN_BLOCKED",
                entity_type="Customer",
                entity_id=cust.id if cust else None,
                actor_email=user.email,
                ip_address=client_ip,
                details=f"Login blocked: Customer organization '{cust.name if cust else 'Customer'}' (code {cust.code if cust else 'N/A'}) is deactivated or deleted. Attempted by {user.email} from IP {client_ip}."
            )
            db.add(audit)
            db.commit()
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail={
                    "error_code": "ACCOUNT_INACTIVE",
                    "account_name": cust.name if cust else "Customer Organization",
                    "account_code": cust.code if cust else "N/A",
                    "account_type": "customer",
                    "message": f"The customer account “{cust.name if cust else 'Customer'}” has been deactivated or deleted. Contact your administrator to restore access."
                }
            )
    
    # Audit First Login vs Regular Login
    is_first_login = bool(user.must_change_password)
    action_type = "First Login" if is_first_login else "User Login"
    
    if is_first_login and user.temp_password_expires_at:
        # Check if temporary password has expired
        from datetime import datetime, timezone
        now_utc = datetime.utcnow()
        if now_utc > user.temp_password_expires_at:
            audit = AuditLog(
                action="EXPIRED_TEMP_PASSWORD_LOGIN_BLOCKED",
                entity_type="User",
                entity_id=user.id,
                actor_email=user.email,
                ip_address=client_ip,
                details=f"Login blocked: Temporary password for user '{user.full_name or user.email}' has expired."
            )
            db.add(audit)
            db.commit()
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Temporary password expired. Please contact your administrator or request a new password."
            )
    
    # Record Login Audit Log
    audit = AuditLog(
        action=action_type,
        entity_type="User",
        entity_id=user.id,
        actor_email=user.email,
        details=f"User {user.full_name or user.email} authenticated successfully. First Login: {is_first_login}"
    )
    db.add(audit)

    # Resolve ITSM role & access for /login (password login)
    login_msp_id = str(user.msp_id) if user.msp_id else None
    is_msp_admin_user = bool(
        not user.customer_id
        and (user.role and str(user.role).lower() in ("msp_admin", "admin", "administrator"))
        and getattr(user, "user_type", "msp") != "customer"
    )
    login_customer_id = None if is_msp_admin_user else (str(user.customer_id) if user.customer_id else None)
    login_role = normalize_itsm_role(user.role, customer_id=login_customer_id)
    login_has_itsm_access = bool(
        login_role and str(login_role).lower() not in ("", "none", "null")
    )

    login_applications = []
    if login_has_itsm_access:
        login_applications.append("ITSM")

    login_role_type = "customer" if login_customer_id else ("msp" if login_msp_id else ("platform" if user.is_superuser else "employee"))

    access_token_expires = timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES)
    # Embed tenant identity into the JWT for fast resolution without per-request DB hits.
    # These claims are verified server-side from the signed token — never trusted from client headers.
    extra_claims = {
        "workspace_user_id": getattr(user, "workspace_user_id", None),
        "role": login_role,
        "has_itsm_access": login_has_itsm_access,
        "applications": login_applications,
        "is_superuser": user.is_superuser,
        "msp_id": login_msp_id,
        "customer_id": login_customer_id,
        "role_type": login_role_type,
    }
    access_token = create_access_token(
        subject=str(user.id),
        expires_delta=access_token_expires,
        extra_claims=extra_claims
    )

    return {
        "access_token": access_token,
        "token_type": "bearer",
        "must_change_password": is_first_login,
        "workspace_user_id": getattr(user, "workspace_user_id", None),
        "role": login_role,
        "has_itsm_access": login_has_itsm_access,
        "applications": login_applications,
        "msp_id": login_msp_id,
        "customer_id": login_customer_id,
        "role_type": login_role_type,
    }

@router.post("/change-password")
def change_password(
    req: ChangePasswordRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    """Mandatory first-login password change & password update endpoint."""
    if req.new_password != req.confirm_password:
        raise HTTPException(status_code=400, detail="New password and confirm password do not match.")
    
    # Only verify current password if account is NOT in mandatory first-login state
    if not current_user.must_change_password:
        if not req.current_password:
            raise HTTPException(status_code=400, detail="Current password is required to change password.")
        if not verify_password(req.current_password, current_user.hashed_password):
            raise HTTPException(status_code=400, detail="Current password is incorrect.")
        if req.current_password == req.new_password:
            raise HTTPException(status_code=400, detail="New password must be different from current password.")
    
    # Enforce strong password policy
    validate_strong_password(req.new_password)

    # Synchronize updated password to Scaloz Workspace FIRST
    from app.services.workspace_provisioning import sync_user_to_workspace
    sync_success = sync_user_to_workspace(
        db, 
        current_user, 
        password=req.new_password, 
        must_change_password=False
    )
    if not sync_success:
        err_detail = current_user.workspace_sync_error or "Workspace identity synchronization failed."
        logger.error(f"[Password Change] Workspace sync failed for {current_user.email}: {err_detail}")
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"Failed to synchronize password with Scaloz Workspace: {err_detail}"
        )

    # Update password and status in ITSM database
    now_utc = datetime.utcnow()
    current_user.hashed_password = get_password_hash(req.new_password)
    current_user.must_change_password = False
    current_user.password_changed_at = now_utc
    current_user.temp_password_created_at = None
    current_user.temp_password_expires_at = None
    current_user.last_login_at = now_utc

    db.add(current_user)

    # Audit Logs
    audit1 = AuditLog(
        action="Password Changed",
        entity_type="User",
        entity_id=current_user.id,
        actor_email=current_user.email,
        details=f"User {current_user.full_name or current_user.email} updated password successfully and synchronized to Workspace."
    )
    audit2 = AuditLog(
        action="Account Activated",
        entity_type="User",
        entity_id=current_user.id,
        actor_email=current_user.email,
        details=f"User {current_user.full_name or current_user.email} account fully activated following password setup."
    )
    db.add(audit1)
    db.add(audit2)

    db.commit()
    db.refresh(current_user)

    # Send Password Changed Confirmation Email
    email_service.send_password_changed_confirmation_email(
        to_email=current_user.email,
        full_name=current_user.full_name or current_user.email
    )

    return {
        "message": "Password updated successfully. Your account is now active.",
        "must_change_password": False
    }

@router.post("/register", response_model=UserResponse, status_code=status.HTTP_201_CREATED)
def register(
    user_in: UserCreate,
    db: Session = Depends(get_db)
):
    """Register a new user account."""
    existing = db.query(User).filter(User.email == user_in.email).first()
    if existing:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A user with this email already exists"
        )
    
    user = User(
        email=user_in.email,
        full_name=user_in.full_name.strip() if user_in.full_name else user_in.full_name,
        hashed_password=get_password_hash(user_in.password),
        role=user_in.role or "user",
        is_active=True,
        is_superuser=False,
        must_change_password=True,
        organization_id=user_in.organization_id,
    )
    db.add(user)
    db.commit()
    db.refresh(user)

    # Send Onboarding Email Notification
    email_service.send_user_onboarding_email(
        to_email=user.email,
        full_name=user.full_name or user.email,
        role=user.role,
        initial_password=user_in.password,
        employee_id=user.employee_id
    )

    return user

@router.put("/me/preferences", response_model=UserResponse)
def update_preferences(
    req: PreferencesUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    """Update user notification alert preferences."""
    current_user.notifications_enabled = req.notifications_enabled
    db.add(current_user)
    db.commit()
    db.refresh(current_user)

    return get_me(db=db, current_user=current_user)

@router.put("/me", response_model=UserResponse)
def update_me(
    req: UserUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    """Update current user profile details (full_name, contact, preferences, etc.)."""
    if req.full_name is not None:
        current_user.full_name = req.full_name.strip()
    if req.notifications_enabled is not None:
        current_user.notifications_enabled = req.notifications_enabled
    if req.department is not None:
        current_user.department = req.department.strip()
    if req.job_title is not None:
        current_user.job_title = req.job_title.strip()
    if req.phone_number is not None:
        current_user.phone_number = req.phone_number.strip()
    if req.employee_id is not None:
        current_user.employee_id = req.employee_id.strip()
    db.add(current_user)
    db.commit()
    db.refresh(current_user)
    return get_me(db=db, current_user=current_user)

@router.get("/me", response_model=UserResponse)
def get_me(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    """Get the currently authenticated user's profile with 3-tier MSP details."""
    group_name = None
    support_level = None
    if current_user.assignment_group:
        group_name = current_user.assignment_group.name
        support_level = getattr(current_user.assignment_group, "support_level", None)

    resp = UserResponse.model_validate(current_user)
    if current_user.customer_id and resp.full_name and resp.full_name.endswith(" Administrator"):
        resp.full_name = resp.full_name[:-14].strip()
    resp.assignment_group_id = current_user.assignment_group_id
    resp.group_name = group_name
    resp.support_level = support_level
    
    # 3-Tier MSP Context Resolution
    user_role_str = (current_user.role or "").lower().strip()
    is_admin_level = user_role_str in ("admin", "customer_admin", "customer admin", "customeradmin", "administrator")

    if current_user.customer_id:
        if is_admin_level:
            resp.role_type = "customer"
            resp.role = "customer_admin"
        elif user_role_str in ("", "none", "null"):
            resp.role_type = "customer"
            resp.role = None
        elif user_role_str in ("manager", "l1_agent", "l2_engineer", "l3_engineer", "agent", "technician", "support_agent"):
            # Support staff (managers, agents, engineers) within a customer org
            # should retain their operational role_type, NOT "employee"
            resp.role_type = "customer"
        else:
            resp.role_type = "employee"
    elif current_user.msp_id:
        resp.role_type = "msp"
    else:
        resp.role_type = "employee"

    # Resolve MSP Details
    effective_msp = current_user.msp
    if not effective_msp and current_user.msp_id:
        from app.models.msp import MSP
        effective_msp = db.query(MSP).filter(MSP.id == current_user.msp_id).first()
    elif not effective_msp and getattr(current_user, "customer", None) and getattr(current_user.customer, "msp_id", None):
        from app.models.msp import MSP
        effective_msp = db.query(MSP).filter(MSP.id == current_user.customer.msp_id).first()

    if effective_msp:
        if _is_placeholder_msp_name(effective_msp):
            real_t_name = _lookup_workspace_tenant_name(
                [
                    getattr(effective_msp, "code", "") or "",
                    getattr(effective_msp, "slug", "") or "",
                    getattr(effective_msp, "subdomain", "") or "",
                    getattr(effective_msp, "workspace_subdomain", "") or "",
                ],
                fallback_email=current_user.email,
            )
            if real_t_name:
                effective_msp.name = real_t_name
                try:
                    db.add(effective_msp)
                    db.commit()
                    db.refresh(effective_msp)
                except Exception:
                    db.rollback()
        resp.msp_name = effective_msp.name
        resp.msp_slug = getattr(effective_msp, "slug", None) or (effective_msp.code.lower() if effective_msp.code else "")

    # Resolve Customer Details
    if current_user.customer:
        resp.customer_name = current_user.customer.name
        resp.customer_slug = getattr(current_user.customer, "slug", None) or (current_user.customer.code.lower() if current_user.customer.code else "")
    elif current_user.customer_id:
        from app.models.customer import Customer
        cust = db.query(Customer).filter(Customer.id == current_user.customer_id).first()
        if cust:
            resp.customer_name = cust.name
            resp.customer_slug = getattr(cust, "slug", None) or (cust.code.lower() if cust.code else "")

    # Independent Application Access & Entitlement Resolution
    # 1. ITSM Access Check
    user_is_admin = bool(
        current_user.is_superuser
        or is_admin_level
        or (current_user.email and current_user.email.lower().startswith("admin@"))
    )
    if not user_is_admin and current_user.msp_id:
        try:
            from app.services.workspace_provisioning import get_pg_connection
            super_admin_db = getattr(settings, "SUPER_ADMIN_DB_NAME", None) or "scaloz_super_admin"
            conn_ws = get_pg_connection(super_admin_db)
            cur_ws = conn_ws.cursor()
            cur_ws.execute("""
                SELECT id FROM tenants 
                WHERE lower(admin_email) = lower(%s) 
                   OR lower(company_email) = lower(%s)
                LIMIT 1;
            """, (current_user.email, current_user.email))
            if cur_ws.fetchone():
                user_is_admin = True
            else:
                cur_ws.execute("SELECT role FROM tenant_users WHERE lower(email) = lower(%s) LIMIT 1;", (current_user.email,))
                tu_r = cur_ws.fetchone()
                if tu_r and str(tu_r[0] or "").lower() in ("admin", "tenant_admin", "owner", "administrator", "msp_admin"):
                    user_is_admin = True
            conn_ws.close()
        except Exception:
            pass

    if not user_is_admin and current_user.customer_id:
        from app.models.customer import Customer
        c_rec = db.query(Customer).filter(Customer.id == current_user.customer_id, Customer.is_deleted == False).first()
        if c_rec:
            clean_ue = (current_user.email or "").strip().lower()
            if c_rec.contact_email and c_rec.contact_email.strip().lower() == clean_ue:
                user_is_admin = True
            elif getattr(c_rec, "admin_email", None) and str(c_rec.admin_email).strip().lower() == clean_ue:
                user_is_admin = True

    # Use normalize_itsm_role so 'manager' stays 'manager' (never downgraded to 'employee')
    normalized_itsm_role = normalize_itsm_role(current_user.role, customer_id=str(current_user.customer_id) if current_user.customer_id else None)
    has_itsm_access = bool(current_user.is_superuser or (normalized_itsm_role and normalized_itsm_role not in ("", "none", "null")) or user_is_admin)
    if not has_itsm_access:
        resp.role = None
    elif user_is_admin and (not normalized_itsm_role or normalized_itsm_role in ("employee", "user", "end_user")):
        normalized_itsm_role = "customer_admin" if current_user.customer_id else "admin"
        current_user.role = normalized_itsm_role
        db.add(current_user)
        m = db.query(UserMembership).filter(UserMembership.user_id == current_user.id).first()
        if m:
            m.role = normalized_itsm_role
            db.add(m)
        db.commit()
        db.refresh(current_user)
        resp.role = normalized_itsm_role
    else:
        resp.role = normalized_itsm_role

    # 2. Independent Applications Calculation
    applications = []
    if has_itsm_access:
        applications.append("ITSM")

    resp.has_itsm_access = has_itsm_access
    resp.applications = applications

    return resp



class ActivateAccountRequest(BaseModel):
    token: str
    new_password: str

@router.get("/verify-activation-token")
def verify_activation_token(token: str, db: Session = Depends(get_db)):
    """Verifies a 24-hour activation token for a Customer Administrator account."""
    user = db.query(User).filter(User.activation_token == token, User.is_deleted == False).first()
    if not user:
        raise HTTPException(status_code=400, detail="Invalid activation token.")
    
    now_utc = datetime.utcnow()
    if user.activation_token_expires_at and user.activation_token_expires_at < now_utc:
        user.activation_status = "Expired"
        db.commit()
        raise HTTPException(status_code=400, detail="Activation link has expired (24 hours). Please contact your MSP Administrator to resend the activation email.")
    
    customer_name = user.customer.name if user.customer else (user.customer_name or "Organization")
    return {
        "valid": True,
        "email": user.email,
        "full_name": user.full_name,
        "customer_name": customer_name,
        "activation_status": user.activation_status
    }

@router.post("/activate-account")
def activate_account(req: ActivateAccountRequest, db: Session = Depends(get_db)):
    """Activates Customer Administrator account, sets password, and logs activation event."""
    user = db.query(User).filter(User.activation_token == req.token, User.is_deleted == False).first()
    if not user:
        raise HTTPException(status_code=400, detail="Invalid or already used activation token.")

    now_utc = datetime.utcnow()
    if user.activation_token_expires_at and user.activation_token_expires_at < now_utc:
        user.activation_status = "Expired"
        db.commit()
        raise HTTPException(status_code=400, detail="Activation link has expired (24 hours). Please request a new activation link from your MSP Administrator.")

    validate_strong_password(req.new_password)

    # Synchronize updated password to Scaloz Workspace FIRST
    from app.services.workspace_provisioning import sync_user_to_workspace
    sync_success = sync_user_to_workspace(
        db, 
        user, 
        password=req.new_password, 
        must_change_password=False
    )
    if not sync_success:
        err_detail = user.workspace_sync_error or "Workspace identity synchronization failed."
        logger.error(f"[Account Activation] Workspace sync failed for {user.email}: {err_detail}")
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"Failed to synchronize credentials with Scaloz Workspace: {err_detail}"
        )

    user.hashed_password = get_password_hash(req.new_password)
    user.is_active = True
    user.activation_status = "Active"
    user.activation_token = None
    user.activation_token_expires_at = None
    user.must_change_password = False
    user.password_changed_at = now_utc

    # Log in audit log
    audit_entry = AuditLog(
        action="CUSTOMER_ACCOUNT_ACTIVATED",
        entity_type="User",
        entity_id=user.id,
        actor_id=user.id,
        actor_email=user.email,
        details=f"Customer Administrator account activated successfully for {user.email} and synchronized to Workspace."
    )
    db.add(audit_entry)
    db.commit()
    db.refresh(user)

    # Create access token for instant first login (must use user.id as subject, not email)
    extra_claims = {
        "role": user.role,
        "is_superuser": user.is_superuser,
        "msp_id": str(user.msp_id) if user.msp_id else None,
        "customer_id": str(user.customer_id) if user.customer_id else None,
    }
    access_token = create_access_token(subject=str(user.id), extra_claims=extra_claims)
    return {
        "access_token": access_token,
        "token_type": "bearer",
        "message": "Account activated successfully! Redirecting to Customer Dashboard..."
    }

def _handle_forgot_password_logic(req: ForgotPasswordRequest, db: Session):
    identifier = req.username_or_email.strip()
    if not identifier:
        raise HTTPException(status_code=400, detail="Email address or username is required.")

    # Search for user by email, employee_id, or full_name
    user = db.query(User).filter(
        (User.email.ilike(identifier)) | (User.employee_id.ilike(identifier)) | (User.full_name.ilike(identifier)),
        User.is_deleted == False
    ).first()

    if not user:
        raise HTTPException(
            status_code=400,
            detail="This email address or username is not registered or onboarded in the system. Please contact your IT Administrator."
        )

    if not user.is_active:
        raise HTTPException(
            status_code=400,
            detail="Your user account is deactivated or disabled. Please contact your IT Administrator."
        )

    # Invalidate any active unused tokens for this user
    db.query(PasswordResetToken).filter(
        PasswordResetToken.user_id == user.id,
        PasswordResetToken.used_at.is_(None)
    ).update({"used_at": datetime.utcnow()})

    # Generate 32-byte secure random token
    raw_token = secrets.token_urlsafe(32)
    token_hash = hashlib.sha256(raw_token.encode("utf-8")).hexdigest()
    expires_at = datetime.utcnow() + timedelta(minutes=30)

    reset_token = PasswordResetToken(
        user_id=user.id,
        token_hash=token_hash,
        expires_at=expires_at
    )
    db.add(reset_token)
    db.commit()

    reset_url = f"{settings.portal_base_url}/reset-password?token={raw_token}"
    email_service.send_password_reset_email(
        to_email=user.email,
        recipient_name=user.full_name or user.email,
        reset_url=reset_url
    )

    return {
        "message": "If an account exists with the provided email address, we've sent instructions to reset your password."
    }

@router.post("/forgot-password")
def forgot_password(req: ForgotPasswordRequest, db: Session = Depends(get_db)):
    """Forgot password request — generates 30m single-use token for admin-onboarded active users."""
    return _handle_forgot_password_logic(req, db)

@router.post("/resend-reset-link")
def resend_reset_link(req: ForgotPasswordRequest, db: Session = Depends(get_db)):
    """Resend password reset link — generates new 30m token for active user."""
    return _handle_forgot_password_logic(req, db)

@router.get("/validate-reset-token", response_model=ValidateTokenResponse)
def validate_reset_token(token: str, db: Session = Depends(get_db)):
    """Validates password reset token existence, expiration, single-use status, and user active state."""
    if not token:
        raise HTTPException(status_code=400, detail="This password reset link is invalid or has expired.")

    token_hash = hashlib.sha256(token.strip().encode("utf-8")).hexdigest()
    now_utc = datetime.utcnow()

    reset_record = db.query(PasswordResetToken).filter(
        PasswordResetToken.token_hash == token_hash,
        PasswordResetToken.used_at.is_(None),
        PasswordResetToken.expires_at > now_utc
    ).first()

    if not reset_record:
        raise HTTPException(
            status_code=400,
            detail="This password reset link is invalid or has expired."
        )

    user = db.query(User).filter(User.id == reset_record.user_id, User.is_deleted == False).first()
    if not user or not user.is_active:
        raise HTTPException(
            status_code=400,
            detail="This user account is no longer active. Please contact your IT Administrator."
        )

    return ValidateTokenResponse(
        valid=True,
        email=user.email,
        full_name=user.full_name
    )

@router.post("/reset-password")
def reset_password(req: ResetPasswordRequest, db: Session = Depends(get_db)):
    """Resets user password using single-use valid token."""
    if not req.token:
        raise HTTPException(status_code=400, detail="This password reset link is invalid or has expired.")

    if req.new_password != req.confirm_password:
        raise HTTPException(status_code=400, detail="New password and confirm password do not match.")

    token_hash = hashlib.sha256(req.token.strip().encode("utf-8")).hexdigest()
    now_utc = datetime.utcnow()

    reset_record = db.query(PasswordResetToken).filter(
        PasswordResetToken.token_hash == token_hash,
        PasswordResetToken.used_at.is_(None),
        PasswordResetToken.expires_at > now_utc
    ).first()

    if not reset_record:
        raise HTTPException(
            status_code=400,
            detail="This password reset link is invalid or has expired."
        )

    user = db.query(User).filter(User.id == reset_record.user_id, User.is_deleted == False).first()
    if not user or not user.is_active:
        raise HTTPException(
            status_code=400,
            detail="This user account is no longer active. Please contact your IT Administrator."
        )

    validate_strong_password(req.new_password)

    # Synchronize updated password to Scaloz Workspace FIRST
    from app.services.workspace_provisioning import sync_user_to_workspace
    sync_success = sync_user_to_workspace(
        db, 
        user, 
        password=req.new_password, 
        must_change_password=False
    )
    if not sync_success:
        err_detail = user.workspace_sync_error or "Workspace identity synchronization failed."
        logger.error(f"[Password Reset] Workspace sync failed for {user.email}: {err_detail}")
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"Failed to synchronize password with Scaloz Workspace: {err_detail}"
        )

    # Update password and invalidate token
    user.hashed_password = get_password_hash(req.new_password)
    user.must_change_password = False
    user.password_changed_at = now_utc

    reset_record.used_at = now_utc
    db.add(user)
    db.add(reset_record)

    audit = AuditLog(
        action="PASSWORD_RESET_COMPLETED",
        entity_type="User",
        entity_id=user.id,
        actor_id=user.id,
        actor_email=user.email,
        details=f"User {user.full_name or user.email} successfully reset password and synchronized to Workspace."
    )
    db.add(audit)
    db.commit()

    return {
        "message": "Your password has been updated successfully."
    }
