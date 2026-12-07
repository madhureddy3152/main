import axios from "axios";

// Base API URL strictly read from environment configuration (.env)
const API_URL = (import.meta.env.VITE_API_URL || "/api/v1").trim();

export const api = axios.create({
  baseURL: API_URL,
  timeout: 30000,
  headers: {
    "Content-Type": "application/json",
  },
  withCredentials: false,
});

import { getActiveTenantSlug, isReservedAppRoute } from "../utils/urlUtils";

// Request interceptor — attach token and tenant headers on every request
api.interceptors.request.use(
  (config) => {
    try {
      // Attach active tenant slug if available from domain or session
      const activeTenant = getActiveTenantSlug();
      if (activeTenant && !config.headers["X-Tenant-Slug"]) {
        config.headers["X-Tenant-Slug"] = activeTenant;
      }

      const isAuthEndpoint =
        config.url?.includes("/auth/login") ||
        config.url?.includes("/auth/sso") ||
        config.url?.includes("/auth/register");
      if (!isAuthEndpoint) {
        let token: string | null = null;
        const stored = (typeof window !== "undefined")
          ? (sessionStorage.getItem("itsm-auth") || localStorage.getItem("itsm-auth"))
          : null;
        if (stored) {
          const parsed = JSON.parse(stored);
          token = parsed?.state?.token || null;
        }
        if (token && !config.headers["Authorization"]) {
          config.headers["Authorization"] = `Bearer ${token}`;
        }
      }
    } catch {
      // ignore parse errors
    }
    return config;
  },
  (error) => Promise.reject(error)
);

// Response interceptor — handle 401 and deactivated 403 globally for background API calls but NOT on login/sso pages
api.interceptors.response.use(
  (response) => response,
  (error) => {
    const isAuthEndpoint =
      error.config?.url?.includes("/auth/login") ||
      error.config?.url?.includes("/auth/sso") ||
      error.config?.url?.includes("/auth/register") ||
      error.config?.url?.includes("/auth/me");

    const isLoginPage =
      window.location.pathname.includes("/login") ||
      window.location.pathname.includes("/auth/sso") ||
      window.location.pathname.includes("/register") ||
      window.location.pathname.includes("/activate");

    const isUnauthorized = error.response?.status === 401;
    const detailStr = typeof error.response?.data?.detail === "string"
      ? error.response.data.detail.toLowerCase()
      : (typeof error.response?.data?.message === "string" ? error.response.data.message.toLowerCase() : "");
    const isDeactivated = error.response?.status === 403 && (
      error.response?.data?.detail?.error_code === "ACCOUNT_INACTIVE" ||
      (detailStr.length > 0 && (
        detailStr.includes("inactive") ||
        detailStr.includes("deactivated") ||
        detailStr.includes("disabled")
      ))
    );

    // Preserve intended incident / route destination before redirecting to login
    if (!isAuthEndpoint && !isLoginPage && (isUnauthorized || isDeactivated)) {
      const returnTo = window.location.pathname + window.location.search;
      const pathParts = window.location.pathname.split("/").filter(Boolean);
      const pathCustomerSlug =
        pathParts.length > 0 && !isReservedAppRoute(pathParts[0].toLowerCase())
          ? pathParts[0].toLowerCase()
          : null;
      try {
        sessionStorage.removeItem("itsm-auth");
        localStorage.removeItem("itsm-auth");
        if (
          returnTo &&
          returnTo !== "/" &&
          !returnTo.includes("/login") &&
          !returnTo.includes("/auth/") &&
          !returnTo.includes("token=")
        ) {
          sessionStorage.setItem("sso_return_destination", returnTo);
          localStorage.setItem("sso_return_destination", returnTo);
        }
      } catch {
        // ignore
      }
      window.location.href = pathCustomerSlug ? `/${pathCustomerSlug}/login` : "/login";
    }
    return Promise.reject(error);
  }
);
