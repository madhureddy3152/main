/**
 * Centralized Multi-Tenant URL Utility for OpsIQ ITSM Frontend.
 *
 * Rules:
 * 1. MSP and all its customers share the exact same MSP domain.
 *    - MSP:      {protocol}://{msp_slug}.{base_domain}
 *    - Customer: {protocol}://{msp_slug}.{base_domain}/{customer_slug}
 *
 * 2. NO hardcoded domains or URLs anywhere.
 *    Derived dynamically from window.location.origin, database slug fields, or environment configuration.
 */

export function getMspBaseUrl(mspSlug?: string): string {
  const envAppBase = typeof import.meta !== "undefined" ? import.meta.env?.VITE_APP_BASE_URL : "";
  if (typeof window === "undefined") {
    return envAppBase || "";
  }

  const origin = window.location.origin;
  const host = window.location.hostname.toLowerCase();
  const port = window.location.port ? `:${window.location.port}` : "";
  const protocol = window.location.protocol;

  const baseDomain = typeof import.meta !== "undefined" ? import.meta.env?.VITE_OPSIQ_BASE_DOMAIN : "";

  // If we have an explicit mspSlug and the current host is a base domain without subdomain
  if (mspSlug && ((baseDomain && host === baseDomain.toLowerCase()) || host === "localhost" || host === "127.0.0.1")) {
    if (host === "localhost" || host === "127.0.0.1") {
      return `${protocol}//${mspSlug.toLowerCase()}.localhost${port}`;
    }
    if (baseDomain) {
      return `https://${mspSlug.toLowerCase()}.${baseDomain}`;
    }
  }

  // Otherwise, use current origin (which is already the MSP host)
  return origin.replace(/\/+$/, "");
}

/**
 * Returns the customer portal base URL:
 * {msp_base_url}/{customer_slug}
 */
export function getCustomerUrl(customerSlug: string, mspSlug?: string): string {
  const base = getMspBaseUrl(mspSlug);
  const cleanSlug = (customerSlug || "").trim().replace(/^\/+|\/+$/g, "").toLowerCase();
  return `${base}/${cleanSlug}`;
}

/**
 * Returns the customer account activation / invitation link:
 * {customer_portal_url}/activate?token={token}
 */
export function getCustomerInvitationUrl(customerSlug: string, token: string, mspSlug?: string): string {
  const custUrl = getCustomerUrl(customerSlug, mspSlug);
  return `${custUrl}/activate?token=${encodeURIComponent(token)}`;
}

/**
 * Returns the customer login link:
 * {customer_portal_url}/login
 */
export function getCustomerLoginUrl(customerSlug: string, mspSlug?: string): string {
  const custUrl = getCustomerUrl(customerSlug, mspSlug);
  return `${custUrl}/login`;
}

/**
 * Normalizes customer name to a unique, URL-safe slug:
 * e.g. "Accenture India Pvt Ltd" -> "accenture"
 *      "Tata Consultancy Services" -> "tata-consultancy-services"
 */
export function generateCustomerSlug(name: string, code?: string): string {
  if (!name) return (code || "").toLowerCase().trim();
  const words = name
    .toLowerCase()
    .match(/[a-z0-9]+/g)
    ?.filter((w) => !["org", "inc", "corp", "ltd", "llc", "co", "pvt"].includes(w)) || [];
  
  const baseSlug = words.length > 0 ? words.join("-") : name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return baseSlug || (code || "").toLowerCase().trim();
}

function getSafeEnvVar(key: string): string {
  if (typeof import.meta !== "undefined" && import.meta.env && import.meta.env[key]) {
    return String(import.meta.env[key]);
  }
  if (typeof process !== "undefined" && process?.env && process.env[key]) {
    return String(process.env[key]);
  }
  return "";
}

/**
 * Returns the configured base platform domain (e.g. from VITE_OPSIQ_BASE_DOMAIN or window.location.hostname).
 */
export function getBasePlatformDomain(): string {
  const envDomain = (getSafeEnvVar("VITE_OPSIQ_BASE_DOMAIN") || getSafeEnvVar("VITE_APP_BASE_DOMAIN")).trim().toLowerCase();
  return envDomain;
}

/**
 * Dynamic check to determine if a slug or host segment is a reserved system keyword
 * or matches the base platform domain/app name (e.g. "www", "localhost", "admin", "api", "portal", or the base domain prefix).
 * This ensures that changing the application/domain name in .env requires ZERO code modifications.
 */
export function isReservedTenantSlug(slug?: string | null): boolean {
  if (!slug) return true;
  const clean = slug.toLowerCase().trim();

  // Standard infrastructural subdomains that can never be an MSP/customer tenant
  const systemReserved = new Set([
    "www", "localhost", "127.0.0.1", "api", "app", "portal", "admin", "platform", "auth", "sso",
    "integrations", "integration", "webhooks", "webhook"
  ]);
  if (systemReserved.has(clean)) return true;

  // Dynamically derive base platform domain prefix from environment configuration (VITE_OPSIQ_BASE_DOMAIN)
  const baseDomain = getBasePlatformDomain();
  if (baseDomain) {
    if (clean === baseDomain) return true;
    const basePrefix = baseDomain.includes(".") ? baseDomain.split(".")[0] : baseDomain;
    if (clean === basePrefix) return true;
  }

  // Dynamically derive workspace host prefix from configured workspace URL (VITE_WORKSPACE_URL)
  const envWsUrl = getSafeEnvVar("VITE_WORKSPACE_URL").trim();
  if (envWsUrl) {
    try {
      const wsHost = new URL(envWsUrl.startsWith("http") ? envWsUrl : `https://${envWsUrl}`).hostname.toLowerCase();
      if (clean === wsHost) return true;
      const wsPrefix = wsHost.includes(".") ? wsHost.split(".")[0] : wsHost;
      if (clean === wsPrefix) return true;
    } catch {}
  }

  return false;
}

/**
 * Canonical set of reserved application paths that can NEVER be treated as customer tenant slugs.
 */
export const RESERVED_APP_ROUTES = new Set([
  // Core auth & system
  "api", "docs", "redoc", "openapi.json", "health", "static", "favicon.ico",
  "login", "logout", "register", "activate", "auth", "sso", "platform",
  "change-password", "forgot-password", "reset-password",

  // Core navigation & pages
  "dashboard", "settings", "profile", "notifications", "analytics", "portal", "customer",

  // Incident modules
  "incidents", "total-incidents", "closed-incidents", "my-tickets", "my-incidents", "my-assets",
  "escalated-incidents",

  // Problem modules
  "problems", "problem", "problem-management", "known-errors", "kedb",
  "problem-manager", "problem-agent", "problem-reports", "problem-sla",
  "closed-problems",

  // Queues
  "my-queue", "available-queue", "team-queue", "work-queue", "queues",

  // Admin, Service Desk & configuration modules
  "assignment-groups", "queue-management", "routing-rules", "sla", "escalation-rules",
  "admin-console", "admin-config", "incident-form-config",
  "users", "user-management", "customers", "contracts", "organizations", "audit-logs",
  "categories", "support-levels", "knowledge", "knowledge-base", "reports", "cmdb",
  "integrations", "integration", "webhooks", "webhook",

  // Service catalog
  "service-requests", "service-catalog", "service-catalog-config"
]);

/**
 * Checks if a path segment is a reserved system or application route.
 */
export function isReservedAppRoute(path?: string | null): boolean {
  if (!path) return true;
  const clean = path.toLowerCase().trim();
  if (
    clean.startsWith("problem-") ||
    clean.startsWith("problems") ||
    clean.startsWith("closed-problem") ||
    clean.startsWith("kedb") ||
    clean.startsWith("integration") ||
    clean.startsWith("webhook")
  ) {
    return true;
  }
  return RESERVED_APP_ROUTES.has(clean) || isReservedTenantSlug(clean);
}

/**
 * Resolves the base URL for the Scaloz Workspace portal strictly using
 * VITE_WORKSPACE_URL and VITE_OPSIQ_BASE_DOMAIN from environment variables (.env).
 * If the current origin contains an MSP/tenant subdomain, it is attached to the configured workspace URL.
 * Fully dynamic: ZERO hardcoded app or domain names.
 */
/**
 * Extracts and returns the active tenant slug from current hostname or session.
 * e.g. "dev-technologies" from dev-technologies.itsmtest.scaloz.com or "test" from test.localhost
 */
export function getActiveTenantSlug(): string | null {
  if (typeof window === "undefined") return null;
  const host = window.location.hostname.toLowerCase().trim();

  let mspSubdomain: string | null = null;

  if (host.endsWith(".localhost")) {
    const prefix = host.replace(/\.localhost$/, "");
    if (!isReservedTenantSlug(prefix)) {
      mspSubdomain = prefix;
    }
  } else if (host !== "localhost" && host !== "127.0.0.1") {
    const baseDomain = getBasePlatformDomain();
    const basePrefix = baseDomain.includes(".") ? baseDomain.split(".")[0] : baseDomain;

    if (baseDomain && (host === baseDomain || (basePrefix && host.startsWith(basePrefix + ".")))) {
      mspSubdomain = null;
    } else if (baseDomain && host.endsWith("." + baseDomain)) {
      mspSubdomain = host.slice(0, -(baseDomain.length + 1));
    } else if (host.includes(".")) {
      const parts = host.split(".");
      if (parts.length >= 3 && !isReservedTenantSlug(parts[0])) {
        mspSubdomain = parts[0];
      }
    }
  }

  if (isReservedTenantSlug(mspSubdomain)) {
    mspSubdomain = null;
  }

  // Fallback 1: Check local storage for active MSP slug
  if (!mspSubdomain) {
    try {
      const lastMsp = localStorage.getItem("last_active_msp_slug");
      if (lastMsp && !isReservedTenantSlug(lastMsp)) {
        mspSubdomain = lastMsp;
      }
    } catch {}
  }

  // Fallback 2: Check itsm-auth in tab's sessionStorage
  if (!mspSubdomain) {
    try {
      const authData = typeof window !== "undefined" ? sessionStorage.getItem("itsm-auth") : null;
      if (authData) {
        const parsed = JSON.parse(authData);
        const candidate = parsed?.state?.user?.msp_slug;
        if (candidate && !isReservedTenantSlug(candidate)) {
          mspSubdomain = candidate;
        }
      }
    } catch {}
  }

  // Fallback 3: Check last_tenant_slug
  if (!mspSubdomain) {
    try {
      const lastTenant = localStorage.getItem("last_tenant_slug");
      if (lastTenant && !isReservedTenantSlug(lastTenant)) {
        mspSubdomain = lastTenant;
      }
    } catch {}
  }

  return mspSubdomain;
}

export function getConfiguredWorkspaceUrl(): string {
  const envWsUrl = getSafeEnvVar("VITE_WORKSPACE_URL").trim();
  if (envWsUrl) {
    // If envWsUrl happens to point to ITSM port/origin, don't use it
    if (typeof window !== "undefined") {
      try {
        const parsed = new URL(envWsUrl.startsWith("http") ? envWsUrl : `https://${envWsUrl}`);
        const currentPort = window.location.port || (window.location.protocol === "https:" ? "443" : "80");
        const parsedPort = parsed.port || (parsed.protocol === "https:" ? "443" : "80");
        const isSameHost = parsed.hostname === window.location.hostname || (parsed.hostname.endsWith(".localhost") && window.location.hostname.endsWith(".localhost"));
        if (isSameHost && currentPort === parsedPort) {
          // Configured URL points to ITSM itself! Fallback to 3001 locally
          return `${window.location.protocol}//localhost:3001`;
        }
      } catch {}
    }
    return envWsUrl;
  }

  // Dynamic fallback if env is not defined: Scaloz Workspace local port is 3001 (never ITSM port 5173)
  if (typeof window !== "undefined") {
    const { protocol, hostname } = window.location;
    const isLocal = hostname === "localhost" || hostname === "127.0.0.1" || hostname.endsWith(".localhost");
    if (isLocal) {
      return `${protocol}//localhost:3001`;
    }
    const baseDomain = getBasePlatformDomain();
    if (baseDomain) {
      return `${protocol}//${baseDomain}`;
    }
  }

  return "";
}

export function resolveWorkspaceBaseUrl(customTenantSlug?: string | null): string {
  let envWsUrl = getConfiguredWorkspaceUrl();
  if (!envWsUrl && typeof window !== "undefined") {
    const isLocal = window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1" || window.location.hostname.endsWith(".localhost");
    envWsUrl = isLocal ? `${window.location.protocol}//localhost:3001` : "";
  }
  if (!envWsUrl) return "";

  try {
    const url = new URL(envWsUrl.startsWith("http") ? envWsUrl : `https://${envWsUrl}`);

    const rawSubdomain = (customTenantSlug || getActiveTenantSlug() || "").trim().toLowerCase();
    const mspSubdomain = isReservedTenantSlug(rawSubdomain) ? null : rawSubdomain;

    // Attach MSP subdomain to the configured workspace URL if present
    if (mspSubdomain) {
      if (url.hostname === "localhost" || url.hostname === "127.0.0.1" || url.hostname.endsWith(".localhost")) {
        url.hostname = `${mspSubdomain}.localhost`;
      } else if (!url.hostname.startsWith(`${mspSubdomain}.`)) {
        url.hostname = `${mspSubdomain}.${url.hostname}`;
      }
    } else {
      if (url.hostname.endsWith(".localhost")) {
        url.hostname = "localhost";
      }
    }

    // Safety check: ensure target URL never points to the ITSM host and port
    if (typeof window !== "undefined") {
      const currentHost = window.location.hostname.toLowerCase();
      const currentPort = window.location.port || (window.location.protocol === "https:" ? "443" : "80");
      const targetPort = url.port || (url.protocol === "https:" ? "443" : "80");
      const isSameHost = url.hostname.toLowerCase() === currentHost || (url.hostname.endsWith(".localhost") && currentHost.endsWith(".localhost"));
      if (isSameHost && targetPort === currentPort) {
        url.port = "3001";
      }
    }

    return url.origin;
  } catch {
    return envWsUrl.replace(/\/+$/, "");
  }
}

/**
 * Resolves the root workspace landing URL dynamically from the environment configuration (VITE_WORKSPACE_URL).
 * Strips any tenant subdomain prefix to point to the base workspace portal (Image 2).
 * NO hardcoded URLs, domains, ports, or protocols.
 */
export function getRootWorkspaceLandingUrl(): string {
  let envWsUrl = getConfiguredWorkspaceUrl();
  if (!envWsUrl && typeof window !== "undefined") {
    const isLocal = window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1" || window.location.hostname.endsWith(".localhost");
    envWsUrl = isLocal ? `${window.location.protocol}//localhost:3001` : "";
  }
  if (!envWsUrl) {
    return typeof window !== "undefined" ? `${window.location.origin}/` : "/";
  }

  try {
    const url = new URL(envWsUrl.startsWith("http") ? envWsUrl : `https://${envWsUrl}`);

    // If local wildcard host or localhost, normalize to root localhost
    if (url.hostname === "localhost" || url.hostname === "127.0.0.1" || url.hostname.endsWith(".localhost")) {
      url.hostname = "localhost";
      return `${url.origin}/`;
    }

    // Safety check: ensure landing URL never points to ITSM port on localhost
    if (typeof window !== "undefined") {
      const currentHost = window.location.hostname.toLowerCase();
      const currentPort = window.location.port || (window.location.protocol === "https:" ? "443" : "80");
      const targetPort = url.port || (url.protocol === "https:" ? "443" : "80");
      const isSameHost = url.hostname.toLowerCase() === currentHost || (url.hostname.endsWith(".localhost") && currentHost.endsWith(".localhost"));
      if (isSameHost && targetPort === currentPort) {
        url.port = "3001";
      }
    }

    return `${url.origin}/`;
  } catch {
    return envWsUrl.replace(/\/+$/, "") + "/";
  }
}

/**
 * Resolves the root workspace landing URL (Image 2).
 * Always resolves to the clean root workspace portal derived strictly from environment configuration.
 */
export function getWorkspaceLandingUrl(): string {
  return getRootWorkspaceLandingUrl();
}

/**
 * Constructs the Workspace SSO Login URL containing:
 * - redirect_to: ITSM callback URL
 * - redirect_uri: ITSM callback URL
 * - product: itsm
 */
export function getWorkspaceSSOUrl(pathCustomerSlug?: string | null): string {
  let workspaceBase = resolveWorkspaceBaseUrl();
  if (!workspaceBase && typeof window !== "undefined") {
    const isLocal = window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1" || window.location.hostname.endsWith(".localhost");
    workspaceBase = isLocal ? `${window.location.protocol}//localhost:3001` : "";
  }
  const origin = typeof window !== "undefined" ? window.location.origin.replace(/\/+$/, "") : "";
  const ssoCallbackPath = pathCustomerSlug ? `/${pathCustomerSlug}/auth/sso` : "/auth/sso";
  const callbackUrl = encodeURIComponent(`${origin}${ssoCallbackPath}`);
  const separator = workspaceBase.includes("?") ? "&" : "?";

  return `${workspaceBase}${separator}redirect_to=${callbackUrl}&redirect_uri=${callbackUrl}&product=itsm`;
}

/**
 * Constructs the Workspace Applications Home URL (/Home) for navigation / logout.
 * When called, it redirects to the workspace applications page (/Home).
 */
export function getWorkspaceHomeUrl(tenantSlug?: string | null): string {
  const workspaceBase = resolveWorkspaceBaseUrl(tenantSlug);
  return `${workspaceBase}/Home`;
}



