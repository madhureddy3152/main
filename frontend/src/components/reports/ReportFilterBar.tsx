import React, { useRef, useEffect, useMemo } from "react";
import {
  Calendar,
  SlidersHorizontal,
  ChevronDown,
  X,
  RotateCcw,
  Check,
  Building2,
  Users,
  UserCheck,
  AlertTriangle,
  FolderTree,
  Activity,
} from "lucide-react";
import type { ReportsFilterState, ReportsMetadata } from "../../hooks/useReports";
import { useAuthStore } from "../../store/authStore";
import { getReportingRoleType } from "../../utils/roleUtils";

export interface ReportFilterBarProps {
  metadata?: ReportsMetadata;
  filters: ReportsFilterState;
  onApply: (newFilters: ReportsFilterState) => void;
  onReset?: () => void;
  isLoading?: boolean;
  isOpen: boolean;
  onToggleOpen: () => void;
  isCustomerScope?: boolean;
  reportingRole?: "msp_admin" | "customer_admin" | "manager" | "agent" | "end_user";
}

export const DATE_RANGE_OPTIONS = [
  { value: "all", label: "All Time" },
  { value: "today", label: "Today" },
  { value: "yesterday", label: "Yesterday" },
  { value: "7d", label: "Last 7 Days" },
  { value: "30d", label: "Last 30 Days" },
  { value: "this_month", label: "This Month" },
  { value: "last_month", label: "Previous Month" },
  { value: "this_quarter", label: "This Quarter" },
  { value: "custom", label: "Custom Range" },
];

export const ReportFilterBar: React.FC<ReportFilterBarProps> = ({
  metadata,
  filters,
  onApply,
  onReset,
  isLoading = false,
  isOpen,
  onToggleOpen,
  isCustomerScope = false,
  reportingRole,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const user = useAuthStore((s) => s.user);
  const effectiveRole = reportingRole || getReportingRoleType(user);
  const isAgent = effectiveRole === "agent";
  const isManager = effectiveRole === "manager";
  const isCustomerScoped = Boolean(
    isCustomerScope ||
    effectiveRole === "customer_admin" ||
    user?.customer_id ||
    (metadata?.rbac?.is_customer_admin && !metadata?.rbac?.is_msp_admin)
  );

  // Close popover when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as HTMLElement;
      if (target?.closest?.("[data-filter-trigger]")) {
        return;
      }
      if (isOpen && containerRef.current && !containerRef.current.contains(event.target as Node)) {
        onToggleOpen();
      }
    };
    if (isOpen) {
      document.addEventListener("mousedown", handleClickOutside);
    }
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, [isOpen, onToggleOpen]);

  const handleChange = (key: keyof ReportsFilterState, value: any) => {
    const updated = { ...filters, [key]: value };
    onApply(updated);
  };

  const handleRemoveFilter = (key: keyof ReportsFilterState) => {
    const updated = { ...filters };
    if (key === "date_range") {
      updated.date_range = "all";
      updated.start_date = undefined;
      updated.end_date = undefined;
    } else if (key === "customer_id") {
      updated.customer_id = "all";
    } else {
      (updated as any)[key] = "All";
    }
    onApply(updated);
  };

  const handleResetAll = () => {
    if (onReset) {
      onReset();
    } else {
      onApply({
        date_range: "all",
        start_date: undefined,
        end_date: undefined,
        customer_id: "all",
        group: "All",
        agent_id: "All",
        priority: "All",
        category: "All",
        status: "All",
      });
    }
  };


  // Compute active filters list for display
  const activeFilters = React.useMemo(() => {
    const list: { key: keyof ReportsFilterState; label: string; value: string }[] = [];

    if (filters.date_range && filters.date_range !== "all") {
      const opt = DATE_RANGE_OPTIONS.find((o) => o.value === filters.date_range);
      list.push({
        key: "date_range",
        label: "Date",
        value: opt ? opt.label : filters.date_range,
      });
    } else if (filters.date_range === "custom" && (filters.start_date || filters.end_date)) {
      list.push({
        key: "date_range",
        label: "Custom Date",
        value: `${filters.start_date || "Start"} to ${filters.end_date || "End"}`,
      });
    }

    if (!isAgent && filters.customer_id && filters.customer_id !== "all" && !isCustomerScoped) {
      const cust = metadata?.customers?.find((c) => c.id === filters.customer_id);
      list.push({
        key: "customer_id",
        label: "Customer",
        value: cust ? cust.name : filters.customer_id,
      });
    }

    if (!isAgent && filters.group && filters.group !== "All") {
      list.push({
        key: "group",
        label: isManager ? "Team Group" : "Group",
        value: filters.group,
      });
    }

    if (!isAgent && filters.agent_id && filters.agent_id !== "All") {
      const ag = metadata?.agents?.find((a) => a.id === filters.agent_id);
      list.push({
        key: "agent_id",
        label: isManager ? "Team Member" : "Agent",
        value: ag ? ag.name : filters.agent_id,
      });
    }

    if (filters.priority && filters.priority !== "All") {
      list.push({
        key: "priority",
        label: "Priority",
        value: filters.priority,
      });
    }

    if (filters.category && filters.category !== "All") {
      list.push({
        key: "category",
        label: "Category",
        value: filters.category,
      });
    }

    if (filters.status && filters.status !== "All") {
      list.push({
        key: "status",
        label: "Status",
        value: filters.status,
      });
    }

    return list;
  }, [filters, metadata, isAgent, isManager, isCustomerScoped]);

  const activeCount = activeFilters.length;
  const currentDateLabel =
    DATE_RANGE_OPTIONS.find((o) => o.value === filters.date_range)?.label || "Last 30 Days";

  return (
    <div className={`relative ${isOpen || activeCount > 0 || isLoading ? "mb-4" : ""}`} ref={containerRef}>
      {/* ── ACTIVE FILTER CHIPS & STATUS (Only displayed when filters are active or loading) ── */}
      {(activeCount > 0 || isLoading) && (
        <div className="flex flex-wrap items-center justify-between gap-2.5 py-1 px-0.5">
          <div className="flex flex-wrap items-center gap-2">
            {/* Applied Filter Chips */}
            {activeFilters.map((item) => (
              <span
                key={item.key}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-blue-50 text-blue-800 border border-blue-200 shadow-2xs animate-in fade-in"
              >
                <span className="text-blue-500 font-medium">{item.label}:</span>
                <span>{item.value}</span>
                <button
                  type="button"
                  onClick={() => handleRemoveFilter(item.key)}
                  className="hover:bg-blue-200/80 rounded-full p-0.5 text-blue-700 cursor-pointer transition"
                  title={`Remove ${item.label} filter`}
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            ))}

            {activeCount > 0 && (
              <button
                type="button"
                onClick={handleResetAll}
                className="text-[11px] font-bold text-slate-500 hover:text-rose-600 underline cursor-pointer ml-1 transition"
              >
                Clear all
              </button>
            )}
          </div>

          {/* Loading Indicator */}
          {isLoading && (
            <span className="text-[11px] font-semibold text-blue-600 flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-blue-600 animate-ping" />
              Updating reports...
            </span>
          )}
        </div>
      )}

      {/* ── EXPANDABLE FILTER POPOVER (Holds all 8 filter dropdowns) ── */}
      {isOpen && (
        <div
          className="absolute left-0 top-full z-50 mt-1 w-full max-w-4xl p-5 transition-all animate-in fade-in zoom-in-95 duration-150"
          style={{
            background: "rgba(255,255,255,0.97)",
            backdropFilter: "blur(20px)",
            borderRadius: "16px",
            border: "1px solid rgba(226,232,240,0.8)",
            boxShadow: "0 10px 50px rgba(0,0,0,0.1), 0 4px 16px rgba(23,63,138,0.05)",
          }}
        >          {/* Header */}
          <div className="flex items-center justify-between pb-3.5 mb-4 border-b border-slate-100">
            <div className="flex items-center gap-2">
              <div className="shrink-0 text-[#173F8A]">
                <SlidersHorizontal className="h-4 w-4" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900 leading-none">Report Filters</h3>
                <p className="text-[11px] text-slate-400 mt-0.5">Filter across all 9 analytics tabs simultaneously</p>
              </div>
              {activeCount > 0 && (
                <span className="ml-1.5 px-2 py-0.5 text-[11px] font-extrabold bg-blue-100 text-blue-800 rounded-[8px]">
                  {activeCount} active
                </span>
              )}
            </div>

            <div className="flex items-center gap-2">
              {activeCount > 0 && (
                <button
                  type="button"
                  onClick={handleResetAll}
                  className="inline-flex items-center gap-1 text-[12px] font-semibold text-slate-500 hover:text-rose-600 px-2.5 py-1 rounded-md hover:bg-slate-50 transition cursor-pointer"
                >
                  <RotateCcw className="h-3 w-3" />
                  <span>Reset All</span>
                </button>
              )}
              <button
                type="button"
                onClick={onToggleOpen}
                className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition cursor-pointer"
                title="Close filters"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Filter Dropdowns Grid */}
          <div className={`grid grid-cols-1 sm:grid-cols-2 ${isAgent ? "md:grid-cols-3 lg:grid-cols-5" : isCustomerScoped ? "md:grid-cols-3 lg:grid-cols-4" : "md:grid-cols-4"} gap-3.5`}>
            {/* 1. Date Range */}
            <div className="flex flex-col gap-1.5">
              <label className="text-[11px] font-bold text-slate-600 tracking-wider flex items-center gap-1">
                <Calendar className="h-3 w-3 text-slate-400" />
                Date Range
              </label>
              <select
                value={filters.date_range}
                onChange={(e) => handleChange("date_range", e.target.value)}
                className="bg-slate-50 border border-slate-200 rounded-lg text-[12px] font-medium text-slate-800 py-2 px-2.5 focus:ring-1 focus:ring-blue-500 focus:bg-white outline-none cursor-pointer"
              >
                {DATE_RANGE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            {/* 2. Customer (Hidden for Agent and scoped customer users) */}
            {!isAgent && !isCustomerScoped && (
              <div className="flex flex-col gap-1.5">
                <label className="text-[11px] font-bold text-slate-600 tracking-wider flex items-center gap-1">
                  <Building2 className="h-3 w-3 text-slate-400" />
                  Customer
                </label>
                <select
                  disabled={isCustomerScoped}
                  value={filters.customer_id || "all"}
                  onChange={(e) => handleChange("customer_id", e.target.value)}
                  className="bg-slate-50 border border-slate-200 rounded-lg text-[12px] font-medium text-slate-800 py-2 px-2.5 focus:ring-1 focus:ring-blue-500 focus:bg-white outline-none cursor-pointer"
                >
                  <option value="all">All Customers</option>
                  {metadata?.customers?.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* 3. Assignment Group (Hidden for Agent) */}
            {!isAgent && (
              <div className="flex flex-col gap-1.5">
                <label className="text-[11px] font-bold text-slate-600 tracking-wider flex items-center gap-1">
                  <Users className="h-3 w-3 text-slate-400" />
                  {isManager ? "Team Group" : "Group"}
                </label>
                <select
                  value={filters.group || "All"}
                  onChange={(e) => handleChange("group", e.target.value)}
                  className="bg-slate-50 border border-slate-200 rounded-lg text-[12px] font-medium text-slate-800 py-2 px-2.5 focus:ring-1 focus:ring-blue-500 focus:bg-white outline-none cursor-pointer"
                >
                  <option value="All">{isManager ? "All Managed Groups" : "All Groups"}</option>
                  {metadata?.assignment_groups?.map((g) => (
                    <option key={g.id} value={g.name}>
                      {g.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* 4. Agent (Hidden for Agent) */}
            {!isAgent && (
              <div className="flex flex-col gap-1.5">
                <label className="text-[11px] font-bold text-slate-600 tracking-wider flex items-center gap-1">
                  <UserCheck className="h-3 w-3 text-slate-400" />
                  {isManager ? "Team Member" : "Agent"}
                </label>
                <select
                  value={filters.agent_id || "All"}
                  onChange={(e) => handleChange("agent_id", e.target.value)}
                  className="bg-slate-50 border border-slate-200 rounded-lg text-[12px] font-medium text-slate-800 py-2 px-2.5 focus:ring-1 focus:ring-blue-500 focus:bg-white outline-none cursor-pointer"
                >
                  <option value="All">{isManager ? "All Team Members" : "All Agents"}</option>
                  {metadata?.agents?.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* 5. Priority */}
            <div className="flex flex-col gap-1.5">
              <label className="text-[11px] font-bold text-slate-600 tracking-wider flex items-center gap-1">
                <AlertTriangle className="h-3 w-3 text-slate-400" />
                Priority
              </label>
              <select
                value={filters.priority || "All"}
                onChange={(e) => handleChange("priority", e.target.value)}
                className="bg-slate-50 border border-slate-200 rounded-lg text-[12px] font-medium text-slate-800 py-2 px-2.5 focus:ring-1 focus:ring-blue-500 focus:bg-white outline-none cursor-pointer"
              >
                <option value="All">All Priorities</option>
                {metadata?.priorities?.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </div>

            {/* 6. Category */}
            <div className="flex flex-col gap-1.5">
              <label className="text-[11px] font-bold text-slate-600 tracking-wider flex items-center gap-1">
                <FolderTree className="h-3 w-3 text-slate-400" />
                Category
              </label>
              <select
                value={filters.category || "All"}
                onChange={(e) => handleChange("category", e.target.value)}
                className="bg-slate-50 border border-slate-200 rounded-lg text-[12px] font-medium text-slate-800 py-2 px-2.5 focus:ring-1 focus:ring-blue-500 focus:bg-white outline-none cursor-pointer"
              >
                <option value="All">All Categories</option>
                {metadata?.categories?.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            {/* 7. Status */}
            <div className="flex flex-col gap-1.5">
              <label className="text-[11px] font-bold text-slate-600 tracking-wider flex items-center gap-1">
                <Activity className="h-3 w-3 text-slate-400" />
                Status
              </label>
              <select
                value={filters.status || "All"}
                onChange={(e) => handleChange("status", e.target.value)}
                className="bg-slate-50 border border-slate-200 rounded-lg text-[12px] font-medium text-slate-800 py-2 px-2.5 focus:ring-1 focus:ring-blue-500 focus:bg-white outline-none cursor-pointer"
              >
                <option value="All">All Statuses</option>
                {metadata?.statuses?.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Custom Date Range Picker */}
          {filters.date_range === "custom" && (
            <div className="flex flex-wrap items-center gap-3 pt-3 mt-3 border-t border-slate-100">
              <span className="text-[12px] font-semibold text-slate-700">Custom Date Range:</span>
              <input
                type="date"
                value={filters.start_date || ""}
                onChange={(e) => handleChange("start_date", e.target.value)}
                className="bg-slate-50 border border-slate-200 rounded-md px-2.5 py-1.5 text-[12px] text-slate-800 focus:bg-white focus:ring-1 focus:ring-blue-500 outline-none"
              />
              <span className="text-[12px] text-slate-400">to</span>
              <input
                type="date"
                value={filters.end_date || ""}
                onChange={(e) => handleChange("end_date", e.target.value)}
                className="bg-slate-50 border border-slate-200 rounded-md px-2.5 py-1.5 text-[12px] text-slate-800 focus:bg-white focus:ring-1 focus:ring-blue-500 outline-none"
              />
            </div>
          )}

          {/* Footer */}
          <div className="flex items-center justify-between pt-4 mt-4 border-t border-slate-100">
            <span className="text-[11px] text-slate-400">
              Active filters apply reactively across all tabs
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleResetAll}
                className="px-3 py-1.5 text-[12px] font-bold text-slate-600 hover:bg-slate-100 rounded-lg transition cursor-pointer"
              >
                Reset to Default
              </button>
              <button
                type="button"
                onClick={onToggleOpen}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 text-[12px] font-bold text-white bg-[#173F8A] hover:bg-[#123270] rounded-lg shadow-xs transition cursor-pointer active:scale-95"
              >
                <Check className="h-3.5 w-3.5" />
                <span>Done</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
