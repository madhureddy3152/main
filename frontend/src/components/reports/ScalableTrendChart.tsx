import React, { useState, useRef, useEffect, useMemo } from "react";
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  LineChart,
  Line,
  BarChart,
  Bar,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  LabelList,
} from "recharts";
import { ChevronDown, TrendingUp, Table as TableIcon } from "lucide-react";
import { CHART_TOKENS } from "../../lib/chartTheme";
import { CHART_ICONS } from "../UniversalChart";
import { REPORT_CHART_TYPES } from "./ScalableCategoricalChart";
import type { ChartTypeOption, ChartVariant } from "./ScalableCategoricalChart";

export interface TrendItemData {
  date: string;
  created: number;
  resolved: number;
  [key: string]: any;
}

export interface ScalableTrendChartProps {
  title: string;
  subtitle?: string;
  data: TrendItemData[];
  icon?: React.ComponentType<{ className?: string }>;
  defaultVariant?: ChartVariant;
  barColor?: string;
  className?: string;
}

export const ScalableTrendChart: React.FC<ScalableTrendChartProps> = ({
  title,
  subtitle,
  data = [],
  icon: Icon = TrendingUp,
  defaultVariant = "area",
  barColor = "#173F8A",
  className = "",
}) => {
  const [activeVariant, setActiveVariant] = useState<ChartVariant>(defaultVariant);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  // Click outside listener for dropdown
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
      }
    };
    if (dropdownOpen) {
      document.addEventListener("mousedown", handleClickOutside);
    }
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, [dropdownOpen]);

  // Totals computation
  const { totalCreated, totalResolved } = useMemo(() => {
    let c = 0;
    let r = 0;
    data.forEach((item) => {
      c += Number(item.created || 0);
      r += Number(item.resolved || 0);
    });
    return { totalCreated: c, totalResolved: r };
  }, [data]);

  const currentOption = useMemo(() => {
    return (
      REPORT_CHART_TYPES.find((ct) => ct.type === activeVariant) || {
        type: "area" as ChartVariant,
        label: "Area",
      }
    );
  }, [activeVariant]);

  // Aggregate pie/donut data
  const aggregateDonutData = useMemo(() => {
    return [
      { name: "Created", value: totalCreated, color: CHART_TOKENS.series1 },
      { name: "Resolved", value: totalResolved, color: CHART_TOKENS.series2 },
    ];
  }, [totalCreated, totalResolved]);

  const netBacklog = totalCreated - totalResolved;
  const resolutionEfficiency = totalCreated > 0 ? Math.round((totalResolved / totalCreated) * 100) : 100;

  return (
    <div
      className={`rounded-lg border border-slate-200/80 bg-white p-5 shadow-xs transition-shadow flex flex-col justify-between ${className}`}
      style={{
        boxSizing: "border-box",
        minHeight: "360px",
        overflow: "visible",
      }}
    >
      <div>
        {/* Header Row */}
        <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100/80" style={{ overflow: "visible" }}>
          {/* Left: Icon, Title & Subtitle */}
          <div className="flex items-center gap-2 min-w-0 flex-1 pr-2">
            {Icon && (
              <div className="shrink-0 flex items-center justify-center">
                <Icon className="h-4 w-4 shrink-0" style={{ color: barColor }} />
              </div>
            )}
            <div>
              <h3 className="text-[13px] font-bold text-slate-800 truncate" title={title}>
                {title}
              </h3>
              {subtitle && (
                <p className="text-[11px] text-slate-400 font-normal m-0 leading-tight">{subtitle}</p>
              )}
            </div>
          </div>

          {/* Right: Dropdown Graph Selection (Matches ScalableCategoricalChart style) */}
          <div className="flex items-center gap-2 shrink-0 flex-nowrap" style={{ overflow: "visible" }}>
            <div className="relative" ref={dropdownRef} style={{ overflow: "visible" }}>
              <button
                type="button"
                onClick={() => setDropdownOpen((p) => !p)}
                className="flex items-center gap-1.5 px-2.5 py-1.5 text-[11.5px] font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-200/90 rounded-lg transition-colors cursor-pointer shadow-xs"
                title="Select which graph to display"
              >
                <span className="flex items-center shrink-0">
                  {CHART_ICONS[activeVariant] || CHART_ICONS.area}
                </span>
                <span className="font-semibold text-[11.5px] text-slate-700">
                  {currentOption.label}
                </span>
                <ChevronDown className={`w-3.5 h-3.5 text-slate-400 transition-transform duration-200 ${dropdownOpen ? "rotate-180" : ""}`} />
              </button>

              {/* Floating Dropdown Menu */}
              {dropdownOpen && (
                <div
                  className="absolute right-0 top-full mt-1.5 w-44 bg-white rounded-lg shadow-xl border border-slate-100 py-1.5 overflow-hidden"
                  style={{ zIndex: 9999, filter: "drop-shadow(0 8px 20px rgba(0,0,0,0.13))" }}
                >
                  {REPORT_CHART_TYPES.map((ct) => {
                    const active = activeVariant === ct.type;
                    return (
                      <button
                        key={ct.type}
                        type="button"
                        onClick={() => {
                          setActiveVariant(ct.type);
                          setDropdownOpen(false);
                        }}
                        className={`w-full flex items-center gap-2.5 px-3 py-2 text-[12.5px] text-left transition-colors cursor-pointer ${
                          active
                            ? "bg-teal-50 text-teal-700 font-semibold"
                            : "text-slate-700 hover:bg-slate-50 font-normal"
                        }`}
                      >
                        <span className="flex items-center shrink-0">
                          {CHART_ICONS[ct.type] || CHART_ICONS.area}
                        </span>
                        <span>{ct.label}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Sub-header context line */}
        {data.length > 0 && activeVariant !== "table" && (
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400 pt-2 pb-1">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-blue-50 text-blue-800 border border-blue-200/70 font-bold">
                Created: {totalCreated}
              </span>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-sky-50 text-sky-800 border border-sky-200/70 font-bold">
                Resolved: {totalResolved}
              </span>
              <span className="font-medium text-slate-500">
                over {data.length} periods
              </span>
            </div>
            <span className="text-slate-400">
              Net Backlog: <strong className={netBacklog > 0 ? "text-amber-600" : "text-emerald-600"}>{netBacklog > 0 ? `+${netBacklog}` : netBacklog}</strong>
            </span>
          </div>
        )}
      </div>

      {/* Main Chart Body */}
      <div className="w-full flex-1 flex flex-col justify-center mt-2">
        {data.length === 0 ? (
          <div className="flex items-center justify-center h-48 text-slate-400 text-[13px]">
            No volume trend data available for this range
          </div>
        ) : activeVariant === "area" ? (
          /* 1. AREA CHART */
          <div className="h-[255px] w-full min-h-[240px]">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={data} margin={{ top: 22, right: 24, left: -10, bottom: 16 }}>
                <CartesianGrid stroke={CHART_TOKENS.grid} strokeWidth={1} vertical={false} />
                <XAxis
                  dataKey="date"
                  tick={{ fontSize: 11, fill: CHART_TOKENS.textSecondary }}
                  tickLine={false}
                  axisLine={{ stroke: CHART_TOKENS.axis }}
                  padding={{ left: 24, right: 24 }}
                />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: CHART_TOKENS.textSecondary }} tickLine={false} axisLine={false} />
                <Tooltip
                  content={({ active, payload }) => {
                    if (active && payload && payload.length) {
                      const item = payload[0].payload;
                      return (
                        <div className="bg-slate-900/95 backdrop-blur-md text-white border border-slate-700/60 rounded-lg p-3 shadow-2xl text-[12px] min-w-[150px]">
                          <p className="font-bold text-white text-[12px] mb-1.5">{item.date}</p>
                          <div className="flex items-center justify-between text-slate-300 gap-2">
                            <span className="flex items-center gap-1.5 text-blue-400">
                              <span className="h-2 w-2 rounded-full" style={{ backgroundColor: CHART_TOKENS.series1 }} />
                              Created:
                            </span>
                            <span className="font-bold text-white">{item.created}</span>
                          </div>
                          <div className="flex items-center justify-between text-slate-300 gap-2 mt-1">
                            <span className="flex items-center gap-1.5 text-sky-400">
                              <span className="h-2 w-2 rounded-full" style={{ backgroundColor: CHART_TOKENS.series2 }} />
                              Resolved:
                            </span>
                            <span className="font-bold text-white">{item.resolved}</span>
                          </div>
                        </div>
                      );
                    }
                    return null;
                  }}
                />
                <Legend wrapperStyle={{ fontSize: "12px", paddingTop: "8px" }} />
                <Area
                  type="monotone"
                  dataKey="created"
                  name="Created"
                  stroke={CHART_TOKENS.series1}
                  strokeWidth={CHART_TOKENS.lineWidth}
                  fillOpacity={0.12}
                  fill={CHART_TOKENS.series1}
                  dot={{ r: 3.5, strokeWidth: 1.5, fill: "#FFFFFF", stroke: CHART_TOKENS.series1 }}
                  activeDot={{ r: 5, strokeWidth: 2, fill: CHART_TOKENS.series1, stroke: "#FFFFFF" }}
                >
                  <LabelList dataKey="created" position="top" offset={8} fill={CHART_TOKENS.series1} fontSize={10.5} fontWeight={700} />
                </Area>
                <Area
                  type="monotone"
                  dataKey="resolved"
                  name="Resolved"
                  stroke={CHART_TOKENS.series2}
                  strokeWidth={CHART_TOKENS.lineWidth}
                  fillOpacity={0.12}
                  fill={CHART_TOKENS.series2}
                  dot={{ r: 3.5, strokeWidth: 1.5, fill: "#FFFFFF", stroke: CHART_TOKENS.series2 }}
                  activeDot={{ r: 5, strokeWidth: 2, fill: CHART_TOKENS.series2, stroke: "#FFFFFF" }}
                >
                  <LabelList dataKey="resolved" position="bottom" offset={10} fill="#0284C7" fontSize={10.5} fontWeight={700} />
                </Area>
              </AreaChart>
            </ResponsiveContainer>
          </div>
        ) : activeVariant === "line" ? (
          /* 2. LINE CHART */
          <div className="h-[255px] w-full min-h-[240px]">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={data} margin={{ top: 22, right: 24, left: -10, bottom: 16 }}>
                <CartesianGrid stroke={CHART_TOKENS.grid} strokeWidth={1} vertical={false} />
                <XAxis
                  dataKey="date"
                  tick={{ fontSize: 11, fill: CHART_TOKENS.textSecondary }}
                  tickLine={false}
                  axisLine={{ stroke: CHART_TOKENS.axis }}
                  padding={{ left: 24, right: 24 }}
                />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: CHART_TOKENS.textSecondary }} tickLine={false} axisLine={false} />
                <Tooltip
                  content={({ active, payload }) => {
                    if (active && payload && payload.length) {
                      const item = payload[0].payload;
                      return (
                        <div className="bg-slate-900/95 backdrop-blur-md text-white border border-slate-700/60 rounded-lg p-3 shadow-2xl text-[12px] min-w-[150px]">
                          <p className="font-bold text-white text-[12px] mb-1.5">{item.date}</p>
                          <div className="flex items-center justify-between text-slate-300 gap-2">
                            <span className="flex items-center gap-1.5 text-blue-400">
                              <span className="h-2 w-2 rounded-full" style={{ backgroundColor: CHART_TOKENS.series1 }} />
                              Created:
                            </span>
                            <span className="font-bold text-white">{item.created}</span>
                          </div>
                          <div className="flex items-center justify-between text-slate-300 gap-2 mt-1">
                            <span className="flex items-center gap-1.5 text-sky-400">
                              <span className="h-2 w-2 rounded-full" style={{ backgroundColor: CHART_TOKENS.series2 }} />
                              Resolved:
                            </span>
                            <span className="font-bold text-white">{item.resolved}</span>
                          </div>
                        </div>
                      );
                    }
                    return null;
                  }}
                />
                <Legend wrapperStyle={{ fontSize: "12px", paddingTop: "8px" }} />
                <Line
                  type="monotone"
                  dataKey="created"
                  name="Created"
                  stroke={CHART_TOKENS.series1}
                  strokeWidth={2.5}
                  dot={{ r: 3.5, fill: CHART_TOKENS.series1 }}
                  activeDot={{ r: 5, strokeWidth: 2, fill: CHART_TOKENS.series1, stroke: "#FFFFFF" }}
                >
                  <LabelList dataKey="created" position="top" offset={8} fill={CHART_TOKENS.series1} fontSize={10.5} fontWeight={700} />
                </Line>
                <Line
                  type="monotone"
                  dataKey="resolved"
                  name="Resolved"
                  stroke={CHART_TOKENS.series2}
                  strokeWidth={2.5}
                  dot={{ r: 3.5, fill: CHART_TOKENS.series2 }}
                  activeDot={{ r: 5, strokeWidth: 2, fill: CHART_TOKENS.series2, stroke: "#FFFFFF" }}
                >
                  <LabelList dataKey="resolved" position="bottom" offset={10} fill="#0284C7" fontSize={10.5} fontWeight={700} />
                </Line>
              </LineChart>
            </ResponsiveContainer>
          </div>
        ) : activeVariant === "bar" ? (
          /* 3. BAR CHART */
          <div className="h-[255px] w-full min-h-[240px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data} margin={{ top: 22, right: 20, left: -10, bottom: 5 }}>
                <CartesianGrid stroke={CHART_TOKENS.grid} strokeWidth={1} vertical={false} />
                <XAxis
                  dataKey="date"
                  tick={{ fontSize: 11, fill: CHART_TOKENS.textSecondary }}
                  tickLine={false}
                  axisLine={{ stroke: CHART_TOKENS.axis }}
                />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: CHART_TOKENS.textSecondary }} tickLine={false} axisLine={false} />
                <Tooltip
                  content={({ active, payload }) => {
                    if (active && payload && payload.length) {
                      const item = payload[0].payload;
                      return (
                        <div className="bg-slate-900/95 backdrop-blur-md text-white border border-slate-700/60 rounded-lg p-3 shadow-2xl text-[12px] min-w-[150px]">
                          <p className="font-bold text-white text-[12px] mb-1.5">{item.date}</p>
                          <div className="flex items-center justify-between text-slate-300 gap-2">
                            <span className="flex items-center gap-1.5 text-blue-400">
                              <span className="h-2 w-2 rounded-full" style={{ backgroundColor: CHART_TOKENS.series1 }} />
                              Created:
                            </span>
                            <span className="font-bold text-white">{item.created}</span>
                          </div>
                          <div className="flex items-center justify-between text-slate-300 gap-2 mt-1">
                            <span className="flex items-center gap-1.5 text-sky-400">
                              <span className="h-2 w-2 rounded-full" style={{ backgroundColor: CHART_TOKENS.series2 }} />
                              Resolved:
                            </span>
                            <span className="font-bold text-white">{item.resolved}</span>
                          </div>
                        </div>
                      );
                    }
                    return null;
                  }}
                />
                <Legend wrapperStyle={{ fontSize: "12px", paddingTop: "8px" }} />
                <Bar dataKey="created" name="Created" fill={CHART_TOKENS.series1} radius={[4, 4, 0, 0]} maxBarSize={22}>
                  <LabelList dataKey="created" position="top" fill={CHART_TOKENS.series1} fontSize={10} fontWeight={700} />
                </Bar>
                <Bar dataKey="resolved" name="Resolved" fill={CHART_TOKENS.series2} radius={[4, 4, 0, 0]} maxBarSize={22}>
                  <LabelList dataKey="resolved" position="top" fill="#0284C7" fontSize={10} fontWeight={700} />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        ) : activeVariant === "pie" ? (
          /* 4. PIE CHART */
          <div className="h-[255px] w-full min-h-[240px]">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={aggregateDonutData}
                  cx="50%"
                  cy="50%"
                  outerRadius={80}
                  paddingAngle={2}
                  dataKey="value"
                  label={({ name, percent }) => `${name} ${(percent * 100).toFixed(0)}%`}
                >
                  {aggregateDonutData.map((entry, idx) => (
                    <Cell key={idx} fill={entry.color} />
                  ))}
                </Pie>
                <Tooltip />
                <Legend wrapperStyle={{ fontSize: "12px", paddingTop: "8px" }} />
              </PieChart>
            </ResponsiveContainer>
          </div>
        ) : activeVariant === "doughnut" ? (
          /* 5. DOUGHNUT CHART */
          <div className="h-[255px] w-full min-h-[240px] relative">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={aggregateDonutData}
                  cx="50%"
                  cy="50%"
                  innerRadius={50}
                  outerRadius={80}
                  paddingAngle={3}
                  dataKey="value"
                >
                  {aggregateDonutData.map((entry, idx) => (
                    <Cell key={idx} fill={entry.color} />
                  ))}
                </Pie>
                <Tooltip />
                <Legend wrapperStyle={{ fontSize: "12px", paddingTop: "8px" }} />
              </PieChart>
            </ResponsiveContainer>
            <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none pb-6">
              <span className="text-[20px] font-black text-slate-800">{totalCreated + totalResolved}</span>
              <span className="text-[10px] text-slate-400 font-semibold">Total</span>
            </div>
          </div>
        ) : activeVariant === "funnel" ? (
          /* 6. FUNNEL CHART */
          <div className="h-[255px] w-full flex flex-col justify-center items-center py-4 px-6 space-y-3">
            <div className="w-full max-w-md bg-slate-50 border border-slate-200/80 rounded-lg p-3">
              <div className="flex items-center justify-between text-[12px] mb-1">
                <span className="font-bold text-slate-700 flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: CHART_TOKENS.series1 }} />
                  Total Incidents Created
                </span>
                <span className="font-extrabold text-slate-900">{totalCreated} (100%)</span>
              </div>
              <div className="h-4 w-full bg-slate-200 rounded-full overflow-hidden">
                <div className="h-full rounded-full" style={{ width: "100%", backgroundColor: CHART_TOKENS.series1 }} />
              </div>
            </div>
            <div className="w-full max-w-md bg-slate-50 border border-slate-200/80 rounded-lg p-3">
              <div className="flex items-center justify-between text-[12px] mb-1">
                <span className="font-bold text-slate-700 flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: CHART_TOKENS.series2 }} />
                  Total Incidents Resolved
                </span>
                <span className="font-extrabold text-slate-900">{totalResolved} ({resolutionEfficiency}%)</span>
              </div>
              <div className="h-4 w-full bg-slate-200 rounded-full overflow-hidden">
                <div className="h-full rounded-full transition-all duration-500" style={{ width: `${Math.min(100, resolutionEfficiency)}%`, backgroundColor: CHART_TOKENS.series2 }} />
              </div>
            </div>
            <div className="text-[11px] text-slate-500">
              Pipeline Resolution Ratio: <strong className="text-slate-800 font-bold">{resolutionEfficiency}%</strong> of intake resolved.
            </div>
          </div>
        ) : activeVariant === "pyramid" ? (
          /* 7. PYRAMID CHART */
          <div className="h-[255px] w-full flex flex-col justify-center items-center py-4 px-6 space-y-3">
            <div
              className="p-3 text-center text-white rounded-lg font-bold text-[12px] shadow-sm transition-transform hover:scale-102"
              style={{ width: "90%", backgroundColor: CHART_TOKENS.series1 }}
            >
              Created Incidents: {totalCreated}
            </div>
            <div
              className="p-3 text-center text-white rounded-lg font-bold text-[12px] shadow-sm transition-transform hover:scale-102"
              style={{ width: `${Math.max(30, Math.min(90, (totalResolved / Math.max(1, totalCreated)) * 90))}%`, backgroundColor: CHART_TOKENS.series2 }}
            >
              Resolved Incidents: {totalResolved}
            </div>
            <div className="text-[11px] text-slate-500 text-center">
              Pyramid volume relationship (Intake: {totalCreated} · Output: {totalResolved})
            </div>
          </div>
        ) : activeVariant === "count" ? (
          /* 8. COUNT / KPI CARDS */
          <div className="h-[255px] w-full grid grid-cols-2 gap-3 p-2 items-center">
            <div className="p-4 rounded-lg bg-blue-50/60 border border-blue-200/70 flex flex-col justify-between">
              <span className="text-[11px] font-bold text-blue-700 tracking-tight">Total Created</span>
              <span className="text-[26px] font-black text-slate-900 mt-1">{totalCreated}</span>
              <span className="text-[10px] text-slate-500 mt-0.5">Tickets logged in period</span>
            </div>
            <div className="p-4 rounded-lg bg-emerald-50/60 border border-emerald-200/70 flex flex-col justify-between">
              <span className="text-[11px] font-bold text-emerald-700 tracking-tight">Total Resolved</span>
              <span className="text-[26px] font-black text-slate-900 mt-1">{totalResolved}</span>
              <span className="text-[10px] text-slate-500 mt-0.5">Tickets fixed in period</span>
            </div>
            <div className="p-4 rounded-lg bg-amber-50/60 border border-amber-200/70 flex flex-col justify-between">
              <span className="text-[11px] font-bold text-amber-700 tracking-tight">Net Backlog Delta</span>
              <span className={`text-[24px] font-black mt-1 ${netBacklog > 0 ? "text-amber-800" : "text-emerald-700"}`}>
                {netBacklog > 0 ? `+${netBacklog}` : netBacklog}
              </span>
              <span className="text-[10px] text-slate-500 mt-0.5">Unresolved backlog volume</span>
            </div>
            <div className="p-4 rounded-lg bg-purple-50/60 border border-purple-200/70 flex flex-col justify-between">
              <span className="text-[11px] font-bold text-purple-700 tracking-tight">Resolution Rate</span>
              <span className="text-[24px] font-black text-slate-900 mt-1">{resolutionEfficiency}%</span>
              <span className="text-[10px] text-slate-500 mt-0.5">Efficiency percentage</span>
            </div>
          </div>
        ) : (
          /* 9. TABLE VIEW */
          <div className="h-[255px] w-full overflow-auto rounded-lg border border-slate-200/80 bg-white">
            <table className="w-full text-left border-collapse text-[11.5px]">
              <thead className="bg-slate-50/90 sticky top-0 border-b border-slate-200/80">
                <tr>
                  <th className="py-2 px-3 font-bold text-slate-700">Date / Interval</th>
                  <th className="py-2 px-3 font-bold text-blue-700 text-right">Created</th>
                  <th className="py-2 px-3 font-bold text-emerald-700 text-right">Resolved</th>
                  <th className="py-2 px-3 font-bold text-slate-700 text-right">Net Delta</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.map((row, idx) => {
                  const delta = (row.created || 0) - (row.resolved || 0);
                  return (
                    <tr key={idx} className="hover:bg-slate-50/60 transition-colors">
                      <td className="py-2 px-3 font-medium text-slate-800">{row.date}</td>
                      <td className="py-2 px-3 text-right font-bold text-slate-800">{row.created}</td>
                      <td className="py-2 px-3 text-right font-bold text-slate-800">{row.resolved}</td>
                      <td className={`py-2 px-3 text-right font-bold ${delta > 0 ? "text-amber-600" : delta < 0 ? "text-emerald-600" : "text-slate-400"}`}>
                        {delta > 0 ? `+${delta}` : delta}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot className="bg-slate-50/90 sticky bottom-0 border-t border-slate-200/90 font-bold">
                <tr>
                  <td className="py-2 px-3 text-slate-800">Total ({data.length} periods)</td>
                  <td className="py-2 px-3 text-right text-blue-700">{totalCreated}</td>
                  <td className="py-2 px-3 text-right text-emerald-700">{totalResolved}</td>
                  <td className={`py-2 px-3 text-right ${netBacklog > 0 ? "text-amber-600" : "text-emerald-600"}`}>
                    {netBacklog > 0 ? `+${netBacklog}` : netBacklog}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
