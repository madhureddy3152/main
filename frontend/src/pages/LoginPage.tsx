import React, { useEffect, useState, useRef } from "react";
import { useAuthStore, isLoggingOut } from "../store/authStore";
import { useNavigate } from "react-router-dom";
import { AlertCircle, Sparkles } from "lucide-react";
import { InactiveAccountBlock } from "../components/auth/InactiveAccountBlock";
import { ItsmLogo } from "../components/ItsmLogo";
import { getWorkspaceSSOUrl, getWorkspaceHomeUrl, getWorkspaceLandingUrl, isReservedAppRoute } from "../utils/urlUtils";

// Module-level guard to survive React 18 StrictMode remounts & re-renders
let ssoInFlight = false;
let ssoConsumedToken: string | null = null;

export function LoginPage() {
  const { loginWithSSO, isAuthenticated, token } = useAuthStore();
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const [inactiveInfo, setInactiveInfo] = useState<{
    accountName: string;
    accountCode?: string;
    accountType?: "customer" | "user" | string;
    message?: string;
  } | null>(null);

  const hasRedirected = useRef(false);

  const [isProcessing, setIsProcessing] = useState(() => {
    if (typeof window !== "undefined") {
      const p = new URLSearchParams(window.location.search);
      return !!(
        p.get("scaloz_token") ||
        p.get("sso_token") ||
        p.get("token") ||
        p.get("access_token") ||
        p.get("jwt") ||
        (window.location.hash && (window.location.hash.includes("token") || window.location.hash.includes("scaloz")))
      );
    }
    return ssoInFlight;
  });

  const getActiveCustomerSlug = (): string | null => {
    const urlParams = new URLSearchParams(window.location.search);
    const pathParts = window.location.pathname.split("/").filter(Boolean);
    let pathCustomerSlug = pathParts.length > 0 && !isReservedAppRoute(pathParts[0].toLowerCase())
      ? pathParts[0].toLowerCase()
      : null;

    if (!pathCustomerSlug) {
      const returnParam = urlParams.get("return_to");
      if (returnParam) {
        const returnParts = returnParam.split("/").filter(Boolean);
        if (returnParts.length > 0 && !isReservedAppRoute(returnParts[0].toLowerCase())) {
          pathCustomerSlug = returnParts[0].toLowerCase();
        }
      }
    }

    return pathCustomerSlug;
  };

  const triggerRedirectToWorkspace = () => {
    ssoInFlight = false;
    ssoConsumedToken = null;
    const pathCustomerSlug = getActiveCustomerSlug();
    const targetUrl = getWorkspaceSSOUrl(pathCustomerSlug);
    window.location.replace(targetUrl);
  };

  useEffect(() => {
    const urlParams = new URLSearchParams(window.location.search);
    const pathCustomerSlug = getActiveCustomerSlug();

    // 1. Extract SSO token from query string, hash, or nested return_to
    let ssoToken =
      urlParams.get("scaloz_token") ||
      urlParams.get("sso_token") ||
      urlParams.get("token") ||
      urlParams.get("access_token") ||
      urlParams.get("jwt");

    // Fallback 1: check URL hash fragment (e.g. #scaloz_token=... or #token=...)
    if (!ssoToken && window.location.hash) {
      try {
        const hashParams = new URLSearchParams(window.location.hash.replace(/^#\/?/, ""));
        ssoToken =
          hashParams.get("scaloz_token") ||
          hashParams.get("sso_token") ||
          hashParams.get("token") ||
          hashParams.get("access_token") ||
          hashParams.get("jwt");
      } catch {}
    }

    // Fallback 2: nested in return_to
    if (!ssoToken && urlParams.has("return_to")) {
      const returnVal = urlParams.get("return_to") || "";
      if (returnVal.includes("?")) {
        const nestedParams = new URLSearchParams(returnVal.split("?")[1]);
        ssoToken =
          nestedParams.get("scaloz_token") ||
          nestedParams.get("sso_token") ||
          nestedParams.get("token") ||
          nestedParams.get("access_token") ||
          nestedParams.get("jwt");
      }
    }

    // 1. If an incoming SSO token is present, verify and consume it
    if (ssoToken) {
      if (ssoConsumedToken === ssoToken || ssoInFlight) {
        return;
      }
      ssoConsumedToken = ssoToken;
      ssoInFlight = true;
      setIsProcessing(true);

      const watchdogTimer = window.setTimeout(() => {
        if (ssoInFlight) {
          ssoInFlight = false;
          ssoConsumedToken = null;
          setIsProcessing(false);
          setError("Authentication session timed out. Please try logging in again via Scaloz Workspace.");
        }
      }, 12000);

      loginWithSSO(ssoToken)
        .then((res) => {
          window.clearTimeout(watchdogTimer);
          ssoInFlight = false;
          setIsProcessing(false);

          try {
            const cleanPath = window.location.pathname;
            window.history.replaceState({}, document.title, cleanPath);
          } catch {}

          const returnDest =
            sessionStorage.getItem("sso_return_destination") ||
            localStorage.getItem("sso_return_destination");
          sessionStorage.removeItem("sso_return_destination");
          localStorage.removeItem("sso_return_destination");

          const currentUser = useAuthStore.getState().user;
          const userCustSlug = (currentUser?.customer_slug || (currentUser?.customer_code ? currentUser.customer_code.toLowerCase() : "")).trim();
          const isCustomerUser = Boolean(currentUser?.customer_id || userCustSlug);

          // Compute destination strictly based on credentials:
          let targetDestination = "";
          if (isCustomerUser && userCustSlug) {
            const firstSeg = returnDest ? returnDest.split("/").filter(Boolean)[0]?.toLowerCase() : null;
            const isCleanUnscopedRoute = Boolean(
              returnDest &&
              firstSeg &&
              isReservedAppRoute(firstSeg) &&
              !returnDest.startsWith("/login") &&
              !returnDest.startsWith("/auth")
            );
            // Customer user: honor matching /:customerSlug route, or safely prefix unprefixed routes (e.g. /incidents/:id)
            if (
              returnDest &&
              returnDest.startsWith(`/${userCustSlug}`) &&
              !returnDest.startsWith(`/${userCustSlug}/login`) &&
              !returnDest.startsWith(`/${userCustSlug}/auth`)
            ) {
              targetDestination = returnDest;
            } else if (isCleanUnscopedRoute && returnDest) {
              targetDestination = `/${userCustSlug}${returnDest.startsWith("/") ? returnDest : `/${returnDest}`}`;
            } else {
              targetDestination = `/${userCustSlug}/dashboard`;
            }
          } else {
            // MSP user: if returnDest is valid and not customer-scoped, use it; otherwise /dashboard
            const pathFirstSeg = returnDest ? returnDest.split("/").filter(Boolean)[0]?.toLowerCase() : null;
            const isCustScopedReturn = pathFirstSeg && !isReservedAppRoute(pathFirstSeg);

            if (
              returnDest &&
              returnDest !== "/" &&
              !isCustScopedReturn &&
              !returnDest.startsWith("/login") &&
              !returnDest.startsWith("/auth") &&
              !returnDest.includes("token=") &&
              !returnDest.includes("redirect_to=") &&
              !returnDest.includes("product=")
            ) {
              targetDestination = returnDest;
            } else {
              targetDestination = "/dashboard";
            }
          }

          window.location.href = targetDestination;
        })
        .catch((err: any) => {
          window.clearTimeout(watchdogTimer);
          ssoInFlight = false;
          ssoConsumedToken = null;
          setIsProcessing(false);

          try {
            const cleanPath = window.location.pathname;
            window.history.replaceState({}, document.title, cleanPath);
          } catch {}

          console.error("Scaloz Workspace SSO Verification Failed:", err);
          const detail = err?.response?.data?.detail;
          if (detail && typeof detail === "object" && detail.error_code === "ACCOUNT_INACTIVE") {
            setInactiveInfo({
              accountName: detail.account_name || "Account",
              accountCode: detail.account_code || "N/A",
              accountType: detail.account_type || "user",
              message: detail.message,
            });
            return;
          }
          if (
            (typeof detail === "string" && (
              detail.toLowerCase().includes("inactive") ||
              detail.toLowerCase().includes("deactivated") ||
              detail.toLowerCase().includes("disabled")
            )) ||
            (detail && typeof detail === "object" && detail.error_code === "ORGANIZATION_INACTIVE")
          ) {
            setInactiveInfo({
              accountName: "Account Access Disabled",
              accountCode: "N/A",
              accountType: "user",
              message: typeof detail === "string" ? detail : (detail?.message || "This account or customer organization has been deactivated. Contact your administrator to restore access."),
            });
            return;
          }
          setError(typeof detail === "string" ? detail : (detail?.message || "Scaloz Workspace SSO authentication failed. Please log in again via Scaloz Workspace."));
        });
      return () => {
        window.clearTimeout(watchdogTimer);
      };
    }

    if (ssoInFlight) {
      return;
    }

    // 2. If NO ssoToken and user is already authenticated in ITSM, navigate directly based on credentials
    if (isAuthenticated && token) {
      const currentUser = useAuthStore.getState().user;
      if (currentUser) {
        const userCustSlug = (currentUser.customer_slug || "").toLowerCase().trim();

        if (pathCustomerSlug && userCustSlug !== pathCustomerSlug) {
          useAuthStore.getState().clearSession({ preserveReturnTo: true });
          const targetUrl = getWorkspaceSSOUrl(pathCustomerSlug);
          window.location.replace(targetUrl);
          return;
        }

        const returnDest =
          sessionStorage.getItem("sso_return_destination") ||
          localStorage.getItem("sso_return_destination");
        sessionStorage.removeItem("sso_return_destination");
        localStorage.removeItem("sso_return_destination");
        if (
          returnDest &&
          returnDest !== "/" &&
          !returnDest.startsWith("/login") &&
          !returnDest.startsWith("/auth") &&
          !returnDest.includes("scaloz_token=") &&
          !returnDest.includes("token=") &&
          !returnDest.includes("redirect_to=") &&
          !returnDest.includes("product=")
        ) {
          if (userCustSlug && !returnDest.startsWith(`/${userCustSlug}`)) {
            const firstSeg = returnDest.split("/").filter(Boolean)[0]?.toLowerCase();
            if (firstSeg && isReservedAppRoute(firstSeg)) {
              window.location.href = `/${userCustSlug}${returnDest.startsWith("/") ? returnDest : `/${returnDest}`}`;
              return;
            }
          } else {
            window.location.href = returnDest;
            return;
          }
        }

        if (userCustSlug) {
          window.location.href = `/${userCustSlug}/dashboard`;
        } else {
          window.location.href = "/dashboard";
        }
        return;
      }
    }

    // 3. Unauthenticated -> Automatically redirect directly to the Scaloz Workspace login page!
    if (!hasRedirected.current && !error && !inactiveInfo) {
      hasRedirected.current = true;
      if (isLoggingOut || (typeof window !== "undefined" && sessionStorage.getItem("itsm_logging_out") === "true")) {
        try {
          sessionStorage.removeItem("itsm_logging_out");
        } catch {}
        window.location.replace(getWorkspaceLandingUrl());
        return;
      }

      // If current URL on ITSM has stray redirect_to or product params, clean them up
      if (typeof window !== "undefined" && (window.location.search.includes("redirect_to=") || window.location.search.includes("product="))) {
        try {
          window.history.replaceState({}, document.title, window.location.pathname);
        } catch {}
      }

      const targetUrl = getWorkspaceSSOUrl(pathCustomerSlug);
      try {
        const parsedTarget = new URL(targetUrl, window.location.origin);
        const currentPort = window.location.port || (window.location.protocol === "https:" ? "443" : "80");
        const targetPort = parsedTarget.port || (parsedTarget.protocol === "https:" ? "443" : "80");
        const isSameHost = parsedTarget.hostname === window.location.hostname || (parsedTarget.hostname.endsWith(".localhost") && window.location.hostname.endsWith(".localhost"));
        if (isSameHost && currentPort === targetPort) {
          console.warn("Target workspace origin is identical to current origin, aborting redirect loop to self");
          setError("Configuration error: Workspace URL points to ITSM itself. Please check VITE_WORKSPACE_URL in .env.");
          return;
        }
      } catch {}
      window.location.replace(targetUrl);
    }
  }, [loginWithSSO, navigate, isAuthenticated, token, error, inactiveInfo]);

  const handleBackToLogin = () => {
    try {
      sessionStorage.clear();
      localStorage.removeItem("itsm-auth");
      localStorage.removeItem("sso_token");
    } catch {}
    ssoInFlight = false;
    ssoConsumedToken = null;
    setInactiveInfo(null);
    setError(null);
    setIsProcessing(false);
    hasRedirected.current = false;
    triggerRedirectToWorkspace();
  };

  if (inactiveInfo) {
    return (
      <InactiveAccountBlock
        accountName={inactiveInfo.accountName}
        accountCode={inactiveInfo.accountCode}
        accountType={inactiveInfo.accountType}
        message={inactiveInfo.message}
        onBackToLogin={handleBackToLogin}
      />
    );
  }

  const pathCustomerSlug = getActiveCustomerSlug();
  const workspaceTargetUrl = getWorkspaceSSOUrl(pathCustomerSlug);

  return (
    <div className="min-h-screen w-full flex items-center justify-center bg-[#040B1E] text-white font-sans p-6">
      <div className="text-center space-y-5 max-w-md w-full p-8 rounded-xl bg-white/[0.04] border border-white/10 shadow-2xl backdrop-blur-xl">
        {error ? (
          <div className="space-y-4">
            <div className="inline-flex items-center justify-center h-14 w-14 rounded-lg bg-red-500/10 border border-red-500/20 text-red-400 mx-auto">
              <AlertCircle className="h-7 w-7" />
            </div>
            <div className="space-y-1">
              <h2 className="text-lg font-bold text-red-400">Authentication Error</h2>
              <p className="text-xs text-slate-300">{error}</p>
            </div>
            <button
              onClick={handleBackToLogin}
              className="w-full flex items-center justify-center gap-2 px-5 py-3 rounded-lg bg-[#1B45A8] hover:bg-[#153784] text-white font-bold text-xs shadow-lg shadow-blue-500/25 transition cursor-pointer"
            >
              <Sparkles className="h-4 w-4" />
              <span>Log in with Scaloz Workspace</span>
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex items-center justify-center mx-auto py-2">
              <ItsmLogo variant="dark" size="lg" className="h-10" />
            </div>
            <div className="space-y-1">
              <h2 className="text-lg font-semibold text-white tracking-tight">ITSM Platform</h2>
              <p className="text-xs text-slate-400">
                {isProcessing || ssoInFlight
                  ? "Authenticating session with ITSM..."
                  : "Redirecting to Scaloz Workspace login..."}
              </p>
            </div>
            <div className="flex justify-center pt-2">
              <svg className="animate-spin h-6 w-6 text-blue-400" viewBox="0 0 24 24" fill="none">
                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8z" />
              </svg>
            </div>
            <div className="pt-2">
              <a
                href={workspaceTargetUrl}
                className="text-[11px] text-blue-400 hover:text-blue-300 underline cursor-pointer"
              >
                Click here if you are not redirected automatically
              </a>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
