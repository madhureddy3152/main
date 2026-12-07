import React from "react";
import {
  Repeat,
  Percent,
  TrendingUp,
  FolderTree,
  Layers,
  BarChart3,
  Calendar,
  ExternalLink,
  ShieldCheck,
  CheckCircle2,
  AlertCircle
} from "lucide-react";
import {
  ResponsiveContainer,
  LineChart,
  Line,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Cell
} from "recharts";
import type { ReopenedTabData, MonthlyReportData } from "../../hooks/useReports";
import { PRIORITY_COLORS, CHART_PALETTE, getPriorityColor } from "./reportUtils";
import { PaginationControl } from "../PaginationControl";
import { ScalableCategoricalChart } from "./ScalableCategoricalChart";
import { CHART_TOKENS } from "../../lib/chartTheme";

interface ReopenedTabProps {
  data?: ReopenedTabData;
  isLoading: boolean;
  page: number;
  pageSize: number;
  onPageChange: (newPage: number) => void;
  onPageSizeChange: (newPageSize: number) => void;
  monthlyData?: MonthlyReportData;
  isMonthlyLoading?: boolean;
}

export const ReopenedTab: React.FC<ReopenedTabProps> = ({
  data,
  isLoading,
  page,
  pageSize,
  onPageChange,
  onPageSizeChange,
  monthlyData,
  isMonthlyLoading,
}) => {
  if (isLoading || !data) {
    return (
      <div className="space-y-4 animate-pulse">
        <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
          {[...Array(3)].map((_, i) => (
            <div key={i} className="h-24 bg-white border border-slate-200 rounded-lg" />
          ))}
        </div>
        <div className="h-64 bg-white border border-slate-200 rounded-lg" />
      </div>
    );
  }

  const firstTimeResolvedPct = Math.max(0, 100 - Number(data.reopen_percentage || 0)).toFixed(1);

  return (
    <div className="space-y-6">
      {/* 1. Panoramic Quality Integrity & Reopen Friction Command Strip */}
      <div
        className="rounded-lg border border-slate-200/80 shadow-xs overflow-hidden"
        style={{
          background: "linear-gradient(135deg, rgba(255,255,255,0.98) 0%, rgba(248,250,252,0.95) 100%)",
        }}
      >
        <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-slate-100">
          
          {/* POD 1: First-Time-Right Resolution Integrity (4 cols) */}
          <div className="lg:col-span-4 p-4 sm:p-5 flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="shrink-0 text-[#047857]">
                  <ShieldCheck className="h-4 w-4" />
                </div>
                <div>
                  <h4 className="text-[12px] font-bold text-[#69666D] tracking-tight">Quality Integrity</h4>
                  <p className="text-[11px] text-[#69666D]">First-Time Resolution</p>
                </div>
              </div>
              <span className="text-[10px] font-extrabold px-2.5 py-1 rounded-[8px] bg-[#ECFDF5] text-[#047857] border border-[#A7F3D0]">
                Target: ≥ 95.0%
              </span>
            </div>

            <div className="mt-4 flex items-center justify-between">
              <div>
                <span className="text-[32px] font-black text-[#2A262C] tracking-tight leading-none">
                  {firstTimeResolvedPct}%
                </span>
                <span className="text-[11px] font-semibold text-[#69666D] ml-1.5">First-Time-Right</span>
                <p className="text-[11px] mt-1 font-medium flex items-center gap-1" style={{ color: CHART_TOKENS.success }}>
                  <CheckCircle2 className="h-3.5 w-3.5" style={{ color: CHART_TOKENS.success }} /> High resolution accuracy
                </p>
              </div>

              {/* Quality Radial Dial */}
              <div className="relative w-12 h-12 flex items-center justify-center">
                <svg className="w-12 h-12 transform -rotate-90">
                  <circle cx="24" cy="24" r="18" stroke="#E3EAF1" strokeWidth="3.5" fill="none" />
                  <circle
                    cx="24"
                    cy="24"
                    r="18"
                    stroke={CHART_TOKENS.success}
                    strokeWidth="3.5"
                    strokeDasharray={113}
                    strokeDashoffset={113 * (1 - Number(firstTimeResolvedPct) / 100)}
                    strokeLinecap="round"
                    fill="none"
                  />
                </svg>
                <span className="absolute text-[10px] font-bold text-[#2A262C]">✓</span>
              </div>
            </div>

            <div className="mt-4 p-2.5 rounded-lg bg-[#F7FAFD] border border-[#CFE3F6] flex items-center justify-between text-[11px]">
              <span className="text-[#69666D] font-medium">Service Integrity:</span>
              <span className="font-bold" style={{ color: CHART_TOKENS.success }}>Operational Excellence</span>
            </div>
          </div>

          {/* POD 2: Reopen Friction & Tolerance Gauge (5 cols) */}
          <div className="lg:col-span-5 p-4 sm:p-5 flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="shrink-0 text-[#1B45A8]">
                  <Repeat className="h-4 w-4" />
                </div>
                <div>
                  <h4 className="text-[12px] font-bold text-[#69666D] tracking-tight">Reopen Friction Rate</h4>
                  <p className="text-[11px] text-[#69666D]">Incidents reopened post-resolution</p>
                </div>
              </div>
              <span className={`text-[10px] font-extrabold px-2.5 py-1 rounded-[8px] ${
                Number(data.reopen_percentage) <= 5.0
                  ? "bg-[#ECFDF5] text-[#047857] border border-[#A7F3D0]"
                  : "bg-[#FEE2E2] text-[#B91C1C] border border-[#FECACA]"
              }`}>
                {Number(data.reopen_percentage) <= 5.0 ? "Within Tolerance" : "Elevated Friction"}
              </span>
            </div>

            <div className="mt-4 flex items-baseline justify-between">
              <div>
                <span className="text-[28px] font-black text-slate-900 tracking-tight leading-none">
                  {data.reopen_percentage}%
                </span>
                <span className="text-[11px] font-semibold text-slate-400 ml-1.5">Reopen Rate</span>
              </div>
              <div className="text-right">
                <span className="text-[20px] font-extrabold text-[#1B45A8]">{data.total_reopened}</span>
                <span className="text-[11px] text-slate-400 ml-1">Incidents</span>
              </div>
            </div>

            {/* Tolerance Visual Track */}
            <div className="mt-4 space-y-1.5">
              <div className="relative h-2.5 w-full bg-slate-100 rounded-full overflow-hidden">
                <div
                  style={{ width: `${Math.min(100, (Number(data.reopen_percentage) / 10) * 100)}%` }}
                  className={`h-full rounded-full transition-all ${
                    Number(data.reopen_percentage) <= 5.0 ? "bg-[#047857]" : "bg-[#B91C1C]"
                  }`}
                />
              </div>
              <div className="flex items-center justify-between text-[10px] text-slate-400">
                <span>0% Optimal</span>
                <span className="font-bold text-slate-600">5.0% Max Threshold</span>
                <span>10% Severe</span>
              </div>
            </div>
          </div>

          {/* POD 3: Actionable Reopen Audit (3 cols) */}
          <div className="lg:col-span-3 p-4 sm:p-5 flex flex-col justify-between bg-slate-50/30">
            <div className="flex items-center justify-between">
              <h4 className="text-[12px] font-bold text-slate-500 tracking-tight">Audit Stream</h4>
              <span className="text-[10px] font-semibold text-slate-500">Root-Cause Analysis</span>
            </div>

            <div className="my-2">
              <p className="text-[11px] text-slate-500 leading-relaxed">
                Reopened incidents indicate incomplete resolution, missed requirements, or recurring defects.
              </p>
            </div>

            <div
              className="w-full py-2 px-3 rounded-lg bg-slate-50 border border-slate-200/80 text-slate-600 text-[11px] font-semibold flex items-center justify-center gap-1.5 shadow-2xs"
            >
              <Repeat className="h-3.5 w-3.5 text-[#1B45A8]" />
              Total Reopened: {data.total_reopened}
            </div>
          </div>

        </div>
      </div>

      {/* 2. Charts Section: Reopened Trend, By Category, By Group, By Priority */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">

        {/* Reopened Trend */}
        <ScalableCategoricalChart
          className="lg:col-span-2"
          title="Reopened Incident Trend"
          subtitle="Daily frequency"
          categoryLabel="Date"
          valueLabel="Reopened"
          data={(data.reopened_trend || []).map((t) => ({ name: t.date, count: t.count }))}
          icon={TrendingUp}
          chartVariant="line"
          barColor="#173F8A"
          showTopN={false}
          emptyMessage="No reopened trend data"
        />

        {/* Reopened by Priority */}
        <ScalableCategoricalChart
          title="Reopened by Priority"
          categoryLabel="Priority"
          valueLabel="Reopened"
          data={(data.by_priority || []).map((item) => ({
            ...item,
            color: getPriorityColor(item.name),
          }))}
          dataKey="count"
          chartVariant="column"
          showTopN={false}
          icon={BarChart3}
          emptyMessage="No priority reopened incident data available"
        />

      </div>

      {/* Row 2 Charts: By Category & By Assignment Group */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">

        {/* Reopened by Category */}
        <ScalableCategoricalChart
          title="Reopened by Category"
          categoryLabel="Category"
          valueLabel="Reopened"
          data={data.by_category}
          dataKey="count"
          barColor="#173F8A"
          chartVariant="column"
          icon={FolderTree}
          emptyMessage="No category reopened incident data available for the selected filters."
        />

        {/* Reopened by Assignment Group */}
        <ScalableCategoricalChart
          title="Reopened by Assignment Group"
          categoryLabel="Assignment Group"
          valueLabel="Reopened"
          data={data.by_group}
          dataKey="count"
          barColor="#2563EB"
          chartVariant="column"
          icon={Layers}
          emptyMessage="No assignment group reopened incident data available for the selected filters."
        />

      </div>

      {/* 3. Detailed Reopened Incidents Table */}
      <div
        className="overflow-hidden"
        style={{
          background: "linear-gradient(135deg, rgba(255,255,255,0.98) 0%, rgba(248,250,252,0.95) 100%)",
          borderRadius: "14px",
          border: "1px solid rgba(226,232,240,0.7)",
          boxShadow: "0 1px 3px rgba(0,0,0,0.03), 0 4px 16px rgba(23,63,138,0.03)",
        }}
      >
        <div className="p-4 sm:p-5 border-b border-slate-200/80 bg-slate-50/60 flex items-center justify-between">
          <div>
            <h3 className="text-[14px] font-bold text-slate-900">Reopened Incident Registry</h3>
            <p className="text-[12px] text-slate-500 font-medium mt-0.5">
              Incidents that required customer or agent reopening after resolution.
            </p>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[800px]">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-100/70 text-[11px] font-bold text-slate-600 tracking-wider">
                <th className="py-3 px-4 whitespace-nowrap">Incident</th>
                <th className="py-3 px-4">Title</th>
                <th className="py-3 px-4 whitespace-nowrap">Customer</th>
                <th className="py-3 px-4 whitespace-nowrap">Priority</th>
                <th className="py-3 px-4 whitespace-nowrap">Assignment Group</th>
                <th className="py-3 px-4 whitespace-nowrap">Agent</th>
                <th className="py-3 px-4 whitespace-nowrap">Original Resolution Date</th>
                <th className="py-3 px-4 whitespace-nowrap">Reopened Date</th>
                <th className="py-3 px-4 whitespace-nowrap">Reopen Count</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-[12px] text-slate-700">
              {data.table.items && data.table.items.length > 0 ? (
                data.table.items.map((row) => (
                  <tr
                    key={row.id}
                    className="hover:bg-slate-50/60 transition-colors"
                  >
                    <td className="py-3 px-4 font-mono font-bold text-[#173F8A] whitespace-nowrap">
                      {row.ticket_number}
                    </td>
                    <td className="py-3 px-4 font-medium text-slate-900 max-w-xs truncate">
                      {row.title}
                    </td>
                    <td className="py-3 px-4 font-semibold text-slate-800 whitespace-nowrap">{row.customer}</td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] font-bold whitespace-nowrap ${
                          row.priority.includes("P1")
                            ? "bg-[#EEF6FD] text-[#153784] border border-[#CFE3F6]"
                            : row.priority.includes("P2")
                            ? "bg-[#EEF6FD] text-[#2356C7] border border-[#CFE3F6]"
                            : row.priority.includes("P3")
                            ? "bg-[#EEF6FD] text-[#459BDF] border border-[#CFE3F6]"
                            : "bg-[#F7FAFD] text-slate-700 border border-[#E3EAF1]"
                        }`}
                      >
                        {row.priority}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-slate-600 whitespace-nowrap font-medium">{row.assignment_group}</td>
                    <td className="py-3 px-4 text-slate-600 font-medium whitespace-nowrap">{row.agent}</td>
                    <td className="py-3 px-4 text-slate-500 whitespace-nowrap">
                      {row.resolved_at ? new Date(row.resolved_at).toLocaleDateString() : "-"}
                    </td>
                    <td className="py-3 px-4 text-slate-500 whitespace-nowrap">
                      {row.reopened_date ? new Date(row.reopened_date).toLocaleDateString() : "-"}
                    </td>
                    <td className="py-3 px-4 font-bold text-[#1B45A8]">
                      <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-bold bg-[#EEF6FD] text-[#1B45A8] border border-[#CFE3F6]">
                        {row.reopen_count}x
                      </span>
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={9} className="py-8 text-center text-slate-400 font-bold tracking-widest text-lg">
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
            pageSizeOptions={[10, 20, 50]}
            itemLabel="reopened incidents"
          />
        </div>

      </div>

    </div>
  );
};
