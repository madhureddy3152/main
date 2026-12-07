import React, { useState, useMemo } from "react";
import {
  FolderTree,
  TrendingUp,
  BarChart3,
  ShieldCheck,
  Clock,
  Layers,
  Search,
  ArrowUpDown,
  ArrowUp,
  ArrowDown
} from "lucide-react";
import type { CategoriesTabData, MonthlyReportData } from "../../hooks/useReports";
import { ScalableCategoricalChart } from "./ScalableCategoricalChart";
import { formatMinsDuration } from "./reportUtils";
import { PaginationControl } from "../PaginationControl";
import { CHART_TOKENS } from "../../lib/chartTheme";

interface CategoriesTabProps {
  data?: CategoriesTabData;
  isLoading: boolean;
  monthlyData?: MonthlyReportData;
  isMonthlyLoading?: boolean;
}

export const CategoriesTab: React.FC<CategoriesTabProps> = ({ data, isLoading, monthlyData, isMonthlyLoading }) => {
  if (isLoading || !data) {
    return (
      <div className="space-y-4 animate-pulse">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {[...Array(3)].map((_, i) => (
            <div key={i} className="h-64 bg-white border border-slate-200 rounded-lg" />
          ))}
        </div>
        <div className="h-64 bg-white border border-slate-200 rounded-lg" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* 1. Charts Section: Category Volume, Category SLA, Category Resolution */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">

        {/* Incident Count by Category */}
        <ScalableCategoricalChart
          title="Incident Count by Category"
          categoryLabel="Category"
          valueLabel="Incidents"
          data={data.category_count_chart}
          dataKey="count"
          barColor="#173F8A"
          chartVariant="column"
          icon={FolderTree}
          emptyMessage="No category incident data available for the selected filters."
        />

        {/* Category SLA Performance */}
        <ScalableCategoricalChart
          title="Category SLA Performance"
          categoryLabel="Category"
          valueLabel="Compliance"
          data={data.category_sla_chart}
          dataKey="compliance"
          unitSuffix="%"
          barColor="#0284C7"
          chartVariant="column"
          icon={ShieldCheck}
          emptyMessage="No category SLA data available for the selected filters."
        />

        {/* Category Resolution Time */}
        <ScalableCategoricalChart
          title="Category Resolution Time"
          categoryLabel="Category"
          valueLabel="Avg Resolution Time"
          data={data.category_resolution_chart}
          dataKey="avg_minutes"
          valueFormatter={(mins) => formatMinsDuration(mins)}
          barColor="#4F46E5"
          chartVariant="horizontal_bar"
          className="md:col-span-2 xl:col-span-1"
          icon={Clock}
          emptyMessage="No category resolution time data available for the selected filters."
        />

      </div>

      {/* 2. Category Performance Table */}
      <CategoryAnalyticsTable data={data.table || []} />

    </div>
  );
};

interface CategoryRow {
  category: string;
  subcategory: string;
  total_incidents: number;
  open: number;
  resolved: number;
  compliance_rate: number;
  avg_resolution_time: string;
}

const CategoryAnalyticsTable: React.FC<{
  data: CategoryRow[];
  onDrillDown?: (category: string) => void;
}> = ({ data }) => {
  const [search, setSearch] = useState("");
  const [sortKey, setSortKey] = useState<keyof CategoryRow>("total_incidents");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const filteredData = useMemo(() => {
    if (!search.trim()) return data;
    const q = search.trim().toLowerCase();
    return data.filter(
      (row) =>
        row.category.toLowerCase().includes(q) ||
        (row.subcategory && row.subcategory.toLowerCase().includes(q))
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

  const handleSort = (key: keyof CategoryRow) => {
    if (sortKey === key) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(key);
      setSortDir("desc");
    }
  };

  const renderSortIcon = (_key: keyof CategoryRow) => {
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
          <h3 className="text-[14px] font-bold text-slate-900">Categories & Subcategories Analytics</h3>
          <p className="text-[12px] text-slate-500 font-medium mt-0.5">
            Breakdown of incident classification, resolution times, and compliance rates.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <div className="relative w-full sm:w-64">
            <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Search category or subcategory..."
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
        <table className="w-full text-left border-collapse table-fixed min-w-[760px]">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-100/70 text-[11px] font-bold text-slate-600 tracking-wider whitespace-nowrap">
              <th
                onClick={() => handleSort("category")}
                className="py-3 px-4 w-[24%] cursor-pointer hover:bg-slate-200/60 transition group select-none"
              >
                <div className="flex items-center gap-1.5">
                  <span>Category</span>
                  {renderSortIcon("category")}
                </div>
              </th>
              <th
                onClick={() => handleSort("subcategory")}
                className="py-3 px-4 w-[22%] cursor-pointer hover:bg-slate-200/60 transition group select-none"
              >
                <div className="flex items-center gap-1.5">
                  <span>Subcategory</span>
                  {renderSortIcon("subcategory")}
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
                onClick={() => handleSort("open")}
                className="py-3 px-3 w-[9%] cursor-pointer hover:bg-slate-200/60 transition group select-none text-right"
              >
                <div className="flex items-center justify-end gap-1">
                  <span>Active</span>
                  {renderSortIcon("open")}
                </div>
              </th>
              <th
                onClick={() => handleSort("resolved")}
                className="py-3 px-3 w-[10%] cursor-pointer hover:bg-slate-200/60 transition group select-none text-right"
              >
                <div className="flex items-center justify-end gap-1">
                  <span>Resolved</span>
                  {renderSortIcon("resolved")}
                </div>
              </th>
              <th
                onClick={() => handleSort("compliance_rate")}
                className="py-3 px-4 w-[15%] cursor-pointer hover:bg-slate-200/60 transition group select-none"
              >
                <div className="flex items-center gap-1.5">
                  <span>SLA Compliance</span>
                  {renderSortIcon("compliance_rate")}
                </div>
              </th>
              <th className="py-3 px-3 w-[10%] text-right">Avg Res Time</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-[12px] text-slate-700">
            {paginatedData.length > 0 ? (
              paginatedData.map((row, idx) => (
                <tr
                  key={idx}
                  className="hover:bg-slate-50/60 transition-colors"
                >
                  <td className="py-3 px-4 font-bold text-slate-800 truncate" title={row.category}>
                    {row.category}
                  </td>
                  <td className="py-3 px-4 text-slate-600 font-medium truncate" title={row.subcategory || "-"}>
                    {row.subcategory || "-"}
                  </td>
                  <td className="py-3 px-3 font-semibold text-right">{row.total_incidents}</td>
                  <td className="py-3 px-3 text-blue-600 font-semibold text-right">{row.open}</td>
                  <td className="py-3 px-3 font-semibold text-right" style={{ color: CHART_TOKENS.series1 }}>{row.resolved}</td>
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
                  <td className="py-3 px-3 text-slate-600 text-right">{row.avg_resolution_time}</td>
                </tr>
              ))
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
        itemLabel="categories"
      />
    </div>
  );
};
