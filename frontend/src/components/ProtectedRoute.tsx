import { useEffect, useState } from "react";
import { Navigate, Outlet, useLocation } from "react-router-dom";
import { useAuthStore, isLoggingOut } from "../store/authStore";
import { getUserTierInfo } from "../utils/roleUtils";
import { isReservedAppRoute } from "../utils/urlUtils";

/**
 * Protects routes that require authentication.
 * On first load: if a token exists in sessionStorage but user profile not yet loaded,
 * re-fetch the profile before deciding to render or redirect.
 */
export function ProtectedRoute() {
  const { isAuthenticated, token, fetchMe, user } = useAuthStore();
  const [isChecking, setIsChecking] = useState(false);
  const location = useLocation();

  useEffect(() => {
    let isMounted = true;
    if (token && !user) {
      setIsChecking(true);
      fetchMe().finally(() => {
        if (isMounted) setIsChecking(false);
      });
    } else {
      setIsChecking(false);
    }
    return () => {
      isMounted = false;
    };
  }, [token, user, fetchMe]);

  const hasSSOToken =
    location.search.includes("scaloz_token=") ||
    location.search.includes("sso_token=") ||
    location.search.includes("token=") ||
    location.search.includes("jwt=") ||
    location.search.includes("access_token=");

  // 1. Fresh incoming SSO token in URL -> Always prioritize redirecting to login to consume token
  if (hasSSOToken) {
    try {
      sessionStorage.removeItem("itsm_logging_out");
    } catch {}
    const pathParts = location.pathname.split("/").filter(Boolean);
    const pathCustomerSlug = pathParts.length > 0 && !isReservedAppRoute(pathParts[0].toLowerCase())
      ? pathParts[0].toLowerCase()
      : null;

    const loginTarget = pathCustomerSlug
      ? `/${pathCustomerSlug}/login${location.search}`
      : `/login${location.search}`;

    return <Navigate to={loginTarget} replace />;
  }

  // 2. Still verifying token validity — show spinner
  if (isChecking || (token && !user)) {
    return (
      <div className="flex h-screen items-center justify-center bg-gray-50">
        <div className="text-center">
          <div className="inline-block h-8 w-8 animate-spin rounded-full border-4 border-solid border-brand-600 border-r-transparent" />
          <p className="mt-3 text-sm text-gray-500 font-medium">Loading workspace...</p>
        </div>
      </div>
    );
  }

  // 3. If logout in progress, wait for window.location navigation to Applications Home without flashing /login
  if (isLoggingOut) {
    return (
      <div className="flex h-screen items-center justify-center bg-gray-50">
        <div className="text-center">
          <div className="inline-block h-8 w-8 animate-spin rounded-full border-4 border-solid border-brand-600 border-r-transparent" />
          <p className="mt-3 text-sm text-gray-500 font-medium">Redirecting to Applications...</p>
        </div>
      </div>
    );
  }

  // 4. Unauthenticated -> redirect to login
  if (!token || (!user && !isAuthenticated)) {
    const returnTo = location.pathname + location.search;
    const pathParts = location.pathname.split("/").filter(Boolean);
    const pathCustomerSlug = pathParts.length > 0 && !isReservedAppRoute(pathParts[0].toLowerCase())
      ? pathParts[0].toLowerCase()
      : null;

    if (
      returnTo &&
      returnTo !== "/" &&
      !returnTo.startsWith("/login") &&
      !returnTo.startsWith("/auth") &&
      !hasSSOToken &&
      !returnTo.includes("token=") &&
      !returnTo.includes("redirect_to=") &&
      !returnTo.includes("product=")
    ) {
      try {
        sessionStorage.setItem("sso_return_destination", returnTo);
        localStorage.setItem("sso_return_destination", returnTo);
      } catch {}
    }

    const loginTarget = pathCustomerSlug
      ? `/${pathCustomerSlug}/login${hasSSOToken ? location.search : ""}`
      : `/login${hasSSOToken ? location.search : ""}`;

    return <Navigate to={loginTarget} replace />;
  }

  // Deactivated/Disabled user guard
  if (user && (user.is_active === false || user.activation_status === "Disabled" || user.activation_status === "Deactivated")) {
    try {
      sessionStorage.removeItem("itsm-auth");
      localStorage.removeItem("itsm-auth");
    } catch {}
    return <Navigate to="/login" replace />;
  }

  // Mandatory First-Login Password Change Guard
  if (user && user.must_change_password === true && location.pathname !== "/change-password") {
    return <Navigate to="/change-password" replace />;
  }


  // Independent ITSM Access Guard:
  if (user && user.has_itsm_access === false) {
    return (
      <div className="flex h-screen items-center justify-center bg-gray-50 p-6">
        <div className="max-w-md w-full bg-white rounded-lg shadow-xl p-8 border border-gray-200 text-center">
          <div className="h-12 w-12 bg-[#EEF6FD] text-[#1B45A8] rounded-full flex items-center justify-center mx-auto mb-4 font-bold text-lg">
            🔒
          </div>
          <h2 className="text-lg font-bold text-gray-900 mb-2">ITSM Access Required</h2>
          <p className="text-sm text-gray-600 mb-6">
            Your account does not have active access to the ITSM application.
          </p>
          <button
            onClick={() => useAuthStore.getState().logout()}
            className="w-full py-2 px-4 border border-gray-300 text-gray-700 hover:bg-gray-50 font-bold text-xs rounded-lg transition"
          >
            Sign Out
          </button>
        </div>
      </div>
    );
  }

  // Customer Session Mismatch Guard:
  // If user is authenticated, but the URL path targets a specific customer portal (e.g. /nan or /nan/dashboard),
  // and the currently logged in user's customer_slug does NOT match this customer (e.g. they are an MSP employee
  // or a user belonging to another customer organization), terminate the mismatched session and redirect to that customer's login.
  if (user) {
    const pathParts = location.pathname.split("/").filter(Boolean);
    const pathCustomerSlug = pathParts.length > 0 && !isReservedAppRoute(pathParts[0].toLowerCase())
      ? pathParts[0].toLowerCase()
      : null;

    if (pathCustomerSlug) {
      const userCustomerSlug = (user.customer_slug || (user.customer_code ? user.customer_code.toLowerCase() : "")).trim();
      if (userCustomerSlug !== pathCustomerSlug) {
        const returnTo = location.pathname + location.search;
        try {
          if (returnTo && !returnTo.includes("/login")) {
            sessionStorage.setItem("sso_return_destination", returnTo);
            localStorage.setItem("sso_return_destination", returnTo);
          }
        } catch {}
        console.warn(`Customer session mismatch: active session is '${userCustomerSlug || "msp"}' but requested customer is '${pathCustomerSlug}'. Terminating session to allow switching.`);
        useAuthStore.getState().clearSession({ preserveReturnTo: true });
        return <Navigate to={`/${pathCustomerSlug}/login`} replace />;
      }
    }
  }

  return <Outlet />;
}

/**
 * Role-based guard. Redirects to / (dashboard) if user doesn't have required role.
 */
export function RoleRoute({ roles }: { roles: string[] }) {
  const user = useAuthStore((s) => s.user);

  if (!user) return null;

  const tierInfo = getUserTierInfo(user);
  const userRole = (user.role || "").toLowerCase().trim();
  const normalizedRoles = roles.map((r) => r.toLowerCase().trim());

  const isAdminRole =
    tierInfo.isAdmin ||
    tierInfo.isCustomerAdmin ||
    ["admin", "msp_admin", "customer_admin", "customeradmin", "customer admin", "administrator"].includes(userRole);

  const isAllowed =
    (normalizedRoles.includes("admin") && isAdminRole) ||
    normalizedRoles.includes(tierInfo.roleKey) ||
    normalizedRoles.includes(userRole) ||
    (normalizedRoles.includes("l3_engineer") && tierInfo.isL3Engineer) ||
    (normalizedRoles.includes("l2_engineer") && (tierInfo.isL2Engineer || tierInfo.isL3Engineer)) ||
    (normalizedRoles.includes("l1_agent") && (tierInfo.isL1Agent || tierInfo.isL2Engineer || tierInfo.isL3Engineer)) ||
    (normalizedRoles.includes("customer_agent") && (tierInfo.isL1Agent || tierInfo.isL2Engineer || tierInfo.isL3Engineer)) ||
    (normalizedRoles.includes("agent") && (tierInfo.isL1Agent || tierInfo.isL2Engineer || tierInfo.isL3Engineer));

  if (!isAllowed) {
    return <Navigate to="/" replace />;
  }

  return <Outlet />;
}
