import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import { api } from "../lib/api";
import { useCustomerContextStore } from "./customerContextStore";
import { useTenantStore } from "./tenantStore";
import { queryClient } from "../lib/queryClient";

function isJwtExpired(token?: string | null): boolean {
  if (!token) return true;
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return false;
    const b64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
    const payload = JSON.parse(atob(padded));
    if (typeof payload.exp === "number") {
      return Date.now() >= payload.exp * 1000;
    }
    return false;
  } catch {
    return false;
  }
}

// Same-origin persistent session storage so email / notification links in new tabs reuse active valid sessions,
// while JWT expiration and cross-tab logout remain strictly enforced.
const tabStorage = {
  getItem: (name: string): string | null => {
    try {
      if (typeof window === "undefined") return null;
      const raw = sessionStorage.getItem(name) || localStorage.getItem(name);
      if (!raw) return null;
      if (name === "itsm-auth") {
        try {
          const parsed = JSON.parse(raw);
          const token = parsed?.state?.token;
          if (token && isJwtExpired(token)) {
            sessionStorage.removeItem(name);
            localStorage.removeItem(name);
            return null;
          }
        } catch {
          // ignore malformed parse
        }
        if (!sessionStorage.getItem(name)) {
          try {
            sessionStorage.setItem(name, raw);
          } catch {}
        }
      }
      return raw;
    } catch {
      return null;
    }
  },
  setItem: (name: string, value: string): void => {
    try {
      if (typeof window === "undefined") return;
      sessionStorage.setItem(name, value);
      localStorage.setItem(name, value);
    } catch {
      // ignore
    }
  },
  removeItem: (name: string): void => {
    try {
      if (typeof window === "undefined") return;
      sessionStorage.removeItem(name);
      localStorage.removeItem(name);
    } catch {
      // ignore
    }
  },
};

export interface AuthUser {
  id: string;
  email: string;
  full_name: string;
  employee_id?: string;
  must_change_password?: boolean;
  notifications_enabled?: boolean;
  role: "admin" | "agent" | "manager" | "user" | "l1_agent" | "l2_engineer" | string;
  module_roles?: string[];
  applications?: string[];
  has_itsm_access?: boolean;
  is_superuser: boolean;
  organization_id?: string;
  msp_id?: string;
  customer_id?: string;
  msp_name?: string;
  customer_name?: string;
  msp_slug?: string;
  customer_slug?: string;
  role_type?: "msp" | "customer" | "employee" | string;
  assignment_group_id?: string;
  group_name?: string;
  assignment_group?: string;
  support_level?: string;
}

interface LoginResult {
  access_token: string;
  token_type: string;
  must_change_password: boolean;
}

interface AuthState {
  user: AuthUser | null;
  token: string | null;
  isAuthenticated: boolean;
  login: (email: string, password: string) => Promise<LoginResult & { redirectUrl?: string }>;
  loginWithSSO: (ssoToken: string) => Promise<LoginResult & { redirectUrl?: string }>;
  logout: () => void;
  clearSession: (options?: { preserveReturnTo?: boolean }) => void;
  fetchMe: (overrideToken?: string) => Promise<void>;
  setUser: (user: AuthUser) => void;
  updateUserMustChangePassword: (flag: boolean) => void;
}

/**
 * Compute the post-login redirect URL based on user role and customer slug.
 * Since the browser is already on the MSP domain (e.g. test-company.localhost:3001 or xevyte.opsiq.scaloz.com):
 * - Customer users go to `/{customerSlug}/dashboard`
 * - MSP users go to `/dashboard`
 * - Platform Super Admins go to `/platform`
 */
function getLoginRedirectUrl(user: AuthUser): string {
  const customerSlug = user.customer_slug || (user.customer_code ? user.customer_code.toLowerCase() : "") || (user.customer_name ? user.customer_name.split(" ")[0].toLowerCase() : "");

  // 1. Customer User Redirect
  if (user.customer_id || customerSlug) {
    if (customerSlug) {
      return `/${customerSlug}/dashboard`;
    }
  }

  // 2. MSP User / MSP Admin Redirect (No Super Admin / Platform Control Center)
  return "/dashboard";
}

import { getWorkspaceHomeUrl, getWorkspaceLandingUrl, isReservedTenantSlug } from "../utils/urlUtils";
export { getWorkspaceHomeUrl, getWorkspaceLandingUrl, isReservedTenantSlug };

export let isLoggingOut = false;

export const useAuthStore = create<AuthState>()(
  persist(
    (set, get) => ({
      user: null,
      token: null,
      isAuthenticated: false,

      login: async (email: string, password: string) => {
        useCustomerContextStore.getState().reset();
        import("../main").then(({ queryClient }) => {
          queryClient.clear();
        }).catch(() => {});

        const params = new URLSearchParams();
        params.append("username", email);
        params.append("password", password);

        const { data } = await api.post<LoginResult>(
          "/auth/login",
          params,
          { headers: { "Content-Type": "application/x-www-form-urlencoded" } }
        );

        set({ token: data.access_token, isAuthenticated: true });
        await get().fetchMe(data.access_token);

        const user = get().user;
        const redirectUrl = user ? getLoginRedirectUrl(user) : "/dashboard";

        return { ...data, redirectUrl };
      },

      loginWithSSO: async (ssoToken: string) => {
        isLoggingOut = false;
        try {
          sessionStorage.removeItem("itsm_logging_out");
        } catch {}
        useCustomerContextStore.getState().reset();
        try {
          queryClient.clear();
        } catch {}

        const { data } = await api.post<LoginResult>("/auth/sso/login", { token: ssoToken });

        // Fetch user profile before setting auth store state so user, token, and isAuthenticated are updated atomically
        let fetchedUser: AuthUser | null = null;
        try {
          const meRes = await api.get<AuthUser>("/auth/me", {
            headers: { Authorization: `Bearer ${data.access_token}` }
          });
          fetchedUser = meRes.data;
        } catch (err: any) {
          console.error("Failed to fetch user profile after SSO login:", err);
        }

        if (!fetchedUser) {
          fetchedUser = {
            id: (data as any).id || (data as any).user_id || "",
            email: data.workspace_user_id || "",
            full_name: (data as any).full_name || data.workspace_user_id || "",
            role: data.role || "agent",
            role_type: data.role_type || (data.customer_id ? "customer" : "msp"),
            is_active: true,
            is_superuser: (data as any).is_superuser || false,
            has_itsm_access: data.has_itsm_access !== false,
            customer_id: data.customer_id || null,
            msp_id: data.msp_id || null,
          } as AuthUser;
        }

        if (fetchedUser?.msp_slug && !isReservedTenantSlug(fetchedUser.msp_slug)) {
          try {
            localStorage.setItem("last_active_msp_slug", fetchedUser.msp_slug);
          } catch {}
        }

        set({
          token: data.access_token,
          user: fetchedUser,
          isAuthenticated: true,
        });

        const redirectUrl = fetchedUser ? getLoginRedirectUrl(fetchedUser) : "/dashboard";

        return { ...data, redirectUrl };
      },

      logout: () => {
        // ── Full state isolation on logout ──────────────────────────────
        // 1. Resolve Workspace target URL FIRST before clearing state and storage
        let tenantSlug: string | null = null;
        try {
          const currentUser = get().user;
          tenantSlug =
            currentUser?.msp_slug ||
            currentUser?.customer_slug ||
            localStorage.getItem("last_active_msp_slug") ||
            localStorage.getItem("last_tenant_slug") ||
            null;
        } catch {}

        // Workspace Applications page URL dynamically resolved from environment configuration
        const redirectTarget = getWorkspaceHomeUrl(tenantSlug);

        // 2. Mark in-memory logout in progress
        isLoggingOut = true;

        // 3. Clear storage (synchronous)
        try {
          sessionStorage.clear();
          localStorage.removeItem("itsm-auth");
          localStorage.removeItem("sso_token");
          localStorage.removeItem("sso_return_destination");
          localStorage.removeItem("last_active_msp_slug");
          localStorage.removeItem("active_customer_slug");
          localStorage.removeItem("last_tenant_slug");
          localStorage.removeItem("remembered_email");
          localStorage.removeItem("tenant_id");
        } catch {
          // ignore
        }

        // 4. Clear external stores and React Query cache
        try {
          queryClient.clear();
        } catch {
          // ignore
        }
        useCustomerContextStore.getState().reset();
        useTenantStore.getState().reset();

        // 5. Reset Zustand authentication state
        set({ user: null, token: null, isAuthenticated: false });

        // 6. Redirect immediately to the Scaloz Workspace Home
        try {
          window.location.replace(redirectTarget);
        } catch {
          window.location.href = redirectTarget;
        }
      },

      clearSession: (options?: { preserveReturnTo?: boolean }) => {
        isLoggingOut = false;
        const preserveReturnTo = Boolean(options?.preserveReturnTo);
        let savedReturnTo: string | null = null;
        if (preserveReturnTo) {
          try {
            savedReturnTo =
              sessionStorage.getItem("sso_return_destination") ||
              localStorage.getItem("sso_return_destination");
          } catch {}
        }
        try {
          sessionStorage.clear();
          localStorage.removeItem("itsm-auth");
          localStorage.removeItem("sso_token");
          if (!preserveReturnTo) {
            localStorage.removeItem("sso_return_destination");
          }
          localStorage.removeItem("last_active_msp_slug");
          localStorage.removeItem("active_customer_slug");
          localStorage.removeItem("last_tenant_slug");
          localStorage.removeItem("remembered_email");
          localStorage.removeItem("tenant_id");
          if (preserveReturnTo && savedReturnTo) {
            sessionStorage.setItem("sso_return_destination", savedReturnTo);
            localStorage.setItem("sso_return_destination", savedReturnTo);
          }
        } catch {
          // ignore
        }
        try {
          queryClient.clear();
        } catch {
          // ignore
        }
        useCustomerContextStore.getState().reset();
        useTenantStore.getState().reset();
        set({ user: null, token: null, isAuthenticated: false });
      },

      fetchMe: async (overrideToken?: string) => {
        try {
          const activeToken = overrideToken || get().token;
          const headers: Record<string, string> = {};
          if (activeToken) {
            headers["Authorization"] = `Bearer ${activeToken}`;
          }
          const { data } = await api.get<AuthUser>("/auth/me", { headers });
          set({ user: data, isAuthenticated: true });
        } catch (err: any) {
          if (err?.response?.status === 401 || err?.response?.status === 403) {
            try {
              queryClient.clear();
            } catch {}
            set({ user: null, token: null, isAuthenticated: false });
            try {
              sessionStorage.removeItem("itsm-auth");
              localStorage.removeItem("itsm-auth");
            } catch {}
          }
        }
      },

      setUser: (user: AuthUser) => {
        set({ user });
      },

      updateUserMustChangePassword: (flag: boolean) => {
        const currentUser = get().user;
        if (currentUser) {
          set({ user: { ...currentUser, must_change_password: flag } });
        }
      }
    }),
    {
      name: "itsm-auth",
      storage: createJSONStorage(() => tabStorage),
      partialize: (state) => ({
        token: state.token,
        user: state.user,
        isAuthenticated: state.isAuthenticated,
      }),
    }
  )
);
