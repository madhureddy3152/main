import React, { useMemo } from "react";
import {
  FileText,
  AlertCircle,
  PlayCircle,
  PauseCircle,
  CheckCircle2,
  Archive,
  ShieldCheck,
  Clock,
  TrendingUp,
  BarChart3,
  PieChart as PieIcon,
  ChevronRight,
  Activity
} from "lucide-react";
import {
  ResponsiveContainer,
  LineChart,
  Line,
  AreaChart,
  Area,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  PieChart,
  Pie,
  Cell
} from "recharts";
import type { OverviewTabData, MonthlyReportData } from "../../hooks/useReports";
import { PRIORITY_COLORS, STATUS_COLORS, CHART_PALETTE, getStatusColor, getPriorityColor, normalizePriorityDistribution, normalizeStatusDistribution } from "./reportUtils";
import { ScalableCategoricalChart } from "./ScalableCategoricalChart";
import { ScalableTrendChart } from "./ScalableTrendChart";
import { UniversalChart } from "../UniversalChart";
import { CHART_TOKENS } from "../../lib/chartTheme";
import { MonthlyReportTab } from "./MonthlyReportTab";
import { DualTelemetryHeader } from "./DualTelemetryHeader";
import { useAuthStore } from "../../store/authStore";
import { getReportingRoleType } from "../../utils/roleUtils";

interface OverviewTabProps {
  data?: OverviewTabData;
  isLoading: boolean;
  monthlyData?: MonthlyReportData;
  isMonthlyLoading?: boolean;
  selectedGroup?: string;
  selectedMonth?: string;
  onMonthChange?: (month: string) => void;
  selectedMetric?: string;
  onMetricChange?: (metric: string) => void;
  monthlyPage?: number;
  monthlyPageSize?: number;
  onMonthlyPageChange?: (page: number) => void;
  onMonthlyPageSizeChange?: (pageSize: number) => void;
}

export const OverviewTab: React.FC<OverviewTabProps> = ({
  data,
  isLoading,
  monthlyData,
  isMonthlyLoading,
  selectedGroup,
  selectedMonth,
  onMonthChange,
  selectedMetric,
  onMetricChange,
  monthlyPage,
  monthlyPageSize,
  onMonthlyPageChange,
  onMonthlyPageSizeChange,
}) => {
  const priorityChartData = useMemo(
    () => normalizePriorityDistribution(data?.priority_distribution),
    [data?.priority_distribution]
  );

  const priorityDonutData = useMemo(() => {
    const counts: Record<string, number> = {
      "P1 Critical": 0,
      "P2 High": 0,
      "P3 Moderate": 0,
      "P4 Low": 0,
    };
    (data?.priority_distribution || []).forEach((item: any) => {
      const p = (item.name || "").toLowerCase();
      const count = Number(item.count ?? item.value ?? 0);
      if (p.includes("1") || p.includes("critical")) counts["P1 Critical"] += count;
      else if (p.includes("2") || p.includes("high")) counts["P2 High"] += count;
      else if (p.includes("3") || p.includes("moderate") || p.includes("medium")) counts["P3 Moderate"] += count;
      else if (p.includes("4") || p.includes("low")) counts["P4 Low"] += count;
    });

    return [
      { name: "P1 Critical", value: counts["P1 Critical"], color: CHART_TOKENS.ord1 },
      { name: "P2 High", value: counts["P2 High"], color: CHART_TOKENS.ord2 },
      { name: "P3 Moderate", value: counts["P3 Moderate"], color: CHART_TOKENS.ord3 },
      { name: "P4 Low", value: counts["P4 Low"], color: CHART_TOKENS.ord4 },
    ];
  }, [data?.priority_distribution]);

  const totalPriorityTickets = useMemo(() => {
    return priorityDonutData.reduce((acc, curr) => acc + curr.value, 0);
  }, [priorityDonutData]);

  const statusChartData = useMemo(
    () => normalizeStatusDistribution(data?.status_distribution),
    [data?.status_distribution]
  );

  const groupLoadData = useMemo(() => {
    if (!data?.group_load) return [];
    return data.group_load.filter((g) => {
      const n = (g.name || "").trim().toLowerCase();
      return n !== "pending msp" && n !== "" && n !== "null" && n !== "none" && (g.count > 0 || (g as any).value > 0);
    });
  }, [data?.group_load]);

  const user = useAuthStore((s) => s.user);
  const effectiveRole = getReportingRoleType(user);
  const isAgent = effectiveRole === "agent" || Boolean(data?.is_agent);
  const isManager = effectiveRole === "manager";

  const categoryLoadData = useMemo(() => {
    if (!data?.category_breakdown) return [];
    return data.category_breakdown.map((c) => ({
      name: c.category,
      count: c.total_incidents,
    }));
  }, [data?.category_breakdown]);

  if (isLoading || !data) {
    return (
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4 animate-pulse">
        {[...Array(8)].map((_, i) => (
          <div key={i} className="h-28 bg-white border border-slate-200 rounded-lg p-4" />
        ))}
      </div>
    );
  }

  const total = data.total_incidents || 1;
  const activeLoad = data.active_incidents ?? ((data.open_incidents || 0) + (data.in_progress || 0) + (data.on_hold || 0) + (data.reopened || 0) + (data.resolved || 0));
  const openPct = (((data.open_incidents || 0) / total) * 100).toFixed(1);
  const progressPct = (((data.in_progress || 0) / total) * 100).toFixed(1);
  const holdPct = (((data.on_hold || 0) / total) * 100).toFixed(1);
  const resolvedPct = (((data.resolved || 0) / total) * 100).toFixed(1);
  const reopenedPct = (((data.reopened || 0) / total) * 100).toFixed(1);
  const closedPct = (((data.closed || 0) / total) * 100).toFixed(1);

  return (
    <div className="space-y-6">
      {/* 1. Executive Service Health & Incident Flow Console */}
      <div
        style={{
          background: "linear-gradient(135deg, rgba(255,255,255,0.98) 0%, rgba(248,250,252,0.95) 100%)",
          borderRadius: "16px",
          border: "1px solid rgba(226,232,240,0.8)",
          boxShadow: "0 2px 4px rgba(0,0,0,0.02), 0 10px 24px rgba(23,63,138,0.04)",
          overflow: "hidden",
        }}
      >
        <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-slate-100">

          {/* UNIFIED POD: Incident Operations & Lifecycle Flow (6 cols) */}
          <div className="lg:col-span-6 p-4 sm:p-5 flex flex-col justify-between space-y-4">
            {/* Header: Title, Total Volume, Active Queue Badge & View All */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                <div className="shrink-0 text-blue-700">
                  <FileText className="h-4 w-4" />
                </div>
                <div>
                  <h4 className="text-[13px] font-bold text-slate-800 tracking-tight truncate">
                    {isAgent ? "My Incident Operations" : isManager ? "Team Incident Operations" : "Incident Operations"}
                  </h4>
                  <p className="text-[11px] text-slate-500 truncate">
                    {isAgent
                      ? "Personal ticket queue, active workload, and resolution flow"
                      : isManager
                      ? "Team pipeline, queue distribution, and operational intake"
                      : "Continuous status pipeline and operational intake"}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 sm:gap-3 shrink-0 flex-nowrap">
                <div className="flex items-baseline gap-1.5 shrink-0 whitespace-nowrap">
                  <span className="text-[24px] font-black text-slate-900 tracking-tight leading-none whitespace-nowrap">
                    {data.total_incidents}
                  </span>
                  <span className="text-[11px] font-semibold text-slate-400 whitespace-nowrap">Total</span>
                </div>
                <span className="text-[11px] font-extrabold px-2.5 py-1 rounded-[8px] bg-blue-50 text-blue-700 border border-blue-200 whitespace-nowrap shrink-0">
                  {activeLoad} Active Queue
                </span>
                <span className="text-[11px] font-bold text-slate-500 bg-slate-100 px-2.5 py-1 rounded-md whitespace-nowrap shrink-0">
                  Lifecycle
                </span>
              </div>
            </div>

            {/* Continuous Proportional Ribbon */}
            <div>
              <div className="flex items-center justify-between text-[10px] text-slate-400 mb-1.5">
                <span className="font-semibold tracking-wider text-[9.5px]">Continuous Status Distribution</span>
                <span className="hidden sm:inline">Status breakdown</span>
              </div>
              <div className="h-3.5 w-full bg-[#E3EAF1] rounded-full flex overflow-hidden p-0.5 shadow-2xs">
                <div
                  style={{ width: `${openPct}%`, backgroundColor: CHART_TOKENS.ord1 }}
                  className="h-full rounded-l-full transition-opacity"
                  title={`New: ${data.open_incidents} (${openPct}%)`}
                />
                <div
                  style={{ width: `${progressPct}%`, backgroundColor: CHART_TOKENS.ord2 }}
                  className="h-full transition-opacity"
                  title={`In Progress: ${data.in_progress} (${progressPct}%)`}
                />
                <div
                  style={{ width: `${holdPct}%`, backgroundColor: CHART_TOKENS.ord3 }}
                  className="h-full transition-opacity"
                  title={`On Hold: ${data.on_hold} (${holdPct}%)`}
                />
                <div
                  style={{ width: `${resolvedPct}%`, backgroundColor: CHART_TOKENS.ord4 }}
                  className="h-full transition-opacity"
                  title={`Resolved: ${data.resolved} (${resolvedPct}%)`}
                />
                <div
                  style={{ width: `${reopenedPct}%`, backgroundColor: "#D97706" }}
                  className="h-full transition-opacity"
                  title={`Reopened: ${data.reopened || 0} (${reopenedPct}%)`}
                />
                <div
                  style={{ width: `${closedPct}%`, backgroundColor: CHART_TOKENS.context }}
                  className="h-full rounded-r-full transition-opacity"
                  title={`Closed: ${data.closed} (${closedPct}%)`}
                />
              </div>
            </div>

            {/* Stage Summary Cards (6 Columns) */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
              {/* 1. New */}
              <div
                className="p-2 rounded-lg bg-slate-50 border border-slate-200/80 text-left"
              >
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-bold tracking-tight" style={{ color: CHART_TOKENS.ord1 }}>New</span>
                  <span className="text-[10px] text-slate-400 font-medium">{openPct}%</span>
                </div>
                <div className="text-[16px] font-extrabold text-slate-900 mt-0.5">
                  {data.open_incidents}
                </div>
              </div>

              {/* 2. In Progress */}
              <div
                className="p-2 rounded-lg bg-slate-50 border border-slate-200/80 text-left"
              >
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-bold tracking-tight" style={{ color: CHART_TOKENS.ord2 }}>In Prog.</span>
                  <span className="text-[10px] text-slate-400 font-medium">{progressPct}%</span>
                </div>
                <div className="text-[16px] font-extrabold text-slate-900 mt-0.5">
                  {data.in_progress}
                </div>
              </div>

              {/* 3. On Hold */}
              <div
                className="p-2 rounded-lg bg-slate-50 border border-slate-200/80 text-left"
              >
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-bold tracking-tight" style={{ color: CHART_TOKENS.ord3 }}>On Hold</span>
                  <span className="text-[10px] text-slate-400 font-medium">{holdPct}%</span>
                </div>
                <div className="text-[16px] font-extrabold text-slate-900 mt-0.5">
                  {data.on_hold}
                </div>
              </div>

              {/* 4. Resolved */}
              <div
                className="p-2 rounded-lg bg-slate-50 border border-slate-200/80 text-left"
              >
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-bold tracking-tight" style={{ color: CHART_TOKENS.ord4 }}>Resolved</span>
                  <span className="text-[10px] text-slate-400 font-medium">{resolvedPct}%</span>
                </div>
                <div className="text-[16px] font-extrabold text-slate-900 mt-0.5">
                  {data.resolved}
                </div>
              </div>

              {/* 5. Reopened */}
              <div
                className="p-2 rounded-lg bg-slate-50 border border-slate-200/80 text-left"
              >
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-bold tracking-tight text-amber-600">Reopened</span>
                  <span className="text-[10px] text-slate-400 font-medium">{reopenedPct}%</span>
                </div>
                <div className="text-[16px] font-extrabold text-slate-900 mt-0.5">
                  {data.reopened || 0}
                </div>
              </div>

              {/* 6. Closed */}
              <div
                className="p-2 rounded-lg bg-slate-50 border border-slate-200/80 text-left"
              >
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-bold tracking-tight" style={{ color: CHART_TOKENS.context }}>Closed</span>
                  <span className="text-[10px] text-slate-400 font-medium">{closedPct}%</span>
                </div>
                <div className="text-[16px] font-extrabold text-slate-900 mt-0.5">
                  {data.closed}
                </div>
              </div>
            </div>
          </div>

          {/* POD 2: SLA Performance & Velocity (6 cols) */}
          <div className="lg:col-span-6 p-4 sm:p-5 flex flex-col justify-between bg-slate-50/40 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="shrink-0 text-[#047857]">
                  <ShieldCheck className="h-4 w-4" />
                </div>
                <div>
                  <h4 className="text-[12px] font-bold text-[#69666D] tracking-tight">SLA Performance</h4>
                  <p className="text-[11px] text-[#69666D]">Target ≥ 95% compliance</p>
                </div>
              </div>
              <span
                className="text-[10.5px] font-extrabold px-2.5 py-1 rounded-[8px] inline-block border"
                style={{
                  backgroundColor: data.sla_compliance_rate >= 90 ? CHART_TOKENS.successBg : data.sla_compliance_rate >= 70 ? CHART_TOKENS.warningBg : CHART_TOKENS.dangerBg,
                  color: data.sla_compliance_rate >= 90 ? CHART_TOKENS.success : data.sla_compliance_rate >= 70 ? CHART_TOKENS.warning : CHART_TOKENS.danger,
                  borderColor: data.sla_compliance_rate >= 90 ? "#A7F3D0" : data.sla_compliance_rate >= 70 ? "#CFE3F6" : "#FECACA",
                }}
              >
                {data.sla_compliance_rate >= 90 ? "● Optimal SLA" : data.sla_compliance_rate >= 70 ? "▲ Monitor SLA" : "✕ SLA Breach"}
              </span>
            </div>

            {/* Circular Gauge and Target Info */}
            <div className="my-1 flex items-center justify-around gap-3">
              <div className="relative h-16 w-16 flex items-center justify-center shrink-0">
                <svg className="h-16 w-16 -rotate-90" viewBox="0 0 36 36">
                  <path
                    className="text-[#E3EAF1]"
                    strokeWidth="3.5"
                    stroke="currentColor"
                    fill="none"
                    d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                  />
                  <path
                    stroke={data.sla_compliance_rate >= 90 ? CHART_TOKENS.success : data.sla_compliance_rate >= 70 ? CHART_TOKENS.warning : CHART_TOKENS.danger}
                    strokeDasharray={`${Math.min(100, data.sla_compliance_rate)}, 100`}
                    strokeWidth="3.5"
                    strokeLinecap="round"
                    fill="none"
                    d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                  />
                </svg>
                <div className="absolute text-[13px] font-black text-[#2A262C]">
                  {data.sla_compliance_rate}%
                </div>
              </div>

              <div className="text-right">
                <div className="text-[11px] text-[#69666D]">Contract Target</div>
                <div className="text-[14px] font-extrabold text-[#2A262C]">≥ 95% SLA</div>
                <div className="text-[10.5px] text-slate-400 mt-0.5 space-x-1">
                  {data.resp_compliance_rate !== undefined && data.res_compliance_rate !== undefined ? (
                    <>
                      <span>Resp: <strong className="text-slate-700">{data.resp_compliance_rate}%</strong></span>
                      <span>•</span>
                      <span>Res: <strong className="text-slate-700">{data.res_compliance_rate}%</strong></span>
                    </>
                  ) : (
                    <span>Resolution & Response</span>
                  )}
                </div>
              </div>
            </div>

            {/* Velocity and Health Indicators */}
            <div className="pt-2 border-t border-slate-200/70 grid grid-cols-2 gap-2 text-[11px]">
              <div className="flex items-center gap-1.5 text-slate-500">
                <Clock className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                <div>
                  <span className="text-[10px] text-slate-400 block leading-tight">Avg MTTR</span>
                  <span className="font-bold text-slate-800">
                    {data.avg_resolution_formatted || `${data.avg_resolution_hours}h`}
                  </span>
                </div>
              </div>
              <div className="flex items-center gap-1.5 text-slate-500">
                <Activity className="h-3.5 w-3.5 text-blue-500 shrink-0" />
                <div>
                  <span className="text-[10px] text-slate-400 block leading-tight">Active Load</span>
                  <span className="font-bold text-slate-800">
                    {activeLoad} / {data.total_incidents} ({Math.round((activeLoad / total) * 100)}%)
                  </span>
                </div>
              </div>
            </div>
          </div>

        </div>
      </div>

      {/* 2. Dual Telemetry & Comparison Console (Customer Escalations to MSP & Monthly Intake/Pending Comparison) */}
      <DualTelemetryHeader monthlyData={monthlyData} isLoading={isMonthlyLoading} />

      {/* 3. Monthly Incident & SLA Lifecycle Section */}
      <MonthlyReportTab
        data={monthlyData}
        isLoading={Boolean(isMonthlyLoading)}
        selectedMonth={selectedMonth || ""}
        onMonthChange={onMonthChange || (() => { })}
        selectedMetric={selectedMetric || "all"}
        onMetricChange={onMetricChange || (() => { })}
        page={monthlyPage || 1}
        pageSize={monthlyPageSize || 10}
        onPageChange={onMonthlyPageChange || (() => { })}
        onPageSizeChange={onMonthlyPageSizeChange || (() => { })}
        showDrilldownTable={Boolean(selectedGroup && selectedGroup !== "All")}
      />

      {/* 3. Charts Row 1: Volume Trend & Priority Distribution */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">

        {/* Incident Volume Trend (Multi-chart dropdown: Area, Line, Bar, Pie, Doughnut, Funnel, Pyramid, Count, Table) */}
        <ScalableTrendChart
          className="lg:col-span-2"
          title="Incident Volume Trend"
          subtitle="Created vs Resolved Over Time"
          data={data.volume_trend || []}
          icon={TrendingUp}
          defaultVariant="area"
          barColor="#173F8A"
        />

        {/* Incidents by Priority – UniversalChart */}
        <UniversalChart
          title="Incidents by Priority"
          subtitle={`Total ${totalPriorityTickets} incidents`}
          defaultType="doughnut"
          totalValue={totalPriorityTickets}
          totalLabel="incidents"
          data={priorityDonutData.map((p) => ({
            name: p.name,
            value: p.value,
            color: p.color,
          }))}
          height={210}
        />

      </div>

      {/* 3. Charts Row 2: Status Distribution & Group Load */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">

        {/* Status Distribution (Multi-chart dropdown: Bar, Pie, Line, Area, Doughnut, Funnel, Pyramid, Count, Table) */}
        <ScalableCategoricalChart
          title="Status Distribution"
          subtitle="Current incident lifecycle states"
          categoryLabel="Status"
          valueLabel="Incidents"
          data={statusChartData.map((s) => ({
            ...s,
            color: getStatusColor(s.name),
          }))}
          icon={PieIcon}
          barColor="#173F8A"
          chartVariant="bar"
          showTopN={false}
          emptyMessage="No status data available for the selected filters."
        />

        {/* Assignment Group Load (or Category Distribution for Agent) */}
        <ScalableCategoricalChart
          title={isAgent ? "Category Distribution" : "Assignment Group Load"}
          categoryLabel={isAgent ? "Category" : "Assignment Group"}
          valueLabel="Incidents"
          data={isAgent ? categoryLoadData : groupLoadData}
          icon={BarChart3}
          barColor="#173F8A"
          chartVariant="column"
          emptyMessage={isAgent ? "No category data available for the selected filters." : "No assignment group data available for the selected filters."}
        />

      </div>

    </div>
  );
};
