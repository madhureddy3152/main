import React, { useState, useMemo, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import {
  Users2,
  CheckCircle2,
  UserX,
  Hourglass,
  Layers,
  TrendingUp,
  BarChart3,
  Clock,
  Activity,
  ShieldCheck,
  Search,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  UserCheck,
  Calendar,
  FileText,
  X
} from "lucide-react";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip
} from "recharts";
import {
  useReportTabData,
  type AssignmentGroupsTabData,
  type MonthlyReportData,
  type ReportsFilterState,
  type GroupMemberPerson,
  type GroupMonthlyIncidentItem,
} from "../../hooks/useReports";
import { useAuthStore } from "../../store/authStore";
import { ScalableCategoricalChart } from "./ScalableCategoricalChart";
import { PaginationControl } from "../PaginationControl";
import { CHART_TOKENS } from "../../lib/chartTheme";
import { getIncidentDetailRoute, getPriorityColor, getStatusColor, formatMinsDuration } from "./reportUtils";

interface AssignmentGroupsTabProps {
  data?: AssignmentGroupsTabData;
  isLoading: boolean;
  monthlyData?: MonthlyReportData;
  isMonthlyLoading?: boolean;
  filters?: ReportsFilterState;
}

export const AssignmentGroupsTab: React.FC<AssignmentGroupsTabProps> = ({ data, isLoading, monthlyData, isMonthlyLoading, filters }) => {
  const user = useAuthStore((s) => s.user);
  const navigate = useNavigate();

  const globalSelectedGroup = filters?.group && filters.group !== "All" ? filters.group : "";
  const [clickedGroup, setClickedGroup] = useState<string>("");

  useEffect(() => {
    setClickedGroup(globalSelectedGroup);
  }, [globalSelectedGroup]);

  const activeGroupName = globalSelectedGroup || clickedGroup;
  const shouldFetchGroupDetail = Boolean(activeGroupName && activeGroupName !== globalSelectedGroup);

  const groupDetailFilters = useMemo<ReportsFilterState>(() => ({
    ...(filters || { date_range: "all" }),
    group: activeGroupName || "All",
  }), [filters, activeGroupName]);

  const { data: fetchedGroupDetail, isLoading: isGroupDetailLoading } = useReportTabData<AssignmentGroupsTabData>(
    "assignment_groups",
    groupDetailFilters,
    1,
    10,
    shouldFetchGroupDetail
  );

  const effectiveGroupDetail = shouldFetchGroupDetail ? fetchedGroupDetail : (activeGroupName ? data : undefined);
  const [monthlyViewTab, setMonthlyViewTab] = useState<"both" | "previous" | "current">("both");
  const [incidentSearch, setIncidentSearch] = useState("");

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

  const totalInflow = (data.total_assigned || 0) + (data.unassigned || 0);
  const assignedPct = totalInflow > 0 ? ((data.total_assigned / totalInflow) * 100).toFixed(1) : "0";
  const unassignedPct = totalInflow > 0 ? ((data.unassigned / totalInflow) * 100).toFixed(1) : "0";
  const backlogPct = totalInflow > 0 ? (((data.open_backlog || 0) / totalInflow) * 100).toFixed(1) : "0";
  const resolvedPct = totalInflow > 0 ? (((data.resolved || 0) / totalInflow) * 100).toFixed(1) : "0";

  return (
    <div className="space-y-6">
      {/* 1. Executive Operations & Capacity Pipeline Console (Instead of generic KPI cards) */}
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

          {/* UNIFIED POD: Functional Capacity & Assignment Pipeline (6 cols) */}
          <div className="lg:col-span-6 p-4 sm:p-5 flex flex-col justify-between space-y-4">
            {/* Header: Title, Group Count, Staff Capacity, Assigned Badge */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="shrink-0 text-blue-700">
                  <Layers className="h-4 w-4" />
                </div>
                <div>
                  <h4 className="text-[13px] font-bold text-slate-800 tracking-tight">Assignment Groups</h4>
                  <p className="text-[11px] text-slate-500">Team capacity, queue routing, and group triage distribution</p>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0 flex-wrap sm:flex-nowrap">
                <span className="text-[10.5px] font-extrabold px-2.5 py-1 rounded-[8px] bg-slate-100 text-slate-700 border border-slate-200 whitespace-nowrap shrink-0">
                  {data.total_groups} Groups
                </span>
                <span className="text-[10.5px] font-extrabold px-2.5 py-1 rounded-[8px] bg-indigo-50 text-indigo-700 border border-indigo-200 whitespace-nowrap shrink-0">
                  {data.total_members ?? 0} Members
                </span>
                <span className="text-[10.5px] font-extrabold px-2.5 py-1 rounded-[8px] bg-blue-50 text-blue-700 border border-blue-200 whitespace-nowrap shrink-0">
                  {assignedPct}% Routed
                </span>
              </div>
            </div>

            {/* Continuous Proportional Pipeline Bar */}
            <div>
              <div className="flex items-center justify-between text-[10px] text-slate-400 mb-1.5">
                <span className="font-semibold tracking-wider text-[9.5px]">Queue Routing & Triage Distribution</span>
                <span className="hidden sm:inline">Routing distribution</span>
              </div>
              <div className="h-3.5 w-full bg-slate-100 rounded-full flex overflow-hidden p-0.5 shadow-2xs">
                {/* Assigned Active */}
                <div
                  style={{ width: `${assignedPct}%`, backgroundColor: CHART_TOKENS.series1 }}
                  className="h-full rounded-l-full transition-opacity"
                  title={`Assigned to Groups: ${data.total_assigned} (${assignedPct}%)`}
                />
                {/* Unassigned Pool */}
                <div
                  style={{ width: `${unassignedPct}%`, backgroundColor: "#D97706" }}
                  className="h-full rounded-r-full transition-opacity"
                  title={`Unassigned Queue: ${data.unassigned} (${unassignedPct}%)`}
                />
              </div>
            </div>

            {/* Allocation Summary Cards (4 Columns) */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {/* 1. Active Groups */}
              <div
                className="p-2 rounded-lg bg-slate-50 border border-slate-200/80 text-left"
              >
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-bold text-slate-500">Active Teams</span>
                  <span className="text-[10px] font-semibold text-blue-700">Queues</span>
                </div>
                <div className="text-[17px] font-extrabold text-slate-900 mt-0.5">
                  {data.total_groups}
                </div>
                <div className="text-[9.5px] text-slate-400 truncate mt-0.5">Functional Groups</div>
              </div>

              {/* 2. Team Capacity / Staff */}
              <div
                className="p-2 rounded-lg bg-slate-50 border border-slate-200/80 text-left"
              >
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-bold text-slate-500">Staff Capacity</span>
                  <span className="text-[10px] font-semibold text-indigo-700">Members</span>
                </div>
                <div className="text-[17px] font-extrabold text-slate-900 mt-0.5">
                  {data.total_members ?? 0}
                </div>
                <div className="text-[9.5px] text-slate-400 truncate mt-0.5">Group Engineers</div>
              </div>

              {/* 3. Routed Workload */}
              <div
                className="p-2 rounded-lg bg-slate-50 border border-slate-200/80 text-left"
              >
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-bold text-slate-500">Routed Load</span>
                  <span className="text-[10px] font-semibold text-blue-700">{assignedPct}%</span>
                </div>
                <div className="text-[17px] font-extrabold text-slate-900 mt-0.5">
                  {data.total_assigned}
                </div>
                <div className="text-[9.5px] text-slate-400 truncate mt-0.5">Assigned to Teams</div>
              </div>

              {/* 4. Unassigned / Triage */}
              <div
                className="p-2 rounded-lg bg-slate-50 border border-slate-200/80 text-left"
                title="Unassigned incidents"
              >
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-bold text-slate-500">Unassigned</span>
                  <span className="text-[9px] font-bold text-amber-700 bg-amber-50 px-1 rounded">Queue</span>
                </div>
                <div className="text-[17px] font-extrabold text-slate-900 mt-0.5">
                  {data.unassigned}
                </div>
                <div className="text-[9.5px] text-slate-400 truncate mt-0.5">Pending Routing</div>
              </div>
            </div>
          </div>

          {/* POD 2: Team Workload Balance & Capacity Health (6 cols) */}
          <div className="lg:col-span-6 p-4 sm:p-5 flex flex-col justify-between bg-slate-50/40 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="shrink-0 text-indigo-700">
                  <Users2 className="h-4 w-4" />
                </div>
                <div>
                  <h4 className="text-[12px] font-bold text-slate-800 tracking-tight">Team Load Balance</h4>
                  <p className="text-[11px] text-slate-400">Queue & capacity distribution</p>
                </div>
              </div>
              <span
                className={`text-[10px] font-extrabold px-2.5 py-0.5 rounded-[8px] inline-block border ${data.unassigned === 0
                  ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                  : "bg-amber-50 text-amber-700 border-amber-200"
                  }`}
              >
                {data.unassigned === 0 ? "● Fully Routed" : `▲ ${data.unassigned} Unassigned`}
              </span>
            </div>

            {/* Circular Health Ring / Gauge for Group Routing */}
            <div className="my-1 flex items-center justify-around gap-3">
              <div className="relative h-16 w-16 flex items-center justify-center shrink-0">
                <svg className="h-16 w-16 -rotate-90" viewBox="0 0 36 36">
                  {/* Background Track */}
                  <path
                    strokeWidth="3.5"
                    stroke="#EEF6FD"
                    fill="none"
                    d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                  />
                  {/* Progress Arc */}
                  <path
                    strokeDasharray={`${Math.min(100, Number(assignedPct))}, 100`}
                    strokeWidth="3.5"
                    strokeLinecap="round"
                    stroke="#153784"
                    fill="none"
                    d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                  />
                </svg>
                <div className="absolute text-[13px] font-black text-slate-800">
                  {assignedPct}%
                </div>
              </div>

              <div className="text-right space-y-0.5">
                <div className="text-[10.5px] text-slate-400">Heaviest Group</div>
                <div className="text-[13px] font-extrabold text-slate-800">
                  {data.heaviest_group?.name || "Support"} ({data.heaviest_group?.count || 0})
                </div>
                <div className="text-[10.5px] text-slate-500">
                  Avg/Group: <strong className="text-slate-800">{data.avg_tickets_per_group || "0"}</strong> tickets
                </div>
              </div>
            </div>

            {/* Team Queue Health Note */}
            <div className="pt-2 border-t border-slate-200/60 flex items-center justify-between text-[11px] text-slate-500">
              <span className="flex items-center gap-1.5">
                <Users2 className="h-3.5 w-3.5 text-blue-600" />
                Active Teams:
              </span>
              <span className="font-bold text-slate-800">{data.total_groups} Groups ({data.open_backlog} Active Items)</span>
            </div>
          </div>

        </div>
      </div>

      {/* 2. Charts Row: Group Load, Group Active Backlog, Group Resolution */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">

        {/* Group Load */}
        <ScalableCategoricalChart
          title="Assignment Group Load"
          subtitle="Total volume of tickets per group"
          categoryLabel="Assignment Group"
          valueLabel="Incidents"
          data={data.group_load || []}
          icon={BarChart3}
          barColor={CHART_TOKENS.series1}
          chartVariant="column"
          emptyMessage="No assignment group data available for the selected filters."
        />

        {/* Group Active Backlog */}
        <ScalableCategoricalChart
          title="Group Active Backlog"
          subtitle="Share of open, in-progress, and on-hold queue"
          categoryLabel="Assignment Group"
          valueLabel="Active Tickets"
          data={data.group_backlog || []}
          icon={Layers}
          barColor="#D97706"
          chartVariant="donut"
          emptyMessage="No active backlog data available for the selected filters."
        />

        {/* Group Resolution Time */}
        <ScalableCategoricalChart
          title="Group Resolution Time"
          subtitle="Mean resolution duration per team"
          categoryLabel="Assignment Group"
          valueLabel="Avg Resolution Time"
          data={data.group_resolution || []}
          dataKey="avg_minutes"
          valueFormatter={(mins) => formatMinsDuration(mins)}
          icon={Clock}
          barColor={CHART_TOKENS.series2}
          chartVariant="horizontal_bar"
          className="md:col-span-2 xl:col-span-1"
          emptyMessage="No group resolution data available for the selected filters."
        />

      </div>

      {/* 3. Detailed Assignment Group Table (with Manager & Group Agents) */}
      <AssignmentGroupTable
        data={data.table || []}
        selectedGroupName={activeGroupName}
        prevMonthLabel={data.previous_month_label || "Prev Month"}
        currMonthLabel={data.current_month_label || "Curr Month"}
        onSelectGroup={(grpName) => {
          setClickedGroup((prev) => (prev === grpName && !globalSelectedGroup ? "" : grpName));
          setIncidentSearch("");
        }}
      />

      {/* 4. Selected Support Group: Manager, Agents, Previous & Current Month Incidents */}
      {activeGroupName && (
        <SelectedGroupMonthlySection
          groupName={activeGroupName}
          groupRow={(data.table || []).find((r) => r.assignment_group.toLowerCase() === activeGroupName.toLowerCase())}
          detailData={effectiveGroupDetail}
          isLoading={shouldFetchGroupDetail ? isGroupDetailLoading : false}
          viewTab={monthlyViewTab}
          onViewTabChange={setMonthlyViewTab}
          searchQuery={incidentSearch}
          onSearchChange={setIncidentSearch}
          canClear={!globalSelectedGroup}
          onClear={() => setClickedGroup("")}
          onOpenIncident={(incId) => navigate(getIncidentDetailRoute(user, incId))}
        />
      )}

    </div>
  );
};

interface AssignmentGroupRow {
  group_id?: string | null;
  assignment_group: string;
  managers?: GroupMemberPerson[];
  manager_name?: string;
  agents?: GroupMemberPerson[];
  agent_names?: string;
  agent_count?: number;
  previous_month_count?: number;
  current_month_count?: number;
  total_incidents: number;
  open: number;
  in_progress: number;
  on_hold: number;
  resolved: number;
  sla_met?: number;
  sla_breached?: number;
  compliance_rate: number;
  avg_response_time: string;
  avg_resolution_time: string;
  aging_incidents: number;
}

const AssignmentGroupTable: React.FC<{
  data: AssignmentGroupRow[];
  selectedGroupName?: string;
  prevMonthLabel?: string;
  currMonthLabel?: string;
  onSelectGroup?: (groupName: string) => void;
}> = ({ data, selectedGroupName, prevMonthLabel, currMonthLabel, onSelectGroup }) => {
  const [search, setSearch] = useState("");
  const [sortKey, setSortKey] = useState<keyof AssignmentGroupRow>("total_incidents");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const filteredData = useMemo(() => {
    if (!search.trim()) return data;
    const q = search.trim().toLowerCase();
    return data.filter((row) =>
      row.assignment_group.toLowerCase().includes(q) ||
      (row.manager_name && row.manager_name.toLowerCase().includes(q)) ||
      (row.agent_names && row.agent_names.toLowerCase().includes(q)) ||
      (Array.isArray(row.agents) && row.agents.some((a) => a.name.toLowerCase().includes(q) || (a.email && a.email.toLowerCase().includes(q))))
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

  const handleSort = (key: keyof AssignmentGroupRow) => {
    if (sortKey === key) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(key);
      setSortDir("desc");
    }
  };

  const renderSortIcon = (_key: keyof AssignmentGroupRow) => {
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
          <h3 className="text-[14px] font-bold text-slate-900">Assignment Group Capacity & Operations</h3>
          <p className="text-[12px] text-slate-500 font-medium mt-0.5">
            Click any support group row to inspect its manager, agents, and Previous/Current Month incidents.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <div className="relative w-full sm:w-64">
            <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Search group, manager, agent..."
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
        <table className="w-full text-left border-collapse min-w-[1160px]">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-100/70 text-[11px] font-bold text-slate-600 tracking-wider whitespace-nowrap">
              <th
                onClick={() => handleSort("assignment_group")}
                className="py-3 px-4 cursor-pointer hover:bg-slate-200/60 transition group select-none"
              >
                <div className="flex items-center gap-1.5">
                  <span>Assignment Group</span>
                  {renderSortIcon("assignment_group")}
                </div>
              </th>
              <th
                onClick={() => handleSort("manager_name")}
                className="py-3 px-3 cursor-pointer hover:bg-slate-200/60 transition group select-none"
              >
                <div className="flex items-center gap-1.5">
                  <span>Manager</span>
                  {renderSortIcon("manager_name")}
                </div>
              </th>
              <th className="py-3 px-3">
                <span>Group Agents</span>
              </th>
              <th
                onClick={() => handleSort("previous_month_count")}
                className="py-3 px-3 cursor-pointer hover:bg-slate-200/60 transition group select-none text-right"
                title={prevMonthLabel}
              >
                <span>Prev Mth</span>
              </th>
              <th
                onClick={() => handleSort("current_month_count")}
                className="py-3 px-3 cursor-pointer hover:bg-slate-200/60 transition group select-none text-right"
                title={currMonthLabel}
              >
                <span>Curr Mth</span>
              </th>
              <th
                onClick={() => handleSort("total_incidents")}
                className="py-3 px-3 cursor-pointer hover:bg-slate-200/60 transition group select-none text-right"
              >
                <div className="flex items-center justify-end gap-1">
                  <span>Total</span>
                  {renderSortIcon("total_incidents")}
                </div>
              </th>
              <th
                onClick={() => handleSort("open")}
                className="py-3 px-3 cursor-pointer hover:bg-slate-200/60 transition group select-none text-right"
              >
                <div className="flex items-center justify-end gap-1">
                  <span>New</span>
                  {renderSortIcon("open")}
                </div>
              </th>
              <th
                onClick={() => handleSort("in_progress")}
                className="py-3 px-3 cursor-pointer hover:bg-slate-200/60 transition group select-none text-right"
              >
                <div className="flex items-center justify-end gap-1">
                  <span>In Prog</span>
                  {renderSortIcon("in_progress")}
                </div>
              </th>
              <th
                onClick={() => handleSort("on_hold")}
                className="py-3 px-3 cursor-pointer hover:bg-slate-200/60 transition group select-none text-right"
              >
                <div className="flex items-center justify-end gap-1">
                  <span>Hold</span>
                  {renderSortIcon("on_hold")}
                </div>
              </th>
              <th
                onClick={() => handleSort("resolved")}
                className="py-3 px-3 cursor-pointer hover:bg-slate-200/60 transition group select-none text-right"
              >
                <div className="flex items-center justify-end gap-1">
                  <span>Resolved</span>
                  {renderSortIcon("resolved")}
                </div>
              </th>
              <th
                onClick={() => handleSort("sla_met" as any)}
                className="py-3 px-3 cursor-pointer hover:bg-slate-200/60 transition group select-none text-right text-emerald-700"
              >
                <div className="flex items-center justify-end gap-1">
                  <span>SLA Met</span>
                  {renderSortIcon("sla_met" as any)}
                </div>
              </th>
              <th
                onClick={() => handleSort("sla_breached" as any)}
                className="py-3 px-3 cursor-pointer hover:bg-slate-200/60 transition group select-none text-right text-rose-700"
              >
                <div className="flex items-center justify-end gap-1">
                  <span>Breached</span>
                  {renderSortIcon("sla_breached" as any)}
                </div>
              </th>
              <th
                onClick={() => handleSort("compliance_rate")}
                className="py-3 px-3 cursor-pointer hover:bg-slate-200/60 transition group select-none"
              >
                <div className="flex items-center gap-1.5">
                  <span>SLA %</span>
                  {renderSortIcon("compliance_rate")}
                </div>
              </th>
              <th className="py-3 px-2 text-right">Avg Resp</th>
              <th className="py-3 px-2 text-right">Avg Res</th>
              <th
                onClick={() => handleSort("aging_incidents")}
                className="py-3 px-3 cursor-pointer hover:bg-slate-200/60 transition group select-none text-right"
              >
                <div className="flex items-center justify-end gap-1">
                  <span>Aging</span>
                  {renderSortIcon("aging_incidents")}
                </div>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-[12px] text-slate-700">
            {paginatedData.length > 0 ? (
              paginatedData.map((row, idx) => {
                const isSelected = Boolean(selectedGroupName && row.assignment_group.toLowerCase() === selectedGroupName.toLowerCase());
                const agentsList = Array.isArray(row.agents) ? row.agents : [];
                return (
                  <tr
                    key={row.group_id || row.assignment_group || idx}
                    onClick={() => onSelectGroup && onSelectGroup(row.assignment_group)}
                    className={`transition-colors cursor-pointer ${isSelected ? "bg-blue-50/70" : "hover:bg-slate-50/80"}`}
                  >
                    <td className="py-3 px-4 font-bold text-blue-800 whitespace-nowrap" title={row.assignment_group}>
                      <div className="flex items-center gap-1.5">
                        <span>{row.assignment_group}</span>
                        {isSelected && (
                          <span className="px-1.5 py-0.5 text-[9.5px] font-extrabold bg-blue-100 text-blue-800 rounded">Selected</span>
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-3 text-slate-700 align-top">
                      {Array.isArray(row.managers) && row.managers.length > 0 ? (
                        <div className="flex flex-col gap-0.5">
                          {row.managers.map((m) => (
                            <span key={m.id} className="text-[11.5px] font-semibold text-slate-800 whitespace-nowrap" title={m.email}>
                              {m.name}
                            </span>
                          ))}
                        </div>
                      ) : (
                        <span className="text-[11px] text-slate-400 italic">{row.manager_name || "Unassigned"}</span>
                      )}
                    </td>
                    <td className="py-3 px-3 align-top max-w-[240px]">
                      {agentsList.length > 0 ? (
                        <div className="flex flex-wrap gap-1">
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">
                            {agentsList.length}
                          </span>
                          {agentsList.map((ag) => (
                            <span
                              key={ag.id}
                              title={ag.email || ag.name}
                              className="inline-flex items-center px-1.5 py-0.5 rounded text-[10.5px] font-medium bg-slate-100 text-slate-700 border border-slate-200"
                            >
                              {ag.name}
                            </span>
                          ))}
                        </div>
                      ) : (
                        <span className="text-[11px] text-slate-400 italic">No agents</span>
                      )}
                    </td>
                    <td className="py-3 px-3 font-bold text-indigo-700 text-right">{row.previous_month_count ?? 0}</td>
                    <td className="py-3 px-3 font-bold text-emerald-700 text-right">{row.current_month_count ?? 0}</td>
                    <td className="py-3 px-3 font-semibold text-right">{row.total_incidents}</td>
                    <td className="py-3 px-3 text-blue-600 font-semibold text-right">{row.open}</td>
                    <td className="py-3 px-3 text-sky-600 font-semibold text-right">{row.in_progress}</td>
                    <td className="py-3 px-3 text-[#1B45A8] font-semibold text-right">{row.on_hold}</td>
                    <td className="py-3 px-3 text-blue-700 font-semibold text-right">{row.resolved}</td>
                    <td className="py-3 px-3 text-blue-700 font-semibold text-right">
                      {row.sla_met ?? Math.max(0, row.total_incidents - (row.sla_breached || 0))}
                    </td>
                    <td className="py-3 px-3 text-rose-600 font-semibold text-right">
                      {row.sla_breached ?? 0}
                    </td>
                    <td className="py-3 px-3">
                      <div className="flex items-center gap-1.5">
                        <span className={`font-bold text-[11px] w-8 ${row.compliance_rate >= 90 ? "text-[#1B45A8]" : "text-[#B91C1C]"}`}>
                          {row.compliance_rate}%
                        </span>
                        <div className="w-12 bg-slate-200/70 rounded-full h-1.5 overflow-hidden">
                          <div
                            className={`h-full rounded-full ${row.compliance_rate >= 90 ? "bg-[#1B45A8]" : "bg-[#B91C1C]"}`}
                            style={{ width: `${Math.min(100, Math.max(0, row.compliance_rate))}%` }}
                          />
                        </div>
                      </div>
                    </td>
                    <td className="py-3 px-2 text-slate-600 text-right">{row.avg_response_time}</td>
                    <td className="py-3 px-2 text-slate-600 text-right">{row.avg_resolution_time}</td>
                    <td className="py-3 px-3 text-right">
                      {row.aging_incidents > 0 ? (
                        <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold bg-[#EEF6FD] text-[#1B45A8] border border-[#CFE3F6]">
                          {row.aging_incidents}
                        </span>
                      ) : (
                        <span className="text-slate-400">0</span>
                      )}
                    </td>
                  </tr>
                );
              })
            ) : (
              <tr>
                <td colSpan={16} className="py-8 text-center text-slate-400 font-bold tracking-widest text-lg">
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

interface SelectedGroupMonthlySectionProps {
  groupName: string;
  groupRow?: AssignmentGroupRow;
  detailData?: AssignmentGroupsTabData;
  isLoading: boolean;
  viewTab: "both" | "previous" | "current";
  onViewTabChange: (v: "both" | "previous" | "current") => void;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  canClear: boolean;
  onClear: () => void;
  onOpenIncident: (id: string) => void;
}

const SelectedGroupMonthlySection: React.FC<SelectedGroupMonthlySectionProps> = ({
  groupName,
  groupRow,
  detailData,
  isLoading,
  viewTab,
  onViewTabChange,
  searchQuery,
  onSearchChange,
  canClear,
  onClear,
  onOpenIncident,
}) => {
  const selectedMeta = detailData?.selected_group;
  const managers = selectedMeta?.managers || groupRow?.managers || [];
  const agents = selectedMeta?.agents || groupRow?.agents || [];
  const prevLabel = detailData?.previous_month_label || "Previous Month";
  const currLabel = detailData?.current_month_label || "Current Month";
  const prevList = detailData?.previous_month_incidents || [];
  const currList = detailData?.current_month_incidents || [];

  const filterIncidents = (items: GroupMonthlyIncidentItem[]) => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (i) =>
        (i.ticket_number || "").toLowerCase().includes(q) ||
        (i.title || "").toLowerCase().includes(q) ||
        (i.customer || "").toLowerCase().includes(q) ||
        (i.assigned_agent || "").toLowerCase().includes(q) ||
        (i.status || "").toLowerCase().includes(q) ||
        (i.priority || "").toLowerCase().includes(q)
    );
  };

  const filteredPrev = useMemo(() => filterIncidents(prevList), [prevList, searchQuery]);
  const filteredCurr = useMemo(() => filterIncidents(currList), [currList, searchQuery]);

  const renderIncidentTable = (title: string, badgeLabel: string, items: GroupMonthlyIncidentItem[], accentClass: string) => (
    <div className="bg-white rounded-lg border border-slate-200/80 shadow-xs overflow-hidden">
      <div className="px-4 py-3 border-b border-slate-200/80 bg-slate-50/70 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Calendar className="h-4 w-4 text-[#173F8A] shrink-0" />
          <h4 className="text-[13px] font-bold text-slate-900 truncate">{title}</h4>
          <span className={`text-[10.5px] font-bold px-2 py-0.5 rounded-md border whitespace-nowrap ${accentClass}`}>
            {badgeLabel}
          </span>
        </div>
        <span className="text-[11px] font-bold text-slate-600 bg-white px-2.5 py-0.5 rounded-md border border-slate-200 whitespace-nowrap">
          {items.length} incident{items.length === 1 ? "" : "s"}
        </span>
      </div>

      {isLoading ? (
        <div className="p-6 text-center text-xs text-slate-500">Loading incidents for {groupName}...</div>
      ) : items.length === 0 ? (
        <div className="p-6 text-center text-xs text-slate-500">
          No incidents handled by <span className="font-semibold text-slate-700">{groupName}</span> during {badgeLabel}.
        </div>
      ) : (
        <div className="overflow-x-auto max-h-[380px] overflow-y-auto">
          <table className="w-full text-left border-collapse">
            <thead className="sticky top-0 z-10 bg-slate-100/95 border-b border-slate-200 text-[11px] font-bold text-slate-600">
              <tr>
                <th className="py-2.5 px-3 whitespace-nowrap">Incident #</th>
                <th className="py-2.5 px-3">Title</th>
                <th className="py-2.5 px-3 whitespace-nowrap">Status</th>
                <th className="py-2.5 px-3 whitespace-nowrap">Priority</th>
                <th className="py-2.5 px-3 whitespace-nowrap">Customer</th>
                <th className="py-2.5 px-3 whitespace-nowrap">Assigned Agent</th>
                <th className="py-2.5 px-3 whitespace-nowrap">SLA</th>
                <th className="py-2.5 px-3 whitespace-nowrap">Created</th>
                <th className="py-2.5 px-3 whitespace-nowrap">Resolved</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-[12px] text-slate-700">
              {items.map((t) => (
                <tr
                  key={t.id}
                  onClick={() => onOpenIncident(t.id)}
                  className="hover:bg-blue-50/50 cursor-pointer transition-colors"
                >
                  <td className="py-2.5 px-3 font-mono font-bold text-[#173F8A] whitespace-nowrap">{t.ticket_number}</td>
                  <td className="py-2.5 px-3 font-medium text-slate-900 max-w-xs truncate" title={t.title}>{t.title}</td>
                  <td className="py-2.5 px-3 whitespace-nowrap">
                    <span className={`inline-flex items-center px-2 py-0.5 rounded-md text-[10.5px] font-semibold ${getStatusColor(t.status)}`}>
                      {t.status}
                    </span>
                  </td>
                  <td className="py-2.5 px-3 whitespace-nowrap">
                    <span className={`inline-flex items-center px-2 py-0.5 rounded text-[10.5px] font-bold ${getPriorityColor(t.priority)}`}>
                      {t.priority}
                    </span>
                  </td>
                  <td className="py-2.5 px-3 whitespace-nowrap font-medium text-slate-700">{t.customer}</td>
                  <td className="py-2.5 px-3 whitespace-nowrap text-slate-700">{t.assigned_agent}</td>
                  <td className="py-2.5 px-3 whitespace-nowrap">
                    <span className={`inline-flex items-center px-2 py-0.5 rounded text-[10.5px] font-bold ${t.sla_status === "Breached" ? "bg-red-100 text-red-700 border border-red-200" : "bg-emerald-50 text-emerald-700 border border-emerald-200"}`}>
                      {t.sla_status}
                    </span>
                  </td>
                  <td className="py-2.5 px-3 whitespace-nowrap text-slate-500">
                    {t.created_date ? new Date(t.created_date).toLocaleDateString() : "-"}
                  </td>
                  <td className="py-2.5 px-3 whitespace-nowrap text-slate-500">
                    {t.resolved_date ? new Date(t.resolved_date).toLocaleDateString() : "-"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );

  return (
    <div className="space-y-4 bg-white rounded-lg border border-blue-200/80 shadow-xs p-4 sm:p-5">
      {/* Header + Group Manager/Agents Summary */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-slate-100 pb-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 flex-wrap">
            <Users2 className="h-4 w-4 text-[#173F8A]" />
            <h3 className="text-[15px] font-bold text-slate-900">
              {groupName} &mdash; Team & Monthly Incidents
            </h3>
            <span className="text-[10.5px] font-bold px-2 py-0.5 rounded-md bg-blue-50 text-blue-800 border border-blue-200">
              Previous & Current Month
            </span>
          </div>
          <p className="text-[12px] text-slate-500">
            Manager, group agents, and all incidents handled by <strong className="text-slate-700">{groupName}</strong> in {prevLabel} and {currLabel}.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Filter group incidents..."
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              className="pl-8 pr-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-slate-50 focus:bg-white focus:outline-none focus:ring-1 focus:ring-blue-500"
            />
          </div>

          <div className="inline-flex rounded-lg bg-slate-100 p-0.5 border border-slate-200 text-[11px] font-bold">
            {(["both", "previous", "current"] as const).map((tabKey) => (
              <button
                key={tabKey}
                type="button"
                onClick={() => onViewTabChange(tabKey)}
                className={`px-2.5 py-1 rounded-md cursor-pointer transition ${viewTab === tabKey ? "bg-white text-[#173F8A] shadow-2xs" : "text-slate-600 hover:text-slate-900"
                  }`}
              >
                {tabKey === "both" ? "Both Months" : tabKey === "previous" ? `Prev (${prevLabel})` : `Curr (${currLabel})`}
              </button>
            ))}
          </div>

          {canClear && (
            <button
              type="button"
              onClick={onClear}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold text-slate-600 bg-slate-100 hover:bg-slate-200 cursor-pointer"
            >
              <X className="h-3.5 w-3.5" /> Close
            </button>
          )}
        </div>
      </div>

      {/* Manager & Group Agents Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
        <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200/80 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
              <ShieldCheck className="h-3.5 w-3.5 text-[#173F8A]" /> Support Group Manager{managers.length > 1 ? "s" : ""}
            </span>
            <span className="text-[10.5px] font-bold text-slate-500">{managers.length} assigned</span>
          </div>
          {managers.length > 0 ? (
            <div className="flex flex-wrap gap-2">
              {managers.map((m) => (
                <div key={m.id} className="px-2.5 py-1.5 rounded-md bg-white border border-slate-200 text-xs">
                  <div className="font-bold text-slate-800">{m.name}</div>
                  {m.email && <div className="text-[10.5px] text-slate-500">{m.email}</div>}
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-slate-400 italic">No manager explicitly assigned to this support group.</p>
          )}
        </div>

        <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200/80 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
              <UserCheck className="h-3.5 w-3.5 text-indigo-600" /> Group Agents
            </span>
            <span className="text-[10.5px] font-bold text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded border border-indigo-200">
              {agents.length} agent{agents.length === 1 ? "" : "s"}
            </span>
          </div>
          {agents.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {agents.map((ag) => (
                <div key={ag.id} className="px-2.5 py-1 rounded-md bg-white border border-slate-200 text-xs" title={ag.email}>
                  <span className="font-semibold text-slate-800">{ag.name}</span>
                  {ag.employee_id && <span className="ml-1.5 text-[10px] font-mono text-slate-400">({ag.employee_id})</span>}
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-slate-400 italic">No active agents assigned to this support group.</p>
          )}
        </div>
      </div>

      {/* Previous & Current Month Incidents Tables */}
      <div className="space-y-4">
        {(viewTab === "both" || viewTab === "previous") &&
          renderIncidentTable(
            `Previous Month Incidents (${groupName})`,
            prevLabel,
            filteredPrev,
            "bg-indigo-50 text-indigo-700 border-indigo-200"
          )}
        {(viewTab === "both" || viewTab === "current") &&
          renderIncidentTable(
            `Current Month Incidents (${groupName})`,
            currLabel,
            filteredCurr,
            "bg-emerald-50 text-emerald-700 border-emerald-200"
          )}
      </div>
    </div>
  );
};
