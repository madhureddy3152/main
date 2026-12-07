import React, { useState, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import {
  Activity,
  AlertTriangle,
  BookOpen,
  Check,
  CheckCircle2,
  Clock,
  Layers,
  PlusCircle,
  RotateCcw,
  ShieldCheck,
  UserCheck,
  Users,
  Wrench,
  FileSearch,
  FileText,
  Inbox,
  AlertCircle,
  ClipboardList,
} from "lucide-react";
import {
  useProblemAgentDashboardMetrics,
  useMyProblemInvestigations,
  useTeamProblems,
  useProblems,
  type Problem,
} from "../hooks/useProblems";
import { useKnowledgeArticles } from "../hooks/useKnowledgeBase";
import { useAuthStore } from "../store/authStore";
import { getUserTierInfo } from "../utils/roleUtils";
import { resolveTenantHref } from "../utils/tenantUtils";
import { UniversalChart } from "../components/UniversalChart";
import { CHART_TOKENS } from "../lib/chartTheme";
import { KpiTile } from "../components/charts";
import { parseUTC, formatISTShort } from "../utils/dateUtils";
import {
  DashboardDateFilter,
  useGlobalDateFilter,
  buildDateBuckets,
} from "../components/DashboardDateFilter";

// ─── Shared Badges matching Incident Agent Dashboard ──────────────────────────
function PriorityBadge({ priority }: { priority?: string }) {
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

function StatusBadge({ status }: { status?: string }) {
  const s = (status || "New").toLowerCase();
  let tagClass = "tag-new";
  let label = status || "New";

  if (s.includes("assess") || s.includes("in progress") || s.includes("progress")) {
    tagClass = "tag-progress";
    label = status || "Assess";
  } else if (s.includes("rca") || s.includes("investigat")) {
    tagClass = "tag-reopened";
    label = "RCA";
  } else if (s.includes("hold") || s.includes("known error")) {
    tagClass = "tag-hold";
    label = status || "Known Error";
  } else if (s.includes("resolv")) {
    tagClass = "tag-resolved";
    label = "Resolved";
  } else if (s.includes("close")) {
    tagClass = "tag-closed";
    label = "Closed";
  } else if (s.includes("breach")) {
    tagClass = "tag-breached";
    label = "Breached";
  }

  return <span className={`tag ${tagClass}`} style={{ whiteSpace: "nowrap" }}>{label}</span>;
}

// ─── Main Problem Agent Dashboard Component ───────────────────────────────────
export function ProblemAgentDashboard() {
  const user = useAuthStore((s) => s.user);
  const navigate = useNavigate();
  const tierInfo = getUserTierInfo(user);
  const isDualRole = (tierInfo.isProblemManager || tierInfo.isAdmin) && tierInfo.isProblemAgent;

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

  // Queries scoped by Global Date Range Filter
  const { data: metrics, isLoading: isMetricsLoading, isFetching: isFetchingMetrics } =
    useProblemAgentDashboardMetrics(summaryDateParams);
  const { data: myAssignedData, isFetching: isFetchingMyAssigned } = useMyProblemInvestigations({
    page: 1,
    page_size: 100,
    created_from: appliedFilter.startDate,
    created_to: appliedFilter.endDate,
  });
  const { data: teamData, isFetching: isFetchingTeam } = useTeamProblems({
    page: 1,
    page_size: 100,
    created_from: appliedFilter.startDate,
    created_to: appliedFilter.endDate,
  });
  const { data: allProblemsData, isFetching: isFetchingAllProblems } = useProblems({
    page: 1,
    size: 200,
    created_from: appliedFilter.startDate,
    created_to: appliedFilter.endDate,
    sort_by: "created_at",
    sort_order: "desc",
  });
  const { data: kbArticles = [], isLoading: isLoadingArticles } = useKnowledgeArticles();
  const isFetchingPADashboard =
    isFetchingMetrics || isFetchingMyAssigned || isFetchingTeam || isFetchingAllProblems;

  const myAssignedProblems = useMemo(() => myAssignedData?.items || [], [myAssignedData]);
  const teamProblems = useMemo(() => teamData?.items || [], [teamData]);
  const allProblems = useMemo(() => allProblemsData?.items || [], [allProblemsData]);

  // Combined Active Queue
  const myActiveProblems = useMemo(
    () => myAssignedProblems.filter((p) => !["Closed", "Cancelled", "Resolved"].includes(p.status)),
    [myAssignedProblems]
  );

  // Counts
  const myActiveCount = metrics?.my_active_problems ?? myActiveProblems.length;
  const teamCount = metrics?.team_problems ?? (teamData?.total || teamProblems.length);
  const inInvestigationCount = metrics?.in_investigation ?? myActiveProblems.filter((p) => ["Assess", "Under Investigation"].includes(p.status)).length;
  const rcaPendingCount = metrics?.rca_pending ?? myActiveProblems.filter((p) => p.status === "RCA" || (p.rca_status && p.rca_status !== "None")).length;
  const fixInProgressCount = metrics?.fix_in_progress ?? myActiveProblems.filter((p) => ["Fix in Progress", "Fix Verification"].includes(p.status)).length;
  const resolvedByMeCount = metrics?.resolved_by_me ?? myAssignedProblems.filter((p) => ["Resolved", "Closed"].includes(p.status)).length;

  const totalActiveProblems = myActiveProblems.length;

  // Status breakdown for Donut chart
  const statusCounts = useMemo(() => {
    let pNew = 0, pAssess = 0, pInInvestigation = 0, pRca = 0, pKnownError = 0, pFix = 0, pResolved = 0, pClosed = 0;
    myAssignedProblems.forEach((p) => {
      const s = (p.status || "").toLowerCase().trim();
      if (s === "new") pNew++;
      else if (s === "assess") pAssess++;
      else if (s === "under investigation") pInInvestigation++;
      else if (s === "rca") pRca++;
      else if (s.includes("known error")) pKnownError++;
      else if (s.includes("fix")) pFix++;
      else if (s === "resolved") pResolved++;
      else if (s === "closed") pClosed++;
      else pInInvestigation++;
    });
    return {
      new: pNew,
      assess: pAssess,
      inInvestigation: pInInvestigation,
      rca: pRca,
      knownError: pKnownError,
      fixInProgress: pFix,
      resolved: pResolved,
      closed: pClosed,
    };
  }, [myAssignedProblems]);

  // Reactive Sparklines calculated across selected range buckets
  const agentSparklines = useMemo(() => {
    const buckets = buildDateBuckets(
      appliedFilter.dateRange,
      appliedFilter.startDate,
      appliedFilter.endDate
    );
    const myActiveSpark: number[] = [];
    const teamSpark: number[] = [];
    const inProgSpark: number[] = [];
    const rcaSpark: number[] = [];
    const fixSpark: number[] = [];
    const resSpark: number[] = [];
    const lastIdx = Math.max(0, buckets.length - 1);

    buckets.forEach((b, idx) => {
      const dEndTime = b.endMs;

      if (idx === lastIdx) {
        myActiveSpark.push(myActiveCount);
        teamSpark.push(teamCount);
        inProgSpark.push(inInvestigationCount);
        rcaSpark.push(rcaPendingCount);
        fixSpark.push(fixInProgressCount);
        resSpark.push(resolvedByMeCount);
      } else {
        const act = myAssignedProblems.filter((p) => {
          const t = new Date(p.created_at).getTime();
          if (t > dEndTime) return false;
          if (["Resolved", "Closed", "Cancelled"].includes(p.status)) {
            const rTime = p.resolved_at || p.closed_at || p.updated_at;
            if (rTime && new Date(rTime).getTime() <= dEndTime) return false;
          }
          return true;
        }).length;
        myActiveSpark.push(act);

        const tm = teamProblems.filter((p) => {
          const t = new Date(p.created_at).getTime();
          if (t > dEndTime) return false;
          if (["Resolved", "Closed", "Cancelled"].includes(p.status)) {
            const rTime = p.resolved_at || p.closed_at || p.updated_at;
            if (rTime && new Date(rTime).getTime() <= dEndTime) return false;
          }
          return true;
        }).length;
        teamSpark.push(tm);

        const inv = myAssignedProblems.filter((p) => {
          const t = new Date(p.created_at).getTime();
          return t <= dEndTime && ["Assess", "Under Investigation"].includes(p.status);
        }).length;
        inProgSpark.push(inv);

        const rca = myAssignedProblems.filter((p) => {
          const t = new Date(p.created_at).getTime();
          return t <= dEndTime && p.status === "RCA";
        }).length;
        rcaSpark.push(rca);

        const fix = myAssignedProblems.filter((p) => {
          const t = new Date(p.created_at).getTime();
          return t <= dEndTime && ["Fix in Progress", "Fix Verification"].includes(p.status);
        }).length;
        fixSpark.push(fix);

        const res = myAssignedProblems.filter((p) => {
          if (!["Resolved", "Closed"].includes(p.status)) return false;
          const rTime = p.resolved_at || p.closed_at || p.updated_at;
          return rTime && new Date(rTime).getTime() <= dEndTime;
        }).length;
        resSpark.push(res);
      }
    });

    return {
      my_active: myActiveSpark,
      team: teamSpark,
      in_investigation: inProgSpark,
      rca: rcaSpark,
      fix: fixSpark,
      resolved: resSpark,
    };
  }, [myAssignedProblems, teamProblems, myActiveCount, teamCount, inInvestigationCount, rcaPendingCount, fixInProgressCount, resolvedByMeCount, appliedFilter]);

  // Problem Trends matching selected Global Date Range
  const trendData = useMemo(() => {
    const days = buildDateBuckets(
      appliedFilter.dateRange,
      appliedFilter.startDate,
      appliedFilter.endDate
    ).map((b) => ({
      label: b.label,
      start: b.startMs,
      end: b.endMs,
      created: 0,
      resolved: 0,
      investigations: 0,
    }));

    myAssignedProblems.forEach((p) => {
      if (p.created_at) {
        const cDate = parseUTC(p.created_at);
        if (cDate && !isNaN(cDate.getTime())) {
          const cTime = cDate.getTime();
          const bucket = days.find((b) => cTime >= b.start && cTime <= b.end);
          if (bucket) bucket.created += 1;
        }
      }
      if (p.status === "Resolved" || p.status === "Closed") {
        const rDateRaw = p.resolved_at || p.closed_at || p.updated_at;
        if (rDateRaw) {
          const rDate = parseUTC(rDateRaw);
          if (rDate && !isNaN(rDate.getTime())) {
            const rTime = rDate.getTime();
            const bucket = days.find((b) => rTime >= b.start && rTime <= b.end);
            if (bucket) bucket.resolved += 1;
          }
        }
      }
      if (["Assess", "RCA", "Fix in Progress"].includes(p.status)) {
        const uDateRaw = p.updated_at || p.created_at;
        if (uDateRaw) {
          const uDate = parseUTC(uDateRaw);
          if (uDate && !isNaN(uDate.getTime())) {
            const uTime = uDate.getTime();
            const bucket = days.find((b) => uTime >= b.start && uTime <= b.end);
            if (bucket) bucket.investigations += 1;
          }
        }
      }
    });

    return days.map(({ label, created, resolved, investigations }) => ({
      label,
      created,
      resolved,
      investigations,
    }));
  }, [myAssignedProblems, appliedFilter]);

  // Today's Problem Activities (Real counts from user tickets)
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

    let newlyAssigned = 0;
    let notesUpdated = 0;
    let rcaSubmitted = 0;
    let rcaRework = 0;
    let findingsUpdated = 0;
    let workarounds = 0;
    let fixes = 0;
    let resolved = 0;

    myAssignedProblems.forEach((p) => {
      if (isToday(p.created_at)) newlyAssigned++;
      if (isToday(p.updated_at)) notesUpdated++;
      if (p.rca_status === "Submitted" && isToday(p.updated_at)) rcaSubmitted++;
      if (["Rejected", "Rework Required"].includes(p.rca_status || "") && isToday(p.updated_at)) rcaRework++;
      if (p.investigation_findings && isToday(p.updated_at)) findingsUpdated++;
      if (p.workaround && isToday(p.updated_at)) workarounds++;
      if (["Fix in Progress", "Fix Verification"].includes(p.status) && isToday(p.updated_at)) fixes++;
      if (["Resolved", "Closed"].includes(p.status) && isToday(p.resolved_at || p.closed_at || p.updated_at)) resolved++;
    });

    return {
      newlyAssigned,
      notesUpdated,
      rcaSubmitted,
      rcaRework,
      findingsUpdated,
      workarounds,
      fixes,
      resolved,
    };
  }, [myAssignedProblems]);

  const recentProblems = useMemo(() => myAssignedProblems.slice(0, 5), [myAssignedProblems]);

  return (
    <div id="itsm-dashboard" className="w-full pb-10 space-y-6">
      {/* 1. Page Header */}
      <div className="page-head flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="text-[24px] font-semibold text-[#2A262C] tracking-[-0.4px]">
              Problem Agent Dashboard
            </h1>
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 text-xs font-bold bg-[#EEF6FD] text-[#0B3D91] rounded-lg border border-[#CFE3F6]">
              <ShieldCheck className="w-3.5 h-3.5 text-[#1F6FEB]" />
              {tierInfo.tierLabel || "Problem Agent L2"}
            </span>
          </div>
          <p className="text-[14px] text-[#69666D]">
            Manage your assigned Problems, track investigations, analyze root causes, and contribute to permanent fixes.
          </p>
        </div>

        {/* Global Date Range Filter & Dual-role Switcher */}
        <div className="flex flex-wrap items-center justify-end gap-2.5">
          <DashboardDateFilter
            selectedPreset={selectedPreset}
            customStartDate={customStartDate}
            customEndDate={customEndDate}
            customDateError={customDateError}
            todayYMD={todayYMD}
            isFetching={isFetchingPADashboard}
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
              onClick={() => navigate(resolveTenantHref("/problem-manager/dashboard", user))}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-bold text-[#0B3D91] bg-sky-50 hover:bg-sky-100 border border-sky-200 rounded-lg shadow-2xs transition active:scale-[0.98] cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5 text-[#1F6FEB]" />
              <span>Switch to Manager Command Center</span>
            </button>
          )}
        </div>
      </div>

      {/* 2. KPI Cards (6 Sized Cards matching Incident Agent Design) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-2.5 sm:gap-3">
        <KpiTile
          label="MY ACTIVE PROBLEMS"
          value={myActiveCount}
          delta={{ direction: "neutral", value: "Assigned to Me", status: "neutral" }}
          sparklineData={agentSparklines.my_active}
        // onClick={() => navigate(resolveTenantHref("/problems?view=my_investigations", user))}
        />
        <KpiTile
          label="TEAM PROBLEMS"
          value={teamCount}
          delta={{
            direction: teamCount > 0 ? "up" : "neutral",
            value: "Team Queue",
            status: "neutral",
          }}
          sparklineData={agentSparklines.team}
        // onClick={() => navigate(resolveTenantHref("/problems?view=team", user))}
        />
        <KpiTile
          label="In Investigation"
          value={inInvestigationCount}
          delta={{ direction: "neutral", value: "Under Investigation", status: "neutral" }}
          sparklineData={agentSparklines.in_investigation}
        // onClick={() => navigate(resolveTenantHref("/problems?view=investigation", user))}
        />
        <KpiTile
          label="RCA Pending / Rework"
          value={rcaPendingCount}
          delta={{
            direction: rcaPendingCount > 0 ? "up" : "down",
            value: "RCA Stage",
            status: rcaPendingCount > 0 ? "warning" : "neutral",
          }}
          sparklineData={agentSparklines.rca}
        // onClick={() => navigate(resolveTenantHref("/problems?view=rca", user))}
        />
        <KpiTile
          label="Fix in Progress"
          value={fixInProgressCount}
          delta={{ direction: "neutral", value: "Permanent Fix", status: "neutral" }}
          sparklineData={agentSparklines.fix}
        // onClick={() => navigate(resolveTenantHref("/problems?view=fixes", user))}
        />
        <KpiTile
          label="Resolved by Me"
          value={resolvedByMeCount}
          delta={{ direction: "up", value: "Completed Problems", status: "success" }}
          sparklineData={agentSparklines.resolved}
        // onClick={() => navigate(resolveTenantHref("/problems?view=resolved", user))}
        />
      </div>

      {/* 2b. Approval & Governance Stage Status Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        <div className="bg-white rounded-lg border border-slate-200 p-3 flex items-center justify-between shadow-2xs">
          <div>
            <span className="text-[10.5px] font-bold text-slate-500 uppercase tracking-wider block">Inv. Pending Approval</span>
            <span className="text-lg font-black text-[#0B3D91]">{metrics?.investigation_pending_approval ?? 0}</span>
          </div>
          <Clock className="w-4.5 h-4.5 text-[#0B3D91]/60" />
        </div>
        <div className={`rounded-lg border p-3 flex items-center justify-between shadow-2xs ${(metrics?.investigation_rework_required || 0) > 0 ? "bg-rose-50 border-rose-200" : "bg-white border-slate-200"
          }`}>
          <div>
            <span className="text-[10.5px] font-bold text-slate-500 uppercase tracking-wider block">Inv. Rework Required</span>
            <span className={`text-lg font-black ${(metrics?.investigation_rework_required || 0) > 0 ? "text-rose-700" : "text-slate-800"}`}>
              {metrics?.investigation_rework_required ?? 0}
            </span>
          </div>
          <RotateCcw className={`w-4.5 h-4.5 ${(metrics?.investigation_rework_required || 0) > 0 ? "text-rose-600" : "text-slate-400"}`} />
        </div>
        <div className="bg-white rounded-lg border border-slate-200 p-3 flex items-center justify-between shadow-2xs">
          <div>
            <span className="text-[10.5px] font-bold text-slate-500 uppercase tracking-wider block">RCA Pending Approval</span>
            <span className="text-lg font-black text-[#1F6FEB]">{metrics?.rca_pending_approval ?? 0}</span>
          </div>
          <Clock className="w-4.5 h-4.5 text-[#1F6FEB]/60" />
        </div>
        <div className={`rounded-lg border p-3 flex items-center justify-between shadow-2xs ${(metrics?.rca_rework_required || 0) > 0 ? "bg-rose-50 border-rose-200" : "bg-white border-slate-200"
          }`}>
          <div>
            <span className="text-[10.5px] font-bold text-slate-500 uppercase tracking-wider block">RCA Rework Required</span>
            <span className={`text-lg font-black ${(metrics?.rca_rework_required || 0) > 0 ? "text-rose-700" : "text-slate-800"}`}>
              {metrics?.rca_rework_required ?? 0}
            </span>
          </div>
          <AlertCircle className={`w-4.5 h-4.5 ${(metrics?.rca_rework_required || 0) > 0 ? "text-rose-600" : "text-slate-400"}`} />
        </div>
      </div>

      {/* 3. Panel Row 1: Problem Trends, Problems by Status, Today's Activities */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 sm:gap-5">
        {/* Trend – 8-in-1 UniversalChart */}
        <UniversalChart
          title="Problem Trends"
          subtitle={`Period: ${activeRangeLabel}`}
          defaultType="line"
          data={trendData}
          categoryKey="label"
          note={
            <div className="trend-note" style={{ fontSize: "11px", color: "#64748B" }}>
              Active investigation activity: {myActiveCount} active · {resolvedByMeCount} resolved problems
            </div>
          }
        />

        {/* Status Donut – 8-in-1 UniversalChart */}
        <UniversalChart
          title="Problems by Status"
          subtitle={`Total ${totalActiveProblems}`}
          defaultType="doughnut"
          showSwitcher={true}
          totalValue={totalActiveProblems}
          totalLabel="problems"
          data={[
            { name: "New", value: statusCounts.new, color: CHART_TOKENS.series1 },
            { name: "Assess", value: statusCounts.assess, color: CHART_TOKENS.series2 },
            { name: "In Investigation", value: statusCounts.inInvestigation, color: CHART_TOKENS.ord1 },
            { name: "RCA", value: statusCounts.rca, color: "#0B3D91" },
            { name: "Known Error", value: statusCounts.knownError, color: CHART_TOKENS.warning },
            { name: "Fix in Progress", value: statusCounts.fixInProgress, color: CHART_TOKENS.context },
            { name: "Resolved", value: statusCounts.resolved, color: CHART_TOKENS.mutedFill },
          ]}
        />

        {/* Today's Problem Activities Panel */}
        <div className="itsm-chart-card-anim rounded-[8px] bg-white border border-[#CFE3F6] p-4 sm:p-5 shadow-[0_4px_20px_rgba(27,69,168,0.03)] flex flex-col justify-between">
          <div>
            <div className="flex items-start justify-between gap-3 mb-3 shrink-0">
              <div>
                <h3
                  className="text-[15px] sm:text-[16px] font-bold text-[#2A262C] leading-snug tracking-[-0.2px] m-0"
                  style={{ fontFamily: "'Wix Madefor Display', sans-serif" }}
                >
                  Today's Problem Activities
                </h3>
                <span className="text-[12px] font-normal text-[#69666D] mt-0.5 block">
                  {new Date().toLocaleDateString("en-US", { month: "short", day: "numeric" })}
                </span>
              </div>
            </div>

            <div className="divide-y divide-[#E3EAF1]/70">
              <div className="flex items-center justify-between py-2 text-[12px]">
                <span className="flex items-center gap-2 text-[#2A262C] font-medium">
                  <PlusCircle className="w-3.5 h-3.5 text-[#2356C7] shrink-0" />
                  Newly Assigned
                </span>
                <span className="text-[#2A262C] tabular-nums font-bold text-[12.5px]">
                  {todayActivities.newlyAssigned}
                </span>
              </div>
              <div className="flex items-center justify-between py-2 text-[12px]">
                <span className="flex items-center gap-2 text-[#2A262C] font-medium">
                  <Activity className="w-3.5 h-3.5 text-[#5CBFED] shrink-0" />
                  Investigation Notes
                </span>
                <span className="text-[#2A262C] tabular-nums font-bold text-[12.5px]">
                  {todayActivities.notesUpdated}
                </span>
              </div>
              <div className="flex items-center justify-between py-2 text-[12px]">
                <span className="flex items-center gap-2 text-[#2A262C] font-medium">
                  <FileSearch className="w-3.5 h-3.5 text-[#1F6FEB] shrink-0" />
                  RCA Submitted
                </span>
                <span className="text-[#0B3D91] tabular-nums font-bold text-[12.5px]">
                  {todayActivities.rcaSubmitted}
                </span>
              </div>
              <div className="flex items-center justify-between py-2 text-[12px]">
                <span className="flex items-center gap-2 text-[#2A262C] font-medium">
                  <RotateCcw className="w-3.5 h-3.5 text-[#F59E0B] shrink-0" />
                  RCA Rework Received
                </span>
                <span className="text-[#F59E0B] tabular-nums font-bold text-[12.5px]">
                  {todayActivities.rcaRework}
                </span>
              </div>
              <div className="flex items-center justify-between py-2 text-[12px]">
                <span className="flex items-center gap-2 text-[#2A262C] font-medium">
                  <Layers className="w-3.5 h-3.5 text-[#3B82F6] shrink-0" />
                  Technical Findings
                </span>
                <span className="text-[#2A262C] tabular-nums font-bold text-[12.5px]">
                  {todayActivities.findingsUpdated}
                </span>
              </div>
              <div className="flex items-center justify-between py-2 text-[12px]">
                <span className="flex items-center gap-2 text-[#2A262C] font-medium">
                  <BookOpen className="w-3.5 h-3.5 text-[#10B981] shrink-0" />
                  Workaround Recommended
                </span>
                <span className="text-[#10B981] tabular-nums font-bold text-[12.5px]">
                  {todayActivities.workarounds}
                </span>
              </div>
              <div className="flex items-center justify-between py-2 text-[12px]">
                <span className="flex items-center gap-2 text-[#2A262C] font-medium">
                  <Wrench className="w-3.5 h-3.5 text-[#06B6D4] shrink-0" />
                  Permanent Fix Updates
                </span>
                <span className="text-[#06B6D4] tabular-nums font-bold text-[12.5px]">
                  {todayActivities.fixes}
                </span>
              </div>
              <div className="flex items-center justify-between py-2 text-[12px]">
                <span className="flex items-center gap-2 text-[#2A262C] font-medium">
                  <CheckCircle2 className="w-3.5 h-3.5 text-[#10B981] shrink-0" />
                  Problems Resolved
                </span>
                <span className="text-[#10B981] tabular-nums font-bold text-[12.5px]">
                  {todayActivities.resolved}
                </span>
              </div>
            </div>
          </div>

          <div className="mt-3 pt-2.5 border-t border-[#E3EAF1] flex items-center justify-between text-[11px] text-[#69666D]">
            <span>Activity logged today</span>
            <span className="text-[#2356C7] font-medium">Live Queue</span>
          </div>
        </div>
      </div>

      {/* 4. Panel Row 2: Recent Problems & Knowledge Base */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 sm:gap-5">
        {/* Recent Problems Table */}
        <div className="lg:col-span-2 itsm-chart-card-anim rounded-[8px] bg-white border border-[#CFE3F6] p-4 sm:p-5 shadow-[0_4px_20px_rgba(27,69,168,0.03)] flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-3.5">
              <h3
                className="text-[15px] sm:text-[16px] font-bold text-[#2A262C] tracking-[-0.2px] m-0"
                style={{ fontFamily: "'Wix Madefor Display', sans-serif" }}
              >
                Recent Problems
              </h3>
              <button
                type="button"
                onClick={() => navigate(resolveTenantHref("/problems?view=my_investigations", user))}
                className="text-[11.5px] font-semibold text-[#1B45A8] hover:underline cursor-pointer bg-transparent border-none p-0"
              >
                View all →
              </button>
            </div>
            <div className="overflow-x-auto rounded-[8px] border border-[#E3EAF1] scrollbar-thin">
              <table className="w-full border-collapse" style={{ tableLayout: "fixed", minWidth: "720px" }}>
                <thead className="bg-[#F7FAFD] border-b border-[#E3EAF1]">
                  <tr>
                    <th
                      className="px-3.5 py-2 text-[11px] font-bold uppercase tracking-[0.8px] text-[#69666D] text-left whitespace-nowrap"
                      style={{ width: "105px" }}
                    >
                      #
                    </th>
                    <th
                      className="px-3.5 py-2 text-[11px] font-bold uppercase tracking-[0.8px] text-[#69666D] text-left whitespace-nowrap"
                      style={{ minWidth: "160px" }}
                    >
                      Subject
                    </th>
                    <th
                      className="px-3.5 py-2 text-[11px] font-bold uppercase tracking-[0.8px] text-[#69666D] text-left whitespace-nowrap"
                      style={{ width: "125px", overflow: "visible" }}
                    >
                      Status
                    </th>
                    <th
                      className="px-3.5 py-2 text-[11px] font-bold uppercase tracking-[0.8px] text-[#69666D] text-left whitespace-nowrap"
                      style={{ width: "115px", overflow: "visible" }}
                    >
                      Priority
                    </th>
                    <th
                      className="px-3.5 py-2 text-[11px] font-bold uppercase tracking-[0.8px] text-[#69666D] text-left whitespace-nowrap"
                      style={{ width: "145px" }}
                    >
                      Problem Group / Account
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E3EAF1]">
                  {recentProblems.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="text-center py-6 text-[12px] text-[#69666D]">
                        No active problems in your personal queue
                      </td>
                    </tr>
                  ) : (
                    recentProblems.map((prob) => (
                      <tr
                        key={prob.id}
                        onClick={() => navigate(resolveTenantHref(`/problems/${prob.id}`, user))}
                        className="cursor-pointer hover:bg-[#F7FAFD] transition-colors h-[40px]"
                      >
                        <td className="px-3.5 py-1.5 font-semibold text-[#1B45A8] text-[12px] whitespace-nowrap font-mono">
                          {prob.problem_number || prob.id?.slice(0, 8)}
                        </td>
                        <td
                          className="px-3.5 py-1.5 font-semibold text-[#2A262C] text-[12.5px] truncate"
                          title={prob.title || ""}
                        >
                          {prob.title || "—"}
                        </td>
                        <td className="px-3.5 py-1.5 whitespace-nowrap" style={{ overflow: "visible" }}>
                          <StatusBadge status={prob.status} />
                        </td>
                        <td className="px-3.5 py-1.5 whitespace-nowrap" style={{ overflow: "visible" }}>
                          <PriorityBadge priority={prob.priority} />
                        </td>
                        <td
                          className="px-3.5 py-1.5 text-[12px] text-[#2A262C] truncate whitespace-nowrap"
                          title={prob.assignment_group_name || prob.customer_name || "Enterprise Scope"}
                        >
                          {prob.assignment_group_name || prob.customer_name || "Enterprise Scope"}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* Knowledge Base Card */}
        <div className="itsm-chart-card-anim rounded-[8px] bg-white border border-[#CFE3F6] p-4 sm:p-5 shadow-[0_4px_20px_rgba(27,69,168,0.03)] flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-3.5">
              <h3
                className="text-[15px] sm:text-[16px] font-bold text-[#2A262C] tracking-[-0.2px] m-0"
                style={{ fontFamily: "'Wix Madefor Display', sans-serif" }}
              >
                Knowledge Base
              </h3>
              <button
                type="button"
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
                      <div className="text-[12.5px] font-semibold text-[#2A262C] truncate">
                        {article.title}
                      </div>
                      <div
                        className="text-[11px] text-[#69666D] truncate mt-0.5"
                        title={
                          article.content
                            ? article.content.replace(/<[^>]+>/g, "").trim()
                            : article.category
                        }
                      >
                        {article.category ? `${article.category} — ` : ""}
                        {article.content
                          ? article.content.replace(/<[^>]+>/g, "").trim().slice(0, 50)
                          : "Article"}
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="mt-3 pt-2.5 border-t border-[#E3EAF1] flex items-center justify-between text-[11px] text-[#69666D]">
            <span>Problem guides & workarounds</span>
            <span className="text-[#2356C7] font-medium">Knowledge Center</span>
          </div>
        </div>
      </div>
    </div>
  );
}
