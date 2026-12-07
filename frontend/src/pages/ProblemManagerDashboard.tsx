import React, { useState, useMemo, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import {
  AlertTriangle,
  FileSearch,
  BookOpen,
  Wrench,
  CheckCircle2,
  Clock,
  ChevronRight,
  PlusCircle,
  ArrowRight,
  ShieldAlert,
  ShieldCheck,
  Activity,
  Building2,
  AlertCircle,
  FileCheck,
  User,
  Users,
  Eye,
  Check,
  XCircle,
  TrendingUp,
  RotateCcw,
  Calendar,
} from "lucide-react";
import {
  useProblems,
  useProblemInvestigationRequests,
  useWorkaroundApprovalQueue,
  type Problem,
  type ProblemInvestigationRequest,
} from "../hooks/useProblems";
import { useAuthStore } from "../store/authStore";
import { CreateProblemModal } from "../components/problem/CreateProblemModal";
import { formatISTShort } from "../utils/dateUtils";
import { KpiTile } from "../components/charts";
import { getUserTierInfo } from "../utils/roleUtils";
import { resolveTenantHref } from "../utils/tenantUtils";
import {
  DashboardDateFilter,
  useGlobalDateFilter,
  buildRangeCountSparkline,
  isWithinDateRange,
  type DateRangePreset,
} from "../components/DashboardDateFilter";

// ─── Range-Aware Sparkline Generator (Real Data Driven) ──────────────────────
function generateRangeSparkline(
  items: { created_at?: string; updated_at?: string }[],
  dateRange: DateRangePreset,
  startDate: string,
  endDate: string
): number[] {
  const buckets = buildRangeCountSparkline(items, dateRange, startDate, endDate);
  if (buckets.every((v) => v === 0) && items.length > 0) {
    return buckets.map(() => items.length);
  }
  return buckets;
}

// ─── Main Problem Manager Dashboard Component ─────────────────────────────────
export function ProblemManagerDashboard() {
  const navigate = useNavigate();
  const { user } = useAuthStore();
  const isMspUser = !user?.customer_id;
  const tierInfo = getUserTierInfo(user);
  const isDualRole = (tierInfo.isProblemManager || tierInfo.isAdmin) && tierInfo.isProblemAgent;

  // Role Protection: Redirect pure Problem Agents to dedicated Problem Agent workspace
  useEffect(() => {
    if (!tierInfo.isProblemManager && !tierInfo.isAdmin && tierInfo.isProblemAgent) {
      navigate(resolveTenantHref("/problem-agent/dashboard", user), { replace: true });
    }
  }, [tierInfo, user, navigate]);

  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);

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

  // Listen for global create problem event from sidebar
  useEffect(() => {
    const handleOpenModal = () => setIsCreateModalOpen(true);
    window.addEventListener("open-create-problem-modal", handleOpenModal);
    return () => window.removeEventListener("open-create-problem-modal", handleOpenModal);
  }, []);

  // Live queries across active tenant scope filtered by Global Date Range
  const { data: problemsData, isFetching: isFetchingProblems } = useProblems({
    page: 1,
    size: 200,
    created_from: appliedFilter.startDate,
    created_to: appliedFilter.endDate,
    sort_by: "created_at",
    sort_order: "desc",
  });

  const { data: rawPirRequests = [], isFetching: isFetchingPir } = useProblemInvestigationRequests();
  const { data: workaroundQueueData, isFetching: isFetchingWorkaround } = useWorkaroundApprovalQueue();

  const isFetchingPMDashboard = isFetchingProblems || isFetchingPir || isFetchingWorkaround;

  const pirRequests = useMemo(() => {
    return (rawPirRequests || []).filter((r: any) =>
      isWithinDateRange(r.created_at || r.updated_at, appliedFilter.startDate, appliedFilter.endDate)
    );
  }, [rawPirRequests, appliedFilter]);

  const workaroundApprovalQueue = useMemo(() => {
    const raw = Array.isArray(workaroundQueueData)
      ? workaroundQueueData
      : workaroundQueueData?.items || [];
    return raw.filter((item: any) =>
      isWithinDateRange(item.created_at || item.updated_at, appliedFilter.startDate, appliedFilter.endDate)
    );
  }, [workaroundQueueData, appliedFilter]);

  const allProblems = problemsData?.items || [];
  const filteredProblems = allProblems;

  // Metrics Calculation (Real Data Driven from Filtered Scope)
  const totalProblemsCount = filteredProblems.length;

  const pendingPirList = useMemo(() => {
    return pirRequests.filter((r) =>
      ["Submitted", "Pending Review", "Under Review", "More Information Required", "Resubmitted"].includes(r.status)
    );
  }, [pirRequests]);

  const underInvestigationList = useMemo(() => {
    return filteredProblems.filter((p) =>
      ["New", "Assess", "In Progress"].includes(p.status)
    );
  }, [filteredProblems]);

  const rcaReviewQueueList = useMemo(() => {
    return filteredProblems.filter(
      (p) =>
        p.rca_status === "Submitted for Review" ||
        (p.status === "RCA" && !p.rca_approved_at && p.root_cause)
    );
  }, [filteredProblems]);

  const knownErrorsList = useMemo(() => {
    return filteredProblems.filter((p) => p.is_known_error || p.status === "Known Error");
  }, [filteredProblems]);

  const fixesAwaitingVerificationList = useMemo(() => {
    return filteredProblems.filter(
      (p) =>
        p.fix_status === "Implemented" &&
        p.status !== "Resolved" &&
        p.status !== "Closed"
    );
  }, [filteredProblems]);

  // Range-aware sparkline metrics computed from live records
  const sparklines = useMemo(() => {
    const { dateRange, startDate, endDate } = appliedFilter;
    return {
      active_problems: generateRangeSparkline(filteredProblems, dateRange, startDate, endDate),
      pending_pirs: generateRangeSparkline(pendingPirList, dateRange, startDate, endDate),
      in_investigation: generateRangeSparkline(underInvestigationList, dateRange, startDate, endDate),
      rca_review: generateRangeSparkline(rcaReviewQueueList, dateRange, startDate, endDate),
      known_errors: generateRangeSparkline(knownErrorsList, dateRange, startDate, endDate),
      fix_signoff: generateRangeSparkline(fixesAwaitingVerificationList, dateRange, startDate, endDate),
    };
  }, [filteredProblems, pendingPirList, underInvestigationList, rcaReviewQueueList, knownErrorsList, fixesAwaitingVerificationList, appliedFilter]);

  // Critical & High Priority Problems (P1 / P2)
  const criticalProblems = useMemo(() => {
    return filteredProblems
      .filter(
        (p) =>
          (p.priority?.includes("1") ||
            p.priority?.includes("Critical") ||
            p.priority?.includes("2") ||
            p.priority?.includes("High")) &&
          p.status !== "Closed" &&
          p.status !== "Resolved"
      )
      .slice(0, 6);
  }, [filteredProblems]);

  const [actionFilter, setActionFilter] = useState<"ALL" | "WORKAROUND" | "PIR" | "FIX">("ALL");

  // Unified Pending Manager Actions Queue
  interface PendingActionItem {
    id: string;
    type: "PIR REVIEW" | "WORKAROUND REVIEW" | "VERIFY FIX";
    badgeClass: string;
    indicatorDot: string;
    number: string;
    title: string;
    submittedBy: string;
    customer: string;
    priority: string;
    date: string;
    actionLabel: string;
    actionButtonClass: string;
    onAction: () => void;
  }

  const allPendingActions = useMemo(() => {
    const list: PendingActionItem[] = [];

    // 1. Workaround Governance Queue
    workaroundApprovalQueue.forEach((p) => {
      list.push({
        id: `wa-${p.id}`,
        type: "WORKAROUND REVIEW",
        badgeClass: "bg-slate-100 text-slate-800 border-slate-200",
        indicatorDot: "bg-slate-600",
        number: p.problem_number,
        title: p.workaround_title || p.title,
        submittedBy: p.workaround_submitted_by_name || p.assigned_to_name || "Problem Agent",
        customer: p.customer_name || "MSP Internal",
        priority: p.priority || "P3 - Moderate",
        date: p.workaround_submitted_at || p.updated_at || p.created_at,
        actionLabel: "Review Workaround",
        actionButtonClass: "bg-[#0B3D91] hover:bg-[#1F6FEB] text-white",
        onAction: () => navigate(resolveTenantHref(`/problems/${p.id}?tab=workaround`, user)),
      });
    });

    // 4. Pending Investigation Requests (PIRs)
    pendingPirList.forEach((r) => {
      list.push({
        id: `pir-${r.id}`,
        type: "PIR REVIEW",
        badgeClass: "bg-amber-50 text-amber-800 border-amber-200",
        indicatorDot: "bg-[#D97706]",
        number: r.request_number,
        title: r.title,
        submittedBy: r.requested_by_name || "Service Desk Agent",
        customer: r.customer_name || "MSP Internal",
        priority: r.priority || "P3 - Moderate",
        date: r.created_at,
        actionLabel: "Review Request",
        actionButtonClass: "bg-[#0B3D91] hover:bg-[#1F6FEB] text-white",
        onAction: () => navigate(resolveTenantHref(`/problems/requests?request_id=${r.id}`, user)),
      });
    });

    // 5. Fixes Awaiting Verification
    fixesAwaitingVerificationList.forEach((p) => {
      list.push({
        id: `fix-${p.id}`,
        type: "VERIFY FIX",
        badgeClass: "bg-emerald-50 text-emerald-800 border-emerald-200",
        indicatorDot: "bg-[#16A34A]",
        number: p.problem_number,
        title: p.title,
        submittedBy: p.assigned_to_name || "Implementation Team",
        customer: p.customer_name || "MSP Internal",
        priority: p.priority || "P2 - High",
        date: p.updated_at || p.created_at,
        actionLabel: "Verify Fix",
        actionButtonClass: "bg-[#16A34A] hover:bg-emerald-700 text-white",
        onAction: () => navigate(resolveTenantHref(`/problems/${p.id}`, user)),
      });
    });

    // Sort: P1 first, then P2, then most recent date
    return list.sort((a, b) => {
      const getPrioWeight = (p: string) =>
        p.includes("1") || p.includes("Critical")
          ? 3
          : p.includes("2") || p.includes("High")
            ? 2
            : 1;
      const diff = getPrioWeight(b.priority) - getPrioWeight(a.priority);
      if (diff !== 0) return diff;
      return new Date(b.date).getTime() - new Date(a.date).getTime();
    });
  }, [workaroundApprovalQueue, pendingPirList, fixesAwaitingVerificationList, navigate]);

  const filteredPendingActions = useMemo(() => {
    if (actionFilter === "ALL") return allPendingActions;
    if (actionFilter === "WORKAROUND") return allPendingActions.filter((a) => a.type === "WORKAROUND REVIEW");
    if (actionFilter === "PIR") return allPendingActions.filter((a) => a.type === "PIR REVIEW");
    if (actionFilter === "FIX") return allPendingActions.filter((a) => a.type === "VERIFY FIX");
    return allPendingActions;
  }, [allPendingActions, actionFilter]);

  // Lifecycle breakdown data
  const lifecycleCounts = useMemo(() => {
    const counts = {
      New: 0,
      "Under Investigation": 0,
      "Root Cause Identified": 0,
      "Fix in Progress": 0,
      Resolved: 0,
      Closed: 0,
    };
    filteredProblems.forEach((p) => {
      if (p.status === "New") counts["New"]++;
      else if (["Assess", "In Progress"].includes(p.status)) counts["Under Investigation"]++;
      else if (p.status === "RCA") counts["Root Cause Identified"]++;
      else if (p.status === "Fix in Progress" || p.status === "Known Error") counts["Fix in Progress"]++;
      else if (p.status === "Resolved" || p.status === "Completed") counts["Resolved"]++;
      else if (p.status === "Closed") counts["Closed"]++;
      else counts["New"]++;
    });
    return counts;
  }, [filteredProblems]);

  const lifecycleStages = [
    { name: "New", key: "New" as const, color: "#64748B", filter: "New" },
    { name: "Under Investigation", key: "Under Investigation" as const, color: "#0284C7", filter: "Assess" },
    { name: "Root Cause Identified", key: "Root Cause Identified" as const, color: "#4F46E5", filter: "RCA" },
    { name: "Fix in Progress", key: "Fix in Progress" as const, color: "#D97706", filter: "Fix in Progress" },
    { name: "Resolved", key: "Resolved" as const, color: "#16A34A", filter: "Resolved" },
    { name: "Closed", key: "Closed" as const, color: "#94A3B8", filter: "Closed" },
  ];

  // Synthesize Recent Problem Activities from real loaded records
  interface RecentActivityItem {
    id: string;
    type: string;
    title: string;
    description: string;
    by: string;
    date: string;
    problemId?: string;
    problemNumber?: string;
    icon: React.ComponentType<{ className?: string }>;
    iconBg: string;
    iconColor: string;
  }

  const recentActivities = useMemo(() => {
    const activities: RecentActivityItem[] = [];

    // Problem creations & milestones
    allProblems.forEach((p) => {
      if (p.created_at) {
        activities.push({
          id: `created-${p.id}`,
          type: "Problem Created",
          title: `Problem ${p.problem_number} registered`,
          description: p.title,
          by: p.created_by_name || "System",
          date: p.created_at,
          problemId: p.id,
          problemNumber: p.problem_number,
          icon: PlusCircle,
          iconBg: "bg-blue-50",
          iconColor: "text-[#1F6FEB]",
        });
      }

      if (p.rca_approved_at) {
        activities.push({
          id: `rca-${p.id}`,
          type: "RCA Approved",
          title: `RCA signed off for ${p.problem_number}`,
          description: p.root_cause || "Root cause verified and signed off by Problem Manager",
          by: "Problem Manager",
          date: p.rca_approved_at,
          problemId: p.id,
          problemNumber: p.problem_number,
          icon: FileCheck,
          iconBg: "bg-indigo-50",
          iconColor: "text-indigo-600",
        });
      }

      if (p.is_known_error) {
        activities.push({
          id: `kedb-${p.id}`,
          type: "Known Error Published",
          title: `KEDB article published for ${p.problem_number}`,
          description: p.workaround ? `Workaround: ${p.workaround.slice(0, 80)}...` : "Known error documented with workaround",
          by: p.assigned_to_name || "Problem Manager",
          date: p.updated_at || p.created_at,
          problemId: p.id,
          problemNumber: p.problem_number,
          icon: BookOpen,
          iconBg: "bg-emerald-50",
          iconColor: "text-[#16A34A]",
        });
      }

      if (p.fix_status === "Implemented") {
        activities.push({
          id: `fix-${p.id}`,
          type: "Fix Implemented",
          title: `Permanent fix deployed for ${p.problem_number}`,
          description: p.solution ? `Remediation: ${p.solution.slice(0, 80)}...` : "Fix implemented; verification pending",
          by: p.assigned_to_name || "Engineering Team",
          date: p.updated_at || p.created_at,
          problemId: p.id,
          problemNumber: p.problem_number,
          icon: Wrench,
          iconBg: "bg-amber-50",
          iconColor: "text-[#D97706]",
        });
      }

      if (p.status === "Resolved" || p.status === "Completed") {
        activities.push({
          id: `resolved-${p.id}`,
          type: "Problem Resolved",
          title: `${p.problem_number} marked resolved`,
          description: "Permanent verification complete; root cause eradicated",
          by: "Problem Manager",
          date: p.updated_at || p.created_at,
          problemId: p.id,
          problemNumber: p.problem_number,
          icon: CheckCircle2,
          iconBg: "bg-emerald-50",
          iconColor: "text-[#16A34A]",
        });
      }
    });

    // PIR submissions
    pirRequests.forEach((r) => {
      activities.push({
        id: `pir-req-${r.id}`,
        type: "Investigation Requested",
        title: `PIR ${r.request_number} submitted`,
        description: r.title,
        by: r.requested_by_name || "Service Desk Agent",
        date: r.created_at,
        icon: FileSearch,
        iconBg: "bg-amber-50",
        iconColor: "text-[#D97706]",
      });
    });

    // Sort by timestamp descending and take top 8
    return activities
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
      .slice(0, 8);
  }, [allProblems, pirRequests]);

  const getPriorityBadgeClass = (priority?: string) => {
    const p = String(priority || "");
    if (p.includes("Critical") || p.includes("1"))
      return "bg-rose-50 text-rose-700 border-rose-200 font-bold";
    if (p.includes("High") || p.includes("2"))
      return "bg-orange-50 text-orange-700 border-orange-200 font-bold";
    if (p.includes("Moderate") || p.includes("3") || p.includes("Medium"))
      return "bg-amber-50 text-amber-700 border-amber-200 font-semibold";
    return "bg-slate-50 text-slate-600 border-slate-200 font-medium";
  };

  const getStatusBadgeClass = (status?: string) => {
    switch (status) {
      case "New":
        return "bg-slate-100 text-slate-700 border-slate-200";
      case "Assess":
        return "bg-blue-50 text-blue-700 border-blue-200";
      case "RCA":
      case "In Progress":
        return "bg-indigo-50 text-indigo-700 border-indigo-200";
      case "Fix in Progress":
        return "bg-amber-50 text-amber-700 border-amber-200";
      case "Known Error":
        return "bg-amber-100 text-amber-900 border-amber-300";
      case "Completed":
      case "Resolved":
        return "bg-emerald-50 text-emerald-700 border-emerald-200";
      case "Closed":
        return "bg-slate-100 text-slate-500 border-slate-200";
      case "Cancelled":
        return "bg-rose-50 text-rose-700 border-rose-200";
      default:
        return "bg-slate-100 text-slate-700 border-slate-200";
    }
  };

  return (
    <div id="problem-command-center" className="w-full flex flex-col gap-4 pb-12 min-w-0 select-none">
      {/* ── 1. Dashboard Header & Global Actions ── */}
      <div className="flex flex-wrap items-center justify-between gap-4 bg-white p-5 rounded-lg border border-[#E2E8F0] shadow-2xs">
        <div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="text-xl sm:text-2xl font-black text-[#111827] tracking-tight font-['Wix_Madefor_Display',sans-serif]">
              Problem Management Command Center
            </h1>
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 text-xs font-bold bg-[#EEF6FD] text-[#0B3D91] rounded-lg border border-[#CFE3F6]">
              <ShieldCheck className="w-3.5 h-3.5 text-[#1F6FEB]" />
              Problem Manager
            </span>
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 text-xs font-medium bg-slate-100 text-[#64748B] rounded-lg border border-slate-200">
              <Building2 className="w-3.5 h-3.5 text-[#64748B]" />
              {isMspUser ? "MSP Enterprise Scope" : user?.customer_name || "Customer Context"}
            </span>
          </div>
          <p className="text-xs text-[#64748B] mt-1 font-normal">
            Manage investigations, root causes, known errors and permanent fixes.
          </p>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap justify-end">
          <DashboardDateFilter
            selectedPreset={selectedPreset}
            customStartDate={customStartDate}
            customEndDate={customEndDate}
            customDateError={customDateError}
            todayYMD={todayYMD}
            isFetching={isFetchingPMDashboard}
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
          {isDualRole && (
            <button
              type="button"
              onClick={() => navigate(resolveTenantHref("/problem-agent/dashboard", user))}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-bold text-[#0B3D91] bg-sky-50 hover:bg-sky-100 border border-sky-200 rounded-lg shadow-2xs transition active:scale-[0.98] cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5 text-[#1F6FEB]" />
              <span>Switch to Problem Agent Workspace</span>
            </button>
          )}
        </div>
      </div>

      {/* ── 2. KPI Cards Row (MSP Dashboard KpiTile Style) ── */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6 gap-3 w-full min-w-0">
        <KpiTile
          label="ACTIVE PROBLEMS"
          value={totalProblemsCount}
          delta={{ direction: "neutral", value: "Registered Backlog", status: "neutral" }}
          sparklineData={sparklines.active_problems}
        // onClick={() => navigate(resolveTenantHref("/problems", user))}
        />

        <KpiTile
          label="PIR REQUESTS"
          value={pendingPirList.length}
          delta={{
            direction: pendingPirList.length > 0 ? "up" : "down",
            value: pendingPirList.length > 0 ? "Incident Reviews Pending" : "Queue Clear",
            status: pendingPirList.length > 0 ? "warning" : "success",
          }}
          sparklineData={sparklines.pending_pirs}
        // onClick={() => navigate(resolveTenantHref("/problems/requests", user))}
        />

        <KpiTile
          label="IN INVESTIGATION"
          value={underInvestigationList.length}
          delta={{ direction: "neutral", value: "Active Diagnosis", status: "neutral" }}
          sparklineData={sparklines.in_investigation}
        // onClick={() => navigate(resolveTenantHref("/problems?view=investigation", user))}
        />

        <KpiTile
          label="ACTIVE RCA"
          value={rcaReviewQueueList.length}
          delta={{
            direction: "neutral",
            value: "Diagnosis in Progress",
            status: "neutral",
          }}
          sparklineData={sparklines.rca_review}
        // onClick={() => navigate(resolveTenantHref("/problems?view=rca", user))}
        />

        <KpiTile
          label="KNOWN ERRORS"
          value={knownErrorsList.length}
          delta={{ direction: "neutral", value: "Published KEDB", status: "success" }}
          sparklineData={sparklines.known_errors}
        // onClick={() => navigate(resolveTenantHref("/problems/known-errors", user))}
        />

        <KpiTile
          label="FIX SIGN-OFF"
          value={fixesAwaitingVerificationList.length}
          delta={{
            direction: fixesAwaitingVerificationList.length > 0 ? "up" : "down",
            value: fixesAwaitingVerificationList.length > 0 ? "Pending Verification" : "All Verified",
            status: fixesAwaitingVerificationList.length > 0 ? "warning" : "success",
          }}
          sparklineData={sparklines.fix_signoff}
        // onClick={() => navigate(resolveTenantHref("/problems/fixes", user))}
        />
      </div>

      {/* ── 3. Section A: My Pending Actions (Enterprise Task Queue) ── */}
      <div className="bg-white rounded-lg border border-[#E2E8F0] shadow-2xs overflow-hidden">
        <div className="px-5 py-4 border-b border-[#E2E8F0] flex items-center justify-between">
          <div>
            <h2 className="text-base font-black text-[#111827] flex items-center gap-2 font-['Wix_Madefor_Display',sans-serif]">
              <AlertCircle className="w-4.5 h-4.5 text-[#D97706]" />
              My Pending Actions
            </h2>
            <p className="text-xs text-[#64748B] mt-0.5 font-normal">
              Items requiring your review, approval or verification.
            </p>
          </div>
          <span
            className={`px-3 py-1 text-xs font-bold rounded-lg border ${allPendingActions.length > 0
              ? "bg-amber-50 text-amber-800 border-amber-200"
              : "bg-emerald-50 text-emerald-800 border-emerald-200"
              }`}
          >
            {allPendingActions.length} Actions Required
          </span>
        </div>

        {/* Filter Pills */}
        <div className="px-5 py-2.5 bg-slate-50/70 border-b border-slate-100 flex items-center gap-2 overflow-x-auto text-xs">
          {[
            { key: "ALL", label: "All Actions", count: allPendingActions.length },
            { key: "PIR", label: "PIR Requests", count: pendingPirList.length },
            { key: "WORKAROUND", label: "Workarounds", count: workaroundApprovalQueue.length },
            { key: "FIX", label: "Fix Verifications", count: fixesAwaitingVerificationList.length },
          ].map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setActionFilter(tab.key as any)}
              className={`px-3 py-1 rounded-md font-bold transition flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${actionFilter === tab.key
                ? "bg-[#0B3D91] text-white shadow-2xs"
                : "bg-white text-slate-600 hover:bg-slate-100 border border-slate-200"
                }`}
            >
              <span>{tab.label}</span>
              <span className={`px-1.5 py-0.2 rounded-lg text-[10px] ${actionFilter === tab.key ? "bg-white/20 text-white" : "bg-slate-100 text-slate-700"
                }`}>
                {tab.count}
              </span>
            </button>
          ))}
        </div>

        <div className="divide-y divide-slate-100 text-xs">
          {filteredPendingActions.length === 0 ? (
            <div className="py-10 px-4 text-center text-[#64748B]">
              <CheckCircle2 className="w-8 h-8 text-[#16A34A] mx-auto mb-2" />
              <p className="text-sm font-bold text-[#111827]">Queue Clear</p>
              <p className="text-xs text-[#64748B] mt-1 max-w-md mx-auto">
                No pending items in this category requiring manager attention.
              </p>
            </div>
          ) : (
            filteredPendingActions.slice(0, 10).map((action) => (
              <div
                key={action.id}
                onClick={action.onAction}
                className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/80 transition-colors cursor-pointer group"
              >
                <div className="flex items-start sm:items-center gap-3.5 min-w-0 flex-1">
                  <span
                    className={`px-2.5 py-1 rounded text-[10.5px] font-extrabold border tracking-wider uppercase whitespace-nowrap shrink-0 ${action.badgeClass}`}
                  >
                    {action.type}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-mono text-xs font-bold text-[#111827]">
                        {action.number}
                      </span>
                      <span className="text-slate-300">•</span>
                      <span className="font-bold text-sm text-[#111827] truncate group-hover:text-[#1F6FEB] transition-colors">
                        {action.title}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 text-xs text-[#64748B] mt-1 flex-wrap">
                      <span>
                        Submitted by{" "}
                        <strong className="font-semibold text-[#111827]">
                          {action.submittedBy}
                        </strong>
                      </span>
                      <span>•</span>
                      <span>
                        Customer:{" "}
                        <strong className="font-semibold text-[#111827]">
                          {action.customer}
                        </strong>
                      </span>
                      <span>•</span>
                      <span
                        className={`px-1.5 py-0.2 rounded text-[10px] font-bold border ${getPriorityBadgeClass(
                          action.priority
                        )}`}
                      >
                        {action.priority}
                      </span>
                      <span>•</span>
                      <span>{formatISTShort(action.date)}</span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      action.onAction();
                    }}
                    className={`px-3.5 py-1.5 text-xs font-bold rounded-lg shadow-2xs transition active:scale-[0.98] cursor-pointer flex items-center gap-1.5 ${action.actionButtonClass}`}
                  >
                    <span>{action.actionLabel}</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {/* ── 4. Two-Column Operational Layout ── */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 w-full">
        {/* Section B: Critical & High Priority Problems (8 Columns on XL) */}
        <div className="lg:col-span-7 xl:col-span-8 bg-white rounded-lg border border-[#E2E8F0] shadow-2xs overflow-hidden flex flex-col justify-between">
          <div>
            <div className="px-5 py-4 border-b border-[#E2E8F0] flex items-center justify-between">
              <div>
                <h2 className="text-base font-black text-[#111827] flex items-center gap-2 font-['Wix_Madefor_Display',sans-serif]">
                  <ShieldAlert className="w-4.5 h-4.5 text-rose-600" />
                  Critical & High Priority Problems
                </h2>
                <p className="text-xs text-[#64748B] mt-0.5 font-normal">
                  Active P1 and P2 problems requiring attention.
                </p>
              </div>
              <button
                type="button"
                onClick={() => navigate(resolveTenantHref("/problems", user))}
                className="text-xs font-bold text-[#1F6FEB] hover:underline flex items-center gap-1 cursor-pointer"
              >
                <span>View All</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {criticalProblems.length === 0 ? (
              <div className="py-12 px-4 text-center text-[#64748B]">
                <ShieldCheck className="w-8 h-8 text-[#16A34A] mx-auto mb-2" />
                <p className="text-sm font-bold text-[#111827]">
                  No critical or high-priority problems
                </p>
                <p className="text-xs text-[#64748B] mt-1 max-w-sm mx-auto">
                  All currently tracked problems are operating below critical threshold.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-[#E2E8F0] text-[#64748B] font-bold uppercase text-[10.5px] tracking-wider">
                      <th className="py-3 px-4">Problem ID</th>
                      <th className="py-3 px-4">Title</th>
                      <th className="py-3 px-4">Priority</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4">Customer</th>
                      <th className="py-3 px-4">Target Date</th>
                      <th className="py-3 px-4 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {criticalProblems.map((p) => (
                      <tr
                        key={p.id}
                        className="hover:bg-slate-50 transition cursor-pointer group"
                        onClick={() => navigate(resolveTenantHref(`/problems/${p.id}`, user))}
                      >
                        <td className="py-3 px-4 font-mono font-bold text-[#1F6FEB] whitespace-nowrap">
                          {p.problem_number}
                        </td>
                        <td className="py-3 px-4 max-w-[220px] truncate font-semibold text-[#111827] group-hover:text-[#1F6FEB] transition-colors">
                          {p.title}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-bold border ${getPriorityBadgeClass(
                              p.priority
                            )}`}
                          >
                            {p.priority}
                          </span>
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-bold border ${getStatusBadgeClass(
                              p.status
                            )}`}
                          >
                            {p.status}
                          </span>
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap text-[#64748B]">
                          {p.customer_name || "MSP Internal"}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap text-[#64748B] text-[11px]">
                          {p.target_date ? formatISTShort(p.target_date) : "—"}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              navigate(resolveTenantHref(`/problems/${p.id}`, user));
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-bold text-[#1F6FEB] hover:bg-blue-50 rounded border border-transparent hover:border-blue-200 transition"
                          >
                            <span>View</span>
                            <ChevronRight className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>

        {/* Section C: Problem Lifecycle Overview (4 Columns on XL) */}
        <div className="lg:col-span-5 xl:col-span-4 bg-white rounded-lg border border-[#E2E8F0] shadow-2xs p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-base font-black text-[#111827] flex items-center gap-2 font-['Wix_Madefor_Display',sans-serif]">
                  <Activity className="w-4.5 h-4.5 text-[#0B3D91]" />
                  Problem Lifecycle Overview
                </h2>
                <p className="text-xs text-[#64748B] mt-0.5 font-normal">
                  Active volume across core lifecycle stages.
                </p>
              </div>
            </div>

            <div className="mt-5 space-y-3">
              {lifecycleStages.map((stage) => {
                const count = lifecycleCounts[stage.key] || 0;
                const percent =
                  totalProblemsCount > 0
                    ? Math.round((count / totalProblemsCount) * 100)
                    : 0;

                return (
                  <div
                    key={stage.name}
                    onClick={() => navigate(resolveTenantHref(`/problems?status=${stage.filter}`, user))}
                    className="p-2 -mx-2 rounded-lg hover:bg-slate-50 transition cursor-pointer group"
                  >
                    <div className="flex items-center justify-between text-xs mb-1.5">
                      <span className="font-semibold text-[#111827] group-hover:text-[#1F6FEB] transition-colors">
                        {stage.name}
                      </span>
                      <span className="font-mono text-[#64748B] font-bold text-[11.5px]">
                        {count} <span className="text-slate-400 font-normal">({percent}%)</span>
                      </span>
                    </div>
                    <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all duration-300"
                        style={{
                          width: `${percent}%`,
                          backgroundColor: stage.color,
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="pt-4 border-t border-[#E2E8F0] mt-4 flex items-center justify-between text-xs text-[#64748B]">
            <span>
              Total Backlog:{" "}
              <strong className="text-[#111827] font-mono font-bold">
                {totalProblemsCount}
              </strong>
            </span>
            <button
              type="button"
              onClick={() => navigate(resolveTenantHref("/problem-reports", user))}
              className="text-[#1F6FEB] font-bold hover:underline flex items-center gap-1 cursor-pointer"
            >
              <span>View Detailed Analytics</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* ── 5. Recent Problem Activities (Real-time Timeline) ── */}
      <div className="bg-white rounded-lg border border-[#E2E8F0] shadow-2xs overflow-hidden">
        <div className="px-5 py-4 border-b border-[#E2E8F0] flex items-center justify-between">
          <div>
            <h2 className="text-base font-black text-[#111827] flex items-center gap-2 font-['Wix_Madefor_Display',sans-serif]">
              <Clock className="w-4.5 h-4.5 text-[#0B3D91]" />
              Recent Problem Activities
            </h2>
            <p className="text-xs text-[#64748B] mt-0.5 font-normal">
              Audit timeline of recent problem lifecycle events and decisions.
            </p>
          </div>
          <span className="text-xs text-[#64748B] font-medium">Live Activity Stream</span>
        </div>

        {recentActivities.length === 0 ? (
          <div className="py-8 px-4 text-center text-[#64748B]">
            <Clock className="w-7 h-7 text-slate-300 mx-auto mb-1.5" />
            <p className="text-xs font-bold text-[#111827]">No recent problem activities recorded</p>
            <p className="text-[11px] text-[#64748B] mt-0.5">
              New problem registrations and milestone transitions will appear here in real-time.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100 text-xs">
            {recentActivities.map((act) => {
              const ActIcon = act.icon;
              return (
                <div
                  key={act.id}
                  onClick={() => {
                    if (act.problemId) navigate(resolveTenantHref(`/problems/${act.problemId}`, user));
                  }}
                  className={`p-3.5 px-5 flex items-center justify-between gap-3 transition-colors ${act.problemId ? "hover:bg-slate-50/80 cursor-pointer group" : ""
                    }`}
                >
                  <div className="flex items-center gap-3.5 min-w-0 flex-1">
                    <div
                      className={`w-7.5 h-7.5 rounded-lg flex items-center justify-center shrink-0 ${act.iconBg} ${act.iconColor}`}
                    >
                      <ActIcon className="w-4 h-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-bold text-[#111827] group-hover:text-[#1F6FEB] transition-colors">
                          {act.title}
                        </span>
                        {act.problemNumber && (
                          <span className="font-mono text-[11px] font-bold text-[#1F6FEB] bg-blue-50 px-1.5 py-0.2 rounded border border-blue-100">
                            {act.problemNumber}
                          </span>
                        )}
                      </div>
                      <p className="text-[11.5px] text-[#64748B] truncate mt-0.5">
                        {act.description}
                      </p>
                    </div>
                  </div>

                  <div className="text-right shrink-0">
                    <div className="text-[11.5px] font-semibold text-[#111827]">
                      {act.by}
                    </div>
                    <div className="text-[10.5px] text-[#64748B] mt-0.5">
                      {formatISTShort(act.date)}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* ── 6. Create Problem Modal ── */}
      <CreateProblemModal
        isOpen={isCreateModalOpen}
        onClose={() => setIsCreateModalOpen(false)}
        onSuccess={(id) => {
          navigate(resolveTenantHref(`/problems/${id}`, user));
        }}
      />
    </div>
  );
}
