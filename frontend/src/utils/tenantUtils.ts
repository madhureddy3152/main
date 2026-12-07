import { useTenantStore } from "../store/tenantStore";

export function resolveTenantHref(href: string, user: any): string {
  const cleanHref = href.startsWith("/") ? href : `/${href}`;
  const target = cleanHref === "/" ? "/dashboard" : cleanHref;

  // Only customer users (who belong to a customer organization) use customer route prefixes
  const isCustomerUser = Boolean(user?.customer_id || user?.customer_slug);
  const customerSlug = isCustomerUser
    ? (user?.customer_slug || (user?.customer_code ? user.customer_code.toLowerCase() : "") || useTenantStore.getState().customerSlug || "").trim()
    : "";

  // If user is attached to a customer organization, prefix routes with /:customerSlug
  if (customerSlug) {
    if (target.startsWith(`/${customerSlug}`)) return target;
    return `/${customerSlug}${target}`;
  }

  return target;
}

export function formatShortTenantName(name?: string | null): string {
  const clean = (name || "").trim();
  if (!clean) return "";
  const words = clean.split(/\s+/);
  return words.length >= 2 ? words[0] : clean;
}

export function formatMspInternalCustomerLabel(
  rawName?: string | null,
  mspName?: string | null,
  fallback = "MSP Internal"
): string {
  const trimmed = (rawName || "").trim();
  if (trimmed) {
    const match = trimmed.match(/^(.*?)\s*\(Internal\)$/i);
    if (match) {
      const base = (mspName || match[1] || "").trim();
      const shortBase = formatShortTenantName(base);
      return shortBase ? `${shortBase} (Internal)` : fallback;
    }
    return trimmed;
  }
  const shortMsp = formatShortTenantName(mspName);
  return shortMsp ? `${shortMsp} (Internal)` : fallback;
}

