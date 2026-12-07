import { useState, useEffect } from "react";
import { useAuthStore } from "../store/authStore";
import { api } from "../lib/api";
import { 
  User as UserIcon, 
  Mail, 
  Shield, 
  Lock, 
  Bell, 
  ChevronRight, 
  CheckCircle2, 
  X, 
  KeyRound, 
  Save,
  Building2,
  BadgeCheck,
  Users,
  Briefcase,
  Eye,
  EyeOff
} from "lucide-react";

import { getUserTierInfo } from "../utils/roleUtils";
import { usePlatformSettings, useUpdatePlatformSettings } from "../hooks/useSettings";
import { useTenantStore } from "../store/tenantStore";

export function SettingsPage() {
  const user = useAuthStore((s) => s.user);
  const setUser = useAuthStore((s) => s.setUser);
  const tierInfo = getUserTierInfo(user);

  const { data: platformSettings } = usePlatformSettings();
  const updateSettingsMutation = useUpdatePlatformSettings();

  // Human-readable role label: use tierInfo.tierLabel
  const roleLabel = tierInfo.tierLabel;

  // Resolve customer name for display
  const customerSlug = (user?.customer_slug || (user?.customer_code ? user.customer_code.toLowerCase() : "") || useTenantStore.getState().customerSlug || "").trim();
  const customerDisplayName = user?.customer_name?.trim() || (customerSlug ? customerSlug.charAt(0).toUpperCase() + customerSlug.slice(1) : "");
  const userDisplayName = tierInfo.isCustomerAdmin
    ? (customerDisplayName || user?.customer_name?.trim() || user?.full_name?.replace(/\s+Administrator$/i, "").trim() || user?.full_name || user?.email || "ITSM User")
    : (user?.full_name || user?.email || "ITSM User");
  const userInitial = userDisplayName ? userDisplayName.charAt(0).toUpperCase() : (user?.email ? user.email.charAt(0).toUpperCase() : "U");

  const [notificationsEnabled, setNotificationsEnabled] = useState(user?.notifications_enabled !== false);
  const [supportTeamAvailable, setSupportTeamAvailable] = useState(true);
  const [savedSuccess, setSavedSuccess] = useState(false);
  const [, setIsSaving] = useState(false);

  useEffect(() => {
    if (user && user.notifications_enabled !== undefined) {
      setNotificationsEnabled(user.notifications_enabled);
    }
  }, [user]);

  useEffect(() => {
    if (platformSettings?.support_team_available !== undefined) {
      setSupportTeamAvailable(platformSettings.support_team_available);
    }
  }, [platformSettings]);

  const handleSavePreferences = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    try {
      const { data } = await api.put("/auth/me/preferences", {
        notifications_enabled: notificationsEnabled,
      });
      const updatedUser = data?.data || data;
      if (updatedUser) {
        setUser(user ? { ...user, ...updatedUser, notifications_enabled: notificationsEnabled } : updatedUser);
      } else if (user) {
        setUser({ ...user, notifications_enabled: notificationsEnabled });
      }

      if (tierInfo.isCustomerAdmin) {
        await updateSettingsMutation.mutateAsync({
          ...(platformSettings || {
            organization_name: "Enterprise ITSM Portal",
            ticket_prefix: "INC",
            business_hours_start: "09:00",
            business_hours_end: "18:00",
            timezone: "UTC+05:30",
            auto_escalation_enabled: true,
            email_notifications_enabled: true,
          }),
          support_team_available: supportTeamAvailable,
        });
      }

      setSavedSuccess(true);
      setTimeout(() => setSavedSuccess(false), 3000);
    } catch (err) {
      console.error("Failed to save preferences", err);
    } finally {
      setIsSaving(false);
    }
  };

  const handleToggleSupportTeam = async (val: boolean) => {
    setSupportTeamAvailable(val);
    try {
      if (tierInfo.isCustomerAdmin || tierInfo.isAdmin) {
        await updateSettingsMutation.mutateAsync({
          ...(platformSettings || {
            organization_name: "Enterprise ITSM Portal",
            ticket_prefix: "INC",
            business_hours_start: "09:00",
            business_hours_end: "18:00",
            timezone: "UTC+05:30",
            auto_escalation_enabled: true,
            email_notifications_enabled: true,
          }),
          support_team_available: val,
        });
        setSavedSuccess(true);
        setTimeout(() => setSavedSuccess(false), 3000);
      }
    } catch (err) {
      console.error("Failed to toggle support team availability", err);
    }
  };

  return (
    <div className="space-y-6 max-w-4xl mx-auto pb-12">
      {/* Title Header */}
      <div className="flex items-center justify-between border-b border-slate-200 pb-4">
        <div className="flex items-center gap-3">
          <UserIcon className="h-7 w-7 text-brand-600 shrink-0" />
          <div>
            <h1 className="text-[24px] font-semibold text-[#2A262C] tracking-[-0.4px]">
              User Profile & Account Settings
            </h1>
            <p className="text-[14px] text-[#69666D] mt-1">
              Manage your personal identity credentials, organizational role, and notification preferences.
            </p>
          </div>
        </div>
      </div>

      {/* 1. USER PROFILE DETAILS CARD */}
      <div className="bg-white rounded-lg border border-slate-200 shadow-sm p-6 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-6">
          <div className="flex items-center gap-4">
            <div className="h-16 w-16 rounded-lg bg-brand-600 text-white font-extrabold text-2xl flex items-center justify-center shadow-lg ring-4 ring-brand-50">
              {userInitial}
            </div>
            <div>
              <h2 className="text-xl font-bold text-slate-900">
                {userDisplayName}
              </h2>
              <p className="text-xs text-slate-500 font-medium mt-0.5 flex items-center gap-1.5">
                <Mail className="h-4 w-4 text-slate-400 shrink-0" />
                {user?.email || "user@company.com"}
              </p>
              <div className="mt-2 flex items-center gap-2">
                <span className="inline-flex items-center gap-1 rounded-md bg-[#EEF6FD] px-2.5 py-0.5 text-xs font-bold text-[#1B45A8] border border-[#CFE3F6] uppercase tracking-wider font-mono">
                  <Shield className="h-3 w-3" /> {roleLabel}
                </span>
                {user?.employee_id && (
                  <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2.5 py-0.5 text-xs font-mono font-bold text-slate-700 border border-slate-200">
                    <BadgeCheck className="h-3 w-3 text-slate-400" /> {user.employee_id}
                  </span>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Profile Information Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5 text-xs">
          <div className="bg-slate-50 p-4 rounded-lg border border-slate-200/80 space-y-1">
            <span className="text-slate-400 font-bold uppercase tracking-wider flex items-center gap-1.5 text-[11px]">
              <UserIcon className="h-3.5 w-3.5 text-brand-600" /> Customer Name
            </span>
            <p className="text-sm font-bold text-slate-900">{customerDisplayName || user?.full_name || "N/A"}</p>
          </div>

          <div className="bg-slate-50 p-4 rounded-lg border border-slate-200/80 space-y-1">
            <span className="text-slate-400 font-bold uppercase tracking-wider flex items-center gap-1.5 text-[11px]">
              <Mail className="h-3.5 w-3.5 text-brand-600" /> Email Address
            </span>
            <p className="text-sm font-bold text-slate-900">{user?.email || "N/A"}</p>
          </div>

          <div className="bg-slate-50 p-4 rounded-lg border border-slate-200/80 space-y-1">
            <span className="text-slate-400 font-bold uppercase tracking-wider flex items-center gap-1.5 text-[11px]">
              <Shield className="h-3.5 w-3.5 text-brand-600" /> Account Role
            </span>
            <p className="text-sm font-bold text-brand-700">{roleLabel}</p>
          </div>

          {user?.employee_id && (
            <div className="bg-slate-50 p-4 rounded-lg border border-slate-200/80 space-y-1">
              <span className="text-slate-400 font-bold uppercase tracking-wider flex items-center gap-1.5 text-[11px]">
                <Briefcase className="h-3.5 w-3.5 text-brand-600" /> Employee ID
              </span>
              <p className="text-sm font-mono font-bold text-slate-900">{user.employee_id}</p>
            </div>
          )}

          {(user as any)?.department && (
            <div className="bg-slate-50 p-4 rounded-lg border border-slate-200/80 space-y-1">
              <span className="text-slate-400 font-bold uppercase tracking-wider flex items-center gap-1.5 text-[11px]">
                <Building2 className="h-3.5 w-3.5 text-brand-600" /> Department
              </span>
              <p className="text-sm font-bold text-slate-900">{(user as any).department}</p>
            </div>
          )}

          {(user?.group_name || (user as any)?.assignment_group_name) && (
            <div className="bg-slate-50 p-4 rounded-lg border border-slate-200/80 space-y-1">
              <span className="text-slate-400 font-bold uppercase tracking-wider flex items-center gap-1.5 text-[11px]">
                <Users className="h-3.5 w-3.5 text-brand-600" /> Assignment Group
              </span>
              <p className="text-sm font-bold text-slate-900">
                {user?.group_name || (user as any)?.assignment_group_name}
              </p>
            </div>
          )}
        </div>
      </div>

      {/* 2. NOTIFICATIONS SETTINGS CONTAINER */}
      <div className="bg-white rounded-lg border border-slate-200/90 shadow-sm overflow-hidden divide-y divide-slate-100">

        {/* Notifications Preference */}
        <div className="p-5 sm:p-6 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-4">
              <Bell className="h-6 w-6 text-emerald-600 shrink-0" />
              <div>
                <h3 className="font-extrabold text-slate-900 text-base">
                  Notification Channel Preferences
                </h3>
                <p className="text-xs text-slate-500 mt-0.5 font-medium">
                  ServiceNow-style role-based alerts tailored to your exact responsibilities.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setNotificationsEnabled(!notificationsEnabled)}
              className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
                notificationsEnabled ? "bg-emerald-500" : "bg-slate-200"
              }`}
            >
              <span
                className={`pointer-events-none inline-block h-6 w-6 transform rounded-full bg-white shadow-md ring-0 transition duration-200 ease-in-out ${
                  notificationsEnabled ? "translate-x-5" : "translate-x-0"
                }`}
              />
            </button>
          </div>
        </div>

        {/* Support Configuration (Customer Admin Only) */}
        {tierInfo.isCustomerAdmin && (
          <div className="p-5 sm:p-6 border-t border-slate-100 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-4">
                <Shield className="h-6 w-6 text-[#1B45A8] shrink-0" />
                <div>
                  <h3 className="font-extrabold text-slate-900 text-base flex items-center gap-2">
                    Support Configuration
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5 font-medium">
                    Configure incident routing based on internal support team availability.
                  </p>
                </div>
              </div>
            </div>

            {/* Support Team Available YES / NO Toggle Box */}
            <div className="bg-slate-50 p-4 rounded-lg border border-slate-200 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <span className="text-xs font-extrabold text-slate-900 uppercase tracking-wider block">
                    Support Team Available
                  </span>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {platformSettings?.msp_support_team_enabled === false
                      ? "Direct to MSP Mode Enforced by Service Provider. Customer organization does not have internal support team permissions enabled by MSP."
                      : supportTeamAvailable
                        ? "CASE 1: Customer has internal support agents (L1/L2). Incidents route internally with Escalate to MSP option."
                        : "CASE 2: Direct to MSP Mode. Customer has no internal agents. Incidents route automatically to Pending MSP."}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {platformSettings?.msp_support_team_enabled === false ? (
                    /* When MSP has disabled internal support team for this customer, no toggle buttons needed */
                    <span className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold bg-rose-50 text-rose-700 border border-rose-200">
                      🔴 Disabled by MSP — Direct to MSP Mode
                    </span>
                  ) : (
                    /* When MSP has enabled internal support capability, show interactive Yes/No toggle */
                    <>
                      <button
                        type="button"
                        onClick={() => handleToggleSupportTeam(true)}
                        className={`px-4 py-2 rounded-lg text-xs font-bold transition cursor-pointer border ${
                          supportTeamAvailable
                            ? "bg-emerald-600 text-white border-emerald-600 shadow-sm"
                            : "bg-white text-slate-700 border-slate-300 hover:bg-slate-50"
                        }`}
                      >
                        ✓ Yes (Internal Support)
                      </button>
                      <button
                        type="button"
                        onClick={() => handleToggleSupportTeam(false)}
                        className={`px-4 py-2 rounded-lg text-xs font-bold transition cursor-pointer border ${
                          !supportTeamAvailable
                            ? "bg-rose-600 text-white border-rose-600 shadow-sm"
                            : "bg-white text-slate-700 border-slate-300 hover:bg-slate-50"
                        }`}
                      >
                        ☐ No (Direct to MSP)
                      </button>
                    </>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

      </div>


      {/* Save Button Row */}
      <div className="flex items-center justify-between pt-2">
        {savedSuccess && (
          <span className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-600 bg-emerald-50 px-3.5 py-2 rounded-lg border border-emerald-200 animate-fade-in">
            <CheckCircle2 className="h-4 w-4" /> System preferences saved!
          </span>
        )}
        <div className="ml-auto">
          <button
            type="button"
            onClick={handleSavePreferences}
            className="inline-flex items-center gap-2 rounded-lg bg-brand-600 px-7 py-3 text-sm font-extrabold text-white shadow-md hover:bg-brand-500 active:scale-95 transition-all cursor-pointer"
          >
            <Save className="h-4 w-4" /> Save Preferences
          </button>
        </div>
      </div>
    </div>
  );
}
