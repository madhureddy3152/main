import React, { useState, useMemo, useEffect, useRef } from "react";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  LineChart,
  Line,
  AreaChart,
  Area,
  ReferenceLine,
} from "recharts";
import {
  Search,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ArrowUpDown,
  AlertCircle,
  X,
  ExternalLink,
  ShieldCheck,
} from "lucide-react";
import { CHART_PALETTE } from "./reportUtils";
import { CHART_TOKENS } from "../../lib/chartTheme";
import { CHART_ICONS } from "../UniversalChart";
export { CHART_ICONS };

export interface CategoricalItem {
  name: string;
  count: number;
  [key: string]: any;
}

export type TopNOption = "5" | "10" | "20" | "50" | "all";
export type SortOption = "count_desc" | "count_asc" | "name_asc" | "name_desc";
export type ChartVariant =
  | "bar"
  | "pie"
  | "line"
  | "area"
  | "doughnut"
  | "funnel"
  | "pyramid"
  | "count"
  | "table"
  | "column"
  | "donut"
  | "horizontal_bar"
  | "radar"
  | "velocity";

export interface ChartTypeOption {
  type: ChartVariant;
  label: string;
}

export const REPORT_CHART_TYPES: ChartTypeOption[] = [
  { type: "bar", label: "Bar" },
  { type: "pie", label: "Pie" },
  { type: "line", label: "Line" },
  { type: "area", label: "Area" },
  { type: "doughnut", label: "Donut" },
  { type: "funnel", label: "Funnel" },
  { type: "pyramid", label: "Pyramid" },
  { type: "count", label: "Count" },
  { type: "table", label: "Table" },
];

export interface ScalableCategoricalChartProps {
  title: string;
  subtitle?: string;
  categoryLabel?: string;     // e.g. "Assignment Group", "Category", "Customer", "Agent"
  valueLabel?: string;        // e.g. "Incidents", "Tickets"
  data?: CategoricalItem[];
  dataKey?: string;           // default: "count"
  unitSuffix?: string;        // e.g. "%" or "h"
  valueFormatter?: (val: number) => string;
  icon?: React.ComponentType<{ className?: string }>;
  barColor?: string;
  chartVariant?: ChartVariant;
  allowedVariants?: ChartVariant[];
  showTopN?: boolean;
  onDrillDown?: (item: CategoricalItem) => void;
  emptyMessage?: string;
  className?: string;
}

const mapToStandardType = (v?: ChartVariant): ChartVariant => {
  if (!v) return "bar";
  if (v === "column" || v === "horizontal_bar" || v === "radar" || v === "velocity") return "bar";
  if (v === "donut") return "doughnut";
  return v;
};

export const ScalableCategoricalChart: React.FC<ScalableCategoricalChartProps> = ({
  title,
  subtitle,
  categoryLabel = "Assignment Group",
  valueLabel = "Incidents",
  data = [],
  dataKey = "count",
  unitSuffix = "",
  valueFormatter,
  icon: Icon,
  barColor = CHART_TOKENS.series1,
  chartVariant = "bar",
  allowedVariants,
  showTopN,
  onDrillDown,
  emptyMessage,
  className = ""
}) => {
  // Helper to extract numeric metric value safely
  const getMetricVal = (item: any): number => {
    if (!item) return 0;
    if (typeof item[dataKey] === "number") return item[dataKey];
    if (dataKey === "avg_minutes" && typeof item.avg_hours === "number") return Math.round(item.avg_hours * 60);
    if (typeof item.count === "number") return item.count;
    const parsed = parseFloat(item[dataKey]);
    return isNaN(parsed) ? 0 : parsed;
  };

  // Helper to format values
  const formatVal = (val: number): string => {
    if (valueFormatter) return valueFormatter(val);
    if (unitSuffix) return `${val}${unitSuffix}`;
    return val.toLocaleString();
  };

  // Check if metric represents SLA compliance / percentage
  const isComplianceMetric = useMemo(() => {
    return (
      unitSuffix === "%" ||
      dataKey === "compliance" ||
      valueLabel.toLowerCase().includes("compliance")
    );
  }, [unitSuffix, dataKey, valueLabel]);

  const isDurationMetric = useMemo(() => {
    return (
      Boolean(valueFormatter) ||
      dataKey === "avg_hours" ||
      dataKey === "avg_minutes" ||
      valueLabel.toLowerCase().includes("time") ||
      valueLabel.toLowerCase().includes("hour")
    );
  }, [valueFormatter, dataKey, valueLabel]);

  // 1. Determine active visual mode & dropdown state
  const [activeVariant, setActiveVariant] = useState<ChartVariant>(mapToStandardType(chartVariant));
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  const [topN, setTopN] = useState<TopNOption>("10");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [sortBy, setSortBy] = useState<SortOption>("count_desc");
  const [page, setPage] = useState<number>(1);
  const pageSize = 15;

  // Click-outside listener for graph selection dropdown
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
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

  // Sync initial variant when prop changes
  useEffect(() => {
    setActiveVariant(mapToStandardType(chartVariant));
  }, [chartVariant]);

  // Filter out invalid groups or "Pending MSP"
  const sanitizedData = useMemo(() => {
    return (data || []).filter((item) => {
      const n = (item.name || "").trim().toLowerCase();
      return n !== "pending msp" && n !== "" && n !== "null" && n !== "none";
    });
  }, [data]);

  // Reset controls when underlying report data changes
  useEffect(() => {
    setPage(1);
    setSearchQuery("");
    setSortBy("count_desc");
    if (topN === "all") setActiveVariant("table");
  }, [sanitizedData]);

  // When "all" or search query is typed, automatically switch to detailed table view
  useEffect(() => {
    if (topN === "all") {
      setActiveVariant("table");
      setPage(1);
    } else if (searchQuery.trim().length > 0) {
      setActiveVariant("table");
      setPage(1);
    }
  }, [topN, searchQuery]);

  const totalRecords = sanitizedData.length;

  // 2. Filter & Sort underlying records
  const processedData = useMemo(() => {
    let result = [...sanitizedData];

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      result = result.filter((item) => (item.name || "").toLowerCase().includes(q));
    }

    result.sort((a, b) => {
      const valA = getMetricVal(a);
      const valB = getMetricVal(b);
      if (sortBy === "count_desc") return valB - valA;
      if (sortBy === "count_asc") return valA - valB;
      if (sortBy === "name_asc") return (a.name || "").localeCompare(b.name || "");
      if (sortBy === "name_desc") return (b.name || "").localeCompare(a.name || "");
      return 0;
    });

    return result;
  }, [sanitizedData, searchQuery, sortBy, dataKey]);

  // 3. Slice for Visual View (Top N)
  const chartItems = useMemo(() => {
    if (topN === "all") return processedData.slice(0, 100);
    const limit = parseInt(topN, 10) || 10;
    return processedData.slice(0, limit);
  }, [processedData, topN]);

  // 4. Paginate for Table View
  const totalPages = Math.max(1, Math.ceil(processedData.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const tableItems = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return processedData.slice(start, start + pageSize);
  }, [processedData, currentPage, pageSize]);

  // Max value calculation for proportional indicators
  const maxCount = useMemo(() => {
    if (processedData.length === 0) return 1;
    return Math.max(...processedData.map((d) => getMetricVal(d)), 1);
  }, [processedData, dataKey]);

  // Total sum for percentage calculations
  const rawTotalSum = useMemo(() => {
    return processedData.reduce((acc, d) => acc + getMetricVal(d), 0);
  }, [processedData, dataKey]);

  const totalSum = useMemo(() => {
    return rawTotalSum || 1;
  }, [rawTotalSum]);

  const defaultEmptyMsg = emptyMessage || `No ${categoryLabel.toLowerCase()} data available for the selected filters.`;

  // Unique ID for SVG linear gradient
  const gradId = useMemo(() => `grad-${Math.random().toString(36).substring(2, 9)}`, []);

  // Current dropdown option details
  const currentOption =
    REPORT_CHART_TYPES.find((c) => c.type === activeVariant) || REPORT_CHART_TYPES[0];

  // Tooltip content helper
  const renderTooltip = ({ active, payload }: any) => {
    if (active && payload && payload.length) {
      const item = payload[0].payload as CategoricalItem;
      const val = getMetricVal(item);
      const pct = totalSum > 0 ? ((val / totalSum) * 100).toFixed(1) : "0";
      return (
        <div className="bg-slate-900/95 backdrop-blur-md text-white border border-slate-700/60 rounded-lg p-3 shadow-2xl text-[12px] min-w-[170px] z-50">
          <p className="font-bold text-white text-[13px] leading-tight mb-1 truncate">
            {item.name || "Unassigned"}
          </p>
          <div className="flex items-center justify-between gap-3 text-slate-300 mt-1">
            <span className="flex items-center gap-1.5 text-slate-400">
              <span className="h-2 w-2 rounded-full" style={{ backgroundColor: barColor }} />
              {valueLabel}:
            </span>
            <span className="font-extrabold text-white text-[13px]">{formatVal(val)}</span>
          </div>
          {!isComplianceMetric && !isDurationMetric && (
            <div className="flex items-center justify-between text-[11px] text-slate-400 mt-0.5">
              <span>Share of Total:</span>
              <span className="font-semibold text-slate-200">{pct}%</span>
            </div>
          )}
          {isComplianceMetric && (
            <div className="text-[10px] mt-1 pt-1 border-t border-slate-800 text-slate-400 flex items-center justify-between">
              <span>SLA Status:</span>
              <span className={`font-bold ${val >= 90 ? "text-emerald-400" : "text-rose-400"}`}>
                {val >= 95 ? "Optimal (≥95%)" : val >= 90 ? "Acceptable (≥90%)" : "At Risk (<90%)"}
              </span>
            </div>
          )}
        </div>
      );
    }
    return null;
  };

  return (
    <div
      className={`flex flex-col h-full ${className}`}
      style={{
        background: CHART_TOKENS.cardBg,
        borderRadius: "12px",
        border: `1px solid ${CHART_TOKENS.border}`,
        padding: "0",
        boxShadow: CHART_TOKENS.cardShadow,
        overflow: "visible",
      }}
    >
      <div className="p-4 sm:p-5 flex flex-col flex-1" style={{ overflow: "visible" }}>
        {/* ── HEADER ROW ──────────────────────────────────────────────────────── */}
        <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100/80" style={{ overflow: "visible" }}>
          {/* Left: Icon and full title without clipping */}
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

          {/* Right: Action Controls (Top N Selector & Dropdown Graph Selection) */}
          <div className="flex items-center gap-2 shrink-0 flex-nowrap" style={{ overflow: "visible" }}>
            {/* Top N Selector */}
            {activeVariant !== "table" && (showTopN !== false && data.length > 5) && (
              <div className="relative">
                <select
                  value={topN}
                  onChange={(e) => {
                    const val = e.target.value as TopNOption;
                    setTopN(val);
                    if (val === "all") {
                      setActiveVariant("table");
                    }
                  }}
                  className="appearance-none border text-slate-700 text-[11px] font-bold rounded-lg pl-2 pr-5.5 py-1.5 focus:outline-none focus:ring-1 focus:ring-blue-500 cursor-pointer transition"
                  style={{
                    background: "rgba(248,250,252,0.9)",
                    borderColor: "rgba(226,232,240,0.8)",
                    boxShadow: "0 1px 2px rgba(0,0,0,0.03)",
                  }}
                  title={`Select number of ${categoryLabel.toLowerCase()}s to display`}
                >
                  <option value="5">Top 5</option>
                  <option value="10">Top 10</option>
                  <option value="20">Top 20</option>
                  <option value="all">All</option>
                </select>
                <ChevronDown className="h-3 w-3 text-slate-400 absolute right-1.5 top-2 pointer-events-none" />
              </div>
            )}

            {/* Dropdown Graph Selection (Matches Dashboard UniversalChart style) */}
            <div className="relative" ref={dropdownRef} style={{ overflow: "visible" }}>
              <button
                type="button"
                onClick={() => setDropdownOpen((p) => !p)}
                className="flex items-center gap-1.5 px-2.5 py-1.5 text-[11.5px] font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-200/90 rounded-lg transition-colors cursor-pointer shadow-xs"
                title="Select which graph to display"
              >
                <span className="flex items-center shrink-0">
                  {CHART_ICONS[activeVariant] || CHART_ICONS.bar}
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
                          if (ct.type !== "table" && topN === "all") {
                            setTopN("10");
                          }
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
                          {CHART_ICONS[ct.type] || CHART_ICONS.bar}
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

        {/* Sub-header context line if applicable */}
        {activeVariant !== "table" && totalRecords > 0 && (
          <div className="flex items-center justify-between text-[11px] text-slate-400 pt-2 pb-1">
            <span className="font-medium text-slate-500">
              Showing top {chartItems.length} of {totalRecords} {categoryLabel.toLowerCase() === "priority" ? "priorities" : `${categoryLabel.toLowerCase()}s`}
            </span>
            {isComplianceMetric ? (
              <span className="text-[10.5px] text-blue-700 font-bold flex items-center gap-1 bg-blue-50/80 px-2 py-0.5 rounded-md border border-blue-200/60">
                <ShieldCheck className="h-3.5 w-3.5 text-teal-600" />
                Target: ≥ 95% SLA
              </span>
            ) : (
              <span className="text-[10px] text-slate-400">
                Click graph element to drill down
              </span>
            )}
          </div>
        )}

        {/* ── CONTENT AREA ────────────────────────────────────────────────────── */}
        <div className="mt-2 flex-1 flex flex-col justify-center min-h-[250px]">
          {/* EMPTY STATE */}
          {totalRecords === 0 ? (
            <div className="flex flex-col items-center justify-center py-10 text-center px-4">
              <div className="flex items-center justify-center text-slate-400 mb-2">
                <AlertCircle className="h-5 w-5" />
              </div>
              <p className="text-[13px] font-semibold text-slate-600 max-w-sm">
                {defaultEmptyMsg}
              </p>
              <span className="text-[11px] text-slate-400 mt-1">
                Try adjusting the date range or active filters.
              </span>
            </div>
          ) : activeVariant === "bar" ? (
            /* ──────────────────────────────────────────────────────────────────
               1. BAR CHART (Clean vertical columns with formatted labels)
            ─────────────────────────────────────────────────────────────────── */
            <div className="h-[255px] w-full min-h-[240px]">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={chartItems}
                  margin={{
                    top: 14,
                    right: 15,
                    left: -12,
                    bottom: chartItems.length > 5 ? 32 : 12,
                  }}
                >
                  <CartesianGrid stroke={CHART_TOKENS.grid} strokeWidth={1} vertical={false} />
                  <XAxis
                    dataKey="name"
                    tick={{ fontSize: 9.5, fill: CHART_TOKENS.textSecondary }}
                    tickLine={false}
                    axisLine={{ stroke: CHART_TOKENS.axis }}
                    interval={0}
                    angle={chartItems.length > 5 ? -22 : 0}
                    textAnchor={chartItems.length > 5 ? "end" : "middle"}
                    height={chartItems.length > 5 ? 34 : 20}
                    tickFormatter={(val: string) => {
                      if (!val) return "Unassigned";
                      return val.length > 11 ? `${val.substring(0, 9)}…` : val;
                    }}
                  />
                  <YAxis
                    domain={isComplianceMetric ? [0, 100] : [0, "auto"]}
                    tick={{ fontSize: 10, fill: CHART_TOKENS.textSecondary }}
                    tickLine={false}
                    axisLine={false}
                    tickFormatter={(val: any) =>
                      isComplianceMetric
                        ? `${val}%`
                        : val >= 1000
                        ? `${(val / 1000).toFixed(1)}k`
                        : valueFormatter
                        ? formatVal(val)
                        : val
                    }
                  />
                  <Tooltip content={renderTooltip} />
                  {isComplianceMetric && (
                    <ReferenceLine
                      y={95}
                      stroke={CHART_TOKENS.text}
                      strokeDasharray="4 4"
                      strokeWidth={1}
                      label={{ value: "Target: ≥95%", position: "top", fill: CHART_TOKENS.textSecondary, fontSize: 10 }}
                    />
                  )}
                  <Bar
                    dataKey={dataKey || "count"}
                    fill={barColor}
                    radius={[CHART_TOKENS.barRadius, CHART_TOKENS.barRadius, 0, 0]}
                    maxBarSize={28}
                    onClick={(entry) => onDrillDown && onDrillDown(entry)}
                    className="cursor-pointer transition-opacity hover:opacity-85"
                  >
                    {isComplianceMetric &&
                      chartItems.map((entry, index) => {
                        const val = getMetricVal(entry);
                        const cellColor = val >= 95 ? CHART_TOKENS.series1 : val >= 90 ? CHART_TOKENS.series2 : CHART_TOKENS.mutedFill;
                        return <Cell key={`cell-${index}`} fill={cellColor} />;
                      })}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : activeVariant === "pie" ? (
            /* ──────────────────────────────────────────────────────────────────
               2. PIE CHART
            ─────────────────────────────────────────────────────────────────── */
            <div className="h-[255px] w-full flex items-center justify-between py-1">
              <div className="relative shrink-0 flex items-center justify-center w-[50%] h-full">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={chartItems}
                      cx="50%"
                      cy="50%"
                      innerRadius={0}
                      outerRadius={68}
                      paddingAngle={1.5}
                      dataKey={(item) => getMetricVal(item)}
                      onClick={(entry) => onDrillDown && onDrillDown(entry)}
                      className="cursor-pointer"
                    >
                      {chartItems.map((entry, i) => (
                        <Cell
                          key={i}
                          fill={entry.color || CHART_PALETTE[i % CHART_PALETTE.length]}
                        />
                      ))}
                    </Pie>
                    <Tooltip content={renderTooltip} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="flex-1 max-h-[220px] overflow-y-auto space-y-1.5 pr-2 pl-1 text-[11px]">
                {chartItems.map((item, idx) => {
                  const val = getMetricVal(item);
                  const pct = totalSum > 0 ? Math.round((val / totalSum) * 100) : 0;
                  const color = item.color || CHART_PALETTE[idx % CHART_PALETTE.length];
                  return (
                    <div
                      key={idx}
                      onClick={() => onDrillDown && onDrillDown(item)}
                      className="flex items-center justify-between text-slate-600 hover:bg-slate-50 p-1 rounded cursor-pointer transition-colors"
                    >
                      <div className="flex items-center gap-1.5 truncate pr-2">
                        <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: color }} />
                        <span className="truncate font-medium" title={item.name}>{item.name || "Unassigned"}</span>
                      </div>
                      <b className="font-bold text-slate-800 shrink-0">
                        {formatVal(val)}{" "}
                        {!isComplianceMetric && (
                          <span className="text-slate-400 font-normal">({pct}%)</span>
                        )}
                      </b>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : activeVariant === "line" ? (
            /* ──────────────────────────────────────────────────────────────────
               3. LINE CHART
            ─────────────────────────────────────────────────────────────────── */
            <div className="h-[255px] w-full min-h-[240px]">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart
                  data={chartItems}
                  margin={{
                    top: 14,
                    right: 15,
                    left: -12,
                    bottom: chartItems.length > 5 ? 32 : 12,
                  }}
                >
                  <CartesianGrid stroke={CHART_TOKENS.grid} strokeWidth={1} vertical={false} />
                  <XAxis
                    dataKey="name"
                    tick={{ fontSize: 9.5, fill: CHART_TOKENS.textSecondary }}
                    tickLine={false}
                    axisLine={{ stroke: CHART_TOKENS.axis }}
                    interval={0}
                    angle={chartItems.length > 5 ? -22 : 0}
                    textAnchor={chartItems.length > 5 ? "end" : "middle"}
                    height={chartItems.length > 5 ? 34 : 20}
                    tickFormatter={(val: string) => {
                      if (!val) return "Unassigned";
                      return val.length > 11 ? `${val.substring(0, 9)}…` : val;
                    }}
                  />
                  <YAxis
                    domain={isComplianceMetric ? [0, 100] : [0, "auto"]}
                    tick={{ fontSize: 10, fill: CHART_TOKENS.textSecondary }}
                    tickLine={false}
                    axisLine={false}
                    tickFormatter={(val: any) =>
                      isComplianceMetric
                        ? `${val}%`
                        : val >= 1000
                        ? `${(val / 1000).toFixed(1)}k`
                        : valueFormatter
                        ? formatVal(val)
                        : val
                    }
                  />
                  <Tooltip content={renderTooltip} />
                  {isComplianceMetric && (
                    <ReferenceLine
                      y={95}
                      stroke={CHART_TOKENS.text}
                      strokeDasharray="4 4"
                      strokeWidth={1}
                      label={{ value: "Target: ≥95%", position: "top", fill: CHART_TOKENS.textSecondary, fontSize: 10 }}
                    />
                  )}
                  <Line
                    type="monotone"
                    dataKey={(item) => getMetricVal(item)}
                    name={valueLabel}
                    stroke={barColor}
                    strokeWidth={CHART_TOKENS.lineWidth}
                    dot={false}
                    activeDot={{ r: 4, fill: barColor, stroke: "#FFFFFF", strokeWidth: 2 }}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          ) : activeVariant === "area" ? (
            /* ──────────────────────────────────────────────────────────────────
               4. AREA CHART
            ─────────────────────────────────────────────────────────────────── */
            <div className="h-[255px] w-full min-h-[240px]">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart
                  data={chartItems}
                  margin={{
                    top: 14,
                    right: 15,
                    left: -12,
                    bottom: chartItems.length > 5 ? 32 : 12,
                  }}
                >
                  <CartesianGrid stroke={CHART_TOKENS.grid} strokeWidth={1} vertical={false} />
                  <XAxis
                    dataKey="name"
                    tick={{ fontSize: 9.5, fill: CHART_TOKENS.textSecondary }}
                    tickLine={false}
                    axisLine={{ stroke: CHART_TOKENS.axis }}
                    interval={0}
                    angle={chartItems.length > 5 ? -22 : 0}
                    textAnchor={chartItems.length > 5 ? "end" : "middle"}
                    height={chartItems.length > 5 ? 34 : 20}
                    tickFormatter={(val: string) => {
                      if (!val) return "Unassigned";
                      return val.length > 11 ? `${val.substring(0, 9)}…` : val;
                    }}
                  />
                  <YAxis
                    domain={isComplianceMetric ? [0, 100] : [0, "auto"]}
                    tick={{ fontSize: 10, fill: CHART_TOKENS.textSecondary }}
                    tickLine={false}
                    axisLine={false}
                    tickFormatter={(val: any) =>
                      isComplianceMetric
                        ? `${val}%`
                        : val >= 1000
                        ? `${(val / 1000).toFixed(1)}k`
                        : valueFormatter
                        ? formatVal(val)
                        : val
                    }
                  />
                  <Tooltip content={renderTooltip} />
                  {isComplianceMetric && (
                    <ReferenceLine
                      y={95}
                      stroke={CHART_TOKENS.text}
                      strokeDasharray="4 4"
                      strokeWidth={1}
                      label={{ value: "Target: ≥95%", position: "top", fill: CHART_TOKENS.textSecondary, fontSize: 10 }}
                    />
                  )}
                  <Area
                    type="monotone"
                    dataKey={(item) => getMetricVal(item)}
                    name={valueLabel}
                    stroke={barColor}
                    strokeWidth={CHART_TOKENS.lineWidth}
                    fill={barColor}
                    fillOpacity={0.10}
                    dot={false}
                    activeDot={{ r: 4, fill: barColor, stroke: "#FFFFFF", strokeWidth: 2 }}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          ) : activeVariant === "doughnut" ? (
            /* ──────────────────────────────────────────────────────────────────
               5. DOUGHNUT CHART
            ─────────────────────────────────────────────────────────────────── */
            <div className="h-[255px] w-full flex items-center justify-between py-1">
              <div className="relative shrink-0 flex items-center justify-center w-[50%] h-full">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={chartItems}
                      cx="50%"
                      cy="50%"
                      innerRadius={46}
                      outerRadius={68}
                      paddingAngle={2}
                      dataKey={(item) => getMetricVal(item)}
                      onClick={(entry) => onDrillDown && onDrillDown(entry)}
                      className="cursor-pointer"
                    >
                      {chartItems.map((entry, i) => (
                        <Cell
                          key={i}
                          fill={entry.color || CHART_PALETTE[i % CHART_PALETTE.length]}
                        />
                      ))}
                    </Pie>
                    <Tooltip content={renderTooltip} />
                  </PieChart>
                </ResponsiveContainer>
                <div className="absolute flex flex-col items-center justify-center pointer-events-none">
                  <span className="text-[17px] font-black text-slate-800 leading-none">
                    {isComplianceMetric
                      ? `${rawTotalSum > 0 ? (rawTotalSum / Math.max(1, chartItems.length)).toFixed(1) : "0.0"}%`
                      : rawTotalSum.toLocaleString()}
                  </span>
                  <span className="text-[9px] text-slate-400 font-bold mt-0.5">
                    {isComplianceMetric ? "Avg SLA" : valueLabel}
                  </span>
                </div>
              </div>
              <div className="flex-1 max-h-[220px] overflow-y-auto space-y-1.5 pr-2 pl-1 text-[11px]">
                {chartItems.map((item, idx) => {
                  const val = getMetricVal(item);
                  const pct = totalSum > 0 ? Math.round((val / totalSum) * 100) : 0;
                  const color = item.color || CHART_PALETTE[idx % CHART_PALETTE.length];
                  return (
                    <div
                      key={idx}
                      onClick={() => onDrillDown && onDrillDown(item)}
                      className="flex items-center justify-between text-slate-600 hover:bg-slate-50 p-1 rounded cursor-pointer transition-colors"
                    >
                      <div className="flex items-center gap-1.5 truncate pr-2">
                        <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: color }} />
                        <span className="truncate font-medium" title={item.name}>{item.name || "Unassigned"}</span>
                      </div>
                      <b className="font-bold text-slate-800 shrink-0">
                        {formatVal(val)}{" "}
                        {!isComplianceMetric && (
                          <span className="text-slate-400 font-normal">({pct}%)</span>
                        )}
                      </b>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : activeVariant === "funnel" ? (
            /* ──────────────────────────────────────────────────────────────────
               6. FUNNEL CHART
            ─────────────────────────────────────────────────────────────────── */
            <div className="h-[255px] w-full flex flex-col justify-center items-center py-2 space-y-2">
              {chartItems.slice(0, 5).map((item, idx) => {
                const val = getMetricVal(item);
                const w = Math.max(42, Math.round((1 - (idx / Math.max(5, 1)) * 0.52) * 100));
                const funnelColors = [
                  "linear-gradient(90deg,#2A262C,#3A353D)",
                  "linear-gradient(90deg,#153784,#1B45A8)",
                  "linear-gradient(90deg,#1B45A8,#2356C7)",
                  "linear-gradient(90deg,#2356C7,#459BDF)",
                  "linear-gradient(90deg,#047857,#059669)",
                ];
                return (
                  <div
                    key={idx}
                    onClick={() => onDrillDown && onDrillDown(item)}
                    className="flex items-center justify-center transition-all hover:brightness-110 shadow-xs cursor-pointer"
                    style={{
                      width: `${w}%`,
                      height: "36px",
                      background: funnelColors[idx % funnelColors.length],
                      borderRadius: "8px",
                    }}
                    title={`${item.name || "Unassigned"}: ${formatVal(val)}`}
                  >
                    <span className="text-[11.5px] font-bold text-white tracking-wide truncate px-3">
                      {item.name || "Unassigned"} · {formatVal(val)}
                    </span>
                  </div>
                );
              })}
              <div className="text-[10px] text-slate-400 font-medium text-center mt-1">
                Ranked volume distribution from highest to lowest
              </div>
            </div>
          ) : activeVariant === "pyramid" ? (
            /* ──────────────────────────────────────────────────────────────────
               7. PYRAMID CHART
            ─────────────────────────────────────────────────────────────────── */
            <div className="h-[255px] w-full flex flex-col justify-center items-center py-2 space-y-2">
              {chartItems.slice(0, 5).map((item, idx) => {
                const val = getMetricVal(item);
                const w = Math.min(96, Math.round((0.40 + (idx / Math.max(4, 1)) * 0.56) * 100));
                const pyramidColors = ["#2A262C", "#153784", "#1B45A8", "#2356C7", "#047857"];
                return (
                  <div
                    key={idx}
                    onClick={() => onDrillDown && onDrillDown(item)}
                    className="flex items-center justify-center transition-all hover:brightness-110 shadow-xs cursor-pointer"
                    style={{
                      width: `${w}%`,
                      height: "36px",
                      backgroundColor: pyramidColors[idx % pyramidColors.length],
                      borderRadius: "8px",
                    }}
                    title={`${item.name || "Unassigned"}: ${formatVal(val)}`}
                  >
                    <span className="text-[11.5px] font-bold text-white tracking-wide truncate px-3">
                      {item.name || "Unassigned"} · {formatVal(val)}
                    </span>
                  </div>
                );
              })}
              <div className="text-[10px] text-slate-400 font-medium text-center mt-1">
                Ranked tiers stacked from apex to base
              </div>
            </div>
          ) : activeVariant === "count" ? (
            /* ──────────────────────────────────────────────────────────────────
               8. COUNT VIEW (Executive Big Metric Cards)
            ─────────────────────────────────────────────────────────────────── */
            <div className="h-[255px] w-full flex flex-col justify-center py-2">
              <div className="grid grid-cols-3 gap-2.5 w-full">
                {chartItems.slice(0, 3).map((item, idx) => {
                  const val = getMetricVal(item);
                  const pct = totalSum > 0 ? Math.round((val / totalSum) * 100) : 0;
                  return (
                    <div
                      key={idx}
                      onClick={() => onDrillDown && onDrillDown(item)}
                      className="bg-slate-50 hover:bg-blue-50/50 border border-slate-200/80 rounded-lg p-3 flex flex-col items-center justify-center text-center shadow-2xs cursor-pointer transition-all hover:scale-[1.02]"
                    >
                      <span className="text-[24px] font-black text-slate-800 leading-none tracking-tight">
                        {formatVal(val)}
                      </span>
                      <span className="text-[10.5px] font-extrabold text-slate-500 tracking-wider mt-1.5 truncate max-w-full" title={item.name}>
                        {item.name || "Unassigned"}
                      </span>
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-[8px] mt-2 truncate max-w-full bg-blue-50 text-blue-700 border border-blue-200/60">
                        {isComplianceMetric ? (val >= 90 ? "Optimal" : "At Risk") : `${pct}% share`}
                      </span>
                    </div>
                  );
                })}
              </div>
              <div className="text-[10.5px] text-slate-400 font-medium text-center mt-4">
                Top metrics overview for {categoryLabel.toLowerCase()}
              </div>
            </div>
          ) : (
            /* ──────────────────────────────────────────────────────────────────
               9. DETAILED SEARCHABLE & PAGINATED TABLE VIEW
            ─────────────────────────────────────────────────────────────────── */
            <div className="flex flex-col space-y-2.5 flex-1">
              {/* Search & Sort Controls Bar */}
              <div className="flex items-center justify-between gap-2 bg-slate-50/70 p-2 rounded-lg border border-slate-100">
                <div className="relative flex-1 min-w-0">
                  <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-2.5" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => {
                      setSearchQuery(e.target.value);
                      setPage(1);
                    }}
                    placeholder={`Search ${categoryLabel}...`}
                    className="w-full bg-white border border-slate-200 rounded-md pl-8 pr-7 py-1 text-[11.5px] text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-blue-500 shadow-2xs"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery("")}
                      className="absolute right-2 top-1.5 text-slate-400 hover:text-slate-600 p-0.5"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  )}
                </div>

                <div className="relative shrink-0">
                  <select
                    value={sortBy}
                    onChange={(e) => {
                      setSortBy(e.target.value as SortOption);
                      setPage(1);
                    }}
                    className="appearance-none bg-white border border-slate-200 hover:border-slate-300 text-slate-700 text-[11px] font-semibold rounded-md pl-2 pr-6 py-1 focus:outline-none focus:ring-1 focus:ring-blue-500 cursor-pointer shadow-2xs"
                  >
                    <option value="count_desc">{valueLabel} (High-Low)</option>
                    <option value="count_asc">{valueLabel} (Low-High)</option>
                    <option value="name_asc">Name (A-Z)</option>
                    <option value="name_desc">Name (Z-A)</option>
                  </select>
                  <ArrowUpDown className="h-3 w-3 text-slate-400 absolute right-1.5 top-1.5 pointer-events-none" />
                </div>
              </div>

              {/* Table Data: table-fixed ensures columns fit parent card without horizontal scroll */}
              <div className="w-full border border-slate-200/80 rounded-lg overflow-hidden">
                <table className="w-full text-left border-collapse table-fixed text-[12px]">
                  <thead className="bg-slate-50/90 text-slate-600 text-[10px] font-bold tracking-wider border-b border-slate-200">
                    <tr>
                      <th className="py-2 px-2.5 w-10 text-center text-slate-400">#</th>
                      <th className="py-2 px-2.5 text-slate-600">{categoryLabel}</th>
                      <th className="py-2 px-2.5 w-20 text-right">{valueLabel}</th>
                      <th className="py-2 px-2.5 w-24 text-right">Proportion</th>
                      {onDrillDown && <th className="py-2 px-2 w-10 text-center">Action</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 bg-white">
                    {tableItems.map((item, idx) => {
                      const absoluteIndex = (currentPage - 1) * pageSize + idx + 1;
                      const val = getMetricVal(item);
                      const percent = Math.min(100, Math.max(0, (val / maxCount) * 100));

                      return (
                        <tr
                          key={idx}
                          onClick={() => onDrillDown && onDrillDown(item)}
                          className={`hover:bg-blue-50/40 transition-colors ${
                            onDrillDown ? "cursor-pointer group" : ""
                          }`}
                        >
                          <td className="py-2 px-2.5 text-center text-slate-400 font-medium text-[11px] truncate">
                            {absoluteIndex}
                          </td>
                          <td className="py-2 px-2.5 font-semibold text-slate-800 truncate" title={item.name}>
                            <span className="truncate block group-hover:text-blue-700 transition-colors">
                              {item.name || "Unassigned"}
                            </span>
                          </td>
                          <td className="py-2 px-2.5 text-right font-extrabold text-slate-900 truncate">
                            {formatVal(val)}
                          </td>
                          <td className="py-2 px-2.5 text-right">
                            <div className="w-full bg-slate-100 rounded-full h-1.5 overflow-hidden">
                              <div
                                className="h-full rounded-full"
                                style={{ width: `${percent}%`, backgroundColor: barColor }}
                              />
                            </div>
                          </td>
                          {onDrillDown && (
                            <td className="py-2 px-2 text-center">
                              <ExternalLink className="h-3 w-3 text-slate-400 group-hover:text-blue-600 inline transition-colors" />
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Pagination */}
              {totalPages > 1 && (
                <div className="flex items-center justify-between pt-1 text-[11px] text-slate-500">
                  <span>
                    Page {currentPage} of {totalPages} ({processedData.length} total)
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={currentPage <= 1}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                      className="p-1 rounded border border-slate-200 disabled:opacity-30 hover:bg-slate-50 transition"
                    >
                      <ChevronLeft className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={currentPage >= totalPages}
                      onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                      className="p-1 rounded border border-slate-200 disabled:opacity-30 hover:bg-slate-50 transition"
                    >
                      <ChevronRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
