import React, { useState, useRef, useEffect, useMemo } from "react";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  PieChart,
  Pie,
  Cell,
  LineChart,
  Line,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from "recharts";
import { ChevronDown, Table as TableIcon } from "lucide-react";
import { CHART_TOKENS, getOrdinalPriorityColor } from "../lib/chartTheme";
import { ChartTooltip } from "./charts/ChartTooltip";
import { ChartCard, type ChartTableTwinData } from "./charts/ChartCard";

export type ChartType =
  | "bar"
  | "line"
  | "area"
  | "pie"
  | "doughnut"
  | "funnel"
  | "pyramid"
  | "count"
  | "table";

// ── Small SVG icons matching ITSM design system ──────────────────────────
export const CHART_ICONS: Record<string, React.ReactNode> = {
  bar: (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
      <rect x="2" y="8" width="3" height="6" rx="1" fill={CHART_TOKENS.series1} />
      <rect x="6.5" y="5" width="3" height="9" rx="1" fill={CHART_TOKENS.series2} />
      <rect x="11" y="2" width="3" height="12" rx="1" fill={CHART_TOKENS.context} />
    </svg>
  ),
  line: (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
      <polyline
        points="2,12 5,7 8,9 11,4 14,6"
        stroke={CHART_TOKENS.series1}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
      <circle cx="11" cy="4" r="1.5" fill={CHART_TOKENS.series1} />
    </svg>
  ),
  area: (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
      <path
        d="M2 12 L5 7 L8 9 L11 4 L14 6 L14 13 L2 13 Z"
        fill={CHART_TOKENS.series1}
        fillOpacity="0.2"
      />
      <polyline
        points="2,12 5,7 8,9 11,4 14,6"
        stroke={CHART_TOKENS.series1}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
    </svg>
  ),
  doughnut: (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
      <circle
        cx="8"
        cy="8"
        r="5.5"
        stroke={CHART_TOKENS.series1}
        strokeWidth="3"
        fill="none"
        strokeDasharray="21 13"
      />
      <circle cx="8" cy="8" r="2.5" fill="none" stroke="#FFFFFF" strokeWidth="1" />
    </svg>
  ),
  pie: (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
      <circle cx="8" cy="8" r="6" fill={CHART_TOKENS.series2} />
      <path d="M8 8 L8 2 A6 6 0 0 1 14 8 Z" fill={CHART_TOKENS.series1} />
    </svg>
  ),
  funnel: (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
      <path d="M2 3h12l-4 5v4l-4 2v-6Z" fill={CHART_TOKENS.series1} opacity="0.85" />
    </svg>
  ),
  pyramid: (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
      <polygon points="8,2 15,14 1,14" fill={CHART_TOKENS.series2} opacity="0.85" />
    </svg>
  ),
  count: (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
      <rect x="2" y="2" width="5" height="5" rx="1" fill={CHART_TOKENS.context} />
      <rect x="9" y="2" width="5" height="5" rx="1" fill={CHART_TOKENS.context} opacity="0.6" />
      <rect x="2" y="9" width="5" height="5" rx="1" fill={CHART_TOKENS.context} opacity="0.6" />
      <rect x="9" y="9" width="5" height="5" rx="1" fill={CHART_TOKENS.context} opacity="0.35" />
    </svg>
  ),
  table: (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
      <rect x="2" y="2.5" width="12" height="11" rx="1.5" stroke={CHART_TOKENS.series1} strokeWidth="1.2" fill="none" />
      <path d="M2 6.5h12M6.5 6.5v7" stroke={CHART_TOKENS.series1} strokeWidth="1.2" />
    </svg>
  ),
};

export interface ChartTypeOption {
  type: ChartType;
  label: string;
}

export const CHART_TYPES: ChartTypeOption[] = [
  { type: "area", label: "Area" },
  { type: "line", label: "Line" },
  { type: "bar", label: "Bar" },
  { type: "pie", label: "Pie" },
  { type: "doughnut", label: "Donut" },
  { type: "funnel", label: "Funnel" },
  { type: "pyramid", label: "Pyramid" },
  { type: "count", label: "Count" },
  { type: "table", label: "Table" },
];

export interface SlaChartData {
  responseRate: number;
  resolutionRate: number;
  responseMet?: number;
  respBreached?: number;
  resolutionMet?: number;
  resolBreached?: number;
  total?: number;
  target?: number;
}

export interface UniversalChartProps {
  title: string;
  subtitle?: string;
  defaultType?: ChartType;
  data?: any[];
  categoryKey?: string;
  valueKey?: string;
  totalValue?: number | string;
  totalLabel?: string;
  note?: React.ReactNode;
  headerAction?: React.ReactNode;
  customDoughnutRender?: React.ReactNode;
  slaData?: SlaChartData;
  height?: number;
  className?: string;
  panelStyle?: React.CSSProperties;
  showSwitcher?: boolean;
  onTypeChange?: (type: ChartType) => void;
  isLoading?: boolean;
  isEmpty?: boolean;
  error?: string | null;
  onRetry?: () => void;
  onItemClick?: (item: any) => void;
}

export const UniversalChart: React.FC<UniversalChartProps> = ({
  title,
  subtitle,
  defaultType = "bar",
  data = [],
  categoryKey,
  valueKey,
  totalValue,
  totalLabel = "incidents",
  note,
  headerAction,
  customDoughnutRender,
  slaData,
  height = 220,
  className = "",
  panelStyle,
  showSwitcher = true,
  onTypeChange,
  isLoading = false,
  isEmpty = false,
  error = null,
  onRetry,
  onItemClick,
}) => {
  const [currentType, setCurrentType] = useState<ChartType>(defaultType);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setDropdownOpen(false);
      }
    };
    if (dropdownOpen) document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [dropdownOpen]);

  const handleSelectType = (type: ChartType) => {
    setCurrentType(type);
    setDropdownOpen(false);
    if (onTypeChange) onTypeChange(type);
  };

  const isMultiSeries = useMemo(() => {
    if (slaData) return false;
    if (!data || data.length === 0) return false;
    const first = data[0];
    return first && (first.created !== undefined || first.resolved !== undefined);
  }, [data, slaData]);

  const normalizedMultiSeries = useMemo(() => {
    if (!isMultiSeries) return [];
    return data.map((item, idx) => ({
      name: (categoryKey && item[categoryKey]) || item.date || item.label || item.name || `Day ${idx + 1}`,
      created: Number(item.created ?? 0),
      resolved: Number(item.resolved ?? 0),
    }));
  }, [data, isMultiSeries, categoryKey]);

  const multiSeriesTotals = useMemo(() => {
    let c = 0;
    let r = 0;
    normalizedMultiSeries.forEach((item) => {
      c += item.created;
      r += item.resolved;
    });
    return { totalCreated: c, totalResolved: r };
  }, [normalizedMultiSeries]);

  const normalizedSingleSeries = useMemo(() => {
    if (slaData) {
      return [
        { name: "Response SLA", value: slaData.responseRate, color: CHART_TOKENS.series1 },
        { name: "Target Goal", value: slaData.target ?? 95, color: CHART_TOKENS.context },
        {
          name: "Resolution SLA",
          value: slaData.resolutionRate,
          color: slaData.resolutionRate >= (slaData.target ?? 95) ? CHART_TOKENS.series1 : CHART_TOKENS.danger,
        },
      ];
    }
    if (isMultiSeries) {
      return [
        { name: "Created", value: multiSeriesTotals.totalCreated, color: CHART_TOKENS.series1 },
        { name: "Resolved", value: multiSeriesTotals.totalResolved, color: CHART_TOKENS.series2 },
      ];
    }
    if (!data || data.length === 0) return [];
    return data.map((item, idx) => {
      const rawName = String(
        (categoryKey && item[categoryKey]) ||
          item.name ||
          item.label ||
          item.category ||
          item.priority ||
          item.status ||
          `Cat ${idx + 1}`
      );
      // Priority data automatically gets the 4-step Ordinal blue ramp
      let itemColor = item.color;
      if (!itemColor) {
        if (
          /^p[1-4]\b/i.test(rawName) ||
          rawName.toLowerCase().includes("priority") ||
          rawName.toLowerCase().includes("critical") ||
          rawName.toLowerCase().includes("high") ||
          rawName.toLowerCase().includes("moderate") ||
          rawName.toLowerCase().includes("low")
        ) {
          itemColor = getOrdinalPriorityColor(rawName);
        } else {
          itemColor = idx === 0 ? CHART_TOKENS.series1 : idx === 1 ? CHART_TOKENS.series2 : CHART_TOKENS.context;
        }
      }
      return {
        name: rawName,
        value: Number((valueKey && item[valueKey]) ?? item.count ?? item.value ?? item.val ?? 0),
        color: itemColor,
        pct: item.pct,
      };
    });
  }, [data, isMultiSeries, slaData, categoryKey, valueKey, multiSeriesTotals]);

  const calculatedTotal = useMemo(() => {
    if (totalValue !== undefined) return totalValue;
    if (slaData) return slaData.total ?? 100;
    if (isMultiSeries) return multiSeriesTotals.totalCreated;
    return normalizedSingleSeries.reduce((acc, curr) => acc + curr.value, 0);
  }, [totalValue, slaData, isMultiSeries, multiSeriesTotals, normalizedSingleSeries]);

  const currentOption = CHART_TYPES.find((c) => c.type === currentType) || CHART_TYPES[0];

  // ── Build Table Twin for Accessibility ──
  const tableData: ChartTableTwinData = useMemo(() => {
    if (isMultiSeries) {
      return {
        headers: ["Date / Interval", "Created", "Resolved"],
        rows: normalizedMultiSeries.map((d) => [d.name, d.created, d.resolved]),
      };
    }
    return {
      headers: ["Category / Series", "Count / Value"],
      rows: normalizedSingleSeries.map((d) => [d.name, `${d.value}${slaData ? "%" : ""}`]),
    };
  }, [isMultiSeries, normalizedMultiSeries, normalizedSingleSeries, slaData]);

  // ── Chart Renderers adhering to ITSM guidelines ──

  const renderBarChart = () => {
    const chartData = isMultiSeries ? normalizedMultiSeries : normalizedSingleSeries;
    return (
      <div style={{ width: "100%", height }}>
        <ResponsiveContainer width="100%" height="100%">
          {isMultiSeries ? (
            <BarChart data={chartData} margin={{ top: 8, right: 12, left: -20, bottom: 0 }}>
              <CartesianGrid stroke={CHART_TOKENS.grid} strokeWidth={1} vertical={false} />
              <XAxis
                dataKey="name"
                tick={{ fontSize: 11, fill: CHART_TOKENS.textSecondary, fontFamily: "'Wix Madefor Display', sans-serif" }}
                tickLine={false}
                axisLine={{ stroke: CHART_TOKENS.axis }}
              />
              <YAxis
                domain={[0, "auto"]}
                tick={{ fontSize: 11, fill: CHART_TOKENS.textSecondary, fontFamily: "'Wix Madefor Display', sans-serif" }}
                tickLine={false}
                axisLine={{ stroke: CHART_TOKENS.axis }}
                allowDecimals={false}
              />
              <Tooltip content={<ChartTooltip />} cursor={{ fill: "rgba(238, 246, 253, 0.5)" }} />
              <Bar dataKey="created" name="Created" fill={CHART_TOKENS.series1} radius={[4, 4, 0, 0]} maxBarSize={22} />
              <Bar dataKey="resolved" name="Resolved" fill={CHART_TOKENS.series2} radius={[4, 4, 0, 0]} maxBarSize={22} />
            </BarChart>
          ) : (
            <BarChart data={normalizedSingleSeries} margin={{ top: 8, right: 12, left: -20, bottom: 0 }}>
              <CartesianGrid stroke={CHART_TOKENS.grid} strokeWidth={1} vertical={false} />
              <XAxis
                dataKey="name"
                tick={{ fontSize: 11, fill: CHART_TOKENS.textSecondary, fontFamily: "'Wix Madefor Display', sans-serif" }}
                tickLine={false}
                axisLine={{ stroke: CHART_TOKENS.axis }}
              />
              <YAxis
                domain={[0, "auto"]}
                tick={{ fontSize: 11, fill: CHART_TOKENS.textSecondary, fontFamily: "'Wix Madefor Display', sans-serif" }}
                tickLine={false}
                axisLine={{ stroke: CHART_TOKENS.axis }}
                allowDecimals={false}
              />
              <Tooltip content={<ChartTooltip />} cursor={{ fill: "rgba(238, 246, 253, 0.5)" }} />
              <Bar dataKey="value" radius={[4, 4, 0, 0]} maxBarSize={26}>
                {normalizedSingleSeries.map((entry, i) => (
                  <Cell key={i} fill={entry.color} />
                ))}
              </Bar>
            </BarChart>
          )}
        </ResponsiveContainer>
      </div>
    );
  };

  const renderLineChart = () => (
    <div style={{ width: "100%", height }}>
      <ResponsiveContainer width="100%" height="100%">
        {isMultiSeries ? (
          <LineChart data={normalizedMultiSeries} margin={{ top: 8, right: 12, left: -20, bottom: 0 }}>
            <CartesianGrid stroke={CHART_TOKENS.grid} strokeWidth={1} vertical={false} />
            <XAxis
              dataKey="name"
              tick={{ fontSize: 11, fill: CHART_TOKENS.textSecondary, fontFamily: "'Wix Madefor Display', sans-serif" }}
              tickLine={false}
              axisLine={{ stroke: CHART_TOKENS.axis }}
            />
            <YAxis
              tick={{ fontSize: 11, fill: CHART_TOKENS.textSecondary, fontFamily: "'Wix Madefor Display', sans-serif" }}
              tickLine={false}
              axisLine={{ stroke: CHART_TOKENS.axis }}
              allowDecimals={false}
            />
            <Tooltip content={<ChartTooltip />} cursor={{ stroke: CHART_TOKENS.crosshair, strokeWidth: 1 }} />
            <Line
              type="monotone"
              dataKey="created"
              name="Created"
              stroke={CHART_TOKENS.series1}
              strokeWidth={2}
              dot={false}
              activeDot={{ r: 4, fill: CHART_TOKENS.series1, stroke: "#FFFFFF", strokeWidth: 2 }}
            />
            <Line
              type="monotone"
              dataKey="resolved"
              name="Resolved"
              stroke={CHART_TOKENS.series2}
              strokeWidth={2}
              dot={false}
              activeDot={{ r: 4, fill: CHART_TOKENS.series2, stroke: "#FFFFFF", strokeWidth: 2 }}
            />
          </LineChart>
        ) : (
          <LineChart data={normalizedSingleSeries} margin={{ top: 8, right: 12, left: -20, bottom: 0 }}>
            <CartesianGrid stroke={CHART_TOKENS.grid} strokeWidth={1} vertical={false} />
            <XAxis
              dataKey="name"
              tick={{ fontSize: 11, fill: CHART_TOKENS.textSecondary, fontFamily: "'Wix Madefor Display', sans-serif" }}
              tickLine={false}
              axisLine={{ stroke: CHART_TOKENS.axis }}
            />
            <YAxis
              tick={{ fontSize: 11, fill: CHART_TOKENS.textSecondary, fontFamily: "'Wix Madefor Display', sans-serif" }}
              tickLine={false}
              axisLine={{ stroke: CHART_TOKENS.axis }}
              allowDecimals={false}
            />
            <Tooltip content={<ChartTooltip />} cursor={{ stroke: CHART_TOKENS.crosshair, strokeWidth: 1 }} />
            <Line
              type="monotone"
              dataKey="value"
              name="Value"
              stroke={CHART_TOKENS.series1}
              strokeWidth={2}
              dot={false}
              activeDot={{ r: 4, fill: CHART_TOKENS.series1, stroke: "#FFFFFF", strokeWidth: 2 }}
            />
          </LineChart>
        )}
      </ResponsiveContainer>
    </div>
  );

  const renderAreaChart = () => (
    <div style={{ width: "100%", height }}>
      <ResponsiveContainer width="100%" height="100%">
        {isMultiSeries ? (
          <AreaChart data={normalizedMultiSeries} margin={{ top: 8, right: 12, left: -20, bottom: 0 }}>
            <CartesianGrid stroke={CHART_TOKENS.grid} strokeWidth={1} vertical={false} />
            <XAxis
              dataKey="name"
              tick={{ fontSize: 11, fill: CHART_TOKENS.textSecondary, fontFamily: "'Wix Madefor Display', sans-serif" }}
              tickLine={false}
              axisLine={{ stroke: CHART_TOKENS.axis }}
            />
            <YAxis
              domain={[0, "auto"]}
              tick={{ fontSize: 11, fill: CHART_TOKENS.textSecondary, fontFamily: "'Wix Madefor Display', sans-serif" }}
              tickLine={false}
              axisLine={{ stroke: CHART_TOKENS.axis }}
              allowDecimals={false}
            />
            <Tooltip content={<ChartTooltip />} cursor={{ stroke: CHART_TOKENS.crosshair, strokeWidth: 1 }} />
            {/* 10% Flat fill, no gradient */}
            <Area
              type="monotone"
              dataKey="created"
              name="Created"
              stroke={CHART_TOKENS.series1}
              strokeWidth={2}
              fill={CHART_TOKENS.series1}
              fillOpacity={0.1}
            />
            <Area
              type="monotone"
              dataKey="resolved"
              name="Resolved"
              stroke={CHART_TOKENS.series2}
              strokeWidth={2}
              fill={CHART_TOKENS.series2}
              fillOpacity={0.1}
            />
          </AreaChart>
        ) : (
          <AreaChart data={normalizedSingleSeries} margin={{ top: 8, right: 12, left: -20, bottom: 0 }}>
            <CartesianGrid stroke={CHART_TOKENS.grid} strokeWidth={1} vertical={false} />
            <XAxis
              dataKey="name"
              tick={{ fontSize: 11, fill: CHART_TOKENS.textSecondary, fontFamily: "'Wix Madefor Display', sans-serif" }}
              tickLine={false}
              axisLine={{ stroke: CHART_TOKENS.axis }}
            />
            <YAxis
              domain={[0, "auto"]}
              tick={{ fontSize: 11, fill: CHART_TOKENS.textSecondary, fontFamily: "'Wix Madefor Display', sans-serif" }}
              tickLine={false}
              axisLine={{ stroke: CHART_TOKENS.axis }}
              allowDecimals={false}
            />
            <Tooltip content={<ChartTooltip />} cursor={{ stroke: CHART_TOKENS.crosshair, strokeWidth: 1 }} />
            <Area
              type="monotone"
              dataKey="value"
              name="Value"
              stroke={CHART_TOKENS.series1}
              strokeWidth={2}
              fill={CHART_TOKENS.series1}
              fillOpacity={0.1}
            />
          </AreaChart>
        )}
      </ResponsiveContainer>
    </div>
  );

  const renderDoughnutChart = () => {
    if (customDoughnutRender) {
      return <div className="w-full flex items-center justify-center my-auto">{customDoughnutRender}</div>;
    }
    const donutData = isMultiSeries
      ? [
          { name: "Created", value: multiSeriesTotals.totalCreated, color: CHART_TOKENS.series1 },
          { name: "Resolved", value: multiSeriesTotals.totalResolved, color: CHART_TOKENS.series2 },
        ]
      : normalizedSingleSeries;
    const totalVal = donutData.reduce((a, c) => a + c.value, 0) || 1;

    return (
      <div className="w-full flex items-center justify-center gap-2 sm:gap-3 xl:gap-4 my-auto py-1 px-0.5">
        <div className="relative w-[112px] h-[112px] sm:w-[122px] sm:h-[122px] xl:w-[130px] xl:h-[130px] shrink-0">
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie
                data={donutData.length === 0 ? [{ value: 1 }] : donutData}
                cx="50%"
                cy="50%"
                startAngle={90}
                endAngle={-270}
                innerRadius={38}
                outerRadius={54}
                stroke="#FFFFFF"
                strokeWidth={2}
                dataKey="value"
                isAnimationActive={true}
                onClick={(entry) => onItemClick && onItemClick(entry)}
                className={onItemClick ? "cursor-pointer" : undefined}
              >
                {donutData.length === 0 ? (
                  <Cell fill="#E2E8F0" />
                ) : (
                  donutData.map((entry, i) => (
                    <Cell key={i} fill={entry.color} />
                  ))
                )}
              </Pie>
              {donutData.length > 0 && <Tooltip content={<ChartTooltip />} />}
            </PieChart>
          </ResponsiveContainer>
          <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none text-center">
            <span
              className="text-[18px] sm:text-[20px] font-bold text-[#2A262C] leading-none tabular-nums"
              style={{ fontFamily: "'Wix Madefor Display', sans-serif" }}
            >
              {typeof calculatedTotal === "number" ? calculatedTotal.toLocaleString() : calculatedTotal}
            </span>
            <span
              className="text-[10px] sm:text-[10.5px] font-normal text-[#69666D] mt-0.5 capitalize"
              style={{ fontFamily: "'Wix Madefor Display', sans-serif" }}
            >
              {totalLabel}
            </span>
          </div>
        </div>

        {/* Legend beside the donut – never truncates names */}
        <div className="flex flex-col justify-center space-y-1 sm:space-y-1.5 shrink-0 min-w-0 pr-0.5">
          {donutData.length === 0 ? (
            <span className="text-[12px] text-gray-400 font-medium italic">No categories found</span>
          ) : (
            donutData.map((entry, i) => {
              const pct = totalVal > 0 && entry.value > 0 ? Math.round((entry.value / totalVal) * 100) : 0;
              return (
                <div
                  key={i}
                  onClick={() => onItemClick && onItemClick(entry)}
                  className={`flex items-center gap-1.5 sm:gap-2 text-[10.5px] sm:text-[11.5px] leading-tight min-w-0 ${
                    onItemClick ? "cursor-pointer hover:opacity-80" : ""
                  }`}
                >
                  <span className="w-2.5 h-2.5 rounded-[2px] shrink-0" style={{ backgroundColor: entry.color }} />
                  <span
                    className="font-medium text-[#2A262C] truncate max-w-[125px] sm:max-w-[145px] xl:max-w-[175px]"
                    title={entry.name}
                  >
                    {entry.name}
                  </span>
                  <span className="text-[#69666D] font-normal tabular-nums ml-auto pl-1.5 sm:pl-2 shrink-0 whitespace-nowrap">
                    {entry.value} ({pct}%)
                  </span>
                </div>
              );
            })
          )}
        </div>
      </div>
    );
  };

  const renderPieChart = () => {
    const pieData = isMultiSeries
      ? [
          { name: "Created", value: multiSeriesTotals.totalCreated, color: CHART_TOKENS.series1 },
          { name: "Resolved", value: multiSeriesTotals.totalResolved, color: CHART_TOKENS.series2 },
        ]
      : normalizedSingleSeries;
    const totalVal = pieData.reduce((a, c) => a + c.value, 0) || 1;

    return (
      <div className="w-full flex items-center justify-center gap-2 sm:gap-3 xl:gap-4 my-auto py-1 px-0.5">
        <div className="relative w-[112px] h-[112px] sm:w-[122px] sm:h-[122px] xl:w-[130px] xl:h-[130px] shrink-0">
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie
                data={pieData}
                cx="50%"
                cy="50%"
                startAngle={90}
                endAngle={-270}
                innerRadius={0}
                outerRadius={54}
                stroke="#FFFFFF"
                strokeWidth={2}
                dataKey="value"
                isAnimationActive={true}
              >
                {pieData.map((entry, i) => (
                  <Cell key={i} fill={entry.color} />
                ))}
              </Pie>
              <Tooltip content={<ChartTooltip />} />
            </PieChart>
          </ResponsiveContainer>
        </div>

        {/* Legend beside the pie */}
        <div className="flex flex-col justify-center space-y-1 sm:space-y-1.5 shrink-0 min-w-0 pr-0.5">
          {pieData.map((entry, i) => {
            const pct = Math.round((entry.value / totalVal) * 100);
            return (
              <div key={i} className="flex items-center gap-2 text-[11.5px] leading-tight min-w-0">
                <span className="w-2.5 h-2.5 rounded-[2px] shrink-0" style={{ backgroundColor: entry.color }} />
                <span
                  className="font-medium text-[#2A262C] truncate max-w-[125px] sm:max-w-[145px] xl:max-w-[175px]"
                  title={entry.name}
                >
                  {entry.name}
                </span>
                <span className="text-[#69666D] font-normal tabular-nums ml-auto pl-2 shrink-0 whitespace-nowrap">
                  {entry.value} ({pct}%)
                </span>
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  const renderTable = () => {
    if (!tableData || tableData.rows.length === 0) {
      return (
        <div className="w-full h-full flex items-center justify-center text-xs text-[#69666D] py-8">
          No table data available.
        </div>
      );
    }
    return (
      <div className="w-full h-full overflow-auto max-h-[220px] rounded-[8px] border border-[#E3EAF1]">
        <table className="w-full border-collapse text-left" role="table">
          <thead className="bg-[#F7FAFD] border-b border-[#E3EAF1] sticky top-0">
            <tr>
              {tableData.headers.map((h, i) => (
                <th
                  key={i}
                  className="px-3 py-2 text-[11px] font-semibold text-[#69666D] uppercase tracking-wider tabular-nums"
                  style={{ textAlign: i === 0 ? "left" : "right" }}
                >
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E3EAF1]">
            {tableData.rows.map((row, rIdx) => (
              <tr key={rIdx} className="hover:bg-[#F7FAFD] transition-colors">
                {row.map((val, cIdx) => (
                  <td
                    key={cIdx}
                    className={`px-3 py-2 text-[12px] tabular-nums ${
                      cIdx === 0 ? "text-[#2A262C] font-medium text-left" : "text-[#2A262C] text-right"
                    }`}
                  >
                    {val}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  };

  const renderFunnelChart = () => {
    let stages: { name: string; value: number }[];
    if (slaData) {
      stages = [
        { name: "Total Tracked", value: slaData.total ?? 100 },
        { name: `Response Met (${slaData.responseRate}%)`, value: slaData.responseMet ?? slaData.responseRate },
        { name: `Resolution Met (${slaData.resolutionRate}%)`, value: slaData.resolutionMet ?? slaData.resolutionRate },
      ];
    } else if (isMultiSeries) {
      stages = [
        { name: "Total Logged", value: multiSeriesTotals.totalCreated },
        { name: "In-Progress", value: Math.max(0, multiSeriesTotals.totalCreated - multiSeriesTotals.totalResolved) },
        { name: "Resolved", value: multiSeriesTotals.totalResolved },
      ];
    } else {
      stages = [...normalizedSingleSeries].slice(0, 5);
    }
    // Ordinal ramp for funnel
    const ramp = CHART_TOKENS.ordinal;

    return (
      <div className="w-full h-full flex flex-col justify-center items-center py-2 space-y-2">
        {stages.map((stage, idx) => {
          const w = Math.max(40, Math.round((1 - (idx / Math.max(stages.length, 1)) * 0.5) * 100));
          return (
            <div
              key={idx}
              className="flex items-center justify-center transition-all hover:brightness-105 shadow-xs cursor-default"
              style={{
                width: `${w}%`,
                height: `${Math.max(26, Math.floor(120 / stages.length))}px`,
                backgroundColor: ramp[idx % ramp.length],
                borderRadius: "4px",
              }}
              title={`${stage.name}: ${stage.value}`}
            >
              <span className="text-[11px] font-semibold text-white tracking-wide truncate px-2">
                {stage.name} · {stage.value}
              </span>
            </div>
          );
        })}
        <div className="text-[11px] text-[#69666D] font-normal text-center mt-1">
          Drop-off lifecycle narrowing top to bottom
        </div>
      </div>
    );
  };

  const renderPyramidChart = () => {
    let tiers: { name: string; value: number }[];
    if (slaData) {
      tiers = [
        { name: `Target (≥${slaData.target ?? 95}%)`, value: slaData.target ?? 95 },
        { name: `Response SLA (${slaData.responseRate}%)`, value: slaData.responseRate },
        { name: `Resolution SLA (${slaData.resolutionRate}%)`, value: slaData.resolutionRate },
      ];
    } else if (isMultiSeries) {
      tiers = [
        { name: "Backlog", value: Math.max(0, multiSeriesTotals.totalCreated - multiSeriesTotals.totalResolved) },
        { name: "Resolved", value: multiSeriesTotals.totalResolved },
        { name: "Total Created", value: multiSeriesTotals.totalCreated },
      ];
    } else {
      tiers = [...normalizedSingleSeries].slice(0, 5);
    }
    const ramp = CHART_TOKENS.ordinal;

    return (
      <div className="w-full h-full flex flex-col justify-center items-center py-2 space-y-2">
        {tiers.map((tier, idx) => {
          const w = Math.min(96, Math.round((0.36 + (idx / Math.max(tiers.length - 1, 1)) * 0.6) * 100));
          return (
            <div
              key={idx}
              className="flex items-center justify-center transition-all hover:brightness-105 shadow-xs cursor-default"
              style={{
                width: `${w}%`,
                height: `${Math.max(26, Math.floor(120 / tiers.length))}px`,
                backgroundColor: ramp[idx % ramp.length],
                borderRadius: "4px",
              }}
              title={`${tier.name}: ${tier.value}`}
            >
              <span className="text-[11px] font-semibold text-white tracking-wide truncate px-2">
                {tier.name} · {tier.value}
              </span>
            </div>
          );
        })}
        <div className="text-[11px] text-[#69666D] font-normal text-center mt-1">
          Ranked levels stacked from apex to base
        </div>
      </div>
    );
  };

  const renderCountChart = () => {
    let cards: { label: string; val: number | string; badge?: string; badgeColor?: string }[];
    if (slaData) {
      cards = [
        {
          label: "RESPONSE",
          val: `${slaData.responseRate}%`,
          badge: slaData.responseRate >= (slaData.target ?? 95) ? "Within SLA" : "At Risk",
          badgeColor:
            slaData.responseRate >= (slaData.target ?? 95)
              ? "text-[#047857] bg-[#ECFDF5]"
              : "text-[#1B45A8] bg-[#EEF6FD]",
        },
        {
          label: "RESOLUTION",
          val: `${slaData.resolutionRate}%`,
          badge: slaData.resolutionRate >= (slaData.target ?? 95) ? "Within SLA" : "Breached",
          badgeColor:
            slaData.resolutionRate >= (slaData.target ?? 95)
              ? "text-[#047857] bg-[#ECFDF5]"
              : "text-[#B91C1C] bg-[#FEE2E2]",
        },
        {
          label: "BREACHED",
          val: (slaData.respBreached ?? 0) + (slaData.resolBreached ?? 0),
          badge: "Requires Attention",
          badgeColor: "text-[#B91C1C] bg-[#FEE2E2]",
        },
      ];
    } else if (isMultiSeries) {
      cards = [
        { label: "CREATED", val: multiSeriesTotals.totalCreated, badge: "Volume In", badgeColor: "text-[#2356C7] bg-[#EEF6FD]" },
        {
          label: "RESOLVED",
          val: multiSeriesTotals.totalResolved,
          badge: `${Math.round((multiSeriesTotals.totalResolved / (multiSeriesTotals.totalCreated || 1)) * 100)}% Rate`,
          badgeColor: "text-[#047857] bg-[#ECFDF5]",
        },
        {
          label: "BACKLOG",
          val: Math.max(0, multiSeriesTotals.totalCreated - multiSeriesTotals.totalResolved),
          badge: "Active",
          badgeColor: "text-[#69666D] bg-[#F1F5F9]",
        },
      ];
    } else {
      const top = normalizedSingleSeries.slice(0, 3);
      const total = normalizedSingleSeries.reduce((a, b) => a + b.value, 0) || 1;
      cards = top.map((item) => ({
        label: item.name.toUpperCase(),
        val: item.value,
        badge: `${Math.round((item.value / total) * 100)}% Share`,
        badgeColor: "text-[#2356C7] bg-[#EEF6FD]",
      }));
    }

    return (
      <div className="w-full h-full flex flex-col justify-center py-1">
        <div className="grid grid-cols-3 gap-3 w-full">
          {cards.map((card, idx) => (
            <div
              key={idx}
              className="bg-[#F7FAFD] border border-[#CFE3F6] rounded-[8px] p-3 flex flex-col items-center justify-center text-center shadow-xs"
            >
              <span className="text-[26px] font-semibold text-[#2A262C] leading-none tabular-nums tracking-tight">
                {card.val}
              </span>
              <span className="text-[11px] font-bold text-[#69666D] uppercase tracking-wider mt-1 truncate max-w-full">
                {card.label}
              </span>
              {card.badge && (
                <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-lg mt-2 truncate max-w-full ${card.badgeColor}`}>
                  {card.badge}
                </span>
              )}
            </div>
          ))}
        </div>
      </div>
    );
  };

  // Header type switcher dropdown
  const filterSlot = (
    <div className="flex items-center gap-2">
      {headerAction}
      {showSwitcher && (
        <div className="relative" ref={dropdownRef}>
          <button
            type="button"
            onClick={() => setDropdownOpen((p) => !p)}
            className="h-[28px] flex items-center gap-1.5 px-2 sm:px-2.5 text-[11.5px] font-medium text-[#2A262C] bg-white hover:bg-[#F7FAFD] border border-[#CFE3F6] rounded-[5px] transition-colors cursor-pointer"
            title="Switch chart representation"
            aria-haspopup="true"
            aria-expanded={dropdownOpen}
          >
            <span className="flex items-center shrink-0">{CHART_ICONS[currentType]}</span>
            <span className="font-medium text-[11.5px] text-[#2A262C]">{currentOption.label}</span>
            <ChevronDown className={`w-3 h-3 text-[#69666D] transition-transform ${dropdownOpen ? "rotate-180" : ""}`} />
          </button>

          {dropdownOpen && (
            <div
              className="absolute right-0 top-full mt-1.5 w-32 bg-white rounded-[8px] shadow-xl border border-[#CFE3F6] py-1 overflow-hidden z-50"
              style={{ filter: "drop-shadow(0 8px 20px rgba(0,0,0,0.1))" }}
            >
              {CHART_TYPES.map((ct) => {
                const active = currentType === ct.type;
                return (
                  <button
                    key={ct.type}
                    type="button"
                    onClick={() => handleSelectType(ct.type)}
                    className={`w-full flex items-center gap-2 px-3 py-1.5 text-[12px] text-left transition-colors cursor-pointer border-none ${
                      active ? "bg-[#EEF6FD] text-[#2356C7] font-semibold" : "text-[#2A262C] hover:bg-[#F7FAFD] font-normal"
                    }`}
                  >
                    <span className="flex items-center shrink-0">{CHART_ICONS[ct.type]}</span>
                    <span className="truncate">{ct.label}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );

  return (
    <ChartCard
      title={title}
      subtitle={subtitle}
      filter={filterSlot}
      tableData={tableData}
      showTableButton={false}
      isLoading={isLoading}
      isEmpty={isEmpty}
      error={error}
      onRetry={onRetry}
      minHeight={height}
      className={className}
    >
      <div className="w-full flex-1 flex flex-col justify-center">
        {currentType === "bar" && renderBarChart()}
        {currentType === "line" && renderLineChart()}
        {currentType === "area" && renderAreaChart()}
        {currentType === "pie" && renderPieChart()}
        {currentType === "doughnut" && renderDoughnutChart()}
        {currentType === "funnel" && renderFunnelChart()}
        {currentType === "pyramid" && renderPyramidChart()}
        {currentType === "count" && renderCountChart()}
        {currentType === "table" && renderTable()}
      </div>
      {note && <div className="mt-3 pt-2.5 border-t border-[#E3EAF1]">{note}</div>}
    </ChartCard>
  );
};
