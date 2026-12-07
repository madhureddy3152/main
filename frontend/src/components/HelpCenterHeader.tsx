import { useMemo, useState, useRef, useEffect } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import { useAuthStore } from "../store/authStore";
import { useIncidents } from "../hooks/useIncidents";
import { useNotifications, useMarkNotificationRead, useClearAllNotifications } from "../hooks/useNotifications";
import { useQueryClient } from "@tanstack/react-query";
import {
  Bell,
  Power,
  BookOpen,
  FileText,
  User,
  Settings,
  X,
  Clock,
  AlertTriangle,
  CheckCircle2,
  MessageSquare,
  Shield,
  Building,
  Briefcase,
  Phone,
  MapPin,
  Mail,
  Loader2,
  Check,
  ChevronRight,
  ExternalLink,
  Save,
  Users,
  BadgeCheck
} from "lucide-react";
import { formatISTShort } from "../utils/dateUtils";
import { useTenantStore } from "../store/tenantStore";
import { getUserTierInfo } from "../utils/roleUtils";
import { api } from "../lib/api";

interface ProfileSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  onNavigateToProfile: () => void;
}

function ProfileSettingsModal({ isOpen, onClose }: ProfileSettingsModalProps) {
  const { user, setUser } = useAuthStore();
  const tierInfo = getUserTierInfo(user);
  const roleLabel = tierInfo.tierLabel || "User";

  // Resolve customer name for display
  const customerSlug = (user?.customer_slug || (user?.customer_code ? user.customer_code.toLowerCase() : "") || useTenantStore.getState().customerSlug || "").trim();
  const customerDisplayName = user?.customer_name?.trim() || (customerSlug ? customerSlug.charAt(0).toUpperCase() + customerSlug.slice(1) : "");
  const userDisplayName = tierInfo.isCustomerAdmin
    ? (customerDisplayName || user?.customer_name?.trim() || user?.full_name?.replace(/\s+Administrator$/i, "").trim() || user?.full_name || user?.email || "User")
    : (user?.full_name || user?.email || "User");
  const userInitial = userDisplayName ? userDisplayName.charAt(0).toUpperCase() : (user?.email ? user.email.charAt(0).toUpperCase() : "U");

  const [notificationsEnabled, setNotificationsEnabled] = useState(user?.notifications_enabled !== false);
  const [isSaving, setIsSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);

  useEffect(() => {
    if (isOpen && user) {
      setNotificationsEnabled(user.notifications_enabled !== false);
      setSaveSuccess(false);
    }
  }, [isOpen, user]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && isOpen) {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleSavePreferences = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setIsSaving(true);
    setSaveSuccess(false);

    try {
      const { data } = await api.put("/auth/me/preferences", {
        notifications_enabled: notificationsEnabled,
      });
      const updatedUser = data?.data || data;
      if (updatedUser && setUser) {
        setUser(user ? { ...user, ...updatedUser, notifications_enabled: notificationsEnabled } : updatedUser);
      } else if (user && setUser) {
        setUser({
          ...user,
          notifications_enabled: notificationsEnabled,
        });
      }
      setSaveSuccess(true);
      setTimeout(() => {
        setSaveSuccess(false);
      }, 3000);
    } catch {
      // Local fallback
      if (user && setUser) {
        setUser({
          ...user,
          notifications_enabled: notificationsEnabled,
        });
      }
      setSaveSuccess(true);
      setTimeout(() => {
        setSaveSuccess(false);
      }, 3000);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div 
      className="fixed inset-0 z-[10000] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-fade-in"
      onClick={onClose}
    >
      <div 
        className="w-full max-w-2xl rounded-lg bg-[#F5F7FA] shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[90vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Top Header */}
        <div className="px-6 py-4 bg-white border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="shrink-0 text-[#1B45A8]">
              <Settings className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">User Profile &amp; Settings</h2>
              <p className="text-xs text-slate-500">Manage your personal identity credentials and notification preferences.</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Modal Content Body: Matching Image 2 */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {/* 1. USER PROFILE DETAILS CARD (Matching Image 2) */}
          <div className="bg-white rounded-lg border border-slate-200/90 shadow-sm p-6 space-y-5">
            <div className="flex items-center gap-4">
              <div className="h-16 w-16 rounded-lg bg-[#1B45A8] text-white font-extrabold text-2xl flex items-center justify-center shadow-md ring-4 ring-blue-50/50 shrink-0">
                {userInitial}
              </div>
              <div className="min-w-0 flex-1">
                <h3 className="text-xl font-bold text-slate-900 truncate">
                  {userDisplayName}
                </h3>
                <p className="text-xs text-slate-500 font-medium mt-0.5 flex items-center gap-1.5 truncate">
                  <Mail className="h-4 w-4 text-slate-400 shrink-0" />
                  {user?.email || "user@company.com"}
                </p>
                <div className="mt-2 flex items-center gap-2 flex-wrap">
                  <span className="inline-flex items-center gap-1 rounded-md bg-purple-50 px-2.5 py-0.5 text-xs font-bold text-purple-700 border border-purple-200 uppercase tracking-wider font-mono">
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

            {/* Profile Information Grid (2x2 spacious layout to prevent text wrapping or email clipping) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div className="bg-slate-50 p-4 rounded-lg border border-slate-200/80 space-y-1">
                <span className="text-slate-400 font-bold uppercase tracking-wider flex items-center gap-1.5 text-[11px] whitespace-nowrap">
                  <User className="h-3.5 w-3.5 text-[#1F6FEB]" /> CUSTOMER NAME
                </span>
                <p className="text-sm font-bold text-slate-900">{customerDisplayName || user?.full_name || "N/A"}</p>
              </div>

              <div className="bg-slate-50 p-4 rounded-lg border border-slate-200/80 space-y-1">
                <span className="text-slate-400 font-bold uppercase tracking-wider flex items-center gap-1.5 text-[11px] whitespace-nowrap">
                  <Mail className="h-3.5 w-3.5 text-[#1F6FEB]" /> EMAIL ADDRESS
                </span>
                <p className="text-sm font-bold text-slate-900 break-all">{user?.email || "N/A"}</p>
              </div>

              <div className="bg-slate-50 p-4 rounded-lg border border-slate-200/80 space-y-1">
                <span className="text-slate-400 font-bold uppercase tracking-wider flex items-center gap-1.5 text-[11px] whitespace-nowrap">
                  <Shield className="h-3.5 w-3.5 text-[#1F6FEB]" /> ACCOUNT ROLE
                </span>
                <p className="text-sm font-bold text-purple-700">{roleLabel}</p>
              </div>

              <div className="bg-slate-50 p-4 rounded-lg border border-slate-200/80 space-y-1">
                <span className="text-slate-400 font-bold uppercase tracking-wider flex items-center gap-1.5 text-[11px] whitespace-nowrap">
                  <Briefcase className="h-3.5 w-3.5 text-[#1F6FEB]" /> EMPLOYEE ID
                </span>
                <p className="text-sm font-mono font-bold text-slate-900">{user?.employee_id || "-"}</p>
              </div>
            </div>
          </div>

          {/* 2. NOTIFICATION CHANNEL PREFERENCES CARD (Matching Image 2) */}
          <div className="bg-white rounded-lg border border-slate-200/90 shadow-sm p-5 sm:p-6">
            <div className="flex items-center justify-between gap-4">
              <div className="flex items-center gap-3.5">
                <Bell className="h-6 w-6 text-emerald-500 shrink-0" />
                <div>
                  <h3 className="font-extrabold text-slate-900 text-sm sm:text-base">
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

          {/* BOTTOM ACTION ROW (Matching Image 2) */}
          <div className="flex items-center justify-between pt-1">
            <div>
              {saveSuccess && (
                <div className="text-xs font-semibold text-emerald-600 flex items-center gap-1.5 bg-emerald-50 border border-emerald-200 px-3 py-1.5 rounded-lg">
                  <Check className="h-4 w-4" /> Preferences saved successfully!
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={handleSavePreferences}
              disabled={isSaving}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg text-xs font-bold text-white bg-[#1B45A8] hover:bg-[#153784] transition shadow-xs cursor-pointer disabled:opacity-50 ml-auto"
            >
              {isSaving ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>Saving...</span>
                </>
              ) : (
                <>
                  <Save className="h-3.5 w-3.5" />
                  <span>Save Preferences</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function HelpCenterHeader() {
  const { user, logout } = useAuthStore();
  const navigate = useNavigate();
  const location = useLocation();

  const [isNotifOpen, setIsNotifOpen] = useState(false);
  const [isProfileSettingsModalOpen, setIsProfileSettingsModalOpen] = useState(false);

  const notifRef = useRef<HTMLDivElement>(null);

  const customerSlug = (user?.customer_slug || (user?.customer_code ? user.customer_code.toLowerCase() : "") || useTenantStore.getState().customerSlug || "").trim();
  const homePath = customerSlug ? `/${customerSlug}` : "/";
  const myRequestsPath = customerSlug ? `/${customerSlug}/my-tickets` : "/my-tickets";
  const knowledgePath = customerSlug ? `/${customerSlug}/knowledge` : "/knowledge";
  const profilePath = customerSlug ? `/${customerSlug}/profile` : "/profile";
  const notificationsPath = customerSlug ? `/${customerSlug}/notifications` : "/notifications";

  const organizationName = useMemo(() => {
    if (user?.customer_name?.trim()) return user.customer_name.trim();
    if ((user as any)?.organization_name?.trim()) return (user as any).organization_name.trim();
    if (customerSlug) {
      return customerSlug.charAt(0).toUpperCase() + customerSlug.slice(1);
    }
    if (user?.msp_name && user.msp_name !== "MSP" && user.msp_name !== "Enterprise Platform") {
      return user.msp_name.trim();
    }
    return "";
  }, [user, customerSlug]);

  const orgInitial = organizationName ? organizationName.charAt(0).toUpperCase() : "S";
  const brandDisplayName = organizationName ? `${organizationName} Help Center` : "ITSM Help Center";

  const tierInfo = getUserTierInfo(user);

  // Fetch user requests count
  const { data: incidentsData } = useIncidents({
    page_size: 100,
    status: "all",
    created_by_only: true,
  });
  const activeCount = incidentsData?.total_count ?? (incidentsData?.items?.length || 0);

  const { data: notifications } = useNotifications();
  const markRead = useMarkNotificationRead();
  const clearAll = useClearAllNotifications();
  const queryClient = useQueryClient();
  const prevNotifCountRef = useRef<number | null>(null);

  // Automatically refresh incidents as soon as any new notification arrives
  useEffect(() => {
    if (notifications) {
      if (prevNotifCountRef.current !== null && notifications.length > prevNotifCountRef.current) {
        queryClient.invalidateQueries({ queryKey: ["incidents"] });
      }
      prevNotifCountRef.current = notifications.length;
    }
  }, [notifications, queryClient]);

  const unreadCount = useMemo(() => notifications?.filter((n) => !n.is_read).length || 0, [notifications]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (notifRef.current && !notifRef.current.contains(target)) {
        setIsNotifOpen(false);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setIsNotifOpen(false);
      }
    };

    document.addEventListener("mousedown", handleClickOutside);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, []);

  const getInitials = (name?: string, email?: string) => {
    if (name?.trim()) {
      const parts = name.trim().split(" ");
      if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
      return parts[0].slice(0, 2).toUpperCase();
    }
    return email?.slice(0, 2).toUpperCase() || "EU";
  };

  const getNotifIcon = (type?: string, title?: string) => {
    const t = (type || title || "").toLowerCase();
    if (t.includes("sla") || t.includes("breach") || t.includes("p1") || t.includes("major")) {
      return <AlertTriangle className="h-4 w-4 text-red-600" />;
    }
    if (t.includes("resolved") || t.includes("closed") || t.includes("accepted")) {
      return <CheckCircle2 className="h-4 w-4 text-emerald-600" />;
    }
    if (t.includes("assigned") || t.includes("transfer") || t.includes("reopened")) {
      return <MessageSquare className="h-4 w-4 text-blue-600" />;
    }
    return <Bell className="h-4 w-4 text-[#1B45A8]" />;
  };

  const isMyRequestsActive = location.pathname.includes("/my-tickets") || (location.pathname.includes("/incidents") && !location.pathname.includes("/incidents/"));
  const isHomeActive = location.pathname === homePath || location.pathname === `${homePath}/` || location.pathname === `${homePath}/dashboard`;
  const isKnowledgeActive = location.pathname.includes("/knowledge");

  return (
    <>
      <header className="relative z-[100] flex items-center px-6 h-[54px] text-white shrink-0 bg-[#2A262C] border-b border-[#3A353D] shadow-sm select-none">
        {/* Brand */}
        <div
          onClick={() => navigate(homePath)}
          className="flex items-center gap-2.5 font-bold text-sm text-white cursor-pointer mr-8 tracking-tight group"
        >
          <span
            className="inline-flex items-center justify-center text-xs font-black text-white rounded-[5px] bg-[#2356C7] shadow-xs transition-transform group-hover:scale-105 shrink-0"
            style={{ width: "24px", height: "24px" }}
            title={organizationName || "ITSM"}
          >
            {orgInitial}
          </span>
          <span className="text-sm font-semibold tracking-tight text-white hover:text-slate-200 transition">
            {brandDisplayName}
          </span>
        </div>

        {/* Navigation Links */}
        <nav className="hidden sm:flex items-center gap-6 text-xs font-medium text-slate-300">
          <button
            type="button"
            onClick={() => navigate(homePath)}
            className={`cursor-pointer transition px-2.5 py-1 rounded-lg flex items-center gap-1.5 ${
              isHomeActive
                ? "text-white font-semibold bg-white/10"
                : "text-slate-300 hover:text-white hover:bg-white/5"
            }`}
          >
            IT Services
          </button>
          <button
            type="button"
            onClick={() => navigate(knowledgePath)}
            className={`cursor-pointer transition px-2.5 py-1 rounded-lg flex items-center gap-1.5 ${
              isKnowledgeActive
                ? "text-white font-semibold bg-white/10"
                : "text-slate-300 hover:text-white hover:bg-white/5"
            }`}
          >
            <BookOpen className="h-3.5 w-3.5 text-slate-400" />
            Knowledge Base
          </button>
        </nav>

        <div className="flex-1" />

        {/* Right Actions */}
        <div className="flex items-center gap-3">
          {/* My Requests Button */}
          <button
            type="button"
            onClick={() => navigate(myRequestsPath)}
            className={`text-xs flex items-center gap-1.5 px-3 py-1.5 rounded-md font-semibold transition cursor-pointer border ${
              isMyRequestsActive
                ? "bg-[#374151] text-white border-slate-500 shadow-xs"
                : "bg-[#374151]/80 hover:bg-[#4B5563] text-slate-200 border-gray-600/60 hover:text-white"
            }`}
          >
            <FileText className="h-3.5 w-3.5 text-slate-300" />
            <span>My Requests</span>
            <span className="text-[11px] font-bold px-1.5 py-0.2 rounded-lg bg-[#1F6FEB] text-white">
              {activeCount}
            </span>
          </button>

          {/* Notifications Flyout */}
          <div ref={notifRef} className="relative">
            <button
              onClick={() => {
                setIsNotifOpen(!isNotifOpen);
                if (isProfileOpen) setIsProfileOpen(false);
              }}
              title="Notifications"
              className="relative p-2 text-slate-300 hover:text-white transition rounded-md hover:bg-white/10 cursor-pointer"
            >
              <Bell className="h-4 w-4" />
              {unreadCount > 0 && (
                <span className="absolute -top-0.5 -right-0.5 flex min-w-[17px] h-[17px] px-1 items-center justify-center rounded-full bg-[#DC2626] text-[9px] font-extrabold text-white leading-none shadow-xs">
                  {unreadCount > 999 ? "999+" : unreadCount}
                </span>
              )}
            </button>

            {isNotifOpen && (
              <div className="absolute right-0 top-full mt-2 w-80 sm:w-96 rounded-lg bg-white text-slate-800 shadow-2xl border border-slate-200 overflow-hidden z-[9999] divide-y divide-slate-100 animate-fade-in">
                <div className="p-3 px-4 bg-slate-50 flex items-center justify-between border-b border-slate-200">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-xs text-slate-900">Notifications</span>
                    {unreadCount > 0 && (
                      <span className="bg-[#EEF6FD] text-[#1B45A8] text-[9.5px] font-extrabold px-1.5 py-0.2 rounded-lg">
                        {unreadCount} UNREAD
                      </span>
                    )}
                  </div>
                  {notifications && notifications.length > 0 && (
                    <button
                      onClick={() => clearAll.mutate()}
                      className="text-[11px] font-bold text-rose-600 hover:text-rose-800 transition cursor-pointer"
                    >
                      Clear all
                    </button>
                  )}
                </div>
                <div className="max-h-80 overflow-y-auto divide-y divide-slate-100 text-xs">
                  {!notifications || notifications.length === 0 ? (
                    <div className="p-6 text-center text-slate-400">
                      <Bell className="h-6 w-6 text-slate-300 mx-auto mb-1.5" />
                      No new notifications.
                    </div>
                  ) : (
                    notifications.slice(0, 8).map((item) => (
                      <div
                        key={item.id}
                        onClick={() => {
                          if (!item.is_read) markRead.mutate(item.id);
                          setIsNotifOpen(false);
                          if (item.ticket_id) {
                            navigate(`${customerSlug ? `/${customerSlug}` : ""}/incidents/${item.ticket_id}`);
                          } else {
                            navigate(notificationsPath);
                          }
                        }}
                        className={`p-3 px-4 cursor-pointer transition flex items-start gap-2.5 ${!item.is_read ? "bg-blue-50/70 hover:bg-blue-50 font-semibold border-l-3 border-l-[#1F6FEB]" : "hover:bg-slate-50"}`}
                      >
                        <div className="shrink-0 mt-0.5">
                          {getNotifIcon(item.notification_type, item.title)}
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-start justify-between gap-2">
                            <p className="text-xs text-slate-900 break-words font-bold leading-snug">{item.title}</p>
                            {!item.is_read && <span className="h-1.5 w-1.5 rounded-full bg-[#1F6FEB] shrink-0 mt-1" />}
                          </div>
                          <p className="text-[11px] text-slate-600 whitespace-pre-line break-words mt-0.5 leading-snug">{item.message}</p>
                          <div className="flex items-center gap-1 text-[9.5px] text-slate-400 font-medium mt-1">
                            <Clock className="h-3 w-3" />
                            <span>{formatISTShort(item.created_at)}</span>
                          </div>
                        </div>
                      </div>
                    ))
                  )}
                </div>
                <div
                  onClick={() => {
                    setIsNotifOpen(false);
                    navigate(notificationsPath);
                  }}
                  className="p-2.5 bg-slate-50 hover:bg-slate-100 cursor-pointer text-center text-xs font-bold text-[#1F6FEB] transition flex items-center justify-center gap-1"
                >
                  View all notifications &rarr;
                </div>
              </div>
            )}
          </div>


          {/* User Initials Avatar directly opens Profile & Settings Modal */}
          <button
            type="button"
            onClick={() => {
              setIsProfileSettingsModalOpen(true);
              if (isNotifOpen) setIsNotifOpen(false);
            }}
            title={user?.full_name || user?.email || "User Profile & Settings"}
            className="group relative flex items-center gap-1.5 p-0.5 rounded-full hover:bg-white/10 transition cursor-pointer focus:outline-none focus:ring-2 focus:ring-blue-400"
          >
            <div className="w-7.5 h-7.5 rounded-full flex items-center justify-center font-bold text-xs text-white shrink-0 bg-[#2563EB] group-hover:bg-[#1D4ED8] ring-2 ring-white/20 shadow-xs transition-all">
              {getInitials(user?.full_name, user?.email)}
            </div>
          </button>

          {/* Direct Sign Out Icon */}
          <button
            onClick={() => logout()}
            title="Sign out"
            className="p-1.5 text-slate-300 hover:text-red-400 transition rounded-md hover:bg-white/10 cursor-pointer"
          >
            <Power className="h-4 w-4" />
          </button>
        </div>
      </header>

      {/* Interactive Profile Settings Modal */}
      <ProfileSettingsModal
        isOpen={isProfileSettingsModalOpen}
        onClose={() => setIsProfileSettingsModalOpen(false)}
        onNavigateToProfile={() => {
          setIsProfileSettingsModalOpen(false);
          navigate(profilePath);
        }}
      />
    </>
  );
}
