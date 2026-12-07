/**
 * Tenant Store — resolves MSP and Customer identity from the browser URL.
 *
 * Security: This store is INFORMATIONAL ONLY.
 * - MSP slug is parsed from window.location.hostname (subdomain).
 * - Customer slug is parsed from window.location.pathname (first path segment).
 * - These values are NEVER used for authorization.
 * - All authorization is enforced server-side using the authenticated JWT.
 * - The backend validates that the URL tenant == JWT tenant and returns 403 if they differ.
 *
 * URL Architecture:
 *   opsiq.scaloz.com                        → Super Admin portal
 *   <msp-slug>.opsiq.scaloz.com             → MSP portal
 *   <msp-slug>.opsiq.scaloz.com/<customer>  → Customer portal under MSP
 */

import { create } from "zustand";
import { isReservedTenantSlug, RESERVED_APP_ROUTES, isReservedAppRoute } from "../utils/urlUtils";

export type TenantScopeType = "msp" | "customer" | "unknown";

export interface TenantState {
  /** MSP slug parsed from subdomain e.g. "xevyte" from xevyte.opsiq.scaloz.com */
  mspSlug: string | null;
  /** Customer slug parsed from path prefix e.g. "accenture" from /accenture/dashboard */
  customerSlug: string | null;
  /** Base path for all customer routes e.g. "/accenture" */
  basePath: string;
  /** Whether this is local development (localhost) */
  isLocalDev: boolean;
  /** Whether this is the super admin portal (no subdomain) */
  isSuperAdminPortal: boolean;
  /** Derived scope type */
  scopeType: TenantScopeType;
  /** Whether resolution is complete */
  isResolved: boolean;

  /** Initialize by reading hostname + pathname */
  resolve: (baseDomain?: string) => void;
  /** Reset (called on logout) */
  reset: () => void;
}

/** Path segments that are NOT customer slugs */
const RESERVED_PATHS = RESERVED_APP_ROUTES;

const DEFAULT_BASE_DOMAIN = import.meta.env.VITE_OPSIQ_BASE_DOMAIN || window.location.hostname;

function parseTenantFromUrl(baseDomain: string): {
  mspSlug: string | null;
  customerSlug: string | null;
  isLocalDev: boolean;
  isSuperAdminPortal: boolean;
} {
  const host = window.location.hostname.toLowerCase();
  const isPlainLocalhost = host === "localhost" || host === "127.0.0.1" || host.endsWith(".localhost") || host.startsWith("192.168.");
  const isLocalhostSubdomain = host.endsWith(".localhost");
  const isLocalDotDomain = host.endsWith(".local") || isLocalhostSubdomain;
  const isLocalDev = isPlainLocalhost || isLocalDotDomain;

  let mspSlug: string | null = null;
  let customerSlug: string | null = null;
  let isSuperAdminPortal = false;

  const lowerBase = (baseDomain || window.location.hostname).toLowerCase();

  if (isPlainLocalhost) {
    /**
     * LOCALHOST PATH-BASED MODE:
     *   localhost:5173 / 127.0.0.1
     *   First segment = MSP slug, second segment = Customer slug
     */
    const pathParts = window.location.pathname.split("/").filter(Boolean);

    if (pathParts.length > 0) {
      const seg0 = pathParts[0].toLowerCase();
      if (!isReservedAppRoute(seg0)) {
        if (pathParts.length >= 2) {
          const seg1 = pathParts[1].toLowerCase();
          if (!isReservedAppRoute(seg1)) {
            mspSlug = seg0;
            customerSlug = seg1;
          } else {
            // Path is /:customerSlug/:action (e.g. /nan/dashboard, /nan/login, /nan/incidents)
            customerSlug = seg0;
            try {
              const rawAuth = typeof window !== "undefined" ? (sessionStorage.getItem("itsm-auth") || localStorage.getItem("itsm-auth")) : null;
              if (rawAuth) {
                const parsed = JSON.parse(rawAuth);
                mspSlug = parsed?.state?.user?.msp_slug || null;
              }
            } catch {}
          }
        } else {
          // Path is /:customerSlug (e.g. /nan)
          customerSlug = seg0;
          try {
            const rawAuth = typeof window !== "undefined" ? (sessionStorage.getItem("itsm-auth") || localStorage.getItem("itsm-auth")) : null;
            if (rawAuth) {
              const parsed = JSON.parse(rawAuth);
              mspSlug = parsed?.state?.user?.msp_slug || null;
            }
          } catch {}
        }
      }
    }
  } else {
    /**
     * DYNAMIC SUBDOMAIN MODE (Works for *.localhost, *.local, test env, production, or custom domains):
     *   Subdomain = mspSlug
     *   First path segment (if not reserved) = customerSlug
     */
    const basePrefix = lowerBase.includes(".") ? lowerBase.split(".")[0] : lowerBase;
    if (host === lowerBase || (basePrefix && host.startsWith(basePrefix + ".")) || host.startsWith("admin.")) {
      isSuperAdminPortal = true;
    } else if (isLocalhostSubdomain) {
      // e.g. xevyte-msp-1.localhost
      const prefix = host.replace(/\.localhost$/, "");
      if (prefix && prefix !== "localhost" && prefix !== "www") {
        mspSlug = prefix;
      }
    } else if (isLocalDotDomain) {
      // e.g. <mspSlug>.local
      const prefix = host.replace(/\.local$/, "");
      const basePrefix = lowerBase.replace(/\.local$/, "");
      if (prefix === basePrefix || prefix === "admin" || isReservedTenantSlug(prefix)) {
        isSuperAdminPortal = true;
      } else {
        mspSlug = prefix;
      }
    } else if (host.endsWith("." + lowerBase)) {
      // e.g. xevyte.test.opsiq.scaloz.com where baseDomain is test.opsiq.scaloz.com
      const prefix = host.slice(0, host.length - lowerBase.length - 1);
      if (prefix && prefix !== "www") {
        mspSlug = prefix;
      }
    } else if (host.includes(".")) {
      // Fallback: first host segment if it contains dots
      const parts = host.split(".");
      if (parts.length >= 2 && parts[0] !== "www" && parts[0] !== "localhost") {
        mspSlug = parts[0];
      }
    }

    // Parse customer slug from first path segment
    const pathParts = window.location.pathname.split("/").filter(Boolean);
    if (pathParts.length > 0) {
      const firstSegment = pathParts[0].toLowerCase();
      if (!isReservedAppRoute(firstSegment)) {
        customerSlug = firstSegment;
      }
    }
  }

  return { mspSlug, customerSlug, isLocalDev, isSuperAdminPortal };
}


export const useTenantStore = create<TenantState>((set) => ({
  mspSlug: null,
  customerSlug: null,
  basePath: "",
  isLocalDev: true,
  isSuperAdminPortal: false,
  scopeType: "unknown",
  isResolved: false,

  resolve: (baseDomain = DEFAULT_BASE_DOMAIN) => {
    const { mspSlug, customerSlug, isLocalDev, isSuperAdminPortal } =
      parseTenantFromUrl(baseDomain);

    // basePath = the URL prefix for all routes belonging to this tenant
    // Localhost path-based: /xevyte (MSP) or /xevyte/accenture (customer)
    // Production & *.local subdomain: "" (MSP) or /accenture (customer)
    const host = window.location.hostname.toLowerCase();
    const isLocalhost = host === "localhost" || host === "127.0.0.1" || host.startsWith("192.168.");

    let basePath = "";
    if (isLocalhost) {
      if (mspSlug && customerSlug) basePath = `/${mspSlug}/${customerSlug}`;
      else if (mspSlug) basePath = `/${mspSlug}`;
    } else {
      if (customerSlug) basePath = `/${customerSlug}`;
    }


    let scopeType: TenantScopeType = "unknown";
    if (customerSlug) {
      scopeType = "customer";
    } else if (mspSlug || isLocalDev) {
      scopeType = "msp";
    }

    if (mspSlug && !isReservedTenantSlug(mspSlug) && !isLocalDev) {
      try {
        localStorage.setItem("last_active_msp_slug", mspSlug);
      } catch {}
    }

    set({
      mspSlug,
      customerSlug,
      basePath,
      isLocalDev,
      isSuperAdminPortal,
      scopeType,
      isResolved: true,
    });
  },


  reset: () => {
    set({
      mspSlug: null,
      customerSlug: null,
      basePath: "",
      isLocalDev: true,
      isSuperAdminPortal: false,
      scopeType: "unknown",
      isResolved: false,
    });
  },
}));
