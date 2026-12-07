import React, { useState, useMemo } from "react";
import {
  UserCheck,
  TrendingUp,
  BarChart3,
  CheckCircle2,
  Clock,
  Repeat,
  AlertTriangle,
  Search,
  ArrowUpDown,
  ArrowUp,
  ArrowDown
} from "lucide-react";
import type { AgentsTabData, MonthlyReportData } from "../../hooks/useReports";
import { ScalableCategoricalChart } from "./ScalableCategoricalChart";
import { PaginationControl } from "../PaginationControl";
import { CHART_TOKENS } from "../../lib/chartTheme";

interface AgentsTabProps {
  data?: AgentsTabData;
  isLoading: boolean;
  monthlyData?: MonthlyReportData;
  isMonthlyLoading?: boolean;
}

export const AgentsTab: React.FC<AgentsTabProps> = ({ data, isLoading, monthlyData, isMonthlyLoading }) => {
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
      {/* 1. Charts Section: Agent Workload, Resolution Performance, SLA Performance */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">

        {/* Agent Workload */}
        <ScalableCategoricalChart
          title="Agent Workload (Active Incidents)"
          categoryLabel="Agent"
          valueLabel="Active Incidents"
          data={data.agent_workload}
          dataKey="count"
          barColor="#173F8A"
          chartVariant="column"
          icon={UserCheck}
          emptyMessage="No agent workload data available for the selected filters."
        />

        {/* Agent Resolution Performance */}
        <ScalableCategoricalChart
          title="Agent Resolution Performance"
          categoryLabel="Agent"
          valueLabel="Resolved"
          data={data.agent_resolution}
          dataKey="count"
          barColor="#0284C7"
          chartVariant="horizontal_bar"
          icon={CheckCircle2}
          emptyMessage="No agent resolution data available for the selected filters."
        />

        {/* Agent SLA Performance */}
        <ScalableCategoricalChart
          title="Agent SLA Compliance Rate"
          categoryLabel="Agent"
          valueLabel="Compliance"
          data={data.agent_sla}
          dataKey="compliance"
          unitSuffix="%"
          barColor="#4F46E5"
          chartVariant="column"
          className="md:col-span-2 xl:col-span-1"
          icon={TrendingUp}
          emptyMessage="No agent SLA data available for the selected filters."
        />

      </div>

      {/* 2. Detailed Agent Performance Table */}
      <AgentPerformanceTable data={data.table || []} />

    </div>
  );
};

interface AgentRow {
  agent_id: string;
  agent: string;
  email?: string;
  employee_id?: string;
  assignment_group: string;
  assignment_groups?: string[];
  assigned: number;
  open: number;
  resolved: number;
  sla_met?: number;
  sla_breached?: number;
  compliance_rate: number;
  avg_response_time: string;
  avg_resolution_time: string;
  reopened: number;
  current_workload: number;
}

const AgentPerformanceTable: React.FC<{
  data: AgentRow[];
  onDrillDown?: (agentName: string) => void;
}> = ({ data }) => {
  const [search, setSearch] = useState("");
  const [sortKey, setSortKey] = useState<keyof AgentRow>("assigned");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const filteredData = useMemo(() => {
    if (!search.trim()) return data;
    const q = search.trim().toLowerCase();
    return data.filter(
      (row) =>
        row.agent.toLowerCase().includes(q) ||
        row.assignment_group.toLowerCase().includes(q) ||
        (Array.isArray(row.assignment_groups) && row.assignment_groups.some((g) => g.toLowerCase().includes(q))) ||
        (row.email && row.email.toLowerCase().includes(q)) ||
        (row.employee_id && row.employee_id.toLowerCase().includes(q))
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

  const handleSort = (key: keyof AgentRow) => {
    if (sortKey === key) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(key);
      setSortDir("desc");
    }
  };

  const renderSortIcon = (_key: keyof AgentRow) => {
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
          <h3 className="text-[14px] font-bold text-slate-900">Agent Performance & Workload Registry</h3>
          <p className="text-[12px] text-slate-500 font-medium mt-0.5">
            Scoped strictly to your organization's support staff. Click an agent to view their active incidents.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <div className="relative w-full sm:w-64">
            <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Search agent or group..."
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
        <table className="w-full text-left border-collapse table-fixed min-w-[960px]">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-100/70 text-[11px] font-bold text-slate-600 tracking-wider whitespace-nowrap">
              <th
                onClick={() => handleSort("agent")}
                className="py-3 px-4 w-[18%] cursor-pointer hover:bg-slate-200/60 transition group select-none"
              >
                <div className="flex items-center gap-1.5">
                  <span>Agent</span>
                  {renderSortIcon("agent")}
                </div>
              </th>
              <th
                onClick={() => handleSort("assignment_group")}
                className="py-3 px-3 w-[15%] cursor-pointer hover:bg-slate-200/60 transition group select-none"
              >
                <div className="flex items-center gap-1.5">
                  <span>Assignment Group</span>
                  {renderSortIcon("assignment_group")}
                </div>
              </th>
              <th
                onClick={() => handleSort("assigned")}
                className="py-3 px-3 w-[7%] cursor-pointer hover:bg-slate-200/60 transition group select-none text-right"
              >
                <div className="flex items-center justify-end gap-1">
                  <span>Assigned</span>
                  {renderSortIcon("assigned")}
                </div>
              </th>
              <th
                onClick={() => handleSort("open")}
                className="py-3 px-3 w-[7%] cursor-pointer hover:bg-slate-200/60 transition group select-none text-right"
              >
                <div className="flex items-center justify-end gap-1">
                  <span>Active</span>
                  {renderSortIcon("open")}
                </div>
              </th>
              <th
                onClick={() => handleSort("resolved")}
                className="py-3 px-3 w-[7%] cursor-pointer hover:bg-slate-200/60 transition group select-none text-right"
              >
                <div className="flex items-center justify-end gap-1">
                  <span>Resolved</span>
                  {renderSortIcon("resolved")}
                </div>
              </th>
              <th
                onClick={() => handleSort("sla_met" as any)}
                className="py-3 px-3 w-[7%] cursor-pointer hover:bg-slate-200/60 transition group select-none text-right text-emerald-700"
              >
                <div className="flex items-center justify-end gap-1">
                  <span>SLA Met</span>
                  {renderSortIcon("sla_met" as any)}
                </div>
              </th>
              <th
                onClick={() => handleSort("sla_breached" as any)}
                className="py-3 px-3 w-[8%] cursor-pointer hover:bg-slate-200/60 transition group select-none text-right text-rose-700"
              >
                <div className="flex items-center justify-end gap-1">
                  <span>Breached</span>
                  {renderSortIcon("sla_breached" as any)}
                </div>
              </th>
              <th
                onClick={() => handleSort("compliance_rate")}
                className="py-3 px-3 w-[12%] cursor-pointer hover:bg-slate-200/60 transition group select-none"
              >
                <div className="flex items-center gap-1.5">
                  <span>SLA %</span>
                  {renderSortIcon("compliance_rate")}
                </div>
              </th>
              <th className="py-3 px-2 w-[7%] text-right">Avg Resp</th>
              <th className="py-3 px-2 w-[7%] text-right">Avg Res</th>
              <th
                onClick={() => handleSort("reopened")}
                className="py-3 px-2 w-[5%] cursor-pointer hover:bg-slate-200/60 transition group select-none text-right"
              >
                <div className="flex items-center justify-end gap-1">
                  <span>Reop</span>
                  {renderSortIcon("reopened")}
                </div>
              </th>
              <th
                onClick={() => handleSort("current_workload")}
                className="py-3 px-3 w-[6%] cursor-pointer hover:bg-slate-200/60 transition group select-none text-right"
              >
                <div className="flex items-center justify-end gap-1">
                  <span>Workload</span>
                  {renderSortIcon("current_workload")}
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
                  <td className="py-2.5 px-4 font-bold text-slate-800 truncate" title={row.agent}>
                    <div className="flex items-center gap-2">
                      <div className="w-7 h-7 rounded-full bg-blue-100 text-blue-700 font-bold flex items-center justify-center text-[10px] shrink-0">
                        {row.agent.substring(0, 2).toUpperCase()}
                      </div>
                      <div className="min-w-0">
                        <span className="truncate block font-semibold text-[12px]">{row.agent}</span>
                        {(row.employee_id || row.email) && (
                          <span className="text-[10px] text-slate-400 font-normal truncate block">
                            {row.employee_id ? `ID: ${row.employee_id}` : ""}
                            {row.employee_id && row.email ? " • " : ""}
                            {row.email || ""}
                          </span>
                        )}
                      </div>
                    </div>
                  </td>
                  <td className="py-3 px-3 text-slate-600 align-top" title={row.assignment_group}>
                    <div className="flex flex-wrap gap-1">
                      {(row.assignment_groups && row.assignment_groups.length > 0
                        ? row.assignment_groups
                        : (row.assignment_group || "General")
                            .split(",")
                            .map((s) => s.trim())
                            .filter(Boolean)
                      ).map((grp, gIdx) => (
                        <span
                          key={`${row.agent_id}-${grp}-${gIdx}`}
                          className="inline-flex items-center px-2 py-0.5 rounded-md text-[10.5px] font-semibold bg-slate-100 text-slate-700 border border-slate-200 whitespace-normal break-words"
                        >
                          {grp}
                        </span>
                      ))}
                    </div>
                  </td>
                  <td className="py-3 px-3 font-semibold text-right">{row.assigned}</td>
                  <td className="py-3 px-3 text-blue-600 font-semibold text-right">{row.open}</td>
                  <td className="py-3 px-3 font-semibold text-right" style={{ color: CHART_TOKENS.series1 }}>{row.resolved}</td>
                  <td className="py-3 px-3 font-semibold text-right" style={{ color: CHART_TOKENS.series1 }}>
                    {row.sla_met ?? Math.max(0, row.assigned - (row.sla_breached || 0))}
                  </td>
                  <td className="py-3 px-3 text-rose-600 font-semibold text-right">
                    {row.sla_breached ?? 0}
                  </td>
                  <td className="py-3 px-3">
                    <div className="flex items-center gap-1.5">
                      <span className={`font-bold text-[11px] w-8 ${row.compliance_rate >= 90 ? "text-[#047857]" : "text-[#B45309]"}`}>
                        {row.compliance_rate}%
                      </span>
                      <div className="w-10 bg-[#E3EAF1] rounded-full h-1.5 overflow-hidden">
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
                  <td className="py-3 px-2 text-slate-600 text-right">{row.avg_response_time}</td>
                  <td className="py-3 px-2 text-slate-600 text-right">{row.avg_resolution_time}</td>
                  <td className="py-3 px-2 text-right">
                    {row.reopened > 0 ? (
                      <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold bg-[#EEF6FD] text-[#1B45A8] border border-[#CFE3F6]">
                        {row.reopened}
                      </span>
                    ) : (
                      <span className="text-slate-400">0</span>
                    )}
                  </td>
                  <td className="py-3 px-3 text-right">
                    <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold bg-blue-50 text-blue-700 border border-blue-200">
                      {row.current_workload}
                    </span>
                  </td>
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan={14} className="py-8 text-center text-slate-400 font-bold tracking-widest text-lg">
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
        itemLabel="agents"
      />
    </div>
  );
};
