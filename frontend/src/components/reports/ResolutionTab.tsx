import React, { useState, useMemo } from "react";
import {
  Clock,
  CheckCircle2,
  Zap,
  Hourglass,
  TrendingUp,
  BarChart3,
  Layers,
  FolderTree,
  ShieldCheck,
  Activity,
  Search,
  Calendar,
  ArrowUpDown,
  ArrowUp,
  ArrowDown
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
  Cell
} from "recharts";
import type { ResolutionTabData, MonthlyReportData } from "../../hooks/useReports";
import { getPriorityColor, formatMinsDuration } from "./reportUtils";
import { ScalableCategoricalChart } from "./ScalableCategoricalChart";
import { PaginationControl } from "../PaginationControl";
import { CHART_TOKENS } from "../../lib/chartTheme";

interface ResolutionTabProps {
  data?: ResolutionTabData;
  isLoading: boolean;
  monthlyData?: MonthlyReportData;
  isMonthlyLoading?: boolean;
}

export const ResolutionTab: React.FC<ResolutionTabProps> = ({
  data,
  isLoading,
  monthlyData,
  isMonthlyLoading,
}) => {
  if (isLoading || !data) {
    return (
      <div className="space-y-4 animate-pulse">
        <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
          {[...Array(5)].map((_, i) => (
            <div key={i} className="h-24 bg-white border border-slate-200 rounded-lg" />
          ))}
        </div>
        <div className="h-64 bg-white border border-slate-200 rounded-lg" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* 1. Panoramic Resolution Velocity & Turnaround Telemetry Strip */}
      <div
        className="rounded-lg border border-slate-200/80 shadow-xs overflow-hidden"
        style={{
          background: "linear-gradient(135deg, rgba(255,255,255,0.98) 0%, rgba(248,250,252,0.95) 100%)",
        }}
      >
        <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-slate-100">
          
          {/* POD 1: Mean & Median Velocity Dial (4 cols) */}
          <div className="lg:col-span-4 p-4 sm:p-5 flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="shrink-0 text-[#2356C7]">
                  <Clock className="h-4 w-4" />
                </div>
                <div>
                  <h4 className="text-[12px] font-bold text-[#69666D] tracking-tight">Resolution Velocity</h4>
                  <p className="text-[11px] text-[#69666D]">Mean & Median Turnaround</p>
                </div>
              </div>
              <span className="text-[10px] font-extrabold px-2.5 py-1 rounded-[8px] bg-[#ECFDF5] text-[#047857] border border-[#A7F3D0]">
                ⚡ Target: ≤ 2.0h
              </span>
            </div>

            <div className="mt-4 flex items-center justify-between">
              <div>
                <span className="text-[28px] font-black text-[#2A262C] tracking-tight leading-none">
                  {data.avg_resolution_time}
                </span>
                <span className="text-[11px] font-semibold text-[#69666D] ml-1.5">Avg MTTR</span>
                <div className="text-[11px] text-[#69666D] mt-1 font-medium flex items-center gap-1.5">
                  <span className="inline-block w-2 h-2 rounded-full" style={{ backgroundColor: CHART_TOKENS.series1 }} />
                  <span>{data.avg_resolution_hours}h calculated mean</span>
                </div>
              </div>

              {/* Speed Benchmark Badge */}
              <div className="text-right">
                <div className="text-[10px] font-bold text-[#69666D]">Median (p50)</div>
                <div className="text-[18px] font-extrabold mt-0.5" style={{ color: CHART_TOKENS.series1 }}>{data.median_resolution_time}</div>
                <div className="text-[10px] text-[#69666D]">{data.median_resolution_hours}h 50th percentile</div>
              </div>
            </div>

            {/* Velocity Progress Track */}
            <div className="mt-4 p-2.5 rounded-lg bg-[#F7FAFD] border border-[#CFE3F6] flex items-center justify-between text-[11px]">
              <span className="text-[#69666D] font-medium">Turnaround Pace:</span>
              <span className="font-bold flex items-center gap-1" style={{ color: CHART_TOKENS.success }}>
                <Zap className="h-3 w-3" style={{ color: CHART_TOKENS.success }} /> Optimal Operational Flow
              </span>
            </div>
          </div>

          {/* POD 2: Turnaround Spectrum & Dispersion Runway (5 cols - Image 3 Sequential Palette) */}
          <div className="lg:col-span-5 p-4 sm:p-5 flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="shrink-0 text-[#2356C7]">
                  <Activity className="h-4 w-4" />
                </div>
                <div>
                  <h4 className="text-[12px] font-bold text-[#69666D] tracking-tight">Turnaround Spectrum</h4>
                  <p className="text-[11px] text-[#69666D]">Variance between fastest & longest incident</p>
                </div>
              </div>
              <span className="text-[10px] text-[#69666D] font-semibold">Dispersion</span>
            </div>

            {/* Visual Runway Spectrum */}
            <div className="mt-4 space-y-2">
              <div className="relative h-3 w-full bg-[#E3EAF1] rounded-full overflow-hidden flex shadow-2xs">
                <div className="h-full w-[20%] rounded-l-full" style={{ backgroundColor: CHART_TOKENS.ord1 }} title="Fastest bracket" />
                <div className="h-full w-[35%]" style={{ backgroundColor: CHART_TOKENS.ord2 }} title="Median bracket" />
                <div className="h-full w-[25%]" style={{ backgroundColor: CHART_TOKENS.ord3 }} title="Mean bracket" />
                <div className="h-full w-[20%] rounded-r-full" style={{ backgroundColor: CHART_TOKENS.ord4 }} title="Longest bracket" />
              </div>

              <div className="flex items-center justify-between text-[10.5px] font-bold">
                <span className="flex items-center gap-1" style={{ color: CHART_TOKENS.ord1 }}>
                  <Zap className="h-3 w-3" /> Fastest: {data.fastest_resolution}
                </span>
                <span style={{ color: CHART_TOKENS.ord2 }}>p50: {data.median_resolution_time}</span>
                <span className="flex items-center gap-1" style={{ color: CHART_TOKENS.ord4 }}>
                  <Hourglass className="h-3 w-3" /> Longest: {data.longest_resolution}
                </span>
              </div>
            </div>

            {/* Spectrum Breakdown Details */}
            <div className="mt-3.5 grid grid-cols-2 gap-2">
              <div className="p-2.5 rounded-lg bg-[#F7FAFD] border border-[#CFE3F6] flex items-center justify-between">
                <div>
                  <div className="text-[10px] font-bold text-[#69666D]">Fastest Resolution</div>
                  <div className="text-[14px] font-extrabold" style={{ color: CHART_TOKENS.ord1 }}>{data.fastest_resolution}</div>
                  <div className="text-[10px] text-[#69666D] font-medium">Quick triage turnaround</div>
                </div>
                <Zap className="h-4 w-4" style={{ color: CHART_TOKENS.ord1 }} />
              </div>

              <div className="p-2.5 rounded-lg bg-[#F7FAFD] border border-[#CFE3F6] flex items-center justify-between">
                <div>
                  <div className="text-[10px] font-bold text-[#69666D]">Longest Resolution</div>
                  <div className="text-[14px] font-extrabold" style={{ color: CHART_TOKENS.ord2 }}>{data.longest_resolution}</div>
                  <div className="text-[10px] text-[#69666D] font-medium">Complex investigation</div>
                </div>
                <Hourglass className="h-4 w-4" style={{ color: CHART_TOKENS.ord3 }} />
              </div>
            </div>
          </div>

          {/* POD 3: Resolved Output & Throughput (3 cols) */}
          <div className="lg:col-span-3 p-4 sm:p-5 flex flex-col justify-between bg-slate-50/30">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="shrink-0 text-[#2356C7]">
                  <CheckCircle2 className="h-4 w-4" />
                </div>
                <div>
                  <h4 className="text-[12px] font-bold text-[#69666D] tracking-tight">Throughput</h4>
                  <p className="text-[11px] text-[#69666D]">Total fulfilled</p>
                </div>
              </div>
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-[8px] bg-[#EEF6FD] text-[#2356C7]">
                100% Finalized
              </span>
            </div>

            <div className="my-3 text-center">
              <div className="text-[32px] font-black text-[#2A262C] tracking-tight leading-none">
                {data.total_resolved}
              </div>
              <div className="text-[11.5px] font-semibold text-[#69666D] mt-1">
                Resolved Incidents
              </div>
              <p className="text-[10.5px] text-[#69666D] mt-0.5">
                Successfully completed workflows
              </p>
            </div>

            <div
              className="w-full py-2 px-3 rounded-lg bg-slate-50 border border-slate-200/80 text-slate-600 text-[11px] font-semibold flex items-center justify-center gap-1.5 shadow-2xs"
            >
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
              Resolution Throughput
            </div>
          </div>

        </div>
      </div>

      {/* 2. Charts Row: Resolution Time Trend & By Priority */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">

        {/* Resolution Time Trend */}
        <ScalableCategoricalChart
          title="Resolution Time Trend (Avg Minutes)"
          subtitle="Chronological mean"
          categoryLabel="Date"
          valueLabel="Avg Minutes"
          data={(data.resolution_trend || []).map((t) => ({ name: t.date, count: t.avg_mins }))}
          icon={TrendingUp}
          chartVariant="area"
          barColor="#173F8A"
          showTopN={false}
          emptyMessage="No resolution trend data"
        />

        {/* Resolution Time by Priority */}
        <ScalableCategoricalChart
          title="Resolution Time by Priority (Avg Minutes)"
          subtitle="Duration by severity"
          categoryLabel="Priority"
          valueLabel="Avg Minutes"
          data={(data.by_priority || []).map((item) => ({
            name: item.priority,
            count: item.avg_mins,
            color: getPriorityColor(item.priority),
          }))}
          dataKey="count"
          chartVariant="column"
          showTopN={false}
          icon={BarChart3}
          emptyMessage="No priority resolution data available"
        />

      </div>

      {/* 3. Charts Row: Resolution Time by Category & By Group */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">

        {/* Resolution Time by Category */}
        <ScalableCategoricalChart
          title="Resolution Time by Category"
          categoryLabel="Category"
          valueLabel="Avg Duration"
          data={data.by_category?.map((c) => ({ name: c.category, avg_mins: c.avg_mins }))}
          dataKey="avg_mins"
          barColor="#0284C7"
          chartVariant="column"
          icon={FolderTree}
          valueFormatter={(mins) => mins >= 60 ? `${(mins / 60).toFixed(1)}h` : `${Math.round(mins)}m`}
          emptyMessage="No category resolution data available for the selected filters."
        />

        {/* Resolution Time by Assignment Group */}
        <ScalableCategoricalChart
          title="Resolution Time by Assignment Group"
          categoryLabel="Assignment Group"
          valueLabel="Avg Duration"
          data={data.by_group?.map((g) => ({ name: g.group, avg_mins: g.avg_mins }))}
          dataKey="avg_mins"
          barColor="#2563EB"
          chartVariant="horizontal_bar"
          icon={Layers}
          valueFormatter={(mins) => mins >= 60 ? `${(mins / 60).toFixed(1)}h` : `${Math.round(mins)}m`}
          emptyMessage="No assignment group resolution data available for the selected filters."
        />

      </div>

      {/* 4. Assignment Group Resolution Table */}
      <ResolutionGroupTable data={data.table || []} />

    </div>
  );
};

interface ResolutionRow {
  assignment_group: string;
  resolved: number;
  avg_resolution_time: string;
  median_resolution_time: string;
  compliance_rate: number;
}

const ResolutionGroupTable: React.FC<{
  data: ResolutionRow[];
  onDrillDown?: (params: Record<string, string>) => void;
}> = ({ data }) => {
  const [search, setSearch] = useState("");
  const [sortKey, setSortKey] = useState<keyof ResolutionRow>("resolved");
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
        ? Number(valA) - Number(valB)
        : Number(valB) - Number(valA);
    });
  }, [filteredData, sortKey, sortDir]);

  const totalCount = sortedData.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
  const paginatedData = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return sortedData.slice(start, start + pageSize);
  }, [sortedData, currentPage, pageSize]);

  const handleSort = (key: keyof ResolutionRow) => {
    if (sortKey === key) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(key);
      setSortDir("desc");
    }
  };

  const renderSortIcon = (_key: keyof ResolutionRow) => {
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
          <h3 className="text-[14px] font-bold text-slate-900">Assignment Group Resolution Performance</h3>
          <p className="text-[12px] text-slate-500 font-medium mt-0.5">
            Resolved incident metrics, average and median resolution benchmarks, and SLA compliance.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <div className="relative w-full sm:w-64">
            <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Search assignment group..."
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
        <table className="w-full text-left border-collapse table-fixed min-w-[680px]">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-100/70 text-[11px] font-bold text-slate-600 tracking-wider whitespace-nowrap">
              <th
                onClick={() => handleSort("assignment_group")}
                className="py-3 px-4 w-[34%] cursor-pointer hover:bg-slate-200/60 transition group select-none"
              >
                <div className="flex items-center gap-1.5">
                  <span>Assignment Group</span>
                  {renderSortIcon("assignment_group")}
                </div>
              </th>
              <th
                onClick={() => handleSort("resolved")}
                className="py-3 px-4 w-[14%] cursor-pointer hover:bg-slate-200/60 transition group select-none text-right"
              >
                <div className="flex items-center justify-end gap-1">
                  <span>Resolved</span>
                  {renderSortIcon("resolved")}
                </div>
              </th>
              <th className="py-3 px-4 w-[20%] text-right">Avg Resolution</th>
              <th className="py-3 px-4 w-[16%] text-right">Median (p50)</th>
              <th
                onClick={() => handleSort("compliance_rate")}
                className="py-3 px-4 w-[16%] cursor-pointer hover:bg-slate-200/60 transition group select-none"
              >
                <div className="flex items-center gap-1.5">
                  <span>SLA Compliance</span>
                  {renderSortIcon("compliance_rate")}
                </div>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-[12px] text-slate-700">
            {paginatedData.length > 0 ? (
              paginatedData.map((row, idx) => (
                <tr
                  key={idx}
                  className="hover:bg-slate-50/60 transition-colors"
                >
                  <td className="py-3 px-4 font-bold text-slate-800 truncate" title={row.assignment_group}>
                    {row.assignment_group}
                  </td>
                  <td className="py-3 px-4 font-semibold text-emerald-600 text-right">{row.resolved}</td>
                  <td className="py-3 px-4 font-medium text-slate-800 text-right">{row.avg_resolution_time}</td>
                  <td className="py-3 px-4 text-slate-600 text-right">{row.median_resolution_time}</td>
                  <td className="py-3 px-4">
                    <div className="flex items-center gap-2">
                      <span className={`font-bold text-[11px] w-9 ${row.compliance_rate >= 90 ? "text-[#047857]" : "text-[#B45309]"}`}>
                        {row.compliance_rate}%
                      </span>
                      <div className="w-14 bg-[#E3EAF1] rounded-full h-1.5 overflow-hidden">
                        <div
                          className="h-full rounded-full"
                          style={{
                            width: `${Math.min(100, Math.max(0, row.compliance_rate))}%`,
                            backgroundColor: row.compliance_rate >= 90 ? CHART_TOKENS.success : CHART_TOKENS.warning
                          }}
                        />
                      </div>
                    </div>
                  </td>
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan={5} className="py-8 text-center text-slate-400 font-bold tracking-widest text-lg">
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
