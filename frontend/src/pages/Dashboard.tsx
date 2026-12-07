import { useState, useMemo, useEffect, useRef, useCallback } from "react";
import { useAuthStore } from "../store/authStore";
import { useTenantStore } from "../store/tenantStore";
import { useCustomerContextStore } from "../store/customerContextStore";
import { useIncidents, useUpdateIncident } from "../hooks/useIncidents";
import { useUsers } from "../hooks/useUsers";
import { useCustomers } from "../hooks/useCustomers";
import { CreateIncidentModal } from "../components/CreateIncidentModal";
import { useNavigate } from "react-router-dom";
import { useSLAPolicies, useSLATiers, useMSPInternalSLA } from "../hooks/useSLA";
import { MspDashboard } from "./MspDashboard";
import { ProblemManagerDashboard } from "./ProblemManagerDashboard";
import { ProblemAgentDashboard } from "./ProblemAgentDashboard";
import {
  calculateUtilizationPercentage,
  formatUtilization,
  getUtilizationBarColor,
  getUtilizationBarWidth,
  isCapacityExceeded,
  resolveTechnicianWorkloadLimit,
  isAgentRole,
} from "../utils/workloadUtils";
import {
  ResponsiveContainer,
  LineChart,
  Line,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  PieChart,
  Pie,
  Cell,
  BarChart,
  Bar,
  Legend,
} from "recharts";
import {
  LifeBuoy,
  AlertTriangle,
  Clock,
  CheckCircle2,
  PlusCircle,
  Users,
  TrendingUp,
  ShieldCheck,
  UserCheck,
  AlertOctagon,
  BarChart3,
  Settings,
  Activity,
  SlidersHorizontal,
  ShieldAlert,
  ClipboardList,
  PauseCircle,
  SquarePause,
  ChevronRight,
  Target,
  Building2,
  Inbox,
  Zap,
  BookOpen,
  Calendar,
  ChevronDown,
  Search,
  Monitor,
  Layers,
  Wifi,
  Mail,
  KeyRound,
  ArrowRight,
  AlertCircle,
  UserX,
  Hourglass,
  Ticket,
  Siren,
  Headphones,
} from "lucide-react";

import { useAssignmentGroups } from "../hooks/useAssignmentGroups";
import { useManagerDashboard } from "../hooks/useManagerDashboard";
import { useAvailableQueue, useMyQueue, useTeamQueue } from "../hooks/useQueues";
import { useCategories } from "../hooks/useCategories";
import { useKnowledgeArticles } from "../hooks/useKnowledgeBase";
import { getUserTierInfo } from "../utils/roleUtils";
import { resolveTenantHref } from "../components/Sidebar";
import { useReportsSummary, useReportTabData, type AgentsTabData } from "../hooks/useReports";
import { formatISTShort, parseUTC } from "../utils/dateUtils";
import { UniversalChart } from "../components/UniversalChart";
import { CHART_TOKENS } from "../lib/chartTheme";
import { KpiTile } from "../components/charts";
import {
  DashboardDateFilter,
  useGlobalDateFilter,
  buildDateBuckets,
  buildIncidentTrendSeries,
} from "../components/DashboardDateFilter";

export function Dashboard() {
  const user = useAuthStore((s) => s.user);
  const navigate = useNavigate();
  const tierInfo = getUserTierInfo(user);

  useEffect(() => {
    const pathname = window.location.pathname;
    if (user?.customer_slug && (pathname === "/" || pathname === "/dashboard")) {
      navigate(`/${user.customer_slug}/dashboard`, { replace: true });
    }
  }, [user?.customer_slug, navigate]);

  const renderDashboard = () => {
    // 1. Customer Admin Dashboard (Dedicated Customer Operations & Governance Dashboard)
    if (tierInfo.isCustomerAdmin) {
      return <CustomerAdminDashboard />;
    }

    // 2. MSP Admin Dashboard (For MSP Admins / Admins)
    if (tierInfo.isAdmin || tierInfo.roleKey === "admin" || tierInfo.roleKey === "msp_admin") {
      return <MspDashboard />;
    }

    // 3. Manager Dashboard (MSP or Customer Incident Manager)
    if (tierInfo.isManager || tierInfo.isIncidentManager) {
      return <ManagerDashboardComponent />;
    }

    // 4. Support Agent / Engineer Dashboard (L1, L2, L3 Incident Agent)
    if (tierInfo.isL1Agent || tierInfo.isL2Engineer || tierInfo.isL3Engineer || tierInfo.isIncidentAgent) {
      return <AgentDashboard />;
    }

    // 7. End User / Standard Employee Dashboard (Role: "user" / "employee") — FALLBACK
    return <EndUserDashboard />;
  };

  return (
    <div className="dashboard-zoom-wrapper w-full">
      {renderDashboard()}
    </div>
  );
}

// ─── Shared Badge & Date Format Helpers for Live Incident Tables ──────────────
function PriorityBadge({ priority }: { priority: string }) {
  const norm = (priority || "").toLowerCase();
  let dotClass = "dot-low";
  let label = "P4 Low";

  if (norm.includes("p1") || norm.includes("critical")) {
    dotClass = "dot-critical";
    label = "P1 Critical";
  } else if (norm.includes("p2") || norm.includes("high")) {
    dotClass = "dot-high";
    label = "P2 High";
  } else if (norm.includes("p3") || norm.includes("moderate") || norm.includes("medium")) {
    dotClass = "dot-medium";
    label = "P3 Moderate";
  } else if (norm.includes("p4") || norm.includes("low")) {
    dotClass = "dot-low";
    label = "P4 Low";
  } else if (norm.includes("p5") || norm.includes("plan")) {
    dotClass = "dot-low";
    label = "P5 Planning";
  }

  return (
    <span className="pri" style={{ whiteSpace: "nowrap" }}>
      <span className={`dot ${dotClass}`} />
      <span style={{ fontWeight: 600 }}>{label}</span>
    </span>
  );
}

function StatusBadge({ status }: { status: string }) {
  const s = (status || "New").toLowerCase();
  let tagClass = "tag-new";
  let label = (status === "Open" || status === "open") ? "New" : (status || "New");

  if (s.includes("in progress") || s.includes("work") || s.includes("progress")) {
    tagClass = "tag-progress";
    label = "In Progress";
  } else if (s.includes("reopen")) {
    tagClass = "tag-reopened";
    label = "Reopened";
  } else if (s.includes("hold") || s.includes("pending") || s.includes("wait")) {
    tagClass = "tag-hold";
    label = "On Hold";
  } else if (s.includes("resolv")) {
    tagClass = "tag-resolved";
    label = "Resolved";
  } else if (s.includes("close")) {
    tagClass = "tag-closed";
    label = "Closed";
  } else if (s.includes("breach")) {
    tagClass = "tag-breached";
    label = "Breached";
  } else if (s.includes("open") || s === "open") {
    tagClass = "tag-new";
    label = "New";
  }

  return <span className={`tag ${tagClass}`} style={{ whiteSpace: "nowrap" }}>{label}</span>;
}

function formatIncidentDate(dateStr: string | Date | null | undefined): string {
  if (!dateStr) return "—";
  const date = typeof dateStr === "string" ? new Date(dateStr) : dateStr;
  if (isNaN(date.getTime())) return "—";

  const day = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "numeric" }).format(date);
  const month = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", month: "short" }).format(date);
  const time = new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  }).format(date).toLowerCase();

  return `${day} ${month} ${time}`;
}

// ============================================================================
// STATUS TAG HELPER FOR SELF-SERVICE PORTAL
// ============================================================================
function StatusTag({ status }: { status?: string }) {
  const s = status || "New";
  if (s === "In Progress" || s === "Work In Progress") {
    return (
      <span className="px-2 py-0.5 rounded text-[10px] font-bold tracking-wider bg-blue-50 text-[#1F6FEB] border border-blue-200">
        In Progress
      </span>
    );
  }
  if (s === "New" || s === "Open" || s === "Assigned") {
    return (
      <span className="px-2 py-0.5 rounded text-[10px] font-bold tracking-wider bg-slate-100 text-slate-700 border border-slate-200">
        New
      </span>
    );
  }
  if (s === "On Hold" || s === "Pending" || s.includes("Wait")) {
    return (
      <span className="px-2 py-0.5 rounded text-[10px] font-bold tracking-wider bg-[#EEF6FD] text-[#1B45A8] border border-[#CFE3F6]">
        Pending
      </span>
    );
  }
  if (s === "Resolved") {
    return (
      <span className="px-2 py-0.5 rounded text-[10px] font-bold tracking-wider bg-emerald-50 text-[#059669] border border-emerald-200">
        Resolved
      </span>
    );
  }
  if (s === "Reopened" || s.toLowerCase().includes("reopen")) {
    return (
      <span className="px-2 py-0.5 rounded text-[10px] font-bold tracking-wider bg-rose-50 text-rose-700 border border-rose-200">
        Reopened
      </span>
    );
  }
  if (s === "Closed" || s === "Cancelled") {
    return (
      <span className="px-2 py-0.5 rounded text-[10px] font-bold tracking-wider bg-slate-100 text-slate-500 border border-slate-200">
        Closed
      </span>
    );
  }
  return (
    <span className="px-2 py-0.5 rounded text-[10px] font-bold tracking-wider bg-slate-100 text-slate-700 border border-slate-200">
      {s}
    </span>
  );
}

// ============================================================================
// ROLE 5: END USER — SELF-SERVICE HELP CENTER HOME (Screen 1)
// ============================================================================
function EndUserDashboard() {
  const user = useAuthStore((s) => s.user);
  const navigate = useNavigate();
  const [searchQuery, setSearchQuery] = useState("");
  const [searchFocused, setSearchFocused] = useState(false);
  const customerSlug = user?.customer_slug || "";

  const {
    todayYMD,
    selectedPreset,
    appliedFilter,
    customStartDate,
    customEndDate,
    customDateError,
    setCustomStartDate,
    setCustomEndDate,
    setCustomDateError,
    handlePresetChange,
    handleApplyCustomDateRange,
  } = useGlobalDateFilter("7d");

  const customerOrgName = useMemo(() => {
    if (user?.customer_name?.trim()) return user.customer_name.trim();
    if ((user as any)?.organization_name?.trim()) return (user as any).organization_name.trim();
    if (customerSlug) return customerSlug.charAt(0).toUpperCase() + customerSlug.slice(1);
    return "";
  }, [user, customerSlug]);

  // 1. My Items (Active items list + Total requests count within selected date range)
  const { data: incidentsData, isFetching: isFetchingEndUser } = useIncidents({
    page_size: 200,
    status: "all",
    created_by_only: true,
    created_from: appliedFilter.startDate,
    created_to: appliedFilter.endDate,
  });
  const allIncidents = incidentsData?.items || [];

  // Real active list: excludes only Closed and Cancelled; Resolved is ACTIVE per ITSM policy
  const activeList = useMemo(() => {
    return allIncidents.filter((i) => !["Closed", "Cancelled"].includes(i.status));
  }, [allIncidents]);

  const activeIncidents = useMemo(() => {
    return activeList.slice(0, 5);
  }, [activeList]);

  // Real metric counts derived from active data
  const openCount = useMemo(() => {
    return activeList.filter((i) => ["New", "Open", "Assigned"].includes(i.status)).length;
  }, [activeList]);

  const inProgressCount = useMemo(() => {
    return activeList.filter((i) => ["In Progress", "Acknowledged", "Under Review"].includes(i.status)).length;
  }, [activeList]);

  const pendingCount = useMemo(() => {
    return activeList.filter((i) => ["Pending", "Pending MSP", "Waiting for Customer", "On Hold"].includes(i.status)).length;
  }, [activeList]);

  const totalActiveCount = activeList.length;
  const totalAllCount = incidentsData?.total_count ?? allIncidents.length;

  // 2. Categories from backend
  const { data: dbCategories = [] } = useCategories();

  // 2. Organization SLA & Business Hours from DB
  const { data: customerList = [] } = useCustomers();
  const currentCustomer = useMemo(() => {
    if (user?.customer_id) {
      const match = customerList.find((c) => c.id === user.customer_id);
      if (match) return match;
    }
    if (customerSlug) {
      const match = customerList.find((c) => c.slug?.toLowerCase() === customerSlug.toLowerCase());
      if (match) return match;
    }
    return null;
  }, [customerList, user?.customer_id, customerSlug]);

  const isCustomerScope = Boolean(user?.customer_id || customerSlug || currentCustomer?.id);
  const effectiveCustomerId = isCustomerScope ? (user?.customer_id || currentCustomer?.id) : undefined;
  const { data: slaTiers = [] } = useSLATiers(effectiveCustomerId);
  const { data: slaPolicies = [] } = useSLAPolicies(effectiveCustomerId);
  const { data: mspInternalSLA } = useMSPInternalSLA();

  const mspTier = mspInternalSLA?.internal_sla_tier;
  const isMspNoSla = !isCustomerScope && (!mspTier || mspTier.trim().toLowerCase() === "none" || mspTier.toLowerCase().includes("no sla"));

  const activeTier = useMemo(() => {
    if (isMspNoSla) return null;
    if (!slaTiers || slaTiers.length === 0) return null;
    if (!isCustomerScope && mspTier) {
      const matchedMsp = slaTiers.find((t) => t.name?.trim().toLowerCase() === mspTier.trim().toLowerCase());
      if (matchedMsp) return matchedMsp;
    }
    const contractedName = currentCustomer?.sla_contract || currentCustomer?.contract_tier;
    if (contractedName) {
      const matched = slaTiers.find((t) => t.name?.trim().toLowerCase() === contractedName.trim().toLowerCase());
      if (matched) return matched;
    }
    const tierWithText = slaTiers.find((t) => t.business_hours_text?.trim());
    if (tierWithText) return tierWithText;
    return slaTiers[0] || null;
  }, [slaTiers, currentCustomer, isCustomerScope, isMspNoSla, mspTier]);

  const hasActiveSLA = useMemo(() => {
    if (isMspNoSla) return false;
    if (isCustomerScope) return true;
    return Boolean(activeTier);
  }, [isMspNoSla, isCustomerScope, activeTier]);

  const supportDeskHours = useMemo(() => {
    if (isMspNoSla) {
      return "None (No SLA for Internal Incidents)";
    }
    // 1. Prioritize active SLA tier's configured business hours schedule text
    if (activeTier?.business_hours_text?.trim()) {
      return activeTier.business_hours_text.trim();
    }
    // 2. Any SLA tier with explicit business hours text (customer scope only)
    if (isCustomerScope) {
      const anyTierWithText = slaTiers.find((t) => t.business_hours_text?.trim());
      if (anyTierWithText?.business_hours_text?.trim()) {
        return anyTierWithText.business_hours_text.trim();
      }
      // 3. Any SLA policy with explicit business hours text
      const policyWithText = slaPolicies.find((p) => p.business_hours_text?.trim());
      if (policyWithText?.business_hours_text?.trim()) {
        return policyWithText.business_hours_text.trim();
      }
    }
    // 4. SLA Tier mode
    if (activeTier?.business_hours_mode === "24x7") {
      return "24x7 Continuous Calendar Hours (365 Days / 24 Hours)";
    } else if (activeTier?.business_hours_mode === "8x5") {
      return "Mon-Fri Standard Business Hours (09:00 - 18:00)";
    }
    // 5. SLA Policy mode
    if (isCustomerScope) {
      const policyWithMode = slaPolicies.find((p) => p.business_hours_mode);
      if (policyWithMode?.business_hours_mode === "24x7") {
        return "24x7 Continuous Calendar Hours (365 Days / 24 Hours)";
      } else if (policyWithMode?.business_hours_mode === "8x5") {
        return "Mon-Fri Standard Business Hours (09:00 - 18:00)";
      }
      // 6. Customer record business hours
      if (currentCustomer?.business_hours?.trim()) {
        return currentCustomer.business_hours.trim();
      }
      return "24x7 Continuous Calendar Hours";
    }
    return "None (No SLA for Internal Incidents)";
  }, [isMspNoSla, isCustomerScope, currentCustomer, activeTier, slaTiers, slaPolicies]);

  const timezoneText = useMemo(() => {
    if (isMspNoSla) return null;
    return (
      currentCustomer?.timezone?.trim() ||
      activeTier?.timezone?.trim() ||
      slaPolicies.find((p) => p.timezone?.trim())?.timezone?.trim() ||
      "IST (+5:30)"
    );
  }, [isMspNoSla, currentCustomer, activeTier, slaPolicies]);

  const avgResponseTimeText = useMemo(() => {
    const mins = currentCustomer?.sla_response_time_minutes;
    if (typeof mins === "number" && mins > 0) {
      if (mins < 60) return `< ${mins} Minutes`;
      const hrs = Math.round(mins / 60);
      return `< ${hrs} Hour${hrs > 1 ? "s" : ""}`;
    }
    return "< 15 Minutes";
  }, [currentCustomer]);

  const slaTierName = currentCustomer?.sla_contract || currentCustomer?.contract_tier || null;

  // 3. Knowledge Base Articles strictly fetched from DB
  const { data: kbArticles = [], isLoading: isLoadingArticles } = useKnowledgeArticles();
  const { data: searchResults = [] } = useKnowledgeArticles(
    searchQuery.trim().length >= 2 ? searchQuery.trim() : "",
    ""
  );

  const showDropdown = searchFocused && searchQuery.trim().length >= 2;
  const filteredResults = searchResults || [];

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (searchQuery.trim()) {
      const base = customerSlug ? `/${customerSlug}/knowledge` : "/knowledge";
      navigate(`${base}?search=${encodeURIComponent(searchQuery.trim())}`);
      setSearchFocused(false);
    }
  };

  const myTicketsPath = customerSlug ? `/${customerSlug}/my-tickets` : "/my-tickets";
  const knowledgePath = customerSlug ? `/${customerSlug}/knowledge` : "/knowledge";

  // Map admin-configured categories to Popular IT Tasks
  const popularTasks = useMemo(() => {
    const activeCats = (dbCategories || []).filter((c) => c.is_active !== false);

    const getCategoryIcon = (name: string) => {
      const lower = name.toLowerCase();
      if (lower.includes("hard") || lower.includes("laptop") || lower.includes("device") || lower.includes("print")) return Monitor;
      if (lower.includes("soft") || lower.includes("app") || lower.includes("license")) return Layers;
      if (lower.includes("net") || lower.includes("wifi") || lower.includes("vpn") || lower.includes("connect")) return Wifi;
      if (lower.includes("mail") || lower.includes("outlook") || lower.includes("inbox")) return Mail;
      if (lower.includes("access") || lower.includes("pass") || lower.includes("account") || lower.includes("auth") || lower.includes("login")) return KeyRound;
      if (lower.includes("sec") || lower.includes("virus") || lower.includes("phish")) return ShieldCheck;
      if (lower.includes("infra") || lower.includes("server") || lower.includes("cloud")) return Layers;
      return Zap;
    };

    return activeCats.slice(0, 6).map((cat) => {
      const activeSubs = (cat.subcategories || []).filter((s) => s.is_active !== false).map((s) => s.name);
      const subText = activeSubs.length > 0 ? activeSubs.join(", ") : "";
      const desc = cat.description?.trim() || (subText ? subText : `${cat.name} requests and support`);
      return {
        id: cat.id,
        name: cat.name,
        displayName: cat.name,
        categoryName: cat.name,
        categoryId: cat.id,
        description: desc,
        icon: getCategoryIcon(cat.name),
      };
    });
  }, [dbCategories]);

  const handleTaskClick = (taskCategoryName: string, taskCategoryId?: string) => {
    window.dispatchEvent(
      new CustomEvent("open-create-incident-modal", {
        detail: { category: taskCategoryName, categoryId: taskCategoryId },
      })
    );
  };



  // Dynamic Article Categories: strictly from published KB articles
  const quickArticleCategories = useMemo(() => {
    const cats = (kbArticles || [])
      .map((a) => a.category?.trim())
      .filter((c): c is string => Boolean(c));
    return Array.from(new Set(cats)).slice(0, 6);
  }, [kbArticles]);

  return (
    <div className="w-full flex-1 flex flex-col justify-between">
      {/* 1. WELCOME / SEARCH HERO (Modern Panoramic Office Banner matching user image) */}
      <div
        className="relative z-0 w-full border-b border-slate-200 shrink-0 bg-[#EBF3FB] overflow-hidden"
        style={{
          backgroundImage: `url('/hero-bg-clean-2x.png')`,
          backgroundPosition: "right center",
          backgroundSize: "cover",
          backgroundRepeat: "no-repeat",
        }}
      >
        <div className="w-full max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-7 lg:py-8 min-h-[220px] sm:min-h-[250px] flex items-center">
          <div className="max-w-xl text-left space-y-2 bg-white/60 sm:bg-transparent backdrop-blur-xs sm:backdrop-blur-none p-3 sm:p-0 rounded-lg ml-2 sm:ml-12 md:ml-18 lg:ml-28 xl:ml-36">
            <div className="inline-flex items-center gap-1.5 px-3 py-0.5 rounded-lg bg-[#E0F2FE] border border-[#BAE6FD] text-[11px] font-bold text-[#0284C7] tracking-wider uppercase shadow-2xs">
              {customerOrgName ? `${customerOrgName.toUpperCase()} ITSM` : "SCALOZ ITSM"}
            </div>
            <h1 className="text-2xl sm:text-3xl lg:text-[32px] font-extrabold text-[#0F172A] tracking-tight leading-tight">
              How can we <span className="text-[#1F6FEB]">help you today?</span>
            </h1>
            <p className="text-xs sm:text-sm text-[#475569] font-normal max-w-lg leading-relaxed">
              Find answers, browse IT services, or raise a support request in seconds.
            </p>

            <form onSubmit={handleSearchSubmit} className="relative mt-3.5 max-w-[480px]">
              <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none z-10" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onFocus={() => setSearchFocused(true)}
                onBlur={() => setTimeout(() => setSearchFocused(false), 220)}
                placeholder="Search articles, services, or describe your issue..."
                className="w-full !pl-10 pr-4 py-2.5 bg-white border border-[#CBD5E1] rounded-lg text-xs sm:text-sm text-[#0F172A] placeholder:text-[#94A3B8] shadow-xs outline-none transition focus:border-[#1F6FEB] focus:ring-2 focus:ring-[#1F6FEB]/20"
              />

              {/* Live Search Suggestion Dropdown */}
              {showDropdown && (
                <div className="absolute top-[calc(100%+6px)] left-0 right-0 bg-white border border-[#CBD5E1] rounded-lg shadow-2xl z-50 overflow-hidden divide-y divide-slate-100 text-left max-h-[380px] overflow-y-auto">
                  {filteredResults.length === 0 ? (
                    <div className="p-3 text-xs text-[#6B7280]">
                      No articles found for &ldquo;<span className="font-semibold text-[#111827]">{searchQuery}</span>&rdquo;. You can report an issue below.
                    </div>
                  ) : (
                    <>
                      {filteredResults.slice(0, 5).map((art) => (
                        <div
                          key={art.id}
                          onMouseDown={() => {
                            const base = customerSlug ? `/${customerSlug}/knowledge` : "/knowledge";
                            navigate(`${base}?article=${art.id}`);
                            setSearchFocused(false);
                          }}
                          className="p-2.5 px-3.5 hover:bg-slate-50 cursor-pointer flex items-center gap-2.5 transition"
                        >
                          <BookOpen className="w-3.5 h-3.5 text-[#1F6FEB] shrink-0" />
                          <span className="text-xs font-semibold text-[#111827] truncate flex-1">{art.title}</span>
                          {art.category && (
                            <span className="text-[10px] text-[#1F6FEB] bg-blue-50 px-1.5 py-0.2 rounded-md border border-blue-200">
                              {art.category}
                            </span>
                          )}
                        </div>
                      ))}
                      <div
                        onMouseDown={() => {
                          navigate(`${knowledgePath}?search=${encodeURIComponent(searchQuery.trim())}`);
                          setSearchFocused(false);
                        }}
                        className="p-2.5 px-3.5 text-xs font-bold text-[#1F6FEB] hover:bg-blue-50/50 cursor-pointer flex items-center gap-2"
                      >
                        <Search className="w-3.5 h-3.5" />
                        View all {filteredResults.length} knowledge articles for &ldquo;{searchQuery}&rdquo;
                      </div>
                    </>
                  )}
                </div>
              )}
            </form>

            {/* Quick Search Chips - Article Categories */}
            {quickArticleCategories.length > 0 && (
              <div className="flex items-center gap-2 pt-1 flex-wrap text-xs">
                {quickArticleCategories.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => {
                      const base = customerSlug ? `/${customerSlug}/knowledge` : "/knowledge";
                      navigate(`${base}?category=${encodeURIComponent(cat)}`);
                    }}
                    title={cat}
                    className="px-3 py-1 rounded-lg bg-[#E2E8F0]/80 hover:bg-[#CBD5E1] text-[#334155] border border-[#CBD5E1]/60 transition cursor-pointer text-[11px] font-medium max-w-[220px] truncate"
                  >
                    {cat}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 2. MAIN CONTENT: SIDE-BY-SIDE POPULAR IT TASKS & MY ACTIVE ITEMS */}
      <div className="relative z-10 w-full max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-5 space-y-4 flex-1 flex flex-col justify-start">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
          {/* LEFT HALF: POPULAR IT TASKS (6 cols) */}
          <section className="lg:col-span-6 bg-white rounded-lg border border-[#D1D5DB] shadow-xs p-4 sm:p-5 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between pb-2 mb-3 border-b border-slate-100">
                <div>
                  <h2 className="text-base font-bold text-[#111827] tracking-tight">Popular IT Tasks</h2>
                  <p className="text-xs text-[#6B7280]">Select a category to quickly raise an IT request with pre-filled fields.</p>
                </div>
                <button
                  type="button"
                  onClick={() => window.dispatchEvent(new CustomEvent("open-create-incident-modal"))}
                  className="text-xs font-bold text-[#1F6FEB] hover:underline flex items-center gap-1 cursor-pointer shrink-0"
                >
                  <span>Raise request</span>
                  <ArrowRight className="w-3.5 h-3.5 text-[#1F6FEB]" />
                </button>
              </div>

              {/* Categories grid */}
              {popularTasks.length === 0 ? (
                <div className="py-8 px-4 text-center bg-slate-50/70 rounded-lg border border-dashed border-[#D1D5DB]">
                  <p className="text-xs text-[#6B7280]">No service categories configured yet.</p>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {popularTasks.map((task) => {
                    const IconComponent = task.icon;
                    return (
                      <div
                        key={task.id}
                        onClick={() => handleTaskClick(task.categoryName, task.categoryId)}
                        className="group bg-[#F8FAFC] hover:bg-white rounded-lg border border-[#E5E7EB] hover:border-[#1F6FEB]/60 p-3 shadow-xs cursor-pointer transition flex items-center justify-between gap-3 min-h-[64px]"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-8 h-8 rounded-lg bg-blue-50/80 border border-blue-100 flex items-center justify-center text-[#1F6FEB] shrink-0 group-hover:bg-[#1F6FEB] group-hover:text-white transition">
                            <IconComponent className="w-4 h-4" />
                          </div>
                          <div className="min-w-0">
                            <h3 className="text-xs font-bold text-[#111827] group-hover:text-[#1F6FEB] transition truncate">
                              {task.displayName}
                            </h3>
                            <p className="text-[11px] text-[#6B7280] line-clamp-1 mt-0.5 leading-snug">
                              {task.description}
                            </p>
                          </div>
                        </div>
                        <ArrowRight className="w-3.5 h-3.5 text-[#1F6FEB] shrink-0 transition-transform duration-150 group-hover:translate-x-0.5" />
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

          </section>

          {/* RIGHT HALF: MY ACTIVE ITEMS (6 cols) */}
          <section className="lg:col-span-6 bg-white rounded-lg border border-[#D1D5DB] shadow-xs p-4 sm:p-5 flex flex-col justify-between">
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2 mb-3 border-b border-slate-100">
                <div>
                  <h2 className="text-base font-bold text-[#111827] tracking-tight">My Active Items</h2>
                  <p className="text-xs text-[#6B7280]">Current active work and new requests in progress.</p>
                </div>
                <div className="flex flex-wrap items-center gap-2.5">
                  <DashboardDateFilter
                    selectedPreset={selectedPreset}
                    customStartDate={customStartDate}
                    customEndDate={customEndDate}
                    customDateError={customDateError}
                    todayYMD={todayYMD}
                    isFetching={isFetchingEndUser}
                    onPresetChange={handlePresetChange}
                    onCustomStartChange={(val) => {
                      setCustomStartDate(val);
                      setCustomDateError(null);
                    }}
                    onCustomEndChange={(val) => {
                      setCustomEndDate(val);
                      setCustomDateError(null);
                    }}
                    onApplyCustom={handleApplyCustomDateRange}
                  />
                  <button
                    type="button"
                    onClick={() => navigate(myTicketsPath)}
                    className="text-xs font-bold text-[#1F6FEB] hover:underline flex items-center gap-1 cursor-pointer shrink-0"
                  >
                    <span>View all</span>
                    <ChevronRight className="w-3.5 h-3.5 text-[#1F6FEB]" />
                  </button>
                </div>
              </div>

              {/* 4 Compact Summary Metric Tiles */}
              <div className="grid grid-cols-4 gap-2.5 mb-3">
                <div
                  // onClick={() => navigate(`${myTicketsPath}?status=New`)}
                  className="bg-slate-50 border border-[#E5E7EB] rounded-lg p-2 text-center"
                >
                  <div className="text-[10px] font-semibold text-[#6B7280] uppercase tracking-wider">New</div>
                  <div className="text-xl font-extrabold text-[#111827] leading-tight mt-0.5">{openCount}</div>
                  <div className="text-[10px] text-[#6B7280] truncate">Awaiting</div>
                </div>

                <div
                  // onClick={() => navigate(`${myTicketsPath}?status=In Progress`)}
                  className="bg-blue-50/60 border border-blue-200 rounded-lg p-2 text-center"
                >
                  <div className="text-[10px] font-bold text-[#1F6FEB] uppercase tracking-wider">In Progress</div>
                  <div className="text-xl font-extrabold text-[#1F6FEB] leading-tight mt-0.5">{inProgressCount}</div>
                  <div className="text-[10px] text-[#1F6FEB]/80 truncate">Active</div>
                </div>

                <div
                  // onClick={() => navigate(`${myTicketsPath}?status=Pending`)}
                  className="bg-[#EEF6FD]/60 border border-[#CFE3F6] rounded-lg p-2 text-center"
                >
                  <div className="text-[10px] font-bold text-[#1B45A8] uppercase tracking-wider">Pending</div>
                  <div className="text-xl font-extrabold text-[#1B45A8] leading-tight mt-0.5">{pendingCount}</div>
                  <div className="text-[10px] text-[#1B45A8]/80 truncate">On Hold</div>
                </div>

                <div
                  // onClick={() => navigate(myTicketsPath)}
                  className="bg-emerald-50/60 border border-emerald-200 rounded-lg p-2 text-center"
                >
                  <div className="text-[10px] font-bold text-[#059669] uppercase tracking-wider">Total</div>
                  <div className="text-xl font-extrabold text-[#059669] leading-tight mt-0.5">{totalAllCount}</div>
                  <div className="text-[10px] text-[#059669]/80 truncate">Requests</div>
                </div>
              </div>

              {/* Recent Active Incidents List */}
              <div className="space-y-1.5">
                {activeIncidents.length === 0 ? (
                  <div className="py-6 px-3 text-center bg-slate-50/70 rounded-lg border border-dashed border-[#D1D5DB]">
                    <p className="text-xs text-[#6B7280]">
                      You have no active requests.
                    </p>
                    <button
                      type="button"
                      onClick={() => window.dispatchEvent(new CustomEvent("open-create-incident-modal"))}
                      className="mt-2 inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#1F6FEB] text-white hover:bg-blue-700 transition"
                    >
                      + Raise an incident
                    </button>
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100 border border-[#E5E7EB] rounded-lg overflow-hidden bg-white">
                    {activeIncidents.slice(0, 3).map((inc) => {
                      const ticketHref = `${customerSlug ? `/${customerSlug}` : ""}/incidents/${inc.id}`;
                      return (
                        <div
                          key={inc.id}
                          onClick={() => navigate(ticketHref)}
                          className="p-2.5 px-3 hover:bg-slate-50 cursor-pointer transition flex items-center justify-between gap-3 text-xs"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span className="font-mono font-bold text-[11px] text-[#1F6FEB] bg-blue-50/80 px-2 py-0.5 rounded border border-blue-200 shrink-0">
                              {inc.ticket_number}
                            </span>
                            <div className="min-w-0">
                              <div className="font-semibold text-[#111827] truncate text-xs">
                                {inc.title}
                              </div>
                              <div className="text-[11px] text-[#6B7280] truncate">
                                {inc.category_name || inc.category || "General"} • Updated {formatISTShort(inc.updated_at || inc.created_at)}
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            <StatusTag status={inc.status} />
                            <ChevronRight className="w-3.5 h-3.5 text-[#1F6FEB]" />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

          </section>
        </div>

        {/* 3. ROW 2: HELPFUL GUIDES & IT HELPDESK STATUS (Fills empty space) */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
          {/* Helpful Knowledge Base Guides (8 cols) */}
          <section className="lg:col-span-7 xl:col-span-8 bg-white rounded-lg border border-[#D1D5DB] shadow-xs p-4 sm:p-5 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between pb-2 mb-3 border-b border-slate-100">
                <div className="flex items-center gap-2">
                  <div className="w-7 h-7 rounded-lg bg-blue-50 border border-blue-100 flex items-center justify-center text-[#1F6FEB]">
                    <BookOpen className="w-3.5 h-3.5" />
                  </div>
                  <div>
                    <h2 className="text-base font-bold text-[#111827] tracking-tight">Helpful Knowledge Base & Guides</h2>
                    <p className="text-xs text-[#6B7280]">Self-service troubleshooting and how-to guides for common IT needs.</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => navigate(knowledgePath)}
                  className="text-xs font-bold text-[#1F6FEB] hover:underline flex items-center gap-1 cursor-pointer shrink-0"
                >
                  <span>Browse articles</span>
                  <ArrowRight className="w-3.5 h-3.5 text-[#1F6FEB]" />
                </button>
              </div>

              {isLoadingArticles ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {[1, 2, 3, 4].map((i) => (
                    <div key={i} className="p-3 rounded-lg border border-slate-200 bg-slate-50 animate-pulse h-24" />
                  ))}
                </div>
              ) : kbArticles.length === 0 ? (
                <div className="p-8 text-center rounded-lg border border-dashed border-slate-200 bg-slate-50/50 flex flex-col items-center justify-center my-1">
                  <div className="w-10 h-10 rounded-full bg-blue-50 text-[#1F6FEB] flex items-center justify-center mb-2">
                    <BookOpen className="w-5 h-5" />
                  </div>
                  <div className="text-xs font-bold text-slate-800">No Knowledge Base Articles Published Yet</div>
                  <p className="text-[11px] text-slate-500 max-w-sm mt-0.5 mb-2.5 leading-relaxed">
                    Your organization has not published any public guides yet. Self-service documentation and troubleshooting guides will appear here when published.
                  </p>
                  <button
                    type="button"
                    onClick={() => navigate(knowledgePath)}
                    className="text-xs font-bold text-[#1F6FEB] hover:underline cursor-pointer"
                  >
                    Browse Knowledge Base
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {kbArticles.slice(0, 4).map((art) => {
                    const wordCount = (art.content || "").replace(/<[^>]*>?/gm, "").split(/\s+/).filter(Boolean).length;
                    const readTime = Math.max(1, Math.ceil(wordCount / 160));
                    return (
                      <div
                        key={art.id}
                        onClick={() => navigate(`${knowledgePath}?article=${art.id}`)}
                        className="p-3 rounded-lg border border-slate-200 bg-[#F8FAFC] hover:bg-white hover:border-[#1F6FEB]/60 hover:shadow-xs cursor-pointer transition group"
                      >
                        <div className="flex items-center justify-between text-[10px] font-bold text-[#1F6FEB] mb-1">
                          <span className="px-2 py-0.5 rounded bg-blue-50 border border-blue-200">
                            {art.category || "General"}
                          </span>
                          <span className="text-[10px] text-slate-400 flex items-center gap-1 font-normal">
                            <Clock className="w-3 h-3" /> {readTime} min read
                          </span>
                        </div>
                        <div className="text-xs font-bold text-slate-900 group-hover:text-[#1F6FEB] transition line-clamp-1">
                          {art.title}
                        </div>
                        <p className="text-[11px] text-slate-500 mt-0.5 line-clamp-2 leading-snug">
                          {art.summary || (typeof art.content === "string" ? art.content.replace(/<[^>]*>?/gm, "").slice(0, 110) : "Click to view full knowledge article and troubleshooting steps.")}
                        </p>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </section>

          {/* Support Desk Hours & IT Helpdesk (4-5 cols) */}
          <section className="lg:col-span-5 xl:col-span-4 bg-white rounded-lg border border-[#D1D5DB] shadow-xs p-4 sm:p-5 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between pb-2 mb-3.5 border-b border-slate-100">
                <div className="flex items-center gap-2">
                  <div className="w-7 h-7 rounded-lg bg-blue-50 border border-blue-100 flex items-center justify-center text-[#1F6FEB]">
                    <Clock className="w-3.5 h-3.5" />
                  </div>
                  <div>
                    <h2 className="text-base font-bold text-[#111827] tracking-tight">Support Desk Hours</h2>
                    <p className="text-xs text-[#6B7280]">
                      {hasActiveSLA ? "Contracted SLA live coverage." : "MSP Internal Scope (No SLA policy)."}
                    </p>
                  </div>
                </div>
                {hasActiveSLA ? (
                  <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                    Active
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg text-[10px] font-bold bg-slate-100 text-slate-600 border border-slate-200">
                    <span className="w-1.5 h-1.5 rounded-full bg-slate-400" />
                    No SLA
                  </span>
                )}
              </div>

              {/* Exact Support Desk Hours from DB */}
              <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <span className="text-slate-600 font-medium flex items-center gap-1.5 shrink-0 text-xs">
                    <Clock className="w-3.5 h-3.5 text-[#1F6FEB]" /> Support Desk Hours
                  </span>
                  <span className="font-bold text-slate-900 text-right text-xs leading-snug break-words max-w-[65%]">
                    {supportDeskHours}
                  </span>
                </div>
                {timezoneText && (
                  <div className="text-[11px] text-slate-500 text-right font-medium pt-1 border-t border-slate-200/60">
                    Timezone: {timezoneText}
                  </div>
                )}
              </div>

              <div className="mt-3 rounded-lg bg-blue-50/50 border border-blue-100/80 p-3 text-[11px] text-slate-600 leading-relaxed flex items-start gap-2">
                <CheckCircle2 className="w-3.5 h-3.5 text-[#1F6FEB] shrink-0 mt-0.5" />
                <span>
                  {hasActiveSLA
                    ? "Our IT support team monitors incoming requests according to your organization's active SLA schedule."
                    : "MSP internal incidents operate with no active SLA policy or breach timer enforced."}
                </span>
              </div>
            </div>
          </section>
        </div>

        <footer className="pt-3 pb-1 text-center text-[11px] text-[#9CA3AF] border-t border-slate-100 mt-1">
          <span>Scaloz Help Center &bull; Enterprise IT Self-Service Portal</span>
        </footer>
      </div>
    </div>
  );
}

// ============================================================================
// 4. AGENT DASHBOARD (Daily Support Workspace)
// ============================================================================
function AgentDashboard() {
  const user = useAuthStore((s) => s.user);
  const navigate = useNavigate();
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [activeIncidentTab, setActiveIncidentTab] = useState<"my" | "team">("my");

  const {
    todayYMD,
    selectedPreset,
    appliedFilter,
    summaryDateParams,
    customStartDate,
    customEndDate,
    customDateError,
    setCustomStartDate,
    setCustomEndDate,
    setCustomDateError,
    handlePresetChange,
    handleApplyCustomDateRange,
    activeRangeLabel,
  } = useGlobalDateFilter("7d");

  const { data: reportsSummary, isFetching: isFetchingSummary } = useReportsSummary("All", undefined, summaryDateParams);

  const { data: incidentsData, isFetching: isFetchingIncidents } = useIncidents({
    page_size: 200,
    status: "all",
    created_from: appliedFilter.startDate,
    created_to: appliedFilter.endDate,
    sort_field: "created_at",
    sort_order: "desc",
  });

  const allIncidents = incidentsData?.items || [];

  const { data: myQueueData, isFetching: isFetchingMyQueue } = useMyQueue({
    page_size: 200,
    created_from: appliedFilter.startDate,
    created_to: appliedFilter.endDate,
  });
  const { data: teamQueueData, isFetching: isFetchingTeamQueue } = useTeamQueue({
    page_size: 100,
    created_from: appliedFilter.startDate,
    created_to: appliedFilter.endDate,
  });
  const { data: availableQueueData, isFetching: isFetchingAvailQueue } = useAvailableQueue({
    created_from: appliedFilter.startDate,
    created_to: appliedFilter.endDate,
  });

  const isFetchingAgentDashboard =
    isFetchingSummary ||
    isFetchingIncidents ||
    isFetchingMyQueue ||
    isFetchingTeamQueue ||
    isFetchingAvailQueue;

  const teamQueueTickets = teamQueueData?.items || [];
  const teamQueueCount = teamQueueData?.total_count ?? teamQueueData?.total ?? teamQueueTickets.length;

  const availableQueueTickets = availableQueueData?.items || [];
  const availableQueueCount = availableQueueData?.total_count ?? availableQueueData?.total ?? availableQueueTickets.length;
  const { data: kbArticles = [], isLoading: isLoadingArticles } = useKnowledgeArticles();
  const myQueueTickets = useMemo(() => {
    if (myQueueData?.items && myQueueData.items.length > 0) return myQueueData.items;
    return allIncidents.filter(
      (i) => (i.assigned_to_id === user?.id || (i as any).assigned_to_user_id === user?.id) &&
        !["Closed", "Cancelled", "Resolved"].includes(i.status)
    );
  }, [myQueueData, allIncidents, user]);

  // Operational scope for the support agent: Assigned incidents (My Queue) + Unassigned incidents (Available Queue)
  const agentScopeTickets = useMemo(() => {
    const map = new Map<string, any>();
    myQueueTickets.forEach((t) => map.set(t.id, t));
    availableQueueTickets.forEach((t) => {
      if (!map.has(t.id)) map.set(t.id, t);
    });
    return Array.from(map.values());
  }, [myQueueTickets, availableQueueTickets]);

  const myQueueCount = myQueueData?.total_count ?? myQueueData?.total ?? myQueueTickets.length;

  const myOpenIncidents = useMemo(
    () => myQueueTickets.filter((i) => !["Closed", "Cancelled", "Resolved"].includes(i.status)),
    [myQueueTickets]
  );
  const myOpenCount = myOpenIncidents.length;
  const assignedToMeCount = myQueueTickets.length;
  const inProgressCount = useMemo(
    () =>
      myQueueTickets.filter((i) =>
        ["In Progress", "Work In Progress", "Assigned", "Acknowledged"].includes(i.status)
      ).length,
    [myQueueTickets]
  );
  const onHoldCount = useMemo(
    () =>
      myQueueTickets.filter((i) =>
        ["On Hold", "Waiting for Customer", "Pending Customer", "Pending Vendor", "Pending"].includes(i.status)
      ).length,
    [myQueueTickets]
  );
  const resolvedCount = useMemo(
    () => myQueueTickets.filter((i) => i.status === "Resolved").length,
    [myQueueTickets]
  );

  // Status breakdown for donut
  const statusCounts = useMemo(() => {
    let open = 0, inProg = 0, pending = 0, onHold = 0, resolved = 0, closed = 0, reopened = 0;
    agentScopeTickets.forEach((i) => {
      const s = (i.status || "").toLowerCase().trim();
      if (s.includes("reopen")) reopened++;
      else if (s === "resolved") resolved++;
      else if (s === "closed") closed++;
      else if (s.includes("in progress") || s.includes("work") || s === "assigned") inProg++;
      else if (s.includes("pending")) pending++;
      else if (s.includes("hold") || s.includes("wait")) onHold++;
      else open++;
    });
    const total = open + inProg + pending + onHold + resolved + closed + reopened;
    return { open, inProg, pending, onHold, resolved, closed, reopened, total: total || 1 };
  }, [agentScopeTickets]);

  const donutGradient = useMemo(() => {
    const { open, inProg, pending, onHold, resolved, total } = statusCounts;
    const pOpen = Math.round((open / total) * 100);
    const pInProg = pOpen + Math.round((inProg / total) * 100);
    const pPend = pInProg + Math.round((pending / total) * 100);
    const pHold = pPend + Math.round((onHold / total) * 100);
    return `conic-gradient(var(--accent) 0% ${pOpen}%, var(--purple) ${pOpen}% ${pInProg}%, var(--high) ${pInProg}% ${pPend}%, var(--neutral) ${pPend}% ${pHold}%, var(--low) ${pHold}% 100%)`;
  }, [statusCounts]);

  // Selected date range trend (uses backend bucketed series when available, else bucketed from queue)
  const trend7Days = useMemo(() => {
    if (reportsSummary?.trend_7d && reportsSummary.trend_7d.length > 0) {
      return reportsSummary.trend_7d.map((item) => ({
        label: item.day || item.date,
        created: item.created || 0,
        resolved: item.resolved || 0,
      }));
    }
    return buildIncidentTrendSeries(
      myQueueTickets,
      appliedFilter.dateRange,
      appliedFilter.startDate,
      appliedFilter.endDate
    );
  }, [reportsSummary?.trend_7d, myQueueTickets, appliedFilter]);

  // Today's activities (Real counts from user tickets)
  const todayActivities = useMemo(() => {
    const isToday = (dateStr?: string | Date | null) => {
      if (!dateStr) return false;
      const d = parseUTC(dateStr);
      if (!d || isNaN(d.getTime())) return false;
      const now = new Date();
      return (
        d.getFullYear() === now.getFullYear() &&
        d.getMonth() === now.getMonth() &&
        d.getDate() === now.getDate()
      );
    };

    // 1. Newly Assigned: Tickets assigned to agent that were accepted, assigned, or created today
    const newlyAssigned = myQueueTickets.filter((t) => {
      const assTime = t.accepted_at || t.acknowledged_at || t.created_at;
      return isToday(assTime);
    }).length;

    // 2. Updated: Tickets in my queue that were updated today
    const updatedToday = myQueueTickets.filter((t) => isToday(t.updated_at)).length;

    // 3. Resolved: Tickets in my queue resolved today
    const resolvedToday = myQueueTickets.filter((t) => {
      if (t.status !== "Resolved") return false;
      const rTime = (t as any).resolved_at || t.updated_at;
      return isToday(rTime);
    }).length;

    // 4. Comments & Activity: Real comments, timeline entries, or work notes logged today
    const commentsCount = myQueueTickets.reduce((acc, t) => {
      const todayCount = (t as any).activity_today_count ?? (t as any).comments_today_count;
      if (typeof todayCount === "number") return acc + todayCount;
      const totalCount = (t as any).comments_count ?? (t as any).comments?.length;
      if (typeof totalCount === "number" && totalCount > 0 && isToday(t.updated_at)) return acc + totalCount;
      return acc;
    }, 0);

    return {
      newlyAssigned,
      updated: updatedToday,
      resolved: resolvedToday,
      comments: commentsCount,
    };
  }, [myQueueTickets]);

  const recentIncidents = useMemo(() => myQueueTickets.slice(0, 5), [myQueueTickets]);

  // Dynamic bucketed sparklines computed reactively for the selected date range
  const agentSparklines = useMemo(() => {
    const buckets = buildDateBuckets(
      appliedFilter.dateRange,
      appliedFilter.startDate,
      appliedFilter.endDate
    );
    const myQ: number[] = [];
    const teamQ: number[] = [];
    const availQ: number[] = [];
    const inProg: number[] = [];
    const onHld: number[] = [];
    const resByMe: number[] = [];

    const availItems = availableQueueData?.items || [];
    const lastIdx = Math.max(0, buckets.length - 1);

    buckets.forEach((b, idx) => {
      if (idx === lastIdx) {
        myQ.push(myQueueCount);
        teamQ.push(teamQueueCount);
        availQ.push(availableQueueCount);
        inProg.push(inProgressCount);
        onHld.push(onHoldCount);
        resByMe.push(resolvedCount);
      } else {
        const dEndTime = b.endMs;
        const myActive = myQueueTickets.filter((t) => {
          const assDate = t.accepted_at || t.updated_at || t.created_at;
          if (!assDate) return false;
          if (new Date(assDate).getTime() > dEndTime) return false;
          if (["Cancelled"].includes(t.status)) return false;
          if (["Closed"].includes(t.status)) {
            const cTime = t.closed_at || t.updated_at;
            if (cTime && new Date(cTime).getTime() <= dEndTime) return false;
          }
          return true;
        }).length;
        myQ.push(myActive);

        const teamActive = teamQueueTickets.filter((t: any) => {
          const cDate = t.created_at;
          if (!cDate) return false;
          return new Date(cDate).getTime() <= dEndTime;
        }).length;
        teamQ.push(teamActive);

        const availActive = availItems.filter((t: any) => {
          if (!t.created_at) return false;
          return new Date(t.created_at).getTime() <= dEndTime;
        }).length;
        availQ.push(availActive);

        const inProgCountAtD = myQueueTickets.filter((t) => {
          if (!["In Progress", "Work In Progress", "Assigned", "Acknowledged"].includes(t.status)) return false;
          const pTime = t.accepted_at || t.updated_at || t.created_at;
          return pTime && new Date(pTime).getTime() <= dEndTime;
        }).length;
        inProg.push(inProgCountAtD);

        const onHoldCountAtD = myQueueTickets.filter((t) => {
          if (!["On Hold", "Waiting for Customer", "Pending Customer", "Pending Vendor", "Pending"].includes(t.status)) return false;
          const hTime = t.updated_at || t.created_at;
          return hTime && new Date(hTime).getTime() <= dEndTime;
        }).length;
        onHld.push(onHoldCountAtD);

        const resCountAtD = myQueueTickets.filter((t) => {
          if (!["Resolved", "Closed"].includes(t.status)) return false;
          const rTime = (t as any).resolved_at || t.closed_at || t.updated_at;
          return rTime && new Date(rTime).getTime() <= dEndTime;
        }).length;
        resByMe.push(resCountAtD);
      }
    });

    const bSpark = reportsSummary?.sparklines;
    const isVarying = (arr?: (number | null)[]) =>
      arr && arr.length >= 2 && Math.min(...(arr as number[])) !== Math.max(...(arr as number[]));

    const finalMyQ = isVarying(bSpark?.my_queue) ? [...(bSpark?.my_queue as number[])] : myQ;
    if (finalMyQ.length > 0) {
      finalMyQ[finalMyQ.length - 1] = myQueueCount;
    }

    return {
      my_queue: finalMyQ,
      team_queue: teamQ,
      available_queue: isVarying(bSpark?.available_queue) ? (bSpark?.available_queue as number[]) : availQ,
      in_progress: isVarying(bSpark?.in_progress) ? (bSpark?.in_progress as number[]) : inProg,
      on_hold: isVarying(bSpark?.on_hold) ? (bSpark?.on_hold as number[]) : onHld,
      resolved_by_me: isVarying(bSpark?.resolved_by_me) ? (bSpark?.resolved_by_me as number[]) : resByMe,
    };
  }, [myQueueTickets, myQueueCount, teamQueueTickets, teamQueueCount, availableQueueCount, availableQueueData, inProgressCount, onHoldCount, resolvedCount, reportsSummary, appliedFilter]);

  const displayIncidents = useMemo(() => {
    return activeIncidentTab === "my" ? recentIncidents : teamQueueTickets.slice(0, 5);
  }, [activeIncidentTab, recentIncidents, teamQueueTickets]);

  return (
    <div id="itsm-dashboard" className="w-full pb-10 space-y-6">
      {/* 1. Page Header */}
      <div className="page-head">
        <div>
          <h1 className="text-[24px] font-semibold text-[#2A262C] tracking-[-0.4px]">Agent Dashboard</h1>
          <p className="text-[14px] text-[#69666D]">Manage your incidents, track progress, and deliver great support.</p>
        </div>

        <DashboardDateFilter
          selectedPreset={selectedPreset}
          customStartDate={customStartDate}
          customEndDate={customEndDate}
          customDateError={customDateError}
          todayYMD={todayYMD}
          isFetching={isFetchingAgentDashboard}
          onPresetChange={handlePresetChange}
          onCustomStartChange={(val) => {
            setCustomStartDate(val);
            setCustomDateError(null);
          }}
          onCustomEndChange={(val) => {
            setCustomEndDate(val);
            setCustomDateError(null);
          }}
          onApplyCustom={handleApplyCustomDateRange}
        />
      </div>

      {/* 2. KPI Cards (6 cards) */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 sm:gap-3">
        <KpiTile
          label="MY QUEUE"
          value={myQueueCount}
          delta={{ direction: "neutral", value: "Assigned to Me", status: "neutral" }}
          sparklineData={agentSparklines.my_queue}
        // onClick={() => {
        //   setActiveIncidentTab("my");
        //   navigate("/my-queue");
        // }}
        />
        <KpiTile
          label="TEAM QUEUE"
          value={teamQueueCount}
          delta={{ direction: teamQueueCount > 0 ? "up" : "down", value: "Group Incidents", status: "neutral" }}
          sparklineData={agentSparklines.team_queue}
        // onClick={() => {
        //   setActiveIncidentTab("team");
        //   navigate("/team-queue");
        // }}
        />
        <KpiTile
          label="Available Queue"
          value={availableQueueCount}
          delta={{ direction: availableQueueCount > 0 ? "up" : "down", value: "Unassigned", status: availableQueueCount > 5 ? "warning" : "neutral" }}
          sparklineData={agentSparklines.available_queue}
        // onClick={() => navigate("/available-queue")}
        />
        <KpiTile
          label="In Progress"
          value={inProgressCount}
          delta={{ direction: "neutral", value: "Under Investigation", status: "neutral" }}
          sparklineData={agentSparklines.in_progress}
        // onClick={() => navigate("/my-queue?status=In Progress")}
        />
        <KpiTile
          label="On Hold"
          value={onHoldCount}
          delta={{ direction: "neutral", value: "Hold Incidents", status: "neutral" }}
          sparklineData={agentSparklines.on_hold}
        // onClick={() => navigate("/my-queue?status=On Hold")}
        />
        <KpiTile
          label="RESOLVED BY ME"
          value={resolvedCount}
          delta={{ direction: "up", value: "Completed Incidents", status: "success" }}
          sparklineData={agentSparklines.resolved_by_me}
        // onClick={() => navigate("/my-queue?status=Resolved")}
        />
      </div>


      {/* 3. Panel Row 1: Trend, Status Donut, Today's Activities */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 sm:gap-5">
        {/* Trend – 8-in-1 UniversalChart */}
        <UniversalChart
          title="Incident Trend"
          subtitle={`Period: ${activeRangeLabel}`}
          defaultType="line"
          data={trend7Days}
          categoryKey="label"
          note={
            <div className="trend-note" style={{ fontSize: "11px", color: "#64748B" }}>
              Active weekly activity: {myOpenCount} pending · {resolvedCount} resolved incidents
            </div>
          }
        />

        {/* Status Donut – 8-in-1 UniversalChart */}
        <UniversalChart
          title="Incidents by Status"
          subtitle={`Total ${agentScopeTickets.filter((t) => !["Closed", "Cancelled", "Resolved"].includes(t.status)).length}`}
          defaultType="doughnut"
          showSwitcher={true}
          totalValue={agentScopeTickets.filter((t) => !["Closed", "Cancelled", "Resolved"].includes(t.status)).length}
          totalLabel="incidents"
          data={[
            { name: "New", value: statusCounts.open, color: CHART_TOKENS.series1 },
            { name: "In Progress", value: statusCounts.inProg, color: CHART_TOKENS.series2 },
            { name: "Pending", value: statusCounts.pending, color: CHART_TOKENS.ord1 },
            { name: "On Hold", value: statusCounts.onHold, color: CHART_TOKENS.context },
            { name: "Resolved", value: statusCounts.resolved, color: CHART_TOKENS.mutedFill },
            { name: "Reopened", value: statusCounts.reopened, color: CHART_TOKENS.danger },
          ]}
        />

        {/* Today's Activities */}
        <div className="itsm-chart-card-anim rounded-[8px] bg-white border border-[#CFE3F6] p-4 sm:p-5 shadow-[0_4px_20px_rgba(27,69,168,0.03)] flex flex-col justify-between">
          <div>
            <div className="flex items-start justify-between gap-3 mb-3 shrink-0">
              <div>
                <h3
                  className="text-[15px] sm:text-[16px] font-bold text-[#2A262C] leading-snug tracking-[-0.2px] m-0"
                  style={{ fontFamily: "'Wix Madefor Display', sans-serif" }}
                >
                  Today's Activities
                </h3>
                <span className="text-[12px] font-normal text-[#69666D] mt-0.5 block">
                  {new Date().toLocaleDateString("en-US", { month: "short", day: "numeric" })}
                </span>
              </div>
            </div>

            <div className="divide-y divide-[#E3EAF1]/70">
              <div className="flex items-center justify-between py-2.5 text-[12.5px]">
                <span className="flex items-center gap-2 text-[#2A262C] font-medium">
                  <PlusCircle className="w-4 h-4 text-[#2356C7] shrink-0" />
                  Newly Assigned
                </span>
                <span className="text-[#2A262C] tabular-nums font-bold text-[13px]">{todayActivities.newlyAssigned}</span>
              </div>
              <div className="flex items-center justify-between py-2.5 text-[12.5px]">
                <span className="flex items-center gap-2 text-[#2A262C] font-medium">
                  <Activity className="w-4 h-4 text-[#5CBFED] shrink-0" />
                  Updated
                </span>
                <span className="text-[#2A262C] tabular-nums font-bold text-[13px]">{todayActivities.updated}</span>
              </div>
              <div className="flex items-center justify-between py-2.5 text-[12.5px]">
                <span className="flex items-center gap-2 text-[#2A262C] font-medium">
                  <CheckCircle2 className="w-4 h-4 text-[#10B981] shrink-0" />
                  Resolved
                </span>
                <span className="text-[#10B981] tabular-nums font-bold text-[13px]">{todayActivities.resolved}</span>
              </div>
              <div className="flex items-center justify-between py-2.5 text-[12.5px]">
                <span className="flex items-center gap-2 text-[#2A262C] font-medium">
                  <ClipboardList className="w-4 h-4 text-[#69666D] shrink-0" />
                  Comments & Activity
                </span>
                <span className="text-[#2A262C] tabular-nums font-bold text-[13px]">{todayActivities.comments}</span>
              </div>
            </div>
          </div>

          <div className="mt-3 pt-2.5 border-t border-[#E3EAF1] flex items-center justify-between text-[11px] text-[#69666D]">
            <span>Activity logged today</span>
            <span className="text-[#2356C7] font-medium">Live Queue</span>
          </div>
        </div>
      </div>

      {/* 4. Panel Row 2: My Recent Incidents & Knowledge Base */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 sm:gap-5">
        <div className="lg:col-span-2 itsm-chart-card-anim rounded-[8px] bg-white border border-[#CFE3F6] p-4 sm:p-5 shadow-[0_4px_20px_rgba(27,69,168,0.03)] flex flex-col justify-between">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3.5">
              <div className="flex items-center gap-3">
                <h3 className="text-[15px] sm:text-[16px] font-bold text-[#2A262C] tracking-[-0.2px] m-0" style={{ fontFamily: "'Wix Madefor Display', sans-serif" }}>
                  Active Incidents
                </h3>
                <div className="flex items-center bg-[#F1F5F9] p-0.5 rounded-[6px] text-[11.5px] font-semibold">
                  <button
                    onClick={() => setActiveIncidentTab("my")}
                    className={`px-2.5 py-1 rounded-[5px] transition cursor-pointer border-none ${activeIncidentTab === "my"
                      ? "bg-white text-[#1B45A8] shadow-xs font-bold"
                      : "text-[#64748B] hover:text-[#1E293B] bg-transparent"
                      }`}
                  >
                    Assigned to Me ({myQueueCount})
                  </button>
                  <button
                    onClick={() => setActiveIncidentTab("team")}
                    className={`px-2.5 py-1 rounded-[5px] transition cursor-pointer border-none ${activeIncidentTab === "team"
                      ? "bg-white text-[#1B45A8] shadow-xs font-bold"
                      : "text-[#64748B] hover:text-[#1E293B] bg-transparent"
                      }`}
                  >
                    Team Queue ({teamQueueCount})
                  </button>
                </div>
              </div>
              <button
                onClick={() => navigate(activeIncidentTab === "my" ? "/my-queue" : "/team-queue")}
                className="text-[11.5px] font-semibold text-[#1B45A8] hover:underline cursor-pointer bg-transparent border-none p-0"
              >
                View all →
              </button>
            </div>
            <div className="overflow-x-auto rounded-[8px] border border-[#E3EAF1] scrollbar-thin">
              <table className="w-full border-collapse" style={{ tableLayout: "fixed", minWidth: activeIncidentTab === "team" ? "780px" : "640px" }}>
                <thead className="bg-[#F7FAFD] border-b border-[#E3EAF1]">
                  <tr>
                    <th className="px-3.5 py-2 text-[11px] font-bold uppercase tracking-[0.8px] text-[#69666D] text-left whitespace-nowrap" style={{ width: "95px" }}>#</th>
                    <th className="px-3.5 py-2 text-[11px] font-bold uppercase tracking-[0.8px] text-[#69666D] text-left whitespace-nowrap" style={{ minWidth: "160px" }}>Subject</th>
                    <th className="px-3.5 py-2 text-[11px] font-bold uppercase tracking-[0.8px] text-[#69666D] text-left whitespace-nowrap" style={{ width: "115px", overflow: "visible" }}>Status</th>
                    <th className="px-3.5 py-2 text-[11px] font-bold uppercase tracking-[0.8px] text-[#69666D] text-left whitespace-nowrap" style={{ width: "115px", overflow: "visible" }}>Priority</th>
                    {activeIncidentTab === "team" && (
                      <th className="px-3.5 py-2 text-[11px] font-bold uppercase tracking-[0.8px] text-[#69666D] text-left whitespace-nowrap" style={{ width: "125px" }}>Assignee</th>
                    )}
                    <th className="px-3.5 py-2 text-[11px] font-bold uppercase tracking-[0.8px] text-[#69666D] text-left whitespace-nowrap" style={{ width: "125px" }}>Customer / Account</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E3EAF1]">
                  {displayIncidents.length === 0 ? (
                    <tr>
                      <td colSpan={activeIncidentTab === "team" ? 6 : 5} className="text-center py-6 text-[12px] text-[#69666D]">
                        {activeIncidentTab === "team" ? "No active incidents in your team's queue" : "No active incidents in your personal queue"}
                      </td>
                    </tr>
                  ) : (
                    displayIncidents.map((inc: any) => (
                      <tr
                        key={inc.id}
                        onClick={() => navigate(`/incidents/${inc.id}`)}
                        className="cursor-pointer hover:bg-[#F7FAFD] transition-colors h-[40px]"
                      >
                        <td className="px-3.5 py-1.5 font-semibold text-[#1B45A8] text-[12px] whitespace-nowrap font-mono">
                          #{inc.ticket_number || inc.id?.slice(0, 8)}
                        </td>
                        <td className="px-3.5 py-1.5 font-semibold text-[#2A262C] text-[12.5px] truncate" title={inc.title || ""}>
                          {inc.title || "—"}
                        </td>
                        <td className="px-3.5 py-1.5 whitespace-nowrap" style={{ overflow: "visible" }}>
                          <StatusBadge status={inc.status} />
                        </td>
                        <td className="px-3.5 py-1.5 whitespace-nowrap" style={{ overflow: "visible" }}>
                          <PriorityBadge priority={inc.priority} />
                        </td>
                        {activeIncidentTab === "team" && (
                          <td className="px-3.5 py-1.5 text-[12px] truncate whitespace-nowrap" title={inc.assigned_to_name || "Unassigned"}>
                            {inc.assigned_to_name || inc.assigned_to?.full_name ? (
                              <span className="text-[#2A262C] font-medium">{inc.assigned_to_name || inc.assigned_to?.full_name}</span>
                            ) : (
                              <span className="inline-block px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200">
                                Unassigned
                              </span>
                            )}
                          </td>
                        )}
                        <td className="px-3.5 py-1.5 text-[12px] text-[#2A262C] truncate whitespace-nowrap" title={inc.customer_name || inc.customer?.name || "Corporate"}>
                          {inc.customer_name || inc.customer?.name || "Corporate"}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        <div className="itsm-chart-card-anim rounded-[8px] bg-white border border-[#CFE3F6] p-4 sm:p-5 shadow-[0_4px_20px_rgba(27,69,168,0.03)] flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-3.5">
              <h3 className="text-[15px] sm:text-[16px] font-bold text-[#2A262C] tracking-[-0.2px] m-0" style={{ fontFamily: "'Wix Madefor Display', sans-serif" }}>
                Knowledge Base
              </h3>
              <button
                onClick={() => navigate(resolveTenantHref("/knowledge", user))}
                className="text-[11.5px] font-semibold text-[#1B45A8] hover:underline cursor-pointer bg-transparent border-none p-0"
              >
                View all →
              </button>
            </div>
            <div className="divide-y divide-[#E3EAF1]">
              {isLoadingArticles ? (
                <div className="py-6 text-center text-[#69666D] text-[12px]">
                  Loading knowledge base...
                </div>
              ) : kbArticles.length === 0 ? (
                <div className="py-6 text-center text-[#69666D] text-[12px]">
                  No knowledge base articles published yet
                </div>
              ) : (
                kbArticles.slice(0, 4).map((article) => (
                  <div
                    key={article.id}
                    className="py-2.5 px-1 flex items-start gap-2.5 cursor-pointer hover:bg-[#F7FAFD] transition-colors rounded-[5px]"
                    onClick={() => navigate(resolveTenantHref(`/knowledge?article=${article.id}`, user))}
                    title={article.title}
                  >
                    <div className="w-6 h-6 rounded-full bg-[#EEF6FD] text-[#2356C7] flex items-center justify-center shrink-0 mt-0.5">
                      <BookOpen className="w-3.5 h-3.5 text-[#2356C7]" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-[12.5px] font-semibold text-[#2A262C] truncate">{article.title}</div>
                      <div className="text-[11px] text-[#69666D] truncate mt-0.5" title={article.content ? article.content.replace(/<[^>]+>/g, "").trim() : article.category}>
                        {article.category ? `${article.category} — ` : ""}{article.content ? article.content.replace(/<[^>]+>/g, "").trim().slice(0, 50) : "Article"}
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>

      {isCreateModalOpen && (
        <CreateIncidentModal isOpen={isCreateModalOpen} onClose={() => setIsCreateModalOpen(false)} />
      )}
    </div>
  );
}


// ============================================================================
// 3. MANAGER DASHBOARD COMPONENT (Operational Command Center)
// ============================================================================
function ManagerDashboardComponent() {
  const user = useAuthStore((s) => s.user);
  const navigate = useNavigate();
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);

  const {
    todayYMD,
    selectedPreset,
    appliedFilter,
    summaryDateParams,
    customStartDate,
    customEndDate,
    customDateError,
    setCustomStartDate,
    setCustomEndDate,
    setCustomDateError,
    handlePresetChange,
    handleApplyCustomDateRange,
    activeRangeLabel,
  } = useGlobalDateFilter("7d");

  const { data: teamQueueData, isFetching: isFetchingTeamQueue } = useTeamQueue({
    page_size: 150,
    created_from: appliedFilter.startDate,
    created_to: appliedFilter.endDate,
    sort_field: "created_at",
    sort_order: "desc",
  });

  const { data: incidentsData, isFetching: isFetchingIncidents } = useIncidents({
    page_size: 150,
    status: "all",
    created_from: appliedFilter.startDate,
    created_to: appliedFilter.endDate,
    sort_field: "created_at",
    sort_order: "desc",
  });
  const allIncidents = useMemo(() => {
    const map = new Map<string, any>();
    (incidentsData?.items || []).forEach((item: any) => {
      if (item && item.id) map.set(item.id, item);
    });
    (teamQueueData?.items || []).forEach((item: any) => {
      if (item && item.id) map.set(item.id, item);
    });
    return Array.from(map.values());
  }, [incidentsData?.items, teamQueueData?.items]);

  const { data: reportsSummary, isFetching: isFetchingSummary } = useReportsSummary("All", undefined, summaryDateParams);
  const { data: agentReportData, isFetching: isFetchingAgentReport } = useReportTabData<AgentsTabData>("agents", summaryDateParams);
  const { data: managerMetrics, isFetching: isFetchingMgrMetrics } = useManagerDashboard(user?.id, "all", summaryDateParams);
  const { data: groupsData } = useAssignmentGroups();
  const { data: usersData } = useUsers({ enabled: true });
  const { data: availableQueueData, isFetching: isFetchingAvailQueue } = useAvailableQueue({
    created_from: appliedFilter.startDate,
    created_to: appliedFilter.endDate,
  });

  const isFetchingManagerDashboard =
    isFetchingTeamQueue ||
    isFetchingIncidents ||
    isFetchingSummary ||
    isFetchingAgentReport ||
    isFetchingMgrMetrics ||
    isFetchingAvailQueue;

  const activeIncidents = useMemo(
    () => {
      if (teamQueueData?.items && teamQueueData.items.length > 0) {
        return teamQueueData.items.filter((i) => !["Closed", "Cancelled"].includes(i.status));
      }
      return allIncidents.filter((i) => !["Closed", "Cancelled"].includes(i.status));
    },
    [teamQueueData, allIncidents]
  );
  const activeCount = teamQueueData?.total_count ?? activeIncidents.length;

  const unassignedCount = useMemo(
    () => activeIncidents.filter((i) => !i.assigned_to_id && !i.assigned_to_user_id).length,
    [activeIncidents]
  );
  const availableQueueCount = availableQueueData?.total_count ?? availableQueueData?.total ?? (availableQueueData?.items?.length ?? unassignedCount);

  const inProgressCount = useMemo(
    () =>
      activeIncidents.filter((i) =>
        ["In Progress", "Work In Progress", "Assigned", "Acknowledged"].includes(i.status)
      ).length,
    [activeIncidents]
  );

  const onHoldCount = useMemo(
    () =>
      activeIncidents.filter((i) =>
        ["On Hold", "Waiting for Customer"].includes(i.status)
      ).length,
    [activeIncidents]
  );

  const resolvedCount = useMemo(
    () => allIncidents.filter((i) => i.status === "Resolved").length,
    [allIncidents]
  );

  // Status distribution for donut (Pending removed per operational guidelines)
  const statusCounts = useMemo(() => {
    let open = 0, inProg = 0, onHold = 0, resolved = 0, closed = 0, reopened = 0;
    allIncidents.forEach((i) => {
      const s = (i.status || "").toLowerCase().trim();
      if (s.includes("reopen")) reopened++;
      else if (s === "resolved") resolved++;
      else if (s === "closed") closed++;
      else if (s.includes("in progress") || s.includes("work") || s === "assigned") inProg++;
      else if (s.includes("hold") || s.includes("wait")) onHold++;
      else open++;
    });
    const total = open + inProg + onHold + resolved + closed + reopened;
    return { open, inProg, onHold, resolved, closed, reopened, total: total || 1 };
  }, [allIncidents]);

  const donutGradient = useMemo(() => {
    const { open, inProg, onHold, resolved, total } = statusCounts;
    const pOpen = Math.round((open / total) * 100);
    const pInProg = pOpen + Math.round((inProg / total) * 100);
    const pHold = pInProg + Math.round((onHold / total) * 100);
    return `conic-gradient(var(--accent) 0% ${pOpen}%, var(--purple) ${pOpen}% ${pInProg}%, var(--neutral) ${pInProg}% ${pHold}%, var(--low) ${pHold}% 100%)`;
  }, [statusCounts]);

  // Real timeline trend matching Global Date Range
  const trend7Days = useMemo(() => {
    if (reportsSummary?.trend_7d && reportsSummary.trend_7d.length > 0) {
      return reportsSummary.trend_7d.map((item) => ({
        label: item.day || item.date,
        created: item.created || 0,
        resolved: item.resolved || 0,
      }));
    }
    return buildIncidentTrendSeries(
      allIncidents,
      appliedFilter.dateRange,
      appliedFilter.startDate,
      appliedFilter.endDate
    );
  }, [reportsSummary?.trend_7d, allIncidents, appliedFilter]);

  // Manager accessible assignment groups & IDs
  const { managedGroupIds, managedGroupNames } = useMemo(() => {
    const ids = new Set<string>();
    const names = new Set<string>();

    if (managerMetrics?.managed_teams && managerMetrics.managed_teams.length > 0) {
      managerMetrics.managed_teams.forEach((t) => {
        if (t.id) ids.add(t.id);
        if (t.name) names.add(t.name.toLowerCase());
      });
    }

    if (managerMetrics?.teams_breakdown && managerMetrics.teams_breakdown.length > 0) {
      managerMetrics.teams_breakdown.forEach((t) => {
        if (t.group_id) ids.add(t.group_id);
        if (t.group_name) names.add(t.group_name.toLowerCase());
      });
    }

    if (user?.assignment_group_id) {
      ids.add(user.assignment_group_id);
    }
    if (user?.group_name) {
      names.add(user.group_name.toLowerCase());
    }
    if (user?.assignment_group) {
      names.add(user.assignment_group.toLowerCase());
    }

    return { managedGroupIds: ids, managedGroupNames: names };
  }, [managerMetrics, user]);

  // Strictly identify only this manager's agents (direct reports and managed group members)
  const isManagerTeamAgent = useCallback((userObj?: any, nameOrId?: string) => {
    const targetId = userObj?.id || nameOrId;
    const targetName = (userObj?.full_name || userObj?.name || nameOrId || "").toLowerCase().trim();

    // 1. Scoped to manager's engineer workload from backend (strictly managed team & reports)
    if (managerMetrics?.engineer_workload && managerMetrics.engineer_workload.length > 0) {
      const match = managerMetrics.engineer_workload.some(
        (ew: any) => (targetId && ew.engineer_id === targetId) || (targetName && ew.engineer_name?.toLowerCase().trim() === targetName)
      );
      if (match) return true;
    }

    // 2. Direct reports or managed group members
    const matchedUser = userObj || (usersData || []).find((u: any) => u.id === targetId || u.full_name?.toLowerCase().trim() === targetName);
    if (matchedUser) {
      if (!isAgentRole(matchedUser.role)) return false;
      const isReport = matchedUser.reports_to_user_id === user?.id || matchedUser.manager_id === user?.id;
      const inManagedGroup =
        (matchedUser.assignment_group_id && managedGroupIds.has(matchedUser.assignment_group_id)) ||
        (matchedUser.group_name && managedGroupNames.has(matchedUser.group_name.toLowerCase())) ||
        (matchedUser.assignment_group && managedGroupNames.has(matchedUser.assignment_group.toLowerCase()));
      return Boolean(isReport || inManagedGroup);
    }

    return false;
  }, [managerMetrics, user, managedGroupIds, managedGroupNames, usersData]);

  // Agent workload derived strictly for this manager's agents only (excluding other groups' agents)
  const agentWorkload = useMemo(() => {
    const agentMap = new Map<string, {
      id: string;
      name: string;
      email: string;
      assigned: number;
      open: number;
      limit: number;
    }>();

    // 1. From managerMetrics.engineer_workload (which is strictly scoped to this manager's teams)
    if (managerMetrics?.engineer_workload && managerMetrics.engineer_workload.length > 0) {
      managerMetrics.engineer_workload.forEach((ew: any) => {
        const userObj = (usersData || []).find((u: any) => u.id === ew.engineer_id || u.full_name?.toLowerCase() === ew.engineer_name.toLowerCase());
        if (userObj && !isAgentRole(userObj.role)) return;

        const idKey = ew.engineer_id || ew.engineer_name.toLowerCase().trim();
        const assigned = allIncidents.filter((t) => t.assigned_to_id === ew.engineer_id || t.assigned_to_name === ew.engineer_name);
        const open = assigned.filter((t) => !["Closed", "Cancelled", "Resolved"].includes(t.status)).length;
        const limit = ew.capacity_limit || resolveTechnicianWorkloadLimit(userObj || { name: ew.engineer_name, id: ew.engineer_id }, groupsData || [], allIncidents);

        agentMap.set(idKey, {
          id: ew.engineer_id,
          name: ew.engineer_name,
          email: userObj?.email || "",
          assigned: Math.max(assigned.length, ew.open_tickets || 0),
          open: Math.max(open, ew.open_tickets || 0),
          limit,
        });
      });
    }

    // Helper to check if agent is already mapped by ID or Name
    const hasAgent = (id?: string | null, name?: string | null) => {
      const normName = (name || "").toLowerCase().trim();
      for (const [key, val] of agentMap.entries()) {
        if (id && (key === id || val.id === id)) return true;
        if (normName && (key.toLowerCase().trim() === normName || val.name.toLowerCase().trim() === normName)) return true;
      }
      return false;
    };

    // 2. Also ensure all active agents who report to this manager or belong to managed groups are included
    const myAgentStaff = (usersData || []).filter((u: any) => {
      return u.is_active !== false && isAgentRole(u.role) && isManagerTeamAgent(u);
    });

    myAgentStaff.forEach((u: any) => {
      const idKey = u.id;
      if (!hasAgent(u.id, u.full_name)) {
        const assigned = allIncidents.filter((i) => i.assigned_to_id === u.id || i.assigned_to_name === u.full_name);
        const open = assigned.filter((i) => !["Closed", "Cancelled", "Resolved"].includes(i.status)).length;
        const limit = resolveTechnicianWorkloadLimit(u, groupsData || [], allIncidents);
        agentMap.set(idKey, {
          id: u.id,
          name: u.full_name || u.email.split("@")[0],
          email: u.email,
          assigned: assigned.length,
          open,
          limit,
        });
      }
    });

    // 3. Fallback from allIncidents - ONLY if the assignee belongs to this manager's team
    allIncidents.forEach((i) => {
      const name = i.assigned_to_name;
      if (name && isManagerTeamAgent(null, name)) {
        if (!hasAgent(i.assigned_to_id, name)) {
          const userObj = (usersData || []).find((u: any) => u.id === i.assigned_to_id || u.full_name?.toLowerCase() === name.toLowerCase());
          const assigned = allIncidents.filter((t) => t.assigned_to_name === name || t.assigned_to_id === i.assigned_to_id);
          const open = assigned.filter((t) => !["Closed", "Cancelled", "Resolved"].includes(t.status)).length;
          const limit = resolveTechnicianWorkloadLimit({ name, id: i.assigned_to_id }, groupsData || [], allIncidents);
          agentMap.set(i.assigned_to_id || name.toLowerCase().trim(), {
            id: i.assigned_to_id || name,
            name,
            email: userObj?.email || "",
            assigned: assigned.length,
            open,
            limit,
          });
        }
      }
    });

    // Convert map to list and calculate utilization percentages (strictly this manager's agents)
    const workloads = Array.from(agentMap.values())
      .filter((item) => isManagerTeamAgent(null, item.name))
      .map((item) => {
        const util = calculateUtilizationPercentage(item.open, item.limit);
        const isOverloaded = isCapacityExceeded(util);
        return {
          id: item.id,
          name: item.name,
          email: item.email,
          assigned: item.assigned,
          open: item.open,
          limit: item.limit,
          utilization: util,
          formattedUtil: formatUtilization(util),
          barWidth: getUtilizationBarWidth(util),
          barColor: getUtilizationBarColor(util),
          isOverloaded,
        };
      });

    // Deduplicate by normalized agent name so each agent only ever appears once
    const uniqueWorkloadsMap = new Map<string, typeof workloads[0]>();
    workloads.forEach((w) => {
      const normName = w.name.toLowerCase().trim();
      const existing = uniqueWorkloadsMap.get(normName);
      if (!existing) {
        uniqueWorkloadsMap.set(normName, w);
      } else {
        existing.assigned = Math.max(existing.assigned, w.assigned);
        existing.open = Math.max(existing.open, w.open);
        existing.limit = Math.max(existing.limit, w.limit);
        const util = calculateUtilizationPercentage(existing.open, existing.limit);
        existing.utilization = util;
        existing.formattedUtil = formatUtilization(util);
        existing.barWidth = getUtilizationBarWidth(util);
        existing.barColor = getUtilizationBarColor(util);
        existing.isOverloaded = isCapacityExceeded(util);
      }
    });

    const uniqueWorkloads = Array.from(uniqueWorkloadsMap.values());

    uniqueWorkloads.sort((a, b) =>
      b.utilization - a.utilization ||
      b.open - a.open ||
      b.assigned - a.assigned ||
      a.name.localeCompare(b.name)
    );

    return uniqueWorkloads.slice(0, 10);
  }, [managerMetrics, usersData, allIncidents, groupsData, isManagerTeamAgent]);

  // Top performers derived strictly from this manager's team
  const topPerformers = useMemo(() => {
    const map = new Map<string, { resolved: number; total: number }>();
    allIncidents.forEach((i) => {
      const name = i.assigned_to_name;
      if (name && isManagerTeamAgent(null, name)) {
        const cur = map.get(name) || { resolved: 0, total: 0 };
        cur.total += 1;
        if (["Resolved", "Closed"].includes(i.status)) cur.resolved += 1;
        map.set(name, cur);
      }
    });
    return Array.from(map.entries())
      .map(([name, stats]) => ({
        name,
        resolved: stats.resolved,
        total: stats.total,
        rate: stats.total > 0 ? Math.round((stats.resolved / stats.total) * 100) : 0,
      }))
      .sort((a, b) => b.resolved - a.resolved || b.total - a.total)
      .slice(0, 3);
  }, [allIncidents, isManagerTeamAgent]);

  // Assignment groups accessible to this manager
  const assignmentGroups = useMemo(() => {
    let targetGroups: any[] = [];
    if (groupsData && Array.isArray(groupsData)) {
      if (managedGroupIds.size > 0 || managedGroupNames.size > 0) {
        targetGroups = groupsData.filter(
          (g: any) => managedGroupIds.has(g.id) || managedGroupNames.has((g.name || "").toLowerCase())
        );
      } else if (user?.role === "admin" || user?.is_superuser) {
        targetGroups = groupsData.slice(0, 5);
      }
    }

    if (targetGroups.length === 0 && managerMetrics?.managed_teams && managerMetrics.managed_teams.length > 0) {
      targetGroups = managerMetrics.managed_teams;
    }

    return targetGroups.map((g: any, idx: number) => {
      const groupIncidents = allIncidents.filter(
        (i) => i.assignment_group_id === g.id ||
          i.assignment_group_name === g.name ||
          i.assigned_group === g.name ||
          (i.assigned_to_id && isManagerTeamAgent(null, i.assigned_to_name))
      );
      const active = groupIncidents.filter((i) => !["Closed", "Cancelled", "Resolved"].includes(i.status)).length;
      const unassg = groupIncidents.filter((i) => !["Closed", "Cancelled", "Resolved"].includes(i.status) && !i.assigned_to_id).length;
      const inProg = groupIncidents.filter((i) => ["In Progress", "Work In Progress"].includes(i.status)).length;
      return {
        id: g.id,
        name: g.name,
        tier: g.support_level || `L${(idx % 3) + 1}`,
        active,
        unassg,
        inProg,
        total: groupIncidents.length,
      };
    });
  }, [groupsData, managerMetrics, managedGroupIds, managedGroupNames, user, allIncidents, isManagerTeamAgent]);

  const recentIncidents = useMemo(() => {
    let scoped = allIncidents;
    if (managedGroupIds.size > 0 || managedGroupNames.size > 0) {
      const filtered = allIncidents.filter(
        (i) =>
          (i.assignment_group_id && managedGroupIds.has(i.assignment_group_id)) ||
          (i.assignment_group_name && managedGroupNames.has(i.assignment_group_name.toLowerCase())) ||
          (i.assigned_group && managedGroupNames.has(i.assigned_group.toLowerCase()))
      );
      if (filtered.length > 0) scoped = filtered;
    }
    return scoped.slice(0, 5);
  }, [allIncidents, managedGroupIds, managedGroupNames]);

  // Dynamic bucketed sparklines computed reactively for Manager Operational Command Center
  const managerSparklines = useMemo(() => {
    const backendSpark = managerMetrics?.sparklines || reportsSummary?.sparklines;
    const isVarying = (arr?: (number | null)[]) =>
      arr && arr.length >= 2 && Math.min(...(arr as number[])) !== Math.max(...(arr as number[]));

    const buckets = buildDateBuckets(
      appliedFilter.dateRange,
      appliedFilter.startDate,
      appliedFilter.endDate
    );
    const activeSpark: number[] = [];
    const availSpark: number[] = [];
    const inProgSpark: number[] = [];
    const onHoldSpark: number[] = [];
    const resolvedSpark: number[] = [];
    const lastIdx = Math.max(0, buckets.length - 1);

    buckets.forEach((b, idx) => {
      if (idx === lastIdx) {
        activeSpark.push(activeCount);
        availSpark.push(availableQueueCount);
        inProgSpark.push(inProgressCount);
        onHoldSpark.push(onHoldCount);
        resolvedSpark.push(resolvedCount);
      } else {
        const dEndTime = b.endMs;
        const activeAtD = allIncidents.filter((t) => {
          if (!t.created_at) return false;
          if (new Date(t.created_at).getTime() > dEndTime) return false;
          if (["Cancelled"].includes(t.status)) return false;
          if (["Closed"].includes(t.status)) {
            const rTime = t.closed_at || t.updated_at;
            if (rTime && new Date(rTime).getTime() <= dEndTime) return false;
          }
          return true;
        });

        activeSpark.push(activeAtD.length);

        const unassignedAtD = activeAtD.filter((t) => {
          if (!t.assigned_to_id && !t.assigned_to_user_id) return true;
          const aTime = t.accepted_at || t.acknowledged_at || t.updated_at || t.created_at;
          return aTime && new Date(aTime).getTime() > dEndTime;
        }).length;
        availSpark.push(unassignedAtD);

        const inProgAtD = activeAtD.filter((t) => {
          if (!["In Progress", "Work In Progress", "Assigned", "Acknowledged"].includes(t.status)) return false;
          const pTime = t.accepted_at || t.updated_at || t.created_at;
          return pTime && new Date(pTime).getTime() <= dEndTime;
        }).length;
        inProgSpark.push(inProgAtD);

        const onHoldAtD = activeAtD.filter((t) => {
          if (!["On Hold", "Waiting for Customer"].includes(t.status)) return false;
          const hTime = t.updated_at || t.created_at;
          return hTime && new Date(hTime).getTime() <= dEndTime;
        }).length;
        onHoldSpark.push(onHoldAtD);

        const resAtD = allIncidents.filter((t) => {
          if (t.status !== "Resolved") return false;
          const rTime = t.resolved_at || t.updated_at;
          return rTime && new Date(rTime).getTime() <= dEndTime;
        }).length;
        resolvedSpark.push(resAtD);
      }
    });

    return {
      active_incidents: isVarying(backendSpark?.active_incidents) ? (backendSpark?.active_incidents as number[]) : activeSpark,
      available_queue: isVarying(backendSpark?.available_queue) ? (backendSpark?.available_queue as number[]) : availSpark,
      in_progress: isVarying(backendSpark?.in_progress) ? (backendSpark?.in_progress as number[]) : inProgSpark,
      on_hold: isVarying(backendSpark?.on_hold) ? (backendSpark?.on_hold as number[]) : onHoldSpark,
      resolved: isVarying(backendSpark?.resolved) ? (backendSpark?.resolved as number[]) : resolvedSpark,
    };
  }, [allIncidents, activeCount, availableQueueCount, unassignedCount, inProgressCount, onHoldCount, resolvedCount, managerMetrics, reportsSummary, appliedFilter]);

  const getTeamQueueHref = useCallback((status?: string) => {
    if (status) {
      return `/team-queue?status=${encodeURIComponent(status)}`;
    }
    return "/team-queue";
  }, []);

  return (
    <div id="itsm-dashboard" className="w-full flex flex-col gap-2.5 sm:gap-3 xl:gap-3.5 pb-6 min-w-0">
      {/* 1. Page Header */}
      <div className="page-head flex flex-wrap items-center justify-between gap-3 min-w-0">
        <div className="min-w-0">
          <h1 className="text-[20px] sm:text-[22px] font-semibold text-[#2A262C] tracking-[-0.3px] leading-tight m-0">
            Manager Operational Command Center
          </h1>
          <p className="text-[12px] sm:text-[13px] text-[#69666D] leading-normal m-0 mt-0.5">
            Real-time view of your support operations and team performance.
          </p>
        </div>

        <DashboardDateFilter
          selectedPreset={selectedPreset}
          customStartDate={customStartDate}
          customEndDate={customEndDate}
          customDateError={customDateError}
          todayYMD={todayYMD}
          isFetching={isFetchingManagerDashboard}
          onPresetChange={handlePresetChange}
          onCustomStartChange={(val) => {
            setCustomStartDate(val);
            setCustomDateError(null);
          }}
          onCustomEndChange={(val) => {
            setCustomEndDate(val);
            setCustomDateError(null);
          }}
          onApplyCustom={handleApplyCustomDateRange}
        />
      </div>

      {/* 2. KPI Cards (5 cards in 1 row) */}
      <div className="grid grid-cols-5 gap-2 sm:gap-2.5 xl:gap-3 w-full min-w-0">
        <KpiTile
          label="Active Incidents"
          value={activeCount}
          delta={{ direction: "neutral", value: "Team Backlog", status: "neutral" }}
          sparklineData={managerSparklines.active_incidents}
        // onClick={() => navigate(getTeamQueueHref())}
        />
        <KpiTile
          label="Available Queue"
          value={availableQueueCount}
          delta={{ direction: availableQueueCount > 0 ? "up" : "down", value: "Unassigned Pool", status: availableQueueCount > 5 ? "warning" : "neutral" }}
          sparklineData={managerSparklines.available_queue}
        // onClick={() => navigate("/available-queue")}
        />
        <KpiTile
          label="In Progress"
          value={inProgressCount}
          delta={{ direction: "neutral", value: "Being Worked", status: "neutral" }}
          sparklineData={managerSparklines.in_progress}
        // onClick={() => navigate(getTeamQueueHref("In Progress"))}
        />
        <KpiTile
          label="On Hold"
          value={onHoldCount}
          delta={{ direction: "neutral", value: "Awaiting Action", status: "neutral" }}
          sparklineData={managerSparklines.on_hold}
        // onClick={() => navigate(getTeamQueueHref("On Hold"))}
        />
        <KpiTile
          label="Resolved"
          value={resolvedCount}
          delta={{ direction: "up", value: "Completed Incidents", status: "success" }}
          sparklineData={managerSparklines.resolved}
        // onClick={() => navigate(getTeamQueueHref("Resolved"))}
        />
      </div>


      {/* 3. Panel Row 1: Incident Trend, Incidents by Status, Agent Workload */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-2.5 xl:gap-3.5 w-full min-w-0">
        {/* Trend – 8-in-1 UniversalChart */}
        <UniversalChart
          title="Incident Trend"
          subtitle={`Volume dynamics · ${activeRangeLabel}`}
          defaultType="area"
          data={trend7Days}
          categoryKey="label"
          height={165}
          className="h-full flex flex-col justify-between"
          note={
            <div className="trend-note text-[10.5px] text-[#64748B] leading-tight">
              Total {activeCount} active · {resolvedCount} resolved
            </div>
          }
        />

        {/* Status Donut – 8-in-1 UniversalChart */}
        <UniversalChart
          title="Incidents by Status"
          subtitle={`Total ${activeCount}`}
          defaultType="doughnut"
          showSwitcher={true}
          totalValue={activeCount}
          totalLabel="incidents"
          height={165}
          className="h-full flex flex-col justify-between"
          data={[
            { name: "New", value: statusCounts.open, color: CHART_TOKENS.series1 },
            { name: "In Progress", value: statusCounts.inProg, color: CHART_TOKENS.series2 },
            { name: "On Hold", value: statusCounts.onHold, color: CHART_TOKENS.context },
            { name: "Resolved", value: statusCounts.resolved, color: CHART_TOKENS.mutedFill },
            { name: "Reopened", value: statusCounts.reopened, color: CHART_TOKENS.danger },
          ]}
        />

        {/* Agent Workload */}
        <div className="panel flex flex-col h-full min-w-0 lg:col-span-1">
          <div className="panel-head shrink-0">
            <h3 className="truncate">Agent Workload <span className="ph-sub">Top 10 Utilized</span></h3>
            <button type="button" onClick={() => navigate("/team-queue")} className="shrink-0">View team queue →</button>
          </div>
          <div className="panel-body p-0 flex-1 flex flex-col min-h-0 overflow-hidden">
            <div className="w-full flex-1 overflow-x-auto overflow-y-auto scrollbar-thin max-h-[195px]">
              <table className="data-table" style={{ width: "100%", tableLayout: "fixed" }}>
                <thead>
                  <tr>
                    <th style={{ width: "33%" }}>Agent</th>
                    <th style={{ width: "21%", textAlign: "right", whiteSpace: "nowrap" }} title="Assigned Incidents">Assigned</th>
                    <th style={{ width: "16%", textAlign: "right", whiteSpace: "nowrap" }} title="Active Incidents">Active</th>
                    <th style={{ width: "30%", paddingLeft: "6px", whiteSpace: "nowrap" }}>Utilization</th>
                  </tr>
                </thead>
                <tbody>
                  {agentWorkload.length > 0 ? (
                    agentWorkload.map((a: any, i: number) => (
                      <tr key={i} className="hover:bg-slate-50 transition">
                        <td>
                          <span className="font-bold text-slate-800 truncate block text-[11.5px]" title={`${a.name} (${a.limit} capacity limit)`}>
                            {a.name}
                          </span>
                        </td>
                        <td className="num text-slate-600 text-[11.5px]" style={{ textAlign: "right" }}>{a.assigned}</td>
                        <td className="num font-bold text-slate-800 text-[11.5px]" style={{ textAlign: "right" }}>{a.open}</td>
                        <td>
                          <div className="flex items-center gap-1.5">
                            <div className="bar-track flex-1" title={`Workload: ${a.open} / ${a.limit} (${a.formattedUtil})`}>
                              <div className="bar-fill" style={{ width: `${a.barWidth}%`, background: a.barColor }} />
                            </div>
                            <span
                              className={`font-bold text-[10.5px] min-w-[34px] text-right ${a.isOverloaded ? "text-rose-600 font-extrabold" : "text-slate-700"}`}
                              title={a.isOverloaded ? `Capacity Exceeded (${a.formattedUtil} of ${a.limit})` : a.formattedUtil}
                            >
                              {a.formattedUtil}
                            </span>
                            {a.isOverloaded && (
                              <span className="text-[9px] font-extrabold px-1 py-0.2 rounded bg-rose-100 text-rose-700 uppercase tracking-tight" title="Workload limit exceeded">
                                !
                              </span>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={4} className="text-center py-6 text-xs text-slate-400">
                        No active agent assignments recorded
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>

      {/* 4. Panel Row 2: Recent Incidents & Assignment Groups */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-2.5 xl:gap-3.5 w-full min-w-0">
        <div className="panel lg:col-span-7 flex flex-col h-full min-w-0">
          <div className="panel-head shrink-0">
            <h3 className="truncate">Recent Incidents</h3>
            <button
              onClick={() => navigate("/team-queue")}
              className="text-xs font-bold text-[#1F6FEB] hover:underline cursor-pointer bg-transparent border-none p-0 shrink-0"
            >
              View all →
            </button>
          </div>
          <div className="panel-body p-0 flex-1 flex flex-col min-h-0 overflow-hidden">
            <div className="w-full flex-1 overflow-x-auto overflow-y-auto scrollbar-thin max-h-[195px]">
              <table className="data-table" style={{ tableLayout: "fixed", width: "100%", minWidth: "580px" }}>
                <thead>
                  <tr>
                    <th style={{ width: "80px", whiteSpace: "nowrap" }}>#</th>
                    <th style={{ minWidth: "150px", whiteSpace: "nowrap" }}>Subject</th>
                    <th style={{ width: "95px", whiteSpace: "nowrap" }}>Status</th>
                    <th style={{ width: "95px", whiteSpace: "nowrap" }}>Priority</th>
                    <th style={{ width: "95px", whiteSpace: "nowrap" }}>Assignee</th>
                  </tr>
                </thead>
                <tbody>
                  {recentIncidents.length === 0 ? (
                    <tr>
                      <td colSpan={5} style={{ textAlign: "center", color: "var(--text-3)", padding: "24px" }}>
                        No recent incidents recorded
                      </td>
                    </tr>
                  ) : (
                    recentIncidents.map((inc: any) => (
                      <tr
                        key={inc.id}
                        onClick={() => navigate("/team-queue")}
                        className="cursor-pointer hover:bg-slate-50 transition"
                        title="Open in Team Queue"
                      >
                        <td className="link num" style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          #{inc.ticket_number || inc.id?.slice(0, 8)}
                        </td>
                        <td className="font-semibold text-slate-800 truncate" style={{ maxWidth: "220px" }} title={inc.title || ""}>
                          {inc.title || "—"}
                        </td>
                        <td style={{ overflow: "visible", whiteSpace: "nowrap" }}>
                          <StatusBadge status={inc.status} />
                        </td>
                        <td style={{ overflow: "visible", whiteSpace: "nowrap" }}>
                          <PriorityBadge priority={inc.priority} />
                        </td>
                        <td style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={inc.assigned_to?.full_name || inc.assigned_to_name || "Unassigned"}>
                          {inc.assigned_to?.full_name || inc.assigned_to_name || "Unassigned"}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        <div className="panel lg:col-span-5 flex flex-col h-full min-w-0">
          <div className="panel-head shrink-0">
            <h3 className="truncate">Assignment Groups</h3>
            <button
              onClick={() => navigate("/team-queue")}
              className="text-xs font-bold text-[#1F6FEB] hover:underline cursor-pointer bg-transparent border-none p-0 shrink-0"
            >
              View all →
            </button>
          </div>
          <div className="panel-body p-0 flex-1 flex flex-col min-h-0 overflow-hidden">
            <div className="w-full flex-1 overflow-x-auto overflow-y-auto scrollbar-thin max-h-[170px]">
              <table className="data-table" style={{ tableLayout: "fixed", width: "100%" }}>
                <thead>
                  <tr>
                    <th style={{ width: "30%", whiteSpace: "nowrap" }}>Group</th>
                    <th style={{ width: "11%", textAlign: "center", whiteSpace: "nowrap" }}>Tier</th>
                    <th style={{ width: "13%", textAlign: "right", whiteSpace: "nowrap" }}>Active</th>
                    <th style={{ width: "19%", textAlign: "right", whiteSpace: "nowrap" }} title="Unassigned">Unassigned</th>
                    <th style={{ width: "15%", textAlign: "right", whiteSpace: "nowrap" }} title="In Progress">In Prog</th>
                    <th style={{ width: "12%", textAlign: "right", whiteSpace: "nowrap" }}>Total</th>
                  </tr>
                </thead>
                <tbody>
                  {assignmentGroups.length === 0 ? (
                    <tr>
                      <td colSpan={6} style={{ textAlign: "center", color: "var(--text-3)", padding: "24px" }}>
                        No assignment groups accessible
                      </td>
                    </tr>
                  ) : (
                    assignmentGroups.map((g: any, i: number) => (
                      <tr
                        key={i}
                        onClick={() => navigate(`/team-queue?group=${encodeURIComponent(g.name)}`)}
                        className="cursor-pointer hover:bg-slate-50 transition"
                        title="Open in Team Queue"
                      >
                        <td style={{ fontWeight: 600, padding: "7px 6px" }} className="truncate" title={g.name}>{g.name}</td>
                        <td style={{ verticalAlign: "middle", textAlign: "center" }}>{g.tier}</td>
                        <td style={{ textAlign: "right", verticalAlign: "middle" }}>{g.active}</td>
                        <td style={{ textAlign: "right", verticalAlign: "middle" }}>{g.unassg}</td>
                        <td style={{ textAlign: "right", verticalAlign: "middle" }}>{g.inProg}</td>
                        <td style={{ fontWeight: 700, textAlign: "right", verticalAlign: "middle" }}>{g.total}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
            <div style={{ padding: "8px 12px 6px", fontSize: "11px", color: "var(--text-2)" }} className="shrink-0 border-t border-slate-100">
              Overall SLA compliance: <b style={{ color: "var(--low)" }}>{reportsSummary?.sla_compliance_rate ? `${Math.round(reportsSummary.sla_compliance_rate)}% on track` : "100% on track"}</b>
            </div>
          </div>
        </div>
      </div>

      {/* 5. Panel Row 3: Team Performance, Top Performers, Quick Actions */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-2.5 xl:gap-3.5 w-full min-w-0">
        <div className="panel lg:col-span-1 flex flex-col h-full min-w-0">
          <div className="panel-head shrink-0">
            <h3 className="truncate">Team Performance</h3>
          </div>
          <div className="panel-body flex-1 py-2 px-3 sm:px-4">
            <div className="wl-row" style={{ gridTemplateColumns: "1fr 1fr" }}>
              <span>Total Staff</span>
              <b>{agentWorkload.length || (managerMetrics?.total_team_members ?? 1)}</b>
            </div>
            <div className="wl-row" style={{ gridTemplateColumns: "1fr 1fr" }}>
              <span>Total Resolved</span>
              <b style={{ color: "var(--low)" }}>{resolvedCount}</b>
            </div>
            <div className="wl-row" style={{ gridTemplateColumns: "1fr 1fr" }}>
              <span>Active Incidents</span>
              <b>{activeCount}</b>
            </div>
            <div className="wl-row" style={{ gridTemplateColumns: "1fr 1fr" }}>
              <span>Avg Resolution Time</span>
              <b>{reportsSummary?.avg_resolution_hours ? `${reportsSummary.avg_resolution_hours.toFixed(1)} hrs` : "N/A"}</b>
            </div>
          </div>
        </div>

        <div className="panel lg:col-span-1 flex flex-col h-full min-w-0">
          <div className="panel-head shrink-0">
            <h3 className="truncate">Top Performers</h3>
          </div>
          <div className="panel-body flex-1 py-2 px-3 sm:px-4">
            {topPerformers.length > 0 ? (
              topPerformers.map((p, idx) => (
                <div key={idx} className="rank-row">
                  <span className="rank-num">{idx + 1}</span>
                  <span className="rn truncate" title={p.name}>{p.name}</span>
                  <span className="rd">{p.resolved}/{p.total}</span>
                  <div className="rbar bar-track">
                    <div className="bar-fill" style={{ width: `${Math.max(5, p.rate)}%`, background: "var(--low)" }} />
                  </div>
                </div>
              ))
            ) : (
              <div className="text-center py-6 text-xs text-slate-400">
                No assigned engineer performance records
              </div>
            )}
          </div>
        </div>

        <div className="panel lg:col-span-1 flex flex-col h-full min-w-0">
          <div className="panel-head shrink-0">
            <h3 className="truncate">Quick Actions</h3>
          </div>
          <div className="panel-body flex-1 py-2 px-3 sm:px-4">
            <div className="quick-actions">
              <div
                className="qa-item cursor-pointer hover:border-blue-400 transition"
                onClick={() => setIsCreateModalOpen(true)}
              >
                <div className="qt">+ Create Incident</div>
                <span className="qs">Raise a new incident</span>
              </div>
              <div
                className="qa-item cursor-pointer hover:border-blue-400 transition"
                onClick={() => navigate("/knowledge")}
              >
                <div className="qt">▦ Knowledge Base</div>
                <span className="qs">Find solutions</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {isCreateModalOpen && (
        <CreateIncidentModal isOpen={isCreateModalOpen} onClose={() => setIsCreateModalOpen(false)} />
      )}
    </div>
  );
}


// ============================================================================
// 2. CUSTOMER ADMIN DASHBOARD (Tenant IT Support Overview)
// ============================================================================
function CustomerAdminDashboard() {
  const user = useAuthStore((s) => s.user);
  const navigate = useNavigate();
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const { customerSlug } = useTenantStore();
  const { selectedCustomerId, selectedCustomerName } = useCustomerContextStore();
  const { data: customers = [] } = useCustomers();

  const {
    todayYMD,
    selectedPreset,
    appliedFilter,
    summaryDateParams,
    customStartDate,
    customEndDate,
    customDateError,
    setCustomStartDate,
    setCustomEndDate,
    setCustomDateError,
    handlePresetChange,
    handleApplyCustomDateRange,
    activeRangeLabel,
  } = useGlobalDateFilter("7d");

  // Robustly resolve customer scope
  const pathname = typeof window !== "undefined" ? window.location.pathname : "";
  const pathParts = pathname.split("/").filter(Boolean);
  const routeCustomerSlug = pathParts.length > 0 && !["dashboard", "incidents", "total-incidents", "reports", "platform", "login", "register", "customers", "contracts", "admin"].includes(pathParts[0].toLowerCase()) ? pathParts[0] : "";
  const currentSlug = customerSlug || routeCustomerSlug || user?.customer_slug || "";

  const matchedCustomer = useMemo(() => {
    return (customers || []).find((c: any) =>
      (user?.customer_id && c.id === user.customer_id) ||
      (currentSlug && (
        c.slug?.toLowerCase() === currentSlug.toLowerCase() ||
        c.code?.toLowerCase() === currentSlug.toLowerCase() ||
        c.name?.toLowerCase() === currentSlug.toLowerCase()
      )) ||
      (user?.customer_slug && (
        c.slug?.toLowerCase() === user.customer_slug.toLowerCase() ||
        c.code?.toLowerCase() === user.customer_slug.toLowerCase() ||
        c.name?.toLowerCase() === user.customer_slug.toLowerCase()
      )) ||
      (user?.customer_name && c.name?.toLowerCase() === user.customer_name.toLowerCase()) ||
      (selectedCustomerId && selectedCustomerId !== "all" && c.id === selectedCustomerId) ||
      ((user?.email || "").toLowerCase().includes((c.name || "").toLowerCase())) ||
      ((user?.full_name || "").toLowerCase().includes((c.name || "").toLowerCase()))
    );
  }, [customers, user, currentSlug, selectedCustomerId]);

  const effectiveCustomerId = user?.customer_id || (selectedCustomerId !== "all" ? selectedCustomerId : "") || matchedCustomer?.id || (customers.length === 1 ? customers[0].id : "");
  const effectiveCustomerName = user?.customer_name || (selectedCustomerId !== "all" ? selectedCustomerName : "") || matchedCustomer?.name || (customers.length === 1 ? customers[0].name : (currentSlug ? currentSlug.toUpperCase() : ""));

  const { data: reportsSummary, isFetching: isFetchingSummary } = useReportsSummary(
    "All",
    effectiveCustomerId || undefined,
    summaryDateParams
  );
  const { data: dbCategories = [] } = useCategories();

  const { data: incidentsData, isFetching: isFetchingIncidents } = useIncidents({
    page_size: 500,
    status: "all",
    customer_id: effectiveCustomerId || undefined,
    created_from: appliedFilter.startDate,
    created_to: appliedFilter.endDate,
    sort_field: "created_at",
    sort_order: "desc",
  });
  const isFetchingCustomerAdmin = isFetchingSummary || isFetchingIncidents;

  const scopedIncidents = useMemo(() => {
    const raw = incidentsData?.items || [];
    const targetId = effectiveCustomerId || user?.customer_id;
    const targetName = (
      effectiveCustomerName ||
      user?.customer_name ||
      user?.customer_slug ||
      (user as any)?.organization_name ||
      currentSlug ||
      ""
    ).trim().toLowerCase();

    if (targetId || targetName) {
      const filtered = raw.filter((i: any) => {
        if (targetId && i.customer_id) {
          if (String(i.customer_id).toLowerCase() === String(targetId).toLowerCase()) return true;
        }
        if (targetName && (i.customer_name || i.customer)) {
          const cName = String(i.customer_name || i.customer).trim().toLowerCase();
          if (cName === targetName || cName.includes(targetName) || targetName.includes(cName)) return true;
        }
        return false;
      });
      return filtered;
    }

    return raw;
  }, [incidentsData?.items, effectiveCustomerId, effectiveCustomerName, currentSlug, user]);

  const { data: usersData = [] } = useUsers({ customer_id: effectiveCustomerId || undefined, enabled: true });
  const activeStaffCount = useMemo(() => {
    if (reportsSummary?.active_staff_count !== undefined && reportsSummary?.active_staff_count !== null) {
      return reportsSummary.active_staff_count;
    }
    const list = Array.isArray(usersData) ? usersData : [];
    return list.filter((u: any) => {
      if (u.is_active === false) return false;
      if (effectiveCustomerId && u.customer_id) {
        return u.customer_id === effectiveCustomerId;
      }
      return true;
    }).length;
  }, [reportsSummary?.active_staff_count, usersData, effectiveCustomerId]);

  const activeIncidents = useMemo(
    () => scopedIncidents.filter((i) => !["Closed", "Cancelled"].includes(i.status)),
    [scopedIncidents]
  );
  const openCount = activeIncidents.length;

  const criticalCount = useMemo(() => {
    return activeIncidents.filter((i) => {
      const p = (i.priority || "").toUpperCase();
      return p.includes("P1") || p.includes("CRITICAL");
    }).length;
  }, [activeIncidents]);

  const resolvedCount = useMemo(
    () => scopedIncidents.filter((i) => i.status === "Resolved").length,
    [scopedIncidents]
  );

  const closedCount = useMemo(
    () => scopedIncidents.filter((i) => i.status === "Closed").length,
    [scopedIncidents]
  );

  // SLA stats strictly computed from active customer scoped incidents (matching /incidents view)
  const respBreachedCount = useMemo(
    () =>
      activeIncidents.filter((i) => {
        if (i.response_sla?.status === "breached") return true;
        if (i.response_sla?.status === "met") return false;
        if (i.assigned_to_id || i.assigned_to_name) return false;
        if (["In Progress", "Work In Progress", "Waiting for Customer", "Pending Customer", "Pending Vendor", "On Hold", "Resolved", "Closed", "Cancelled"].includes(i.status)) return false;
        return !!i.response_breached;
      }).length,
    [activeIncidents]
  );
  const resBreachedCount = useMemo(
    () =>
      activeIncidents.filter((i) => {
        if (i.resolution_breached === true || (i.resolution_sla && i.resolution_sla.status === "breached")) return true;
        if (i.resolved_at && i.resolution_sla_due) {
          return new Date(i.resolved_at).getTime() > new Date(i.resolution_sla_due).getTime();
        }
        if (["Closed", "Cancelled", "Resolved"].includes(i.status)) return false;
        return !!(i.resolution_sla_due && new Date(i.resolution_sla_due).getTime() <= Date.now() && i.resolution_sla?.status !== "met");
      }).length,
    [activeIncidents]
  );
  const totalBreached = respBreachedCount + resBreachedCount;
  const slaMetCount = Math.max(0, activeIncidents.length - totalBreached);
  const slaAtRiskCount = activeIncidents.filter((i) => i.resolution_sla?.status === "near_breach").length;
  const responseMetCount = Math.max(0, activeIncidents.length - respBreachedCount);
  const resolutionMetCount = Math.max(0, activeIncidents.length - resBreachedCount);

  // Real dynamic SLA rates computed from active scoped incidents
  const responseSlaRate = useMemo(() => {
    if (activeIncidents.length === 0) return 100;
    const met = Math.max(0, activeIncidents.length - respBreachedCount);
    return Math.round((met / activeIncidents.length) * 100);
  }, [activeIncidents.length, respBreachedCount]);

  const resolutionSlaRate = useMemo(() => {
    if (activeIncidents.length === 0) return 100;
    const met = Math.max(0, activeIncidents.length - resBreachedCount);
    return Math.round((met / activeIncidents.length) * 100);
  }, [activeIncidents.length, resBreachedCount]);

  // Priority distribution (Strictly 4 priorities: P1, P2, P3, P4) - Active incidents only (excludes Closed/Cancelled)
  const priorityCounts = useMemo(() => {
    let p1 = 0, p2 = 0, p3 = 0, p4 = 0;
    activeIncidents.forEach((i) => {
      const p = (i.priority || "").toLowerCase();
      if (p.includes("1") || p.includes("critical")) p1++;
      else if (p.includes("2") || p.includes("high")) p2++;
      else if (p.includes("3") || p.includes("medium") || p.includes("mod")) p3++;
      else p4++;
    });
    const total = p1 + p2 + p3 + p4 || 1;
    return { p1, p2, p3, p4, total };
  }, [activeIncidents]);

  const priorityDonutGradient = useMemo(() => {
    const { p1, p2, p3, p4, total } = priorityCounts;
    const a = Math.round((p1 / total) * 100);
    const b = a + Math.round((p2 / total) * 100);
    const c = b + Math.round((p3 / total) * 100);
    return `conic-gradient(#B91C1C 0% ${a}%, #C2410C ${a}% ${b}%, #1B45A8 ${b}% ${c}%, #047857 ${c}% 100%)`;
  }, [priorityCounts]);

  // Dynamic Top Categories with the most incidents - Active incidents only
  const topCategoriesData = useMemo(() => {
    // 1. Build lookup from database categories
    const idToNameMap: Record<string, string> = {};
    const nameMap: Record<string, string> = {};
    const initialCategories: string[] = [];

    (dbCategories || []).forEach((c) => {
      if (c && c.name) {
        const cleanName = c.name.trim();
        idToNameMap[c.id] = cleanName;
        nameMap[cleanName.toLowerCase()] = cleanName;
        if (c.is_active !== false && !initialCategories.includes(cleanName)) {
          initialCategories.push(cleanName);
        }
      }
    });

    // 2. Count incidents per category from active incidents (excludes Closed/Cancelled)
    const counts: Record<string, number> = {};

    activeIncidents.forEach((inc: any) => {
      const rawCat = (inc.category_name || inc.category || "").trim();
      let resolvedName = "";

      if (inc.category_id && idToNameMap[inc.category_id]) {
        resolvedName = idToNameMap[inc.category_id];
      } else if (rawCat && idToNameMap[rawCat]) {
        resolvedName = idToNameMap[rawCat];
      } else if (rawCat && nameMap[rawCat.toLowerCase()]) {
        resolvedName = nameMap[rawCat.toLowerCase()];
      } else if (rawCat) {
        resolvedName = rawCat;
      } else {
        resolvedName = "General";
      }

      counts[resolvedName] = (counts[resolvedName] || 0) + 1;
    });

    // 3. Ensure active configured categories exist in counts even if 0 incidents
    initialCategories.forEach((catName) => {
      if (counts[catName] === undefined) {
        counts[catName] = 0;
      }
    });

    // If there are no configured categories and no incidents, return empty (never inject fake categories)
    if (Object.keys(counts).length === 0) {
      return [];
    }

    // 4. Sort categories descending by incident count (more incidents first)
    const sorted = Object.entries(counts)
      .map(([name, value]) => ({ name, value }))
      .sort((a, b) => {
        if (b.value !== a.value) return b.value - a.value;
        return a.name.localeCompare(b.name);
      });

    // 5. Select the top categories (up to 5)
    const top5 = sorted.slice(0, 5);

    // 6. Palette of 5 distinguishable colors adhering to ITSM design tokens
    const palette = [
      CHART_TOKENS.series1, // Brand Blue
      CHART_TOKENS.series2, // Sky Blue
      CHART_TOKENS.ord3,    // Cyan / Mid Blue
      "#8B5CF6",            // Violet / Purple
      CHART_TOKENS.context, // Neutral Slate
    ];

    return top5.map((item, idx) => ({
      name: item.name,
      value: item.value,
      color: palette[idx % palette.length],
    }));
  }, [activeIncidents, dbCategories]);

  // Real timeline trend from customer scoped incidents matching Global Date Range
  const trend7Days = useMemo(() => {
    if (reportsSummary?.trend_7d && reportsSummary.trend_7d.length > 0) {
      return reportsSummary.trend_7d.map((item) => ({
        label: item.day || item.date,
        created: item.created || 0,
        resolved: item.resolved || 0,
      }));
    }
    return buildIncidentTrendSeries(
      scopedIncidents,
      appliedFilter.dateRange,
      appliedFilter.startDate,
      appliedFilter.endDate
    );
  }, [reportsSummary?.trend_7d, scopedIncidents, appliedFilter]);

  const recentIncidents = useMemo(() => activeIncidents.slice(0, 5), [activeIncidents]);

  // Dynamic bucketed sparklines computed reactively for Customer Admin Dashboard
  const customerAdminSparklines = useMemo(() => {
    const bSpark = reportsSummary?.sparklines;
    const isVarying = (arr?: (number | null)[]) =>
      arr && arr.length >= 2 && Math.min(...(arr as number[])) !== Math.max(...(arr as number[]));

    const buckets = buildDateBuckets(
      appliedFilter.dateRange,
      appliedFilter.startDate,
      appliedFilter.endDate
    );
    const activeInc: number[] = [];
    const critP1: number[] = [];
    const respSla: number[] = [];
    const resSla: number[] = [];
    const staff: number[] = [];
    const lastIdx = Math.max(0, buckets.length - 1);

    buckets.forEach((b, idx) => {
      if (idx === lastIdx) {
        activeInc.push(openCount);
        critP1.push(criticalCount);
        respSla.push(respBreachedCount);
        resSla.push(resBreachedCount);
        staff.push(activeStaffCount);
      } else {
        const dEndTime = b.endMs;
        const activeAtD = scopedIncidents.filter((t) => {
          if (!t.created_at) return false;
          if (new Date(t.created_at).getTime() > dEndTime) return false;
          if (["Cancelled"].includes(t.status)) return false;
          if (["Closed", "Resolved"].includes(t.status)) {
            const rTime = t.resolved_at || t.closed_at || t.updated_at;
            if (rTime && new Date(rTime).getTime() <= dEndTime) return false;
          }
          return true;
        });

        activeInc.push(activeAtD.length);
        critP1.push(activeAtD.filter((t) => {
          const p = (t.priority || "").toUpperCase();
          return p.includes("P1") || p.includes("CRITICAL");
        }).length);
        respSla.push(activeAtD.filter((t) => t.response_breached).length);
        resSla.push(activeAtD.filter((t) => t.resolution_breached).length);
        staff.push(activeStaffCount);
      }
    });

    return {
      active_incidents: isVarying(bSpark?.active_incidents) ? (bSpark?.active_incidents as number[]) : activeInc,
      critical_p1: isVarying(bSpark?.critical_p1) ? (bSpark?.critical_p1 as number[]) : critP1,
      response_sla: isVarying(bSpark?.response_sla) ? (bSpark?.response_sla as number[]) : respSla,
      resolution_sla: isVarying(bSpark?.resolution_sla) ? (bSpark?.resolution_sla as number[]) : resSla,
      active_staff: isVarying(bSpark?.active_staff) ? (bSpark?.active_staff as number[]) : staff,
    };
  }, [scopedIncidents, openCount, criticalCount, respBreachedCount, resBreachedCount, activeStaffCount, reportsSummary?.sparklines, appliedFilter]);

  return (
    <div id="itsm-dashboard" className="w-full pb-10 space-y-6">
      {/* 1. Page Header */}
      <div className="page-head">
        <div>
          <h1 className="text-[24px] font-semibold text-[#2A262C] tracking-[-0.4px]">Customer Admin Dashboard</h1>
          <p className="text-[14px] text-[#69666D]">Here's your IT support dashboard.</p>
        </div>

        <DashboardDateFilter
          selectedPreset={selectedPreset}
          customStartDate={customStartDate}
          customEndDate={customEndDate}
          customDateError={customDateError}
          todayYMD={todayYMD}
          isFetching={isFetchingCustomerAdmin}
          onPresetChange={handlePresetChange}
          onCustomStartChange={(val) => {
            setCustomStartDate(val);
            setCustomDateError(null);
          }}
          onCustomEndChange={(val) => {
            setCustomEndDate(val);
            setCustomDateError(null);
          }}
          onApplyCustom={handleApplyCustomDateRange}
        />
      </div>

      {/* 2. KPI Cards (5 cards) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 sm:gap-3">
        <KpiTile
          label="Active Incidents"
          value={openCount}
          delta={{ direction: "neutral", value: "Active Backlog", status: "neutral" }}
          sparklineData={customerAdminSparklines.active_incidents}
        // onClick={() => navigate(resolveTenantHref("/incidents?status=active", user))}
        />
        <KpiTile
          label="Critical (P1)"
          value={criticalCount}
          delta={{ direction: criticalCount > 0 ? "up" : "down", value: "P1 Incidents", status: criticalCount > 0 ? "danger" : "success" }}
          sparklineData={customerAdminSparklines.critical_p1}
        // onClick={() => navigate(resolveTenantHref("/incidents?status=active&priority=P1", user))}
        />
        <KpiTile
          label="Response SLA"
          value={respBreachedCount}
          delta={{ direction: respBreachedCount > 0 ? "up" : "down", value: "Breached", status: respBreachedCount > 0 ? "danger" : "success" }}
          sparklineData={customerAdminSparklines.response_sla}
        // onClick={() => navigate(resolveTenantHref("/incidents?status=active&response_sla=breached", user))}
        />
        <KpiTile
          label="Resolution SLA"
          value={resBreachedCount}
          delta={{ direction: resBreachedCount > 0 ? "up" : "down", value: "Breached", status: resBreachedCount > 0 ? "danger" : "success" }}
          sparklineData={customerAdminSparklines.resolution_sla}
        // onClick={() => navigate(resolveTenantHref("/incidents?status=active&resolution_sla=breached", user))}
        />
        <KpiTile
          label="Active Staff"
          value={activeStaffCount}
          delta={{ direction: "neutral", value: "Engineers & Admins", status: "neutral" }}
          sparklineData={customerAdminSparklines.active_staff}
        // onClick={() => navigate(resolveTenantHref("/users", user))}
        />
      </div>


      {/* 3. Panel Row 1: Incident Volume Trend, Tickets by Priority, SLA Performance */}
      <div className="panel-row-3">
        {/* Trend – 8-in-1 UniversalChart */}
        <UniversalChart
          title="Incident Volume Trend"
          subtitle={`Period: ${activeRangeLabel}`}
          defaultType="line"
          data={trend7Days}
          categoryKey="label"
          note={
            <div className="trend-note" style={{ fontSize: "10.5px", color: "#64748B" }}>
              {openCount} active incidents · {resolvedCount} resolved
            </div>
          }
        />

        {/* Priority Donut – 8-in-1 UniversalChart */}
        <UniversalChart
          title="Incidents by Priority"
          subtitle={`Total ${activeIncidents.length}`}
          defaultType="doughnut"
          totalValue={activeIncidents.length}
          totalLabel="incidents"
          data={[
            { name: "P1 – Critical", value: priorityCounts.p1, color: CHART_TOKENS.ord1 },
            { name: "P2 – High", value: priorityCounts.p2, color: CHART_TOKENS.ord2 },
            { name: "P3 – Medium", value: priorityCounts.p3, color: CHART_TOKENS.ord3 },
            { name: "P4 – Low", value: priorityCounts.p4, color: CHART_TOKENS.ord4 },
          ]}
          note={
            <div className="mt-auto flex items-center justify-between text-[11px] text-slate-500 font-medium">
              <span>P1 Critical share: <b className="text-rose-600 font-bold">{activeIncidents.length > 0 ? Math.round((priorityCounts.p1 / activeIncidents.length) * 100) : 0}%</b></span>
              <span className="text-slate-400">Total {activeIncidents.length} incidents</span>
            </div>
          }
        />

        {/* SLA Performance – 8-in-1 UniversalChart */}
        <UniversalChart
          title="SLA Performance"
          subtitle="Target ≥95%"
          defaultType="doughnut"
          slaData={{
            responseRate: responseSlaRate,
            resolutionRate: resolutionSlaRate,
            responseMet: responseMetCount,
            respBreached: respBreachedCount,
            resolutionMet: resolutionMetCount,
            resolBreached: resBreachedCount,
            total: activeIncidents.length,
            target: 95,
          }}
          note={
            <div className="flex items-center text-[11px] text-slate-500 font-medium">
              <span>{resolutionMetCount} Met · {slaAtRiskCount} At Risk · {resBreachedCount} Breached</span>
            </div>
          }
          customDoughnutRender={
            <div className="gauge-row my-auto w-full flex items-center justify-around" style={{ overflow: "visible" }}>
              {/* Response SLA Gauge */}
              <div className="sla-gauge-wrapper">
                <div className="gauge" style={{ background: `conic-gradient(var(--low) 0% ${responseSlaRate}%, var(--surface-sunk) ${responseSlaRate}% 100%)` }}>
                  <div className="hole">{responseSlaRate}%</div>
                </div>
                <div className="gauge-label font-bold">Response</div>
                <div className="sla-dark-tooltip">
                  <div style={{ fontWeight: 700, color: "#FFFFFF", fontSize: "12px", borderBottom: "1px solid rgba(255,255,255,0.12)", paddingBottom: "4px", marginBottom: "4px", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <span>Response SLA</span>
                    <span style={{ color: responseSlaRate >= 95 ? "#047857" : "#B91C1C", fontWeight: 800 }}>{responseSlaRate}%</span>
                  </div>
                  <div style={{ display: "flex", justifyContent: "space-between", color: "#94A3B8", fontSize: "11px", margin: "2px 0" }}><span>Target:</span><span style={{ color: "#E2E8F0", fontWeight: 600 }}>≥95%</span></div>
                  <div style={{ display: "flex", justifyContent: "space-between", color: "#34D399", fontSize: "11px", margin: "2px 0" }}>
                    <span style={{ display: "flex", alignItems: "center", gap: "6px" }}><span style={{ width: "6px", height: "6px", borderRadius: "50%", backgroundColor: "#34D399", display: "inline-block" }}></span>SLA Met:</span>
                    <span style={{ fontWeight: 700 }}>{responseMetCount.toLocaleString()}</span>
                  </div>
                  <div style={{ display: "flex", justifyContent: "space-between", color: "#F87171", fontSize: "11px", margin: "2px 0" }}>
                    <span style={{ display: "flex", alignItems: "center", gap: "6px" }}><span style={{ width: "6px", height: "6px", borderRadius: "50%", backgroundColor: "#F87171", display: "inline-block" }}></span>SLA Breached:</span>
                    <span style={{ fontWeight: 700 }}>{respBreachedCount.toLocaleString()}</span>
                  </div>
                  <div style={{ borderTop: "1px solid rgba(255,255,255,0.08)", paddingTop: "4px", marginTop: "4px", fontSize: "10.5px", color: "#94A3B8", display: "flex", justifyContent: "space-between" }}>
                    <span>Total Tracked:</span><span style={{ color: "#CBD5E1", fontWeight: 600 }}>{scopedIncidents.length.toLocaleString()}</span>
                  </div>
                </div>
              </div>

              {/* Resolution SLA Gauge */}
              <div className="sla-gauge-wrapper">
                <div className="gauge" style={{ background: `conic-gradient(var(--accent) 0% ${resolutionSlaRate}%, var(--surface-sunk) ${resolutionSlaRate}% 100%)` }}>
                  <div className="hole">{resolutionSlaRate}%</div>
                </div>
                <div className="gauge-label font-bold">Resolution</div>
                <div className="sla-dark-tooltip">
                  <div style={{ fontWeight: 700, color: "#FFFFFF", fontSize: "12px", borderBottom: "1px solid rgba(255,255,255,0.12)", paddingBottom: "4px", marginBottom: "4px", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <span>Resolution SLA</span>
                    <span style={{ color: resolutionSlaRate >= 95 ? "#34D399" : "#F87171", fontWeight: 800 }}>{resolutionSlaRate}%</span>
                  </div>
                  <div style={{ display: "flex", justifyContent: "space-between", color: "#94A3B8", fontSize: "11px", margin: "2px 0" }}><span>Target:</span><span style={{ color: "#E2E8F0", fontWeight: 600 }}>≥95%</span></div>
                  <div style={{ display: "flex", justifyContent: "space-between", color: "#34D399", fontSize: "11px", margin: "2px 0" }}>
                    <span style={{ display: "flex", alignItems: "center", gap: "6px" }}><span style={{ width: "6px", height: "6px", borderRadius: "50%", backgroundColor: "#34D399", display: "inline-block" }}></span>SLA Met:</span>
                    <span style={{ fontWeight: 700 }}>{resolutionMetCount.toLocaleString()}</span>
                  </div>
                  {slaAtRiskCount > 0 && (
                    <div style={{ display: "flex", justifyContent: "space-between", color: "#5CBFED", fontSize: "11px", margin: "2px 0" }}>
                      <span style={{ display: "flex", alignItems: "center", gap: "6px" }}><span style={{ width: "6px", height: "6px", borderRadius: "50%", backgroundColor: "#5CBFED", display: "inline-block" }}></span>At Risk (&lt;30m):</span>
                      <span style={{ fontWeight: 700 }}>{slaAtRiskCount.toLocaleString()}</span>
                    </div>
                  )}
                  <div style={{ display: "flex", justifyContent: "space-between", color: "#F87171", fontSize: "11px", margin: "2px 0" }}>
                    <span style={{ display: "flex", alignItems: "center", gap: "6px" }}><span style={{ width: "6px", height: "6px", borderRadius: "50%", backgroundColor: "#F87171", display: "inline-block" }}></span>SLA Breached:</span>
                    <span style={{ fontWeight: 700 }}>{resBreachedCount.toLocaleString()}</span>
                  </div>
                  <div style={{ borderTop: "1px solid rgba(255,255,255,0.08)", paddingTop: "4px", marginTop: "4px", fontSize: "10.5px", color: "#94A3B8", display: "flex", justifyContent: "space-between" }}>
                    <span>Total Tracked:</span><span style={{ color: "#CBD5E1", fontWeight: 600 }}>{scopedIncidents.length.toLocaleString()}</span>
                  </div>
                </div>
              </div>
            </div>
          }
        />
      </div>

      {/* 4. Panel Row 2: My Recent Tickets & Tickets by Category */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5 mb-3.5">
        <div className="panel lg:col-span-7 xl:col-span-8">
          <div className="panel-head">
            <h3 className="truncate">My Recent Incidents</h3>
            <button
              onClick={() => navigate(resolveTenantHref("/incidents?status=active", user))}
              className="text-xs font-bold text-[#1F6FEB] hover:underline cursor-pointer bg-transparent border-none p-0 shrink-0"
            >
              View all →
            </button>
          </div>
          <div className="panel-body" style={{ padding: "0 0 6px" }}>
            <div className="w-full overflow-x-auto scrollbar-thin">
              <table className="data-table" style={{ tableLayout: "fixed", width: "100%", minWidth: "720px" }}>
                <thead>
                  <tr>
                    <th style={{ width: "95px", whiteSpace: "nowrap" }}>#</th>
                    <th style={{ minWidth: "160px", whiteSpace: "nowrap" }}>Subject</th>
                    <th style={{ width: "115px", overflow: "visible", whiteSpace: "nowrap" }}>Status</th>
                    <th style={{ width: "115px", overflow: "visible", whiteSpace: "nowrap" }}>Priority</th>
                    <th style={{ width: "135px", whiteSpace: "nowrap" }}>Category</th>
                    <th style={{ width: "85px", whiteSpace: "nowrap" }}>Created</th>
                  </tr>
                </thead>
                <tbody>
                  {recentIncidents.length === 0 ? (
                    <tr>
                      <td colSpan={6} style={{ textAlign: "center", color: "var(--text-3)", padding: "28px" }}>
                        No recent incidents found
                      </td>
                    </tr>
                  ) : (
                    recentIncidents.map((inc: any) => (
                      <tr
                        key={inc.id}
                        onClick={() => navigate(`/incidents/${inc.id}`)}
                        className="cursor-pointer"
                      >
                        <td className="link num" style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          #{inc.ticket_number || inc.id?.slice(0, 8)}
                        </td>
                        <td style={{ fontWeight: 600, color: "var(--text)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={inc.title || ""}>
                          {inc.title || "—"}
                        </td>
                        <td style={{ overflow: "visible", whiteSpace: "nowrap" }}>
                          <StatusBadge status={inc.status} />
                        </td>
                        <td style={{ overflow: "visible", whiteSpace: "nowrap" }}>
                          <PriorityBadge priority={inc.priority} />
                        </td>
                        <td style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={inc.category_name || inc.category || "General"}>
                          {inc.category_name || inc.category || "General"}
                        </td>
                        <td style={{ color: "var(--text-3)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          {formatIncidentDate(inc.created_at)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        <div className="lg:col-span-5 xl:col-span-4">
          <UniversalChart
            title="Incidents by Category"
            subtitle={`Total ${activeIncidents.length}`}
            defaultType="doughnut"
            totalValue={activeIncidents.length}
            totalLabel="incidents"
            data={topCategoriesData}
            headerAction={
              <button
                onClick={() => navigate(resolveTenantHref("/incidents?status=active", user))}
                className="text-xs font-bold text-[#1F6FEB] hover:underline cursor-pointer bg-transparent border-none p-0 shrink-0"
              >
                View all →
              </button>
            }
          />
        </div>
      </div>

      {isCreateModalOpen && (
        <CreateIncidentModal isOpen={isCreateModalOpen} onClose={() => setIsCreateModalOpen(false)} />
      )}
    </div>
  );
}

