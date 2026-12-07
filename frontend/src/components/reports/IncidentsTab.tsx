import React, { useState, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import {
  FileText,
  AlertOctagon,
  AlertCircle,
  CheckCircle2,
  Archive,
  Repeat,
  UserX,
  ExternalLink,
  TrendingUp,
  BarChart3,
  PieChart as PieIcon,
  Calendar,
  Hourglass,
  Search,
  X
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
import type { IncidentsTabData, MonthlyReportData } from "../../hooks/useReports";
import {
  getIncidentDetailRoute,
  PRIORITY_COLORS,
  STATUS_COLORS,
  CHART_PALETTE,
  getPriorityColor,
  getStatusColor,
  normalizePriorityDistribution,
  normalizeStatusDistribution
} from "./reportUtils";
import { useAuthStore } from "../../store/authStore";
import { getUserTierInfo } from "../../utils/roleUtils";
import { PaginationControl } from "../PaginationControl";
import { ScalableTrendChart } from "./ScalableTrendChart";
import { ScalableCategoricalChart } from "./ScalableCategoricalChart";
import { DualTelemetryHeader } from "./DualTelemetryHeader";
import { CHART_TOKENS } from "../../lib/chartTheme";

interface IncidentsTabProps {
  data?: IncidentsTabData;
  isLoading: boolean;
  page: number;
  pageSize: number;
  onPageChange: (newPage: number) => void;
  onPageSizeChange: (newPageSize: number) => void;
  monthlyData?: MonthlyReportData;
  isMonthlyLoading?: boolean;
}

export const IncidentsTab: React.FC<IncidentsTabProps> = ({
  data,
  isLoading,
  page,
  pageSize,
  onPageChange,
  onPageSizeChange,
  monthlyData,
  isMonthlyLoading,
}) => {
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const tierInfo = getUserTierInfo(user);
  const isCustomerSide = Boolean(user?.customer_id) || user?.role_type === "customer" || tierInfo.isCustomerAdmin;
  const isMspUser = Boolean(tierInfo.isMspUser || user?.role_type === "msp" || user?.is_superuser) && !user?.customer_id;
  const showTelemetry = isMspUser && !isCustomerSide;
  const [chartView, setChartView] = useState<"status" | "priority">("status");
  const [registrySearchQuery, setRegistrySearchQuery] = useState("");

  const filteredTableItems = useMemo(() => {
    if (!data?.table?.items) return [];
    if (!registrySearchQuery.trim()) return data.table.items;
    const q = registrySearchQuery.toLowerCase().trim();
    return data.table.items.filter((t) => {
      return (
        (t.ticket_number && t.ticket_number.toLowerCase().includes(q)) ||
        (t.title && t.title.toLowerCase().includes(q)) ||
        (t.customer && t.customer.toLowerCase().includes(q)) ||
        (t.status && t.status.toLowerCase().includes(q)) ||
        (t.priority && t.priority.toLowerCase().includes(q)) ||
        (t.assignment_group && t.assignment_group.toLowerCase().includes(q)) ||
        (t.assigned_agent && t.assigned_agent.toLowerCase().includes(q))
      );
    });
  }, [data?.table?.items, registrySearchQuery]);

  const priorityChartData = useMemo(
    () => normalizePriorityDistribution(data?.priority_distribution),
    [data?.priority_distribution]
  );

  const statusChartData = useMemo(
    () => normalizeStatusDistribution(data?.status_distribution),
    [data?.status_distribution]
  );

  const currentMonthData = monthlyData?.selected_month || (monthlyData?.months_summary && monthlyData.months_summary[monthlyData.months_summary.length - 1]);
  
  const prevMonthData = useMemo(() => {
    if (!monthlyData?.months_summary || !currentMonthData) return null;
    const [yearStr, monthStr] = (currentMonthData.month_str || "").split("-");
    const y = parseInt(yearStr, 10);
    const m = parseInt(monthStr, 10);
    if (!y || !m) return null;
    const prevDate = new Date(y, m - 2, 1);
    const prevTargetStr = `${prevDate.getFullYear()}-${String(prevDate.getMonth() + 1).padStart(2, "0")}`;
    return monthlyData.months_summary.find((item) => item.month_str === prevTargetStr) || null;
  }, [monthlyData, currentMonthData]);

  const getMonthDateRange = (monthStr?: string): string | undefined => {
    if (!monthStr) return undefined;
    const parts = monthStr.split("-");
    const y = parseInt(parts[0], 10);
    const m = parseInt(parts[1], 10);
    if (!y || !m) return undefined;
    const lastDay = new Date(y, m, 0).getDate();
    return `${monthStr}-01:${monthStr}-${String(lastDay).padStart(2, "0")}`;
  };

  if (isLoading || !data) {
    return (
      <div className="space-y-4 animate-pulse">
        <div className="grid grid-cols-2 md:grid-cols-6 gap-3">
          {[...Array(6)].map((_, i) => (
            <div key={i} className="h-24 bg-white border border-slate-200 rounded-lg" />
          ))}
        </div>
        <div className="h-64 bg-white border border-slate-200 rounded-lg" />
      </div>
    );
  }

  const total = data.total_incidents || 1;
  const openPct = Math.round((data.open / total) * 100);
  const resolvedPct = Math.round((data.resolved / total) * 100);
  const closedPct = Math.max(0, 100 - openPct - resolvedPct);

  return (
    <div className="space-y-6">
      {/* Dual Telemetry & Comparison Console (Left Half: Customer Cards | Right Half: Monthly Cards) */}
      <DualTelemetryHeader monthlyData={monthlyData} isLoading={isMonthlyLoading} />

      {/* 1. Panoramic Incident Lifecycle & Telemetry Command Strip */}
      <div
        className="rounded-lg border border-slate-200/80 shadow-xs overflow-hidden"
        style={{
          background: "linear-gradient(135deg, rgba(255,255,255,0.98) 0%, rgba(248,250,252,0.95) 100%)",
        }}
      >
        <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-slate-100">

          {/* UNIFIED ZONE: Incident Inflow & Lifecycle Conduit (6 cols) */}
          <div className="lg:col-span-6 p-4 sm:p-5 flex flex-col justify-between space-y-4">
            {/* Header: Title, Total Volume, Active In-Flight Badge, All Incidents Link */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                <div className="shrink-0 text-blue-700">
                  <FileText className="h-4 w-4" />
                </div>
                <div>
                  <h4 className="text-[13px] font-bold text-slate-800 tracking-tight truncate">Incident Inflow</h4>
                  <p className="text-[11px] text-slate-500 truncate">Total volume recorded and continuous stage progression</p>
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
                  {data.open} Active ({openPct}%)
                </span>
                <span className="text-[11px] font-bold text-slate-500 bg-slate-100 px-2.5 py-1 rounded-md whitespace-nowrap shrink-0">
                  Inflow
                </span>
              </div>
            </div>

            {/* Continuous Proportional Ribbon */}
            <div>
              <div className="flex items-center justify-between text-[10px] text-slate-400 mb-1.5">
                <span className="font-semibold tracking-wider text-[9.5px]">Lifecycle Conduit Distribution</span>
                <span className="hidden sm:inline">Stage progression</span>
              </div>
              <div className="h-3.5 w-full bg-[#E3EAF1] rounded-full flex overflow-hidden p-0.5 shadow-2xs">
                <div
                  style={{ width: `${openPct}%`, backgroundColor: CHART_TOKENS.series1 }}
                  className="h-full rounded-l-full transition-opacity"
                  title={`Active: ${data.open} (${openPct}%)`}
                />
                <div
                  style={{ width: `${resolvedPct}%`, backgroundColor: CHART_TOKENS.series2 }}
                  className="h-full transition-opacity"
                  title={`Resolved: ${data.resolved} (${resolvedPct}%)`}
                />
                <div
                  style={{ width: `${closedPct}%`, backgroundColor: CHART_TOKENS.context }}
                  className="h-full rounded-r-full transition-opacity"
                  title={`Closed: ${data.closed} (${closedPct}%)`}
                />
              </div>
            </div>

            {/* Interactive Connected Pipeline Stages */}
            <div className="grid grid-cols-3 gap-2">
              <div
                className="p-2.5 rounded-lg bg-[#F7FAFD] border border-[#CFE3F6] text-left"
              >
                <div className="text-[10px] font-bold flex items-center justify-between" style={{ color: CHART_TOKENS.series1 }}>
                  <span>1. Active In-Flight</span>
                  <span className="text-[10px] font-semibold">{openPct}%</span>
                </div>
                <div className="text-[18px] font-extrabold text-[#2A262C] mt-0.5">{data.open}</div>
              </div>

              <div
                className="p-2.5 rounded-lg bg-[#F7FAFD] border border-[#CFE3F6] text-left"
              >
                <div className="text-[10px] font-bold flex items-center justify-between" style={{ color: CHART_TOKENS.series2 }}>
                  <span>2. Resolved</span>
                  <span className="text-[10px] font-semibold">{resolvedPct}%</span>
                </div>
                <div className="text-[18px] font-extrabold text-[#2A262C] mt-0.5">{data.resolved}</div>
              </div>

              <div
                className="p-2.5 rounded-lg bg-[#F7FAFD] border border-[#CFE3F6] text-left"
              >
                <div className="text-[10px] font-bold text-[#69666D] flex items-center justify-between">
                  <span>3. Closed</span>
                  <span className="text-[10px] text-slate-400 font-semibold">{closedPct}%</span>
                </div>
                <div className="text-[18px] font-extrabold text-slate-800 mt-0.5">{data.closed}</div>
              </div>
            </div>
          </div>

          {/* ZONE 2: Attention & Action Hub (6 cols) */}
          <div className="lg:col-span-6 p-4 sm:p-5 flex flex-col justify-between bg-slate-50/30 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="shrink-0 text-rose-600">
                  <AlertCircle className="h-4 w-4" />
                </div>
                <h4 className="text-[12px] font-bold text-slate-700 tracking-tight">Attention & Triage</h4>
              </div>
              <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-[8px] bg-rose-100 text-rose-700 border border-rose-200">
                Requires Action
              </span>
            </div>

            <div className="space-y-2.5 my-1">
              {/* Unassigned Triage Card */}
              <div
                className={`w-full p-2.5 rounded-lg border flex items-center justify-between text-left ${data.unassigned > 0
                    ? "bg-rose-50/80 border-rose-200 text-rose-900"
                    : "bg-emerald-50/50 border-emerald-200 text-emerald-900"
                  }`}
              >
                <div className="flex items-center gap-2">
                  <UserX className={`h-4 w-4 ${data.unassigned > 0 ? "text-rose-600" : "text-emerald-600"}`} />
                  <div>
                    <div className="text-[12px] font-bold">
                      {data.unassigned > 0 ? `${data.unassigned} Unassigned` : "Fully Assigned"}
                    </div>
                    <div className="text-[10px] text-slate-500">
                      {data.unassigned > 0 ? "Pending assignment" : "Queue balanced"}
                    </div>
                  </div>
                </div>
                <span className="text-[10.5px] font-bold px-2 py-0.5 rounded bg-white border border-current shadow-2xs">
                  Queue
                </span>
              </div>

              {/* Reopened Exception Card */}
              <div
                className="w-full p-2.5 rounded-lg bg-[#EEF6FD]/60 border border-[#CFE3F6] flex items-center justify-between text-left text-[#1B45A8]"
              >
                <div className="flex items-center gap-2">
                  <Repeat className="h-4 w-4 text-[#1B45A8]" />
                  <div>
                    <div className="text-[12px] font-bold">
                      {data.reopened} Reopened
                    </div>
                    <div className="text-[10px] text-slate-500">
                      Incidents returned to active queue
                    </div>
                  </div>
                </div>
                <span className="text-[10.5px] text-[#1B45A8] font-bold bg-white px-2 py-0.5 rounded border border-[#CFE3F6]">
                  {((data.reopened / total) * 100).toFixed(1)}% rate
                </span>
              </div>
            </div>
          </div>

        </div>
      </div>

      {/* 2. Charts Section */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">

        {/* Created vs Resolved Trend (Multi-chart dropdown: Area, Line, Bar, Pie, Doughnut, Funnel, Pyramid, Count, Table) */}
        <ScalableTrendChart
          className="lg:col-span-2"
          title="Created vs Resolved Over Time"
          subtitle="Velocity comparison"
          data={data?.created_vs_resolved || []}
          icon={TrendingUp}
          defaultVariant="area"
          barColor="#173F8A"
        />

        {/* Incident Status Breakdown (Multi-chart dropdown: Donut, Pie, Bar, Line, Area, Funnel, Pyramid, Count, Table) */}
        <ScalableCategoricalChart
          title={chartView === "status" ? "Status Distribution" : "Priority Distribution"}
          subtitle="Distribution breakdown"
          categoryLabel={chartView === "status" ? "Status" : "Priority"}
          valueLabel="Incidents"
          data={
            chartView === "status"
              ? (statusChartData || []).map((s) => ({ ...s, color: getStatusColor(s.name) }))
              : (priorityChartData || []).map((p) => ({ ...p, color: getPriorityColor(p.name) }))
          }
          icon={BarChart3}
          barColor="#173F8A"
          chartVariant="donut"
          showTopN={false}
          emptyMessage="No data available for the selected filters."
        />

      </div>

      {/* 3. Detailed Incidents Table */}
      <div
        className="overflow-hidden"
        style={{
          background: "linear-gradient(135deg, rgba(255,255,255,0.98) 0%, rgba(248,250,252,0.95) 100%)",
          borderRadius: "14px",
          border: "1px solid rgba(226,232,240,0.7)",
          boxShadow: "0 1px 3px rgba(0,0,0,0.03), 0 4px 16px rgba(23,63,138,0.03)",
        }}
      >
        <div className="p-4 sm:p-5 border-b border-slate-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-slate-50/60">
          <div>
            <h3 className="text-[14px] font-bold text-slate-900">Incident Analytics Registry</h3>
            <p className="text-[12px] text-slate-500 font-medium mt-0.5">
              Showing incidents matching active filters. Click any row to view full incident details.
            </p>
          </div>
          <div className="flex items-center gap-2.5">
            <div className="relative w-full sm:w-64">
              <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400 pointer-events-none" />
              <input
                type="text"
                placeholder="Search incidents..."
                value={registrySearchQuery}
                onChange={(e) => setRegistrySearchQuery(e.target.value)}
                className="w-full rounded-lg border border-slate-200 pl-9 pr-8 py-1.5 text-xs font-semibold text-slate-800 bg-white focus:border-[#173F8A] focus:ring-2 focus:ring-[#173F8A]/20 shadow-xs outline-none transition"
              />
              {registrySearchQuery && (
                <button
                  type="button"
                  onClick={() => setRegistrySearchQuery("")}
                  className="absolute right-2.5 top-2 text-slate-400 hover:text-slate-600 cursor-pointer"
                  title="Clear search"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
            <span
              className="text-[11.5px] font-bold px-3 py-1.5 rounded-[8px] whitespace-nowrap"
              style={{
                background: "rgba(23,63,138,0.08)",
                color: "#173F8A",
                border: "1px solid rgba(23,63,138,0.12)",
              }}
            >
              {registrySearchQuery.trim() ? `${filteredTableItems.length} of ${data.table.total}` : `${data.table.total} total matching`}
            </span>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-100/70 text-[11px] font-bold text-slate-600 tracking-wider">
                <th className="py-3 px-4 whitespace-nowrap">Incident #</th>
                <th className="py-3 px-4">Title</th>
                <th className="py-3 px-4 text-center whitespace-nowrap">Status</th>
                <th className="py-3 px-4 text-center whitespace-nowrap">Priority</th>
                <th className="py-3 px-4 text-center whitespace-nowrap">Response SLA</th>
                <th className="py-3 px-4 text-center whitespace-nowrap">Resolution SLA</th>
                <th className="py-3 px-4 whitespace-nowrap">Customer</th>
                <th className="py-3 px-4 whitespace-nowrap">Assignment Group</th>
                <th className="py-3 px-4 whitespace-nowrap">Assigned Agent</th>
                <th className="py-3 px-4 whitespace-nowrap">Created Date</th>
                <th className="py-3 px-4 whitespace-nowrap">Resolved Date</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-[12px] text-slate-700">
              {filteredTableItems && filteredTableItems.length > 0 ? (
                filteredTableItems.map((t) => {
                  const respBreached = t.response_sla === "Breached";
                  const resBreached = t.resolution_sla === "Breached";
                  return (
                    <tr
                      key={t.id}
                      onClick={() => navigate(getIncidentDetailRoute(user, t.id))}
                      className="hover:bg-blue-50/40 cursor-pointer transition-colors group"
                    >
                      <td className="py-3 px-4 font-mono font-bold text-[#173F8A] whitespace-nowrap">
                        {t.ticket_number}
                      </td>
                      <td className="py-3 px-4 font-medium text-slate-900 max-w-xs truncate">
                        {t.title}
                      </td>
                      <td className="py-3 px-4 font-medium text-center whitespace-nowrap">
                        <span className="inline-flex items-center px-2 py-0.5 rounded-[8px] text-[11px] bg-slate-100 text-slate-700 whitespace-nowrap">
                          {t.status}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-center whitespace-nowrap">
                        <span
                          className={`inline-flex items-center px-2.5 py-0.5 rounded text-[11px] font-bold whitespace-nowrap ${t.priority.includes("P1")
                              ? "bg-[#EEF6FD] text-[#153784] border border-[#CFE3F6]"
                              : t.priority.includes("P2")
                                ? "bg-[#EEF6FD] text-[#2356C7] border border-[#CFE3F6]"
                                : t.priority.includes("P3")
                                  ? "bg-[#EEF6FD] text-[#459BDF] border border-[#CFE3F6]"
                                  : "bg-[#F7FAFD] text-slate-700 border border-[#E3EAF1]"
                            }`}
                        >
                          {t.priority}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-center whitespace-nowrap">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] font-bold whitespace-nowrap ${respBreached
                              ? "bg-red-100 text-red-700 border border-red-200"
                              : "bg-emerald-50 text-emerald-700 border border-emerald-200"
                            }`}
                        >
                          {t.response_sla || "Met"}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-center whitespace-nowrap">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] font-bold whitespace-nowrap ${resBreached
                              ? "bg-red-100 text-red-700 border border-red-200"
                              : "bg-emerald-50 text-emerald-700 border border-emerald-200"
                            }`}
                        >
                          {t.resolution_sla || "Met"}
                        </span>
                      </td>
                      <td className="py-3 px-4 font-semibold text-slate-800 whitespace-nowrap">
                        {t.customer}
                      </td>
                      <td className="py-3 px-4 text-slate-600 whitespace-nowrap font-medium">
                        {t.assignment_group}
                      </td>
                      <td className="py-3 px-4 text-slate-600 font-medium whitespace-nowrap">
                        {t.assigned_agent}
                      </td>
                      <td className="py-3 px-4 text-slate-500 whitespace-nowrap">
                        {t.created_date ? new Date(t.created_date).toLocaleDateString() : "-"}
                      </td>
                      <td className="py-3 px-4 text-slate-500 whitespace-nowrap">
                        {t.resolved_date ? new Date(t.resolved_date).toLocaleDateString() : "-"}
                      </td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={11} className="py-8 text-center text-slate-400 font-bold tracking-widest text-lg">
                    ...
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Control */}
        <div className="border-t border-slate-200 px-4 py-3 bg-white">
          <PaginationControl
            currentPage={page}
            totalPages={Math.ceil(data.table.total / pageSize) || 1}
            totalCount={data.table.total}
            pageSize={pageSize}
            onPageChange={onPageChange}
            onPageSizeChange={onPageSizeChange}
            pageSizeOptions={[10, 20, 50, 100]}
            itemLabel="incidents"
          />
        </div>

      </div>

    </div>
  );
};
