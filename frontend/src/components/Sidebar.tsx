import { useState, useMemo, useRef, useEffect } from "react";
import { createPortal } from "react-dom";
import { NavLink, useLocation, useNavigate } from "react-router-dom";
import {
  LayoutDashboard,
  Ticket,
  Users,
  Settings,
  BookOpen,
  LifeBuoy,
  Laptop,
  User as UserIcon,
  BarChart3,
  Building2,
  FileText,
  Shield,
  ChevronDown,
  ChevronRight,
  PlusCircle,
  AlertTriangle,
  Inbox,
  GitMerge,
  RefreshCw,
  Zap,
  Bell,
  Activity,
  Clock,
  UserCheck,
  ClipboardList,
  LogOut,
  Sliders,
  SlidersHorizontal,
  Share2,
  FileCheck,
  Layers,
  CheckCircle2,
  FileSearch,
  CheckSquare,
  Wrench,
  Sparkles,
  ShieldCheck,
  Webhook,
} from "lucide-react";
import { useAuthStore } from "../store/authStore";
import { getUserTierInfo } from "../utils/roleUtils";
import { useIncidents } from "../hooks/useIncidents";
import { useAvailableQueue, useAvailableQueueCount } from "../hooks/useQueues";
import { usePlatformSettings } from "../hooks/useSettings";
import { useCustomers } from "../hooks/useCustomers";
import {
  useProblemInvestigationRequests,
  useProblemAgentDashboardMetrics,
} from "../hooks/useProblems";
import { ItsmLogo } from "./ItsmLogo";
import { isReservedTenantSlug } from "../utils/urlUtils";

// ─── Badge helper (Hidden as per requirements) ──────────────────────────────────
function Badge({ count, color = "red" }: { count: number; color?: "red" | "amber" | "blue" }) {
  return null;
}

// ─── Nav Group (expandable) ───────────────────────────────────────────────────
interface NavChild {
  name: string;
  href: string;
  badge?: number;
  badgeColor?: "red" | "amber" | "blue";
  icon?: any;
}

interface NavGroup {
  id: string;
  name: string;
  icon: any;
  badge?: number;
  badgeColor?: "red" | "amber" | "blue";
  children: NavChild[];
}

import { useTenantStore } from "../store/tenantStore";
import { useCustomerContextStore } from "../store/customerContextStore";

export { resolveTenantHref } from "../utils/tenantUtils";
import { resolveTenantHref, formatShortTenantName } from "../utils/tenantUtils";

function SidebarGroup({
  group,
  isOpen,
  onToggle,
}: {
  group: NavGroup;
  isOpen: boolean;
  onToggle: () => void;
}) {
  const location = useLocation();
  const user = useAuthStore((s) => s.user);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const [popoverPos, setPopoverPos] = useState<{ top: number; left: number }>({ top: 0, left: 0 });

  const isAnyChildActive = group.children.some((c) => {
    const target = resolveTenantHref(c.href, user);
    return target === "/"
      ? (location.pathname === "/" || location.pathname === "/dashboard")
      : (location.pathname === target || location.pathname.startsWith(target + "/"));
  });

  const updatePosition = () => {
    if (buttonRef.current) {
      const rect = buttonRef.current.getBoundingClientRect();
      const estHeight = group.children.length * 38 + 48;
      const maxTop = Math.max(8, window.innerHeight - estHeight - 12);
      setPopoverPos({
        top: Math.max(8, Math.min(rect.top, maxTop)),
        left: rect.right + 6,
      });
    }
  };

  useEffect(() => {
    if (isOpen) {
      updatePosition();
      const handleScrollOrResize = () => updatePosition();
      window.addEventListener("scroll", handleScrollOrResize, true);
      window.addEventListener("resize", handleScrollOrResize);
      return () => {
        window.removeEventListener("scroll", handleScrollOrResize, true);
        window.removeEventListener("resize", handleScrollOrResize);
      };
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      if (
        popoverRef.current &&
        !popoverRef.current.contains(target) &&
        buttonRef.current &&
        !buttonRef.current.contains(target)
      ) {
        onToggle();
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onToggle();
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen, onToggle]);

  return (
    <div className="relative">
      <button
        ref={buttonRef}
        type="button"
        onClick={() => {
          updatePosition();
          onToggle();
        }}
        className={`w-full flex items-center gap-2 px-2 py-1.5 rounded-lg text-[14px] font-medium font-['Wix_Madefor_Display',sans-serif] transition cursor-pointer select-none ${isOpen || isAnyChildActive
            ? "text-white bg-white/15 shadow-2xs"
            : "text-white/75 hover:bg-white/10 hover:text-white"
          }`}
      >
        <group.icon className="h-4.5 w-4.5 shrink-0 opacity-85" />
        <span className="flex-1 text-left truncate">{group.name}</span>
        {group.badge && group.badge > 0 ? (
          <Badge count={group.badge} color={group.badgeColor} />
        ) : null}
        <ChevronRight
          className={`h-3.5 w-3.5 shrink-0 transition-transform duration-150 ${isOpen ? "rotate-90 text-white" : isAnyChildActive ? "text-white" : "text-white/60"
            }`}
        />
      </button>

      {isOpen &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={popoverRef}
            style={{
              position: "fixed",
              top: `${popoverPos.top}px`,
              left: `${popoverPos.left}px`,
              zIndex: 9999,
            }}
            className="w-[210px] rounded-lg bg-white border border-slate-200 text-slate-800 shadow-[0_12px_36px_-6px_rgba(0,0,0,0.18),0_4px_16px_-2px_rgba(0,0,0,0.06)] p-1.5 animate-in fade-in zoom-in-95 duration-150 select-none flex flex-col gap-0.5"
          >
            <div className="px-2 py-1 mb-1 border-b border-slate-100 flex items-center justify-between">
              <span className="text-[11px] font-semibold tracking-wide text-slate-400 font-['Wix_Madefor_Display',sans-serif]">
                {group.name}
              </span>
              <span className="text-[10px] text-slate-400 font-mono font-medium">
                {group.children.length}
              </span>
            </div>

            <div className="flex flex-col gap-0.5">
              {group.children.map((child) => {
                const targetHref = resolveTenantHref(child.href, user);
                const ChildIcon = child.icon;
                return (
                  <NavLink
                    key={child.href}
                    to={targetHref}
                    end={true}
                    onClick={() => onToggle()}
                    className={({ isActive }) =>
                      `group flex items-center gap-2 px-2 py-1.5 rounded-lg text-[15px] font-['Wix_Madefor_Display',sans-serif] transition-colors cursor-pointer ${isActive
                        ? "bg-[#EEF6FD] text-[#1B45A8] font-semibold"
                        : "text-slate-600 hover:bg-slate-100/80 hover:text-slate-900 font-normal"
                      }`
                    }
                  >
                    {({ isActive }) => (
                      <>
                        {ChildIcon && (
                          <ChildIcon
                            className={`h-4.5 w-4.5 shrink-0 transition-colors ${isActive
                                ? "text-[#1B45A8] opacity-100"
                                : "text-slate-400 group-hover:text-slate-600 opacity-90"
                              }`}
                          />
                        )}
                        <span className="flex-1 truncate">{child.name}</span>
                        {child.badge && child.badge > 0 ? (
                          <span className="px-1.5 py-0.5 rounded-lg text-[10px] font-bold bg-rose-500 text-white shrink-0 shadow-xs">
                            {child.badge}
                          </span>
                        ) : null}
                      </>
                    )}
                  </NavLink>
                );
              })}
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}

// ─── Simple nav link (no children) ────────────────────────────────────────────
function SimpleNavLink({ href, icon: Icon, label, badge, badgeColor, forceInactive }: {
  href: string; icon: any; label: string; badge?: number; badgeColor?: "red" | "amber" | "blue"; forceInactive?: boolean;
}) {
  const user = useAuthStore((s) => s.user);
  const location = useLocation();
  const targetHref = resolveTenantHref(href, user);

  const isDashboardLink = href === "/problem-manager/dashboard" || href === "/problem-agent/dashboard" || href === "/dashboard" || href === "/";
  const isDashboardPath = location.pathname === "/" || location.pathname === "/dashboard" || location.pathname.includes("/problem-manager/dashboard") || location.pathname.includes("/problem-agent/dashboard");

  const isClosedPath = location.pathname === "/problems/closed" || location.pathname === "/closed-problems" || (location.pathname === "/problems" && location.search.includes("view=closed"));
  const isProblemsLink = href === "/problems";
  const isProblemsClosedLink = href === "/problems/closed" || href.includes("view=closed");
  const isProblemsDetailPath = location.pathname.startsWith("/problems/") && 
    !["/problems/requests", "/problems/pir", "/problems/workarounds", "/problems/known-errors", "/problems/fixes", "/problems/related-incidents", "/problems/closed"].some(p => location.pathname.startsWith(p));
  const isProblemsPath = (location.pathname === "/problems" && !isClosedPath) || isProblemsDetailPath;

  const hasQueryParams = href.includes("?");
  const currentFullUrl = location.pathname + location.search;

  return (
    <NavLink
      to={targetHref}
      end={true}
      className={({ isActive }) => {
        let isCurrentActive = false;
        if (!forceInactive) {
          if (hasQueryParams) {
            isCurrentActive = currentFullUrl.includes(href.split("?")[1]);
          } else if (isProblemsClosedLink && isClosedPath) {
            isCurrentActive = true;
          } else if (isDashboardLink && isDashboardPath) {
            isCurrentActive = true;
          } else if (isProblemsLink && isProblemsPath && !location.search) {
            isCurrentActive = true;
          } else {
            isCurrentActive = isActive;
          }
        }
        return `flex items-center gap-2 px-2 py-1.5 rounded-lg text-[14px] font-medium font-['Wix_Madefor_Display',sans-serif] transition ${isCurrentActive
            ? "bg-[#1B45A8] text-white shadow-xs font-medium"
            : "text-white/75 hover:bg-white/10 hover:text-white"
          }`;
      }}
    >
      {({ isActive }) => {
        let isCurrentActive = false;
        if (!forceInactive) {
          if (hasQueryParams) {
            isCurrentActive = currentFullUrl.includes(href.split("?")[1]);
          } else if (isProblemsClosedLink && isClosedPath) {
            isCurrentActive = true;
          } else if (isDashboardLink && isDashboardPath) {
            isCurrentActive = true;
          } else if (isProblemsLink && isProblemsPath && !location.search) {
            isCurrentActive = true;
          } else {
            isCurrentActive = isActive;
          }
        }
        return (
          <>
            <Icon className={`h-4.5 w-4.5 shrink-0 ${isCurrentActive ? "opacity-100" : "opacity-85"}`} />
            <span className="flex-1 truncate">{label}</span>
            {badge !== undefined && badge > 0 && (
              <span
                className={`ml-auto px-1.5 py-0.5 rounded-lg text-[10px] font-bold shrink-0 ${
                  badgeColor === "amber"
                    ? "bg-amber-500 text-white"
                    : badgeColor === "blue"
                    ? "bg-[#1F6FEB] text-white"
                    : "bg-rose-500 text-white"
                }`}
              >
                {badge}
              </span>
            )}
          </>
        );
      }}
    </NavLink>
  );
}

// ─── Section label ─────────────────────────────────────────────────────────────

function SectionLabel({ label }: { label: string }) {
  return (
    <div className="px-3 pt-3 pb-1">
      <span className="text-[9px] font-extrabold uppercase tracking-[0.15em] text-slate-400">{label}</span>
    </div>
  );
}

// ─── MSP Sidebar (Structured cleanly into 8 modules) ─────────────────────────
function MspSidebar({ user }: { user: any }) {
  const { data: availableCount = 0 } = useAvailableQueueCount();

  // Groups start closed; clicking Incident Management opens the side flyout
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({});

  const toggle = (id: string) => {
    setOpenGroups((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const isAdmin = user?.role === "admin" || user?.role === "administrator" || user?.role === "msp_admin" || user?.role === "customer_admin";
  const isManager = user?.role === "manager";
  const hideMyQueue = isAdmin || isManager; // Managers and Admins use Team Queue, not My Queue

  // 7 Streamlined Top-Level Modules
  // Top-Level Dropdown Modules (Service Desk, Knowledge, Reports, Administration)
  const groups: NavGroup[] = [
    // Incident Management
    {
      id: "servicedesk",
      name: "Incident Management",
      icon: LifeBuoy,
      badge: availableCount > 0 ? availableCount : undefined,
      badgeColor: "red",
      children: [
        { name: "Active Incidents", href: "/total-incidents", icon: Activity },
        { name: "Available Queue", href: "/available-queue", badge: availableCount, badgeColor: "red", icon: Inbox },
        { name: "Team Queue", href: "/work-queue", icon: Users },
        ...(!hideMyQueue ? [{ name: "My Queue", href: "/my-queue", icon: UserCheck }] : []),
        { name: "Closed Incidents", href: "/closed-incidents", icon: CheckCircle2 },
      ],
    },
  ];

  const hasOpenGroup = Object.values(openGroups).some(Boolean);

  return (
    <>
      <div className="pt-3"></div>

      {/* 1. Dashboard */}
      <div className="px-1.5 space-y-0.5">
        <SimpleNavLink href="/" icon={LayoutDashboard} label="Dashboard" forceInactive={hasOpenGroup} />
      </div>

      {/* Top-Level Modules Stream */}
      <div className="px-1.5 space-y-0.5 mt-0.5">
        {/* 2. Incident Management (Dropdown) */}
        <SidebarGroup
          group={groups[0]}
          isOpen={!!openGroups[groups[0].id]}
          onToggle={() => toggle(groups[0].id)}
        />

        {/* 3. Customers (Top-Level Normal Module) */}
        <SimpleNavLink href="/customers" icon={Building2} label="Customers" forceInactive={hasOpenGroup} />

        {/* 4. Assignment Groups (Top-Level Normal Module) */}
        <SimpleNavLink href="/assignment-groups" icon={Layers} label="Assignment Groups" forceInactive={hasOpenGroup} />

        {/* 5. SLA Management (Top-Level Normal Module) */}
        <SimpleNavLink href="/sla" icon={Clock} label="SLA Management" forceInactive={hasOpenGroup} />

        {/* 6. Knowledge (Top-Level Normal Module) */}
        <SimpleNavLink href="/knowledge" icon={BookOpen} label="Knowledge" forceInactive={hasOpenGroup} />

        {/* 7. Service Catalog (Disabled) */}
        {/* <SimpleNavLink href="/service-catalog" icon={FileText} label="Service Catalog" forceInactive={hasOpenGroup} /> */}

        {/* 8. Reports (Top-Level Normal Module) */}
        <SimpleNavLink href="/reports" icon={BarChart3} label="Reports" forceInactive={hasOpenGroup} />

        {/* 9. Users & Roles (Top-Level Normal Module) */}
        <SimpleNavLink href="/users" icon={Users} label="Users & Roles" forceInactive={hasOpenGroup} />

        {/* 10. Integrations Platform */}
        <SimpleNavLink href="/integrations" icon={Webhook} label="Integrations" forceInactive={hasOpenGroup} />

        {/* 11. Admin Console (Top-Level Normal Module) */}
        <SimpleNavLink href="/admin-console" icon={Settings} label="Admin Console" forceInactive={hasOpenGroup} />
      </div>
    </>
  );


}


// ─── Customer Admin Sidebar ────────────────────────────────────────────────────
function CustomerAdminSidebar({ user }: { user: any }) {
  const { data: platformSettings } = usePlatformSettings();
  const { data: customers } = useCustomers();
  const currentCust = customers?.find((c) => c.id === user?.customer_id);
  const supportTeamAvailable = currentCust?.support_team_available !== undefined
    ? currentCust.support_team_available !== false
    : platformSettings?.support_team_available !== false;

  const { data: availableCount = 0 } = useAvailableQueueCount();

  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({});

  const toggle = (id: string) => {
    setOpenGroups((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const incidentMgmtGroup: NavGroup = {
    id: "servicedesk",
    name: "Incident Management",
    icon: LifeBuoy,
    badge: availableCount > 0 ? availableCount : undefined,
    badgeColor: "red",
    children: [
      { name: "Active Incidents", href: "/total-incidents", icon: Activity },
      { name: "Available Queue", href: "/available-queue", badge: availableCount, badgeColor: "red", icon: Inbox },
      ...(supportTeamAvailable ? [{ name: "Team Queue", href: "/work-queue", icon: Users }] : []),
      { name: "Closed Incidents", href: "/closed-incidents", icon: CheckCircle2 },
    ],
  };

  const hasOpenGroup = Object.values(openGroups).some(Boolean);

  return (
    <>
      <div className="px-1.5 space-y-0.5 pt-2">
        <SimpleNavLink href="/" icon={LayoutDashboard} label="Dashboard" forceInactive={hasOpenGroup} />

        {/* Incident Management Module (Dropdown) */}
        <SidebarGroup
          group={incidentMgmtGroup}
          isOpen={!!openGroups.servicedesk}
          onToggle={() => toggle("servicedesk")}
        />

        {/* Internal Support Team modules — visible when support_team_available = true */}
        {supportTeamAvailable && (
          <>
            <SimpleNavLink href="/assignment-groups" icon={Layers} label="Assignment Groups" forceInactive={hasOpenGroup} />
            <SimpleNavLink href="/sla" icon={Clock} label="SLA Management" forceInactive={hasOpenGroup} />
          </>
        )}

        <SimpleNavLink href="/knowledge" icon={BookOpen} label="Knowledge" forceInactive={hasOpenGroup} />

        <SimpleNavLink href="/reports" icon={BarChart3} label="Reports" forceInactive={hasOpenGroup} />

        {/* Always visible */}
        <SimpleNavLink href="/users" icon={Users} label="Users & Roles" forceInactive={hasOpenGroup} />
        {/* Integrations Platform */}
        <SimpleNavLink href="/integrations" icon={Webhook} label="Integrations" forceInactive={hasOpenGroup} />
        {/* Admin Console — ALWAYS visible for Customer Admin */}
        <SimpleNavLink href="/admin-console" icon={Settings} label="Admin Console" forceInactive={hasOpenGroup} />
      </div>
    </>
  );
}

// ─── Employee Sidebar ─────────────────────────────────────────────────────────
function EmployeeSidebar({ user }: { user: any }) {
  return (
    <>
      <div className="px-1.5 pt-2 pb-1">
        <button
          onClick={() => window.dispatchEvent(new CustomEvent("open-create-incident-modal"))}
          className="w-full flex items-center justify-center gap-2.5 px-2.5 py-1.5 rounded-lg text-[15px] font-bold bg-white hover:bg-slate-100 text-[#1B45A8] shadow-2xs active:scale-[0.98] transition cursor-pointer"
        >
          <PlusCircle className="h-4.5 w-4.5 shrink-0 text-[#1B45A8]" />
          <span>Create Incident</span>
        </button>
      </div>
      <div className="px-1.5 space-y-0.5 mt-0.5">
        <SimpleNavLink href="/" icon={LayoutDashboard} label="Dashboard" />
        <SimpleNavLink href="/incidents?mine=true" icon={Ticket} label="My Incidents" />
        <SimpleNavLink href="/closed-incidents" icon={CheckCircle2} label="Closed Incidents" />
        {/* <SimpleNavLink href="/service-catalog" icon={Layers} label="Service Catalog" /> */}
        <SimpleNavLink href="/knowledge" icon={BookOpen} label="Knowledge Base" />
      </div>
    </>
  );
}

// ─── Agent Sidebar (L1 / L2 / L3 Support Staff) ──────────────────────────────────
function AgentSidebar({ user }: { user: any }) {
  const { data: availableCount = 0 } = useAvailableQueueCount();
  const tierInfo = getUserTierInfo(user);
  const isManager = tierInfo.isManager || user?.role === "manager";

  return (
    <>
      <div className="px-1.5 pt-2 pb-1">
        <button
          onClick={() => window.dispatchEvent(new CustomEvent("open-create-incident-modal"))}
          className="w-full flex items-center justify-center gap-2.5 px-2.5 py-1.5 rounded-lg text-[15px] font-bold bg-white hover:bg-slate-100 text-[#1B45A8] shadow-2xs active:scale-[0.98] transition cursor-pointer"
        >
          <PlusCircle className="h-4.5 w-4.5 shrink-0 text-[#1B45A8]" />
          <span>Create Incident</span>
        </button>
      </div>

      <div className="px-1.5 space-y-0.5 mt-0.5">
        <SimpleNavLink href="/" icon={LayoutDashboard} label="Dashboard" />
        <SimpleNavLink
          href="/available-queue"
          icon={Inbox}
          label="Available Queue"
          badge={availableCount > 0 ? availableCount : undefined}
          badgeColor="red"
        />
        {/* My Queue is for agents only — managers use Team Queue */}
        {!isManager && (
          <SimpleNavLink href="/my-queue" icon={Ticket} label="My Queue" />
        )}
        <SimpleNavLink href="/work-queue" icon={Users} label="Team Queue" />
        <SimpleNavLink href="/closed-incidents" icon={CheckCircle2} label="Closed Incidents" />
        <SimpleNavLink href="/incidents?mine=true" icon={ClipboardList} label="My Incidents" />
        <SimpleNavLink href="/knowledge" icon={BookOpen} label="Knowledge Base" />
        <SimpleNavLink href="/reports" icon={BarChart3} label="Reports" />
      </div>
    </>
  );
}

// ─── Problem Manager Sidebar (Dedicated Problem Management Suite - Hidden) ─────────
function ProblemManagerSidebar({ user }: { user: any }) {
  return null;
}

// ─── Problem Agent Sidebar (Dedicated Problem Agent Workspace - Hidden) ──────────────
function ProblemAgentSidebar({ user }: { user: any }) {
  return null;
}

// ─── Main Sidebar ─────────────────────────────────────────────────────────────
export function Sidebar() {
  const user = useAuthStore((s) => s.user);
  const { logout } = useAuthStore();
  const navigate = useNavigate();
  const location = useLocation();
  const tierInfo = getUserTierInfo(user);

  const getRoleBadge = () => {
    if (!user) return { label: "User", color: "bg-slate-100 text-slate-700 border-slate-200" };
    if (tierInfo.isCustomerAdmin) return { label: "Admin", color: "bg-[#EEF6FD] text-[#1B45A8] border-[#CFE3F6]" };
    if (tierInfo.isAdmin) return { label: "MSP Admin", color: "bg-[#EEF6FD] text-[#1B45A8] border-[#CFE3F6]" };
    if (tierInfo.isManager || tierInfo.isIncidentManager) return { label: tierInfo.tierLabel || "Manager", color: "bg-sky-50 text-sky-700 border-sky-200" };
    if (tierInfo.isL3Engineer || tierInfo.isL2Engineer || tierInfo.isL1Agent || tierInfo.isIncidentAgent) return { label: "Agent", color: "bg-[#EEF6FD] text-[#1B45A8] border-[#CFE3F6]" };
    return { label: "User", color: "bg-slate-100 text-slate-700 border-slate-200" };
  };

  const badge = getRoleBadge();
  const isSupportStaff = (tierInfo.isL1Agent || tierInfo.isL2Engineer || tierInfo.isL3Engineer || tierInfo.isManager || tierInfo.isMspUser) && !tierInfo.isAdmin && !tierInfo.isCustomerAdmin && !tierInfo.isEmployee;

  const selectedCustomerId = useCustomerContextStore((s) => s.selectedCustomerId);
  const selectedCustomerName = useCustomerContextStore((s) => s.selectedCustomerName);

  const customerSlug = (user?.customer_slug || (user?.customer_code ? user.customer_code.toLowerCase() : "") || useTenantStore.getState().customerSlug || "").trim();
  const customerDisplayName = user?.customer_name?.trim() || (customerSlug ? customerSlug.charAt(0).toUpperCase() + customerSlug.slice(1) : "");

  const userDisplayName = useMemo(() => {
    if (tierInfo.isCustomerAdmin) {
      return customerDisplayName || user?.customer_name?.trim() || user?.full_name?.replace(/\s+Administrator$/i, "").trim() || user?.full_name || user?.email || "User";
    }
    return user?.full_name || user?.email || "User";
  }, [user, tierInfo, customerDisplayName]);

  const organizationName = useMemo(() => {
    // 1. Direct Customer Organization Name (Customer Admin, Manager, Agent, End User)
    if (user?.customer_name) return user.customer_name;

    // 2. Scoped Customer Context if MSP selected a specific customer
    if (selectedCustomerId && selectedCustomerId !== "all" && selectedCustomerName && selectedCustomerName !== "All Customers") {
      return selectedCustomerName;
    }

    // 3. MSP Organization Name (MSP Admin, MSP Manager, MSP Agent)
    if (user?.msp_name && user.msp_name !== "MSP" && user.msp_name !== "Enterprise Platform") {
      return user.msp_name;
    }

    // 4. Subdomain / tenant slug fallback
    const host = typeof window !== "undefined" ? window.location.hostname.toLowerCase() : "";
    let slug = useTenantStore.getState().mspSlug;
    if (!slug && host.includes(".")) {
      const firstPart = host.split(".")[0];
      if (firstPart && !isReservedTenantSlug(firstPart)) {
        slug = firstPart;
      }
    }
    if (slug) {
      return `${slug.charAt(0).toUpperCase() + slug.slice(1)}`;
    }

    return user?.msp_name || (tierInfo.isCustomerAdmin || tierInfo.isEmployee || tierInfo.isEndUser ? "Customer Portal" : "MSP Portal");
  }, [user, tierInfo, selectedCustomerId, selectedCustomerName]);

  return (
    <div className="flex h-full w-full flex-col bg-[#2A262C] text-white select-none border-r border-[#3A353D]">
      {/* Brand Header */}
      <div className="flex h-[56px] items-center justify-between px-3.5 border-b border-white/10 shrink-0">
        <ItsmLogo variant="dark" size="md" className="h-[26px]" />
        <span
          className="text-[10px] font-semibold text-white/50 tracking-wider uppercase truncate pl-2 max-w-[130px] text-right"
          title={organizationName}
        >
          {formatShortTenantName(organizationName) || organizationName}
        </span>
      </div>

      {/* Nav content */}
      <div className="flex-1 overflow-y-auto px-1 py-2 space-y-0.5 scrollbar-thin">
        {tierInfo.isAdmin && !tierInfo.isCustomerAdmin && <MspSidebar user={user} />}
        {tierInfo.isCustomerAdmin && <CustomerAdminSidebar user={user} />}
        {!tierInfo.isAdmin && !tierInfo.isCustomerAdmin && isSupportStaff && <AgentSidebar user={user} />}
        {!tierInfo.isAdmin && !tierInfo.isCustomerAdmin && !isSupportStaff && <EmployeeSidebar user={user} />}
      </div>

      {/* User Profile Footer */}
      <div className="p-2.5 border-t border-white/10 shrink-0 flex flex-col gap-1.5 bg-[#201D22]">
        <div
          onClick={() => navigate(resolveTenantHref("/settings", user))}
          title={userDisplayName}
          className="flex items-center gap-2 min-w-0 flex-1 cursor-pointer hover:bg-white/10 p-1.5 rounded-[5px] transition"
        >
          <div className="h-7 w-7 rounded-full bg-[#1B45A8] text-white flex items-center justify-center font-medium text-xs shrink-0 shadow-xs">
            {userDisplayName ? userDisplayName.charAt(0).toUpperCase() : <UserIcon className="h-3.5 w-3.5 text-white" />}
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-xs font-medium text-white leading-tight truncate" title={userDisplayName}>
              {userDisplayName}
            </div>
            <div className="text-[9.5px] text-white/60 font-normal truncate mt-0.5">
              {badge?.label || "User"}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
