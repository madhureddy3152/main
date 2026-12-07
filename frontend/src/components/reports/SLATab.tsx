import React, { useState, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import {
  ShieldCheck,
  ShieldAlert,
  AlertTriangle,
  Clock,
  TrendingUp,
  BarChart3,
  PieChart as PieIcon,
  CheckCircle2,
  Activity,
  Search,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  Zap,
  Target,
  FileText,
  Calendar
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
  Cell,
  ReferenceLine
} from "recharts";
import type { SLATabData, MonthlyReportData } from "../../hooks/useReports";
import { PRIORITY_COLORS, CHART_PALETTE } from "./reportUtils";
import { PaginationControl } from "../PaginationControl";
import { ScalableCategoricalChart } from "./ScalableCategoricalChart";
import { CHART_TOKENS } from "../../lib/chartTheme";

interface SLATabProps {
  data?: SLATabData;
  isLoading: boolean;
  monthlyData?: MonthlyReportData;
  isMonthlyLoading?: boolean;
}

export const SLATab: React.FC<SLATabProps> = ({
  data,
  isLoading,
  monthlyData,
  isMonthlyLoading,
}) => {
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

  const totalEvaluated = data.total_incidents || (data.sla_met || 0) + (data.sla_breached || 0);
  
  // Extract or compute distinct milestone data
  const respSla = data.response_sla || {
    evaluated: totalEvaluated,
    met: Math.max(0, totalEvaluated - (data.sla_breached || 0)),
    breached: data.sla_breached || 0,
    compliance_rate: totalEvaluated > 0 ? Number((((totalEvaluated - (data.sla_breached || 0)) / totalEvaluated) * 100).toFixed(1)) : 100,
    avg_time: data.avg_first_response_time || "15m"
  };

  const resSla = data.resolution_sla || {
    evaluated: totalEvaluated,
    met: Math.max(0, totalEvaluated - (data.sla_breached || 0)),
    breached: data.sla_breached || 0,
    compliance_rate: data.compliance_rate,
    avg_time: data.avg_resolution_time || "35m"
  };

  const total = totalEvaluated > 0 ? totalEvaluated : 1;
  const metPct = (((data.sla_met || 0) / total) * 100).toFixed(1);
  const atRiskPct = (((data.sla_at_risk || 0) / total) * 100).toFixed(1);
  const respBreachPct = (((respSla.breached || 0) / total) * 100).toFixed(1);
  const resBreachPct = (((resSla.breached || 0) / total) * 100).toFixed(1);

  return (
    <div className="space-y-6">
      {/* ────────────────────────────────────────────────────────────────────── */}
      {/* 1. EXECUTIVE SLA MILESTONES & PERFORMANCE CONSOLE                     */}
      {/* ────────────────────────────────────────────────────────────────────── */}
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
          
          {/* POD 1: SLA Milestones & Adherence Flow (6 cols) */}
          <div className="lg:col-span-6 p-4 sm:p-5 flex flex-col justify-between space-y-4">
            {/* Header: Title, Total Volume, & View All */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="shrink-0 text-blue-700">
                  <ShieldCheck className="h-4 w-4" />
                </div>
                <div>
                  <h4 className="text-[13px] font-bold text-slate-800 tracking-tight">SLA Milestones</h4>
                  <p className="text-[11px] text-slate-500">First response (MTTA) and resolution (MTTR) pipeline</p>
                </div>
              </div>

              <div className="flex items-center gap-2.5 shrink-0 flex-nowrap">
                <div className="flex items-baseline gap-1 shrink-0 whitespace-nowrap">
                  <span className="text-[22px] font-black text-slate-900 tracking-tight leading-none whitespace-nowrap">
                    {totalEvaluated}
                  </span>
                  <span className="text-[10.5px] font-semibold text-slate-400 whitespace-nowrap">Total</span>
                </div>
                <span className="text-[11px] font-bold text-slate-500 bg-slate-100 px-2 py-1 rounded-md whitespace-nowrap shrink-0">
                  Milestones
                </span>
              </div>
            </div>

            {/* Continuous Proportional Ribbon */}
            <div>
              <div className="flex items-center justify-between text-[10px] text-slate-400 mb-1.5">
                <span className="font-semibold tracking-wider text-[9.5px]">Continuous SLA Adherence Distribution</span>
                <span className="hidden sm:inline">Adherence breakdown</span>
              </div>
              <div className="h-3.5 w-full bg-[#E3EAF1] rounded-full flex overflow-hidden p-0.5 shadow-2xs">
                <div
                  style={{ width: `${metPct}%`, backgroundColor: "#047857" }}
                  className="h-full rounded-l-full transition-opacity"
                  title={`Both Met: ${data.sla_met} (${metPct}%)`}
                />
                <div
                  style={{ width: `${atRiskPct}%`, backgroundColor: "#0284C7" }}
                  className="h-full transition-opacity"
                  title={`At Risk: ${data.sla_at_risk} (${atRiskPct}%)`}
                />
                <div
                  style={{ width: `${respBreachPct}%`, backgroundColor: "#D97706" }}
                  className="h-full transition-opacity"
                  title={`Response Breached: ${respSla.breached} (${respBreachPct}%)`}
                />
                <div
                  style={{ width: `${resBreachPct}%`, backgroundColor: "#DC2626" }}
                  className="h-full rounded-r-full transition-opacity"
                  title={`Resolution Breached: ${resSla.breached} (${resBreachPct}%)`}
                />
              </div>
            </div>

            {/* Interactive Stage Filter Cards (4 Columns) */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {/* 1. Both Met */}
              <div
                className="p-2 rounded-lg bg-slate-50 border border-slate-200/80 text-left"
              >
                <div className="flex items-center justify-between">
                  <span className="text-[9.5px] font-bold tracking-tight text-emerald-700">Both Met</span>
                  <span className="text-[9.5px] text-slate-400 font-medium">{metPct}%</span>
                </div>
                <div className="text-[17px] font-extrabold text-slate-900 mt-0.5">
                  {data.sla_met}
                </div>
                <div className="text-[9px] text-slate-400 truncate mt-0.5">MTTA & MTTR</div>
              </div>

              {/* 2. At Risk */}
              <div
                className="p-2 rounded-lg bg-slate-50 border border-slate-200/80 text-left"
              >
                <div className="flex items-center justify-between">
                  <span className="text-[9.5px] font-bold tracking-tight text-sky-700">At Risk</span>
                  <span className="text-[9.5px] text-slate-400 font-medium">{atRiskPct}%</span>
                </div>
                <div className="text-[17px] font-extrabold text-slate-900 mt-0.5">
                  {data.sla_at_risk}
                </div>
                <div className="text-[9px] text-slate-400 truncate mt-0.5">≤ 30 mins</div>
              </div>

              {/* 3. Response Breach */}
              <div
                className="p-2 rounded-lg bg-slate-50 border border-slate-200/80 text-left"
                title="First Response Breached incidents"
              >
                <div className="flex items-center justify-between">
                  <span className="text-[9.5px] font-bold tracking-tight text-amber-700">Resp. Breach</span>
                  <span className="text-[9.5px] text-slate-400 font-medium">{respBreachPct}%</span>
                </div>
                <div className="text-[17px] font-extrabold text-slate-900 mt-0.5">
                  {respSla.breached}
                </div>
                <div className="text-[9px] text-slate-400 truncate mt-0.5">
                  {respSla.avg_time || data.avg_first_response_time}
                </div>
              </div>

              {/* 4. Resolution Breach */}
              <div
                className="p-2 rounded-lg bg-slate-50 border border-slate-200/80 text-left"
                title="Resolution Breached incidents"
              >
                <div className="flex items-center justify-between">
                  <span className="text-[9.5px] font-bold tracking-tight text-rose-700">Res. Breach</span>
                  <span className="text-[9.5px] text-slate-400 font-medium">{resBreachPct}%</span>
                </div>
                <div className="text-[17px] font-extrabold text-slate-900 mt-0.5">
                  {resSla.breached}
                </div>
                <div className="text-[9px] text-slate-400 truncate mt-0.5">
                  {resSla.avg_time || data.avg_resolution_time}
                </div>
              </div>
            </div>
          </div>

          {/* POD 2: RESPONSE SLA PERFORMANCE (3 cols) */}
          <div className="lg:col-span-3 p-4 sm:p-5 flex flex-col justify-between bg-sky-50/25 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="shrink-0 text-sky-700">
                  <Zap className="h-4 w-4" />
                </div>
                <div>
                  <h4 className="text-[12px] font-bold text-slate-800 tracking-tight">Response SLA</h4>
                  <p className="text-[11px] text-slate-500">First response (MTTA)</p>
                </div>
              </div>
              <span
                className="text-[10px] font-extrabold px-2 py-0.5 rounded-[8px] inline-block border"
                style={{
                  backgroundColor: respSla.compliance_rate >= 90 ? "#ECFDF5" : respSla.compliance_rate >= 70 ? "#FEF3C7" : "#FEF2F2",
                  color: respSla.compliance_rate >= 90 ? "#047857" : respSla.compliance_rate >= 70 ? "#D97706" : "#B91C1C",
                  borderColor: respSla.compliance_rate >= 90 ? "#A7F3D0" : respSla.compliance_rate >= 70 ? "#FDE68A" : "#FECACA",
                }}
              >
                {respSla.compliance_rate >= 90 ? "● Optimal" : respSla.compliance_rate >= 70 ? "▲ Monitor" : "✕ Breached"}
              </span>
            </div>

            {/* Circular Gauge and Target Info */}
            <div className="my-1 flex items-center justify-around gap-2">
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
                    stroke={respSla.compliance_rate >= 90 ? "#047857" : respSla.compliance_rate >= 70 ? "#0284C7" : "#B91C1C"}
                    strokeDasharray={`${Math.min(100, respSla.compliance_rate)}, 100`}
                    strokeWidth="3.5"
                    strokeLinecap="round"
                    fill="none"
                    d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                  />
                </svg>
                <div className="absolute text-[13px] font-black text-slate-800">
                  {respSla.compliance_rate}%
                </div>
              </div>

              <div className="text-right">
                <div className="text-[10.5px] text-slate-400">Target ≥ 95%</div>
                <div className="text-[12.5px] font-bold text-slate-800">
                  <span className="text-emerald-700">{respSla.met} Met</span>
                  <span className="text-slate-300 mx-1">/</span>
                  <span className="text-amber-700">{respSla.breached} Breach</span>
                </div>
                <div className="text-[10px] text-slate-400 mt-0.5">
                  Evaluated: <strong className="text-slate-600">{respSla.evaluated}</strong>
                </div>
              </div>
            </div>

            {/* Velocity Indicator */}
            <div className="pt-2 border-t border-slate-200/70 flex items-center justify-between text-[11px]">
              <div className="flex items-center gap-1.5 text-slate-500">
                <Clock className="h-3.5 w-3.5 text-sky-600 shrink-0" />
                <span className="text-[10px] text-slate-400 block leading-tight">Avg MTTA (Ack)</span>
              </div>
              <span className="font-bold text-slate-800">
                {respSla.avg_time || data.avg_first_response_time}
              </span>
            </div>
          </div>

          {/* POD 3: RESOLUTION SLA PERFORMANCE (3 cols) */}
          <div className="lg:col-span-3 p-4 sm:p-5 flex flex-col justify-between bg-indigo-50/20 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="shrink-0 text-indigo-700">
                  <Target className="h-4 w-4" />
                </div>
                <div>
                  <h4 className="text-[12px] font-bold text-slate-800 tracking-tight">Resolution SLA</h4>
                  <p className="text-[11px] text-slate-500">Incident fix (MTTR)</p>
                </div>
              </div>
              <span
                className="text-[10px] font-extrabold px-2 py-0.5 rounded-[8px] inline-block border"
                style={{
                  backgroundColor: resSla.compliance_rate >= 90 ? "#ECFDF5" : resSla.compliance_rate >= 70 ? "#FEF3C7" : "#FEF2F2",
                  color: resSla.compliance_rate >= 90 ? "#047857" : resSla.compliance_rate >= 70 ? "#D97706" : "#B91C1C",
                  borderColor: resSla.compliance_rate >= 90 ? "#A7F3D0" : resSla.compliance_rate >= 70 ? "#FDE68A" : "#FECACA",
                }}
              >
                {resSla.compliance_rate >= 90 ? "● Optimal" : resSla.compliance_rate >= 70 ? "▲ Monitor" : "✕ Breached"}
              </span>
            </div>

            {/* Circular Gauge and Target Info */}
            <div className="my-1 flex items-center justify-around gap-2">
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
                    stroke={resSla.compliance_rate >= 90 ? "#047857" : resSla.compliance_rate >= 70 ? "#0284C7" : "#B91C1C"}
                    strokeDasharray={`${Math.min(100, resSla.compliance_rate)}, 100`}
                    strokeWidth="3.5"
                    strokeLinecap="round"
                    fill="none"
                    d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                  />
                </svg>
                <div className="absolute text-[13px] font-black text-slate-800">
                  {resSla.compliance_rate}%
                </div>
              </div>

              <div className="text-right">
                <div className="text-[10.5px] text-slate-400">Target ≥ 95%</div>
                <div className="text-[12.5px] font-bold text-slate-800">
                  <span className="text-emerald-700">{resSla.met} Met</span>
                  <span className="text-slate-300 mx-1">/</span>
                  <span className="text-rose-700">{resSla.breached} Breach</span>
                </div>
                <div className="text-[10px] text-slate-400 mt-0.5">
                  Evaluated: <strong className="text-slate-600">{resSla.evaluated}</strong>
                </div>
              </div>
            </div>

            {/* Velocity Indicator */}
            <div className="pt-2 border-t border-slate-200/70 flex items-center justify-between text-[11px]">
              <div className="flex items-center gap-1.5 text-slate-500">
                <Activity className="h-3.5 w-3.5 text-indigo-600 shrink-0" />
                <span className="text-[10px] text-slate-400 block leading-tight">Avg MTTR (Fix)</span>
              </div>
              <span className="font-bold text-slate-800">
                {resSla.avg_time || data.avg_resolution_time}
              </span>
            </div>
          </div>

        </div>
      </div>

      {/* ────────────────────────────────────────────────────────────────────── */}
      {/* 3. CHARTS ROW 1: COMPLIANCE TREND & MULTI-SERIES BREACH VOLUME TREND  */}
      {/* ────────────────────────────────────────────────────────────────────── */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        
        {/* SLA Compliance Trend */}
        <div style={{ background: "linear-gradient(135deg, rgba(255,255,255,0.98) 0%, rgba(248,250,252,0.95) 100%)", borderRadius: "14px", border: "1px solid rgba(226,232,240,0.7)", padding: "20px", boxShadow: "0 1px 3px rgba(0,0,0,0.03), 0 4px 16px rgba(23,63,138,0.03)", overflow: "hidden" }}>
          <div className="flex items-center justify-between pb-3 border-b border-slate-100">
            <h3 className="text-[14px] font-bold text-slate-800 flex items-center gap-2">
              <TrendingUp className="h-4 w-4 text-[#173F8A]" />
              SLA Compliance Trend (%)
            </h3>
            <span className="text-[11px] text-slate-400">Target benchmark 95%</span>
          </div>
          <div className="h-60 mt-3 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={data.compliance_trend} margin={{ top: 12, right: 20, left: -10, bottom: 5 }}>
                <CartesianGrid stroke={CHART_TOKENS.grid} strokeWidth={1} vertical={false} />
                <XAxis
                  dataKey="date"
                  tick={{ fontSize: 11, fill: CHART_TOKENS.textSecondary }}
                  tickLine={false}
                  axisLine={{ stroke: CHART_TOKENS.axis }}
                  padding={{ left: 24, right: 24 }}
                />
                <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: CHART_TOKENS.textSecondary }} tickLine={false} axisLine={false} tickFormatter={(val) => `${val}%`} />
                <Tooltip
                  content={({ active, payload }) => {
                    if (active && payload && payload.length) {
                      const item = payload[0].payload;
                      return (
                        <div className="bg-slate-900/95 backdrop-blur-md text-white border border-slate-700/60 rounded-lg p-3 shadow-2xl text-[12px] min-w-[170px]">
                          <p className="font-bold text-white text-[12px] mb-1.5">{item.date}</p>
                          <div className="space-y-1">
                            <div className="flex items-center justify-between text-slate-300">
                              <span className="text-slate-400">Overall SLA:</span>
                              <span className={`font-bold ${item.compliance >= 90 ? "text-sky-300" : "text-rose-300"}`}>
                                {item.compliance}%
                              </span>
                            </div>
                            {item.response_compliance !== undefined && (
                              <div className="flex items-center justify-between text-slate-300">
                                <span className="text-blue-300">Response SLA:</span>
                                <span className="font-bold text-white">{item.response_compliance}%</span>
                              </div>
                            )}
                            {item.resolution_compliance !== undefined && (
                              <div className="flex items-center justify-between text-slate-300">
                                <span className="text-rose-300">Resolution SLA:</span>
                                <span className="font-bold text-white">{item.resolution_compliance}%</span>
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    }
                    return null;
                  }}
                />
                <ReferenceLine
                  y={95}
                  stroke={CHART_TOKENS.text}
                  strokeDasharray="4 4"
                  strokeWidth={1}
                  label={{ value: "Target: ≥95%", position: "top", fill: CHART_TOKENS.textSecondary, fontSize: 10 }}
                />
                <Legend wrapperStyle={{ fontSize: "11px", paddingTop: "5px" }} />
                <Area
                  type="monotone"
                  dataKey="response_compliance"
                  name="Response SLA %"
                  stroke="#0284C7"
                  strokeWidth={2}
                  fillOpacity={0.08}
                  fill="#0284C7"
                  dot={false}
                  activeDot={{ r: 4, strokeWidth: 2, fill: "#0284C7", stroke: "#FFFFFF" }}
                />
                <Area
                  type="monotone"
                  dataKey="resolution_compliance"
                  name="Resolution SLA %"
                  stroke="#153784"
                  strokeWidth={2}
                  fillOpacity={0.08}
                  fill="#153784"
                  dot={false}
                  activeDot={{ r: 4, strokeWidth: 2, fill: "#153784", stroke: "#FFFFFF" }}
                />
                <Line
                  type="monotone"
                  dataKey="compliance"
                  name="Overall SLA %"
                  stroke="#94A3B8"
                  strokeWidth={1.5}
                  strokeDasharray="3 3"
                  dot={false}
                  activeDot={{ r: 3 }}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* SLA Breach Volume Trend with Response & Resolution Breakdown */}
        <div style={{ background: "linear-gradient(135deg, rgba(255,255,255,0.98) 0%, rgba(248,250,252,0.95) 100%)", borderRadius: "14px", border: "1px solid rgba(226,232,240,0.7)", padding: "20px", boxShadow: "0 1px 3px rgba(0,0,0,0.03), 0 4px 16px rgba(23,63,138,0.03)", overflow: "hidden" }}>
          <div className="flex items-center justify-between pb-3 border-b border-slate-100">
            <h3 className="text-[14px] font-bold text-slate-800 flex items-center gap-2">
              <ShieldAlert className="h-4 w-4 text-rose-600" />
              SLA Breach Volume Trend
            </h3>
            <span className="text-[11px] text-slate-400">Response vs Resolution breaches</span>
          </div>
          <div className="h-60 mt-3 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.breach_trend} margin={{ top: 12, right: 15, left: -10, bottom: 5 }}>
                <CartesianGrid stroke={CHART_TOKENS.grid} strokeWidth={1} vertical={false} />
                <XAxis
                  dataKey="date"
                  tick={{ fontSize: 11, fill: CHART_TOKENS.textSecondary }}
                  tickLine={false}
                  axisLine={{ stroke: CHART_TOKENS.axis }}
                  padding={{ left: 24, right: 24 }}
                />
                <YAxis tick={{ fontSize: 11, fill: "#64748B" }} tickLine={false} axisLine={false} />
                <Tooltip
                  content={({ active, payload }) => {
                    if (active && payload && payload.length) {
                      const item = payload[0].payload;
                      return (
                        <div className="bg-slate-900/95 backdrop-blur-md text-white border border-slate-700/60 rounded-lg p-3 shadow-2xl text-[12px] min-w-[170px]">
                          <p className="font-bold text-white text-[12px] mb-1.5">{item.date}</p>
                          <div className="space-y-1">
                            <div className="flex items-center justify-between text-slate-300 gap-2">
                              <span className="flex items-center gap-1.5 text-rose-400">
                                <span className="h-2 w-2 rounded-full bg-[#B91C1C]" />
                                Resolution Breach:
                              </span>
                              <span className="font-bold text-white">{item.resolution_breached ?? item.breached}</span>
                            </div>
                            <div className="flex items-center justify-between text-slate-300 gap-2">
                              <span className="flex items-center gap-1.5 text-sky-400">
                                <span className="h-2 w-2 rounded-full bg-[#5CBFED]" />
                                Response Breach:
                              </span>
                              <span className="font-bold text-white">{item.response_breached ?? 0}</span>
                            </div>
                            <div className="flex items-center justify-between text-slate-300 gap-2 pt-1 border-t border-slate-800">
                              <span className="flex items-center gap-1.5 text-blue-400">
                                <span className="h-2 w-2 rounded-full bg-[#153784]" />
                                SLA Met:
                              </span>
                              <span className="font-bold text-white">{item.met}</span>
                            </div>
                          </div>
                        </div>
                      );
                    }
                    return null;
                  }}
                />
                <Legend wrapperStyle={{ fontSize: "11px", paddingTop: "5px" }} />
                <Bar dataKey="resolution_breached" name="Resolution Breached" fill="#B91C1C" maxBarSize={22} radius={[4, 4, 0, 0]} />
                <Bar dataKey="response_breached" name="Response Breached" fill="#5CBFED" maxBarSize={22} radius={[4, 4, 0, 0]} />
                <Bar dataKey="met" name="SLA Met" fill="#153784" maxBarSize={22} radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

      </div>

      {/* ────────────────────────────────────────────────────────────────────── */}
      {/* 4. CHARTS ROW 2: STATUS DISTRIBUTION & PERFORMANCE BY PRIORITY        */}
      {/* ────────────────────────────────────────────────────────────────────── */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">

        {/* SLA Status Distribution */}
        <ScalableCategoricalChart
          title="SLA Status Breakdown"
          categoryLabel="Status"
          valueLabel="Incidents"
          data={(data.status_distribution || []).map((item) => ({
            ...item,
            color: item.name.toLowerCase().includes("met")
              ? "#047857"
              : item.name.toLowerCase().includes("risk")
              ? "#D97706"
              : "#B91C1C",
          }))}
          icon={PieIcon}
          chartVariant="donut"
          showTopN={false}
          emptyMessage="No SLA status data available"
        />

        {/* Performance by Priority with Response & Resolution breakdown in Tooltip */}
        <div className="lg:col-span-2" style={{ background: "linear-gradient(135deg, rgba(255,255,255,0.98) 0%, rgba(248,250,252,0.95) 100%)", borderRadius: "14px", border: "1px solid rgba(226,232,240,0.7)", padding: "20px", boxShadow: "0 1px 3px rgba(0,0,0,0.03), 0 4px 16px rgba(23,63,138,0.03)", overflow: "hidden" }}>
          <div className="flex items-center justify-between pb-3 border-b border-slate-100">
            <h3 className="text-[14px] font-bold text-slate-800 flex items-center gap-2">
              <BarChart3 className="h-4 w-4 text-[#173F8A]" />
              SLA Performance by Priority
            </h3>
            <span className="text-[11px] text-slate-400">Response vs Resolution adherence</span>
          </div>
          <div className="h-60 mt-3 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.priority_performance} margin={{ top: 12, right: 20, left: -10, bottom: 5 }}>
                <CartesianGrid stroke={CHART_TOKENS.grid} strokeWidth={1} vertical={false} />
                <XAxis dataKey="priority" tick={{ fontSize: 11, fill: CHART_TOKENS.textSecondary }} tickLine={false} axisLine={{ stroke: CHART_TOKENS.axis }} />
                <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: CHART_TOKENS.textSecondary }} tickLine={false} axisLine={false} tickFormatter={(val) => `${val}%`} />
                <Tooltip
                  content={({ active, payload }) => {
                    if (active && payload && payload.length) {
                      const item = payload[0].payload;
                      return (
                        <div className="bg-slate-900/95 backdrop-blur-md text-white border border-slate-700/60 rounded-lg p-3 shadow-2xl text-[12px] min-w-[180px]">
                          <p className="font-bold text-white text-[12px] mb-1.5">{item.priority}</p>
                          <div className="space-y-1 text-[11px]">
                            <div className="flex items-center justify-between text-slate-300">
                              <span className="text-slate-400">Overall SLA:</span>
                              <span className={`font-bold ${item.compliance >= 90 ? "text-sky-300" : "text-[#B91C1C]"}`}>
                                {item.compliance}%
                              </span>
                            </div>
                            <div className="flex items-center justify-between text-slate-300">
                              <span className="text-blue-300">Response SLA:</span>
                              <span className="font-bold text-white">
                                {item.response_compliance ?? 100}%
                              </span>
                            </div>
                            <div className="flex items-center justify-between text-slate-300">
                              <span className="text-rose-300">Resolution SLA:</span>
                              <span className="font-bold text-white">
                                {item.resolution_compliance ?? item.compliance}%
                              </span>
                            </div>
                            <div className="flex items-center justify-between text-slate-300 pt-1 border-t border-slate-800">
                              <span className="text-slate-400">Total Incidents:</span>
                              <span className="font-bold text-white">{item.total}</span>
                            </div>
                          </div>
                          <span className="text-[10px] text-blue-400 font-semibold block mt-1.5 pt-1 border-t border-slate-800">
                            Click to view incidents &rarr;
                          </span>
                        </div>
                      );
                    }
                    return null;
                  }}
                />
                <ReferenceLine
                  y={95}
                  stroke={CHART_TOKENS.text}
                  strokeDasharray="4 4"
                  strokeWidth={1}
                  label={{ value: "Target: ≥95%", position: "top", fill: CHART_TOKENS.textSecondary, fontSize: 10 }}
                />
                <Legend wrapperStyle={{ fontSize: "11px", paddingTop: "5px" }} />
                <Bar
                  dataKey="response_compliance"
                  name="Response SLA %"
                  fill="#0284C7"
                  maxBarSize={28}
                  radius={[4, 4, 0, 0]}
                />
                <Bar
                  dataKey="resolution_compliance"
                  name="Resolution SLA %"
                  fill="#153784"
                  maxBarSize={28}
                  radius={[4, 4, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

      </div>

      {/* ────────────────────────────────────────────────────────────────────── */}
      {/* 5. SLA ASSIGNMENT GROUP TABLE (WITH RESPONSE & RESOLUTION COLUMNS)     */}
      {/* ────────────────────────────────────────────────────────────────────── */}
      <SLAGroupTable data={data.table || []} />

    </div>
  );
};

interface SLAGroupRow {
  assignment_group: string;
  total_incidents: number;
  sla_met: number;
  sla_breached: number;
  compliance_rate: number;
  response_breached?: number;
  response_compliance?: number;
  resolution_breached?: number;
  resolution_compliance?: number;
  avg_response_time: string;
  avg_resolution_time: string;
}

const SLAGroupTable: React.FC<{
  data: SLAGroupRow[];
  onDrillDown?: (params: Record<string, string>) => void;
}> = ({ data, onDrillDown }) => {
  const [search, setSearch] = useState("");
  const [sortKey, setSortKey] = useState<keyof SLAGroupRow>("total_incidents");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const filteredData = useMemo(() => {
    if (!search.trim()) return data;
    const q = search.trim().toLowerCase();
    return data.filter((row) =>
      row.assignment_group.toLowerCase().includes(q)
    );
  }, [data, search]);

  const sortedData = useMemo(() => {
    return [...filteredData].sort((a, b) => {
      const valA = a[sortKey];
      const valB = b[sortKey];
      if (typeof valA === "string" && typeof valB === "string") {
        return sortDir === "asc"
          ? valA.localeCompare(valB)
          : valB.localeCompare(valA);
      }
      return sortDir === "asc"
        ? Number(valA ?? 0) - Number(valB ?? 0)
        : Number(valB ?? 0) - Number(valA ?? 0);
    });
  }, [filteredData, sortKey, sortDir]);

  const totalCount = sortedData.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
  const paginatedData = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return sortedData.slice(start, start + pageSize);
  }, [sortedData, currentPage, pageSize]);

  const handleSort = (key: keyof SLAGroupRow) => {
    if (sortKey === key) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(key);
      setSortDir("desc");
    }
  };

  const renderSortIcon = (_key: keyof SLAGroupRow) => {
    return null;
  };

  return (
    <div
      style={{
        background: "linear-gradient(135deg, rgba(255,255,255,0.98) 0%, rgba(248,250,252,0.95) 100%)",
        borderRadius: "14px",
        border: "1px solid rgba(226,232,240,0.8)",
        boxShadow: "0 1px 3px rgba(0,0,0,0.03), 0 4px 16px rgba(23,63,138,0.03)",
        overflow: "hidden",
      }}
    >
      <div className="p-4 sm:p-5 border-b border-slate-200/80 bg-slate-50/60 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h3 className="text-[14px] font-bold text-slate-900">SLA Performance by Assignment Group</h3>
          <p className="text-[12px] text-slate-500 font-medium mt-0.5">
            Breakdown of Response SLA, Resolution SLA, and overall target adherence by team.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <div className="relative w-full sm:w-64">
            <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Search groups..."
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setCurrentPage(1);
              }}
              className="w-full pl-8 pr-3 py-1.5 bg-white border border-slate-200 rounded-lg text-[12px] text-slate-700 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-blue-500"
            />
          </div>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse table-fixed min-w-[840px]">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-100/70 text-[11px] font-bold text-slate-600 tracking-wider whitespace-nowrap">
              <th
                onClick={() => handleSort("assignment_group")}
                className="py-3 px-4 w-[24%] cursor-pointer hover:bg-slate-200/60 transition group select-none"
              >
                <div className="flex items-center gap-1.5">
                  <span>Assignment Group</span>
                  {renderSortIcon("assignment_group")}
                </div>
              </th>
              <th
                onClick={() => handleSort("total_incidents")}
                className="py-3 px-3 w-[10%] cursor-pointer hover:bg-slate-200/60 transition group select-none text-right"
              >
                <div className="flex items-center justify-end gap-1">
                  <span>Total</span>
                  {renderSortIcon("total_incidents")}
                </div>
              </th>
              <th
                onClick={() => handleSort("response_compliance")}
                className="py-3 px-3 w-[14%] cursor-pointer hover:bg-slate-200/60 transition group select-none text-right"
              >
                <div className="flex items-center justify-end gap-1 text-blue-700">
                  <span>Resp SLA %</span>
                  {renderSortIcon("response_compliance")}
                </div>
              </th>
              <th
                onClick={() => handleSort("resolution_compliance")}
                className="py-3 px-3 w-[14%] cursor-pointer hover:bg-slate-200/60 transition group select-none text-right"
              >
                <div className="flex items-center justify-end gap-1 text-rose-700">
                  <span>Res SLA %</span>
                  {renderSortIcon("resolution_compliance")}
                </div>
              </th>
              <th
                onClick={() => handleSort("compliance_rate")}
                className="py-3 px-4 w-[18%] cursor-pointer hover:bg-slate-200/60 transition group select-none"
              >
                <div className="flex items-center gap-1.5">
                  <span>Overall %</span>
                  {renderSortIcon("compliance_rate")}
                </div>
              </th>
              <th className="py-3 px-3 w-[10%] text-right">Avg Response</th>
              <th className="py-3 px-3 w-[10%] text-right">Avg MTTR</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-[12px] text-slate-700">
            {paginatedData.length > 0 ? (
              paginatedData.map((row, idx) => {
                const respComp = row.response_compliance !== undefined ? row.response_compliance : 100;
                const resComp = row.resolution_compliance !== undefined ? row.resolution_compliance : row.compliance_rate;
                return (
                  <tr
                    key={idx}
                    className="hover:bg-slate-50/60 transition-colors"
                  >
                    <td className="py-3 px-4 font-bold text-[#173F8A] truncate" title={row.assignment_group}>
                      {row.assignment_group}
                    </td>
                    <td className="py-3 px-3 font-semibold text-right">{row.total_incidents}</td>
                    
                    {/* Response SLA % */}
                    <td className="py-3 px-3 text-right">
                      <span className={`inline-block font-bold px-2 py-0.5 rounded text-[11px] ${
                        respComp >= 90 ? "bg-[#EEF6FD] text-[#1B45A8]" : "bg-[#FEE2E2] text-[#B91C1C]"
                      }`}>
                        {respComp}%
                      </span>
                    </td>

                    {/* Resolution SLA % */}
                    <td className="py-3 px-3 text-right">
                      <span className={`inline-block font-bold px-2 py-0.5 rounded text-[11px] ${
                        resComp >= 90 ? "bg-[#ECFDF5] text-[#047857]" : "bg-[#FEE2E2] text-[#B91C1C]"
                      }`}>
                        {resComp}%
                      </span>
                    </td>

                    {/* Overall SLA % with progress bar */}
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-2">
                        <span className={`font-bold text-[11px] w-9 ${row.compliance_rate >= 90 ? "text-[#047857]" : row.compliance_rate >= 70 ? "text-[#B45309]" : "text-[#B91C1C]"}`}>
                          {row.compliance_rate}%
                        </span>
                        <div className="w-14 bg-[#E3EAF1] rounded-full h-1.5 overflow-hidden">
                          <div
                            className="h-full rounded-full"
                            style={{
                              width: `${Math.min(100, Math.max(0, row.compliance_rate))}%`,
                              backgroundColor: row.compliance_rate >= 90 ? CHART_TOKENS.success : row.compliance_rate >= 70 ? CHART_TOKENS.warning : CHART_TOKENS.danger
                            }}
                          />
                        </div>
                      </div>
                    </td>

                    <td className="py-3 px-3 text-slate-600 text-right">{row.avg_response_time}</td>
                    <td className="py-3 px-3 text-slate-600 text-right">{row.avg_resolution_time}</td>
                  </tr>
                );
              })
            ) : (
              <tr>
                <td colSpan={7} className="py-8 text-center text-slate-400 font-bold tracking-widest text-lg">
                  ...
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <PaginationControl
        currentPage={currentPage}
        totalPages={totalPages}
        totalCount={totalCount}
        pageSize={pageSize}
        onPageChange={setCurrentPage}
        onPageSizeChange={(newSize) => {
          setPageSize(newSize);
          setCurrentPage(1);
        }}
        itemLabel="groups"
      />
    </div>
  );
};
