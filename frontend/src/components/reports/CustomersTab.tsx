import React, { useState, useMemo } from "react";
import {
  Building2,
  TrendingUp,
  BarChart3,
  ShieldCheck,
  ShieldAlert,
  AlertTriangle,
  Clock,
  Search,
  ArrowUpDown,
  ArrowUp,
  ArrowDown
} from "lucide-react";
import type { CustomersTabData, MonthlyReportData } from "../../hooks/useReports";
import { CHART_PALETTE } from "./reportUtils";
import { ScalableCategoricalChart } from "./ScalableCategoricalChart";
import { PaginationControl } from "../PaginationControl";
import { CHART_TOKENS } from "../../lib/chartTheme";

interface CustomersTabProps {
  data?: CustomersTabData;
  isLoading: boolean;
  monthlyData?: MonthlyReportData;
  isMonthlyLoading?: boolean;
}

export const CustomersTab: React.FC<CustomersTabProps> = ({ data, isLoading, monthlyData, isMonthlyLoading }) => {
  if (isLoading || !data) {
    return (
      <div className="space-y-4 animate-pulse">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {[...Array(2)].map((_, i) => (
            <div key={i} className="h-64 bg-white border border-slate-200 rounded-lg" />
          ))}
        </div>
        <div className="h-64 bg-white border border-slate-200 rounded-lg" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* 1. Charts Row: Incidents by Customer & SLA by Customer */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">

        {/* Incidents by Customer */}
        <ScalableCategoricalChart
          title="Incident Volume by Customer"
          categoryLabel="Customer"
          valueLabel="Incidents"
          data={data.incidents_by_customer}
          dataKey="count"
          barColor="#173F8A"
          chartVariant="column"
          icon={Building2}
          emptyMessage="No customer incident data available for the selected filters."
        />

        {/* SLA Compliance by Customer */}
        <ScalableCategoricalChart
          title="SLA Compliance by Customer"
          categoryLabel="Customer"
          valueLabel="Compliance"
          data={data.sla_by_customer}
          dataKey="compliance"
          unitSuffix="%"
          barColor="#0284C7"
          chartVariant="column"
          icon={ShieldCheck}
          emptyMessage="No customer SLA data available for the selected filters."
        />

      </div>

      {/* 2. Customer Performance Table */}
      <CustomerAnalyticsTable data={data.table || []} />

    </div>
  );
};

interface CustomerRow {
  customer_id: string;
  customer: string;
  code?: string;
  total_incidents: number;
  open: number;
  resolved: number;
  compliance_rate: number;
  sla_breached: number;
  avg_resolution_time: string;
  p1_p2_incidents: number;
  p1_incidents?: number;
}

const CustomerAnalyticsTable: React.FC<{
  data: CustomerRow[];
  onDrillDown?: (customerName: string) => void;
}> = ({ data }) => {
  const [search, setSearch] = useState("");
  const [sortKey, setSortKey] = useState<keyof CustomerRow>("total_incidents");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const filteredData = useMemo(() => {
    if (!search.trim()) return data;
    const q = search.trim().toLowerCase();
    return data.filter((row) =>
      row.customer.toLowerCase().includes(q)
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

  const handleSort = (key: keyof CustomerRow) => {
    if (sortKey === key) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(key);
      setSortDir("desc");
    }
  };

  const renderSortIcon = (_key: keyof CustomerRow) => {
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
          <h3 className="text-[14px] font-bold text-slate-900">Multi-Tenant Customer Analytics</h3>
          <p className="text-[12px] text-slate-500 font-medium mt-0.5">
            Complete operational overview across customers. Click a customer to filter active incidents.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <div className="relative w-full sm:w-64">
            <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Search customer..."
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
                onClick={() => handleSort("customer")}
                className="py-3 px-4 w-[25%] cursor-pointer hover:bg-slate-200/60 transition group select-none"
              >
                <div className="flex items-center gap-1.5">
                  <span>Customer</span>
                  {renderSortIcon("customer")}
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
                className="py-3 px-4 w-[18%] cursor-pointer hover:bg-slate-200/60 transition group select-none"
              >
                <div className="flex items-center gap-1.5">
                  <span>SLA Compliance</span>
                  {renderSortIcon("compliance_rate")}
                </div>
              </th>
              <th
                onClick={() => handleSort("sla_breached")}
                className="py-3 px-3 w-[10%] cursor-pointer hover:bg-slate-200/60 transition group select-none text-right"
              >
                <div className="flex items-center justify-end gap-1">
                  <span>Breached</span>
                  {renderSortIcon("sla_breached")}
                </div>
              </th>
              <th className="py-3 px-3 w-[9%] text-right">Avg Res</th>
              <th
                onClick={() => handleSort("p1_p2_incidents")}
                className="py-3 px-3 w-[9%] cursor-pointer hover:bg-slate-200/60 transition group select-none text-right"
              >
                <div className="flex items-center justify-end gap-1">
                  <span>P1/P2</span>
                  {renderSortIcon("p1_p2_incidents")}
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
                  <td className="py-3 px-4 font-bold text-slate-800 truncate" title={row.customer}>
                    <div className="flex items-center gap-2">
                      <Building2 className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                      <span className="truncate">{row.customer}</span>
                    </div>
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
                  <td className="py-3 px-3 text-rose-600 font-semibold text-right">{row.sla_breached}</td>
                  <td className="py-3 px-3 text-slate-600 text-right">{row.avg_resolution_time}</td>
                  <td className="py-3 px-3 text-right">
                    {row.p1_p2_incidents > 0 ? (
                      <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold bg-red-50 text-red-700 border border-red-200">
                        {row.p1_p2_incidents}
                      </span>
                    ) : (
                      <span className="text-slate-400">0</span>
                    )}
                  </td>
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan={8} className="py-8 text-center text-slate-400 font-bold tracking-widest text-lg">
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
        itemLabel="customers"
      />
    </div>
  );
};
