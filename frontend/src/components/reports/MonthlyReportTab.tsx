import React, { useState, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import {
  Calendar,
  AlertCircle,
  CheckCircle2,
  ShieldAlert,
  Clock,
  Hourglass,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Layers,
  Filter,
  X,
  Search,
  Building2,
  Archive,
  AlertTriangle
} from "lucide-react";
import type { MonthlyReportData, MonthlySummaryItem } from "../../hooks/useReports";
import {
  getIncidentDetailRoute,
  getPriorityColor,
  getStatusColor,
} from "./reportUtils";
import { useAuthStore } from "../../store/authStore";
import { getUserTierInfo } from "../../utils/roleUtils";
import { PaginationControl } from "../PaginationControl";

interface MonthlyReportTabProps {
  data?: MonthlyReportData;
  isLoading: boolean;
  selectedMonth: string; // e.g. "2026-01"
  onMonthChange: (month: string) => void;
  selectedMetric: string; // "all", "raised", "resolved", "new_breaches", "prev_breached_resolved", "pending"
  onMetricChange: (metric: string) => void;
  page: number;
  pageSize: number;
  onPageChange: (newPage: number) => void;
  onPageSizeChange: (newPageSize: number) => void;
  hideTelemetryStrip?: boolean;
  showDrilldownTable?: boolean;
  onDrillDown?: (params: Record<string, string>) => void;
}

const MONTH_OPTIONS = (() => {
  const options: Array<{ value: string; label: string }> = [];
  const now = new Date();
  for (let i = 23; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const value = `${y}-${m}`;
    const label = d.toLocaleDateString("en-US", { month: "long", year: "numeric" });
    options.push({ value, label });
  }
  return options;
})();

function formatDateDisplay(d: string | null | undefined): string {
  if (!d) return "-";
  try {
    let s = String(d).trim();
    if (s.includes(" ") && !s.includes("T")) {
      s = s.replace(" ", "T");
    }
    if (!s.endsWith("Z") && !s.includes("+") && !s.includes("-", 10)) {
      s += "Z";
    }
    const dt = new Date(s);
    if (isNaN(dt.getTime())) return "-";
    return dt.toLocaleDateString("en-GB", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit"
    });
  } catch {
    return "-";
  }
}

export interface CustomerEscalatedTelemetryStripProps {
  monthlyData?: MonthlyReportData;
  isLoading?: boolean;
  onDrillDown?: (params: Record<string, string>) => void;
  className?: string;
  isHalfWidth?: boolean;
}

export const CustomerEscalatedTelemetryStrip: React.FC<CustomerEscalatedTelemetryStripProps> = ({
  monthlyData,
  isLoading,
  onDrillDown,
  className = "",
  isHalfWidth = false,
}) => {
  const user = useAuthStore((s) => s.user);
  const tierInfo = getUserTierInfo(user);
  const isCustomerSide = Boolean(user?.customer_id) || user?.role_type === "customer" || tierInfo.isCustomerAdmin;
  const isMspUser = Boolean(tierInfo.isMspUser || user?.role_type === "msp" || user?.is_superuser) && !user?.customer_id;

  // Customer tenants do not have sub-customers; Customer Escalations to MSP is only for MSP side
  if (isCustomerSide || !isMspUser) {
    return null;
  }

  const currentMonthData = monthlyData?.selected_month || (monthlyData?.months_summary && monthlyData.months_summary[monthlyData.months_summary.length - 1]);

  const custMetrics = currentMonthData?.customer_escalated;
  const mspName = (user?.msp_name || "").trim().toLowerCase();

  // Fallback computed from table items if backend customer_escalated is not yet populated
  const fallbackCustomerItems = useMemo(() => {
    if (!monthlyData?.table?.items) return [];
    return monthlyData.table.items.filter((item) => {
      const c = (item.customer || "").trim().toLowerCase();
      const isMspSelf = mspName ? c.includes(mspName) : (c.includes("xevyte") || c.includes("internal"));
      return c && c !== "-" && c !== "null" && c !== "none" && c !== "internal" && !c.includes("internal") && !isMspSelf;
    });
  }, [monthlyData?.table?.items, mspName]);

  // 1. Customer is incidence (Total Customer Escalated Incidents)
  const custTotal = custMetrics?.total_incidents ?? (
    fallbackCustomerItems.length > 0 ? fallbackCustomerItems.length : (monthlyData?.table?.total ?? 0)
  );

  // 2. Customer is resolve from the msp from the this current month
  const custResolvedCurrent = custMetrics?.resolved_current_month ?? (
    fallbackCustomerItems.filter(i => i.status === "Resolved" || i.status === "Closed").length
  );

  // 3. Customer last month unresolve incidence
  const custLastMonthUnresolved = custMetrics?.last_month_unresolved ?? (
    fallbackCustomerItems.filter(i => i.status !== "Resolved" && i.status !== "Closed").length
  );

  // 4. Customer sla breach incidence
  const custSlaBreached = custMetrics?.sla_breached ?? (
    fallbackCustomerItems.filter(i => {
      const isDone = i.status === "Resolved" || i.status === "Closed";
      if (isDone) {
        return Boolean(i.resolution_breached);
      }
      return Boolean(i.resolution_breached || i.response_breached);
    }).length
  );

  if (isHalfWidth) {
    return (
      <div className={`bg-white rounded-lg border border-slate-200/80 shadow-xs p-3 sm:p-3.5 flex flex-col justify-between h-full ${className}`}>
        <div className="flex items-center justify-between gap-2 mb-2.5">
          <div className="flex items-center gap-2 min-w-0">
            <Building2 className="h-4 w-4 text-[#173F8A] shrink-0" />
            <div className="min-w-0">
              <h4 className="text-[12.5px] font-bold text-slate-800 tracking-tight truncate">
                Customer Escalations to MSP
              </h4>
              <p className="text-[10.5px] text-slate-500 font-medium truncate">
                Customer incidents escalated to MSP support
              </p>
            </div>
          </div>
          <span className="text-[10px] font-bold px-2 py-0.5 rounded-[6px] bg-blue-50 text-[#173F8A] border border-blue-200 shrink-0">
            MSP Telemetry
          </span>
        </div>

        <div className="grid grid-cols-2 gap-2.5 flex-1">
          {/* 1. Customer Escalated Incidents */}
          <div
            className="bg-slate-50/70 rounded-lg p-2.5 border border-slate-200/80 flex flex-col justify-between"
            title="Customer Escalated to MSP Incidents"
          >
            <div className="flex items-center justify-between mb-1">
              <span className="text-[10px] font-bold tracking-wider text-slate-500 uppercase truncate">
                Customer Incidents
              </span>
              <div className="shrink-0 text-blue-600">
                <AlertCircle className="h-3.5 w-3.5" />
              </div>
            </div>
            <div className="text-[18px] sm:text-[19px] font-black text-slate-900 tracking-tight leading-tight my-0.5">
              {isLoading ? "-" : custTotal}
            </div>
            <p className="text-[9.5px] text-slate-400 font-medium truncate">
              Customer escalated to MSP
            </p>
          </div>

          {/* 2. Customer Resolved by MSP (Current Month) */}
          <div
            className="bg-slate-50/70 rounded-lg p-2.5 border border-slate-200/80 flex flex-col justify-between"
            title="Customer Incidents Resolved by MSP in Current Month"
          >
            <div className="flex items-center justify-between mb-1">
              <span className="text-[10px] font-bold tracking-wider text-slate-500 uppercase truncate">
                Customer Resolved
              </span>
              <div className="shrink-0 text-emerald-600">
                <CheckCircle2 className="h-3.5 w-3.5" />
              </div>
            </div>
            <div className="text-[18px] sm:text-[19px] font-black text-emerald-700 tracking-tight leading-tight my-0.5">
              {isLoading ? "-" : custResolvedCurrent}
            </div>
            <p className="text-[9.5px] text-slate-400 font-medium truncate">
              Resolved in {currentMonthData?.month_label || "month"}
            </p>
          </div>

          {/* 3. Customer Last Month Unresolved Incidents */}
          <div
            className="bg-slate-50/70 rounded-lg p-2.5 border border-slate-200/80 flex flex-col justify-between"
            title="Customer Last Month Unresolved Incidents"
          >
            <div className="flex items-center justify-between mb-1">
              <span className="text-[10px] font-bold tracking-wider text-slate-500 uppercase truncate">
                Last Month Unresolved
              </span>
              <div className="shrink-0 text-amber-600">
                <Hourglass className="h-3.5 w-3.5" />
              </div>
            </div>
            <div className="text-[18px] sm:text-[19px] font-black text-amber-700 tracking-tight leading-tight my-0.5">
              {isLoading ? "-" : custLastMonthUnresolved}
            </div>
            <p className="text-[9.5px] text-slate-400 font-medium truncate">
              Prior month pending & carried
            </p>
          </div>

          {/* 4. Customer SLA Breach Incidents */}
          <div
            className="bg-slate-50/70 rounded-lg p-2.5 border border-slate-200/80 flex flex-col justify-between"
            title="Customer SLA Breached Incidents"
          >
            <div className="flex items-center justify-between mb-1">
              <span className="text-[10px] font-bold tracking-wider text-slate-500 uppercase truncate">
                Customer SLA Breached
              </span>
              <div className="shrink-0 text-rose-600">
                <ShieldAlert className="h-3.5 w-3.5" />
              </div>
            </div>
            <div className="text-[18px] sm:text-[19px] font-black text-rose-600 tracking-tight leading-tight my-0.5">
              {isLoading ? "-" : custSlaBreached}
            </div>
            <p className="text-[9.5px] text-slate-400 font-medium truncate">
              Customer escalated breaches
            </p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className={`bg-white rounded-lg border border-slate-200/80 shadow-xs p-4 ${className}`}>
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-3">
        <div className="flex items-center gap-2">
          <Building2 className="h-4 w-4 text-[#173F8A]" />
          <div>
            <h4 className="text-[13px] font-bold text-slate-800 tracking-tight">
              Customer Escalations to MSP — Monthly Lifecycle
            </h4>
            <p className="text-[11px] text-slate-500 font-medium">
              Lifecycle monitoring for customer incidents escalated to MSP support
            </p>
          </div>
        </div>
        <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-[8px] bg-blue-50 text-[#173F8A] border border-blue-200 self-start sm:self-auto">
          MSP Telemetry
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {/* 1. Customer Escalated Incidents */}
        <div
          className="bg-slate-50/70 rounded-lg p-3 border border-slate-200/80"
          title="Customer Escalated to MSP Incidents"
        >
          <div className="flex items-center justify-between mb-1">
            <span className="text-[11px] font-bold tracking-wider text-slate-500">
              Customer Incidents
            </span>
            <div className="shrink-0 text-blue-600">
              <AlertCircle className="h-3.5 w-3.5" />
            </div>
          </div>
          <div className="text-[20px] font-extrabold text-slate-900 tracking-tight leading-tight">
            {isLoading ? "-" : custTotal}
          </div>
          <p className="text-[10.5px] text-slate-500 font-medium mt-0.5 truncate">
            Customer escalated to MSP
          </p>
        </div>

        {/* 2. Customer Resolved by MSP (Current Month) */}
        <div
          className="bg-slate-50/70 rounded-lg p-3 border border-slate-200/80"
          title="Customer Incidents Resolved by MSP in Current Month"
        >
          <div className="flex items-center justify-between mb-1">
            <span className="text-[11px] font-bold tracking-wider text-slate-500">
              Customer Resolved (Current Month)
            </span>
            <div className="shrink-0 text-emerald-600">
              <CheckCircle2 className="h-3.5 w-3.5" />
            </div>
          </div>
          <div className="text-[20px] font-extrabold text-emerald-700 tracking-tight leading-tight">
            {isLoading ? "-" : custResolvedCurrent}
          </div>
          <p className="text-[10.5px] text-slate-500 font-medium mt-0.5 truncate">
            Resolved in {currentMonthData?.month_label || "current month"}
          </p>
        </div>

        {/* 3. Customer Last Month Unresolved Incidents */}
        <div
          className="bg-slate-50/70 rounded-lg p-3 border border-slate-200/80"
          title="Customer Last Month Unresolved Incidents"
        >
          <div className="flex items-center justify-between mb-1">
            <span className="text-[11px] font-bold tracking-wider text-slate-500">
              Customer Last Month Unresolved
            </span>
            <div className="shrink-0 text-amber-600">
              <Hourglass className="h-3.5 w-3.5" />
            </div>
          </div>
          <div className="text-[20px] font-extrabold text-amber-700 tracking-tight leading-tight">
            {isLoading ? "-" : custLastMonthUnresolved}
          </div>
          <p className="text-[10.5px] text-slate-500 font-medium mt-0.5 truncate">
            Prior month pending & carried forward
          </p>
        </div>

        {/* 4. Customer SLA Breach Incidents */}
        <div
          className="bg-slate-50/70 rounded-lg p-3 border border-slate-200/80"
          title="Customer SLA Breached Incidents"
        >
          <div className="flex items-center justify-between mb-1">
            <span className="text-[11px] font-bold tracking-wider text-slate-500">
              Customer SLA Breached
            </span>
            <div className="shrink-0 text-rose-600">
              <ShieldAlert className="h-3.5 w-3.5" />
            </div>
          </div>
          <div className="text-[20px] font-extrabold text-rose-600 tracking-tight leading-tight">
            {isLoading ? "-" : custSlaBreached}
          </div>
          <p className="text-[10.5px] text-slate-500 font-medium mt-0.5 truncate">
            Customer escalated SLA breaches
          </p>
        </div>
      </div>
    </div>
  );
};

export const MonthlyReportTab: React.FC<MonthlyReportTabProps> = ({
  data,
  isLoading,
  selectedMonth,
  onMonthChange,
  selectedMetric,
  onMetricChange,
  page,
  pageSize,
  onPageChange,
  onPageSizeChange,
  hideTelemetryStrip = true,
  showDrilldownTable = true,
  onDrillDown,
}) => {
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);

  const monthsSummary = data?.months_summary || [];
  const selectedMonthData = data?.selected_month || monthsSummary.find((m: any) => m.month_str === selectedMonth);
  const tableData = data?.table;

  const [showAllMonths, setShowAllMonths] = useState(false);
  const [drilldownSearchQuery, setDrilldownSearchQuery] = useState("");

  const filteredDrilldownItems = useMemo(() => {
    if (!tableData?.items) return [];
    if (!drilldownSearchQuery.trim()) return tableData.items;
    const q = drilldownSearchQuery.toLowerCase().trim();
    return tableData.items.filter((item) => {
      return (
        (item.ticket_number && item.ticket_number.toLowerCase().includes(q)) ||
        (item.title && item.title.toLowerCase().includes(q)) ||
        (item.customer && item.customer.toLowerCase().includes(q)) ||
        (item.status && item.status.toLowerCase().includes(q)) ||
        (item.priority && item.priority.toLowerCase().includes(q)) ||
        (item.assigned_group && item.assigned_group.toLowerCase().includes(q)) ||
        (item.agent_name && item.agent_name.toLowerCase().includes(q))
      );
    });
  }, [tableData?.items, drilldownSearchQuery]);

  // Current calendar month string (e.g. "2026-11")
  const currentCalendarMonth = useMemo(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
  }, []);

  // Filter months to show only the before Month and the now working Month (unless toggled to show all)
  const displayedMonthsSummary = useMemo(() => {
    if (showAllMonths) {
      return monthsSummary;
    }
    const now = new Date();
    const currentMonthStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
    const prevDate = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const prevMonthStr = `${prevDate.getFullYear()}-${String(prevDate.getMonth() + 1).padStart(2, "0")}`;

    return monthsSummary.filter((m: MonthlySummaryItem) => {
      // Show before Month and now working Month
      if (m.month_str === currentMonthStr || m.month_str === prevMonthStr) {
        return true;
      }
      // Also show currently selected month if user is inspecting another month
      if (m.month_str === selectedMonth) {
        return true;
      }
      return false;
    });
  }, [monthsSummary, selectedMonth, showAllMonths]);

  // Month navigation helpers
  const currentMonthIndex = useMemo(() => {
    const idx = MONTH_OPTIONS.findIndex((m) => m.value === selectedMonth);
    return idx >= 0 ? idx : 0;
  }, [selectedMonth]);

  const handlePrevMonth = () => {
    if (currentMonthIndex > 0) {
      onMonthChange(MONTH_OPTIONS[currentMonthIndex - 1].value);
    }
  };

  const handleNextMonth = () => {
    if (currentMonthIndex < MONTH_OPTIONS.length - 1) {
      onMonthChange(MONTH_OPTIONS[currentMonthIndex + 1].value);
    }
  };

  const metricLabelMap: Record<string, string> = {
    all: "All Lifecycle Incidents",
    raised: "Total Raised Incidents",
    resolved: "Resolved Incidents",
    closed: "Closed Incidents",
    new_breaches: "SLA Breached Incidents",
    pending: "Pending Carry Forward Incidents",
    prior_breached_unresolved: "Breached Carry Forward Incidents",
    prev_breached_resolved: "Previous Breaches Resolved Incidents",
    carried_over: "Previous Month Incidents in Current Month",
  };

  const handleCardClick = (metricKey: string) => {
    if (showDrilldownTable) {
      const nextMetric = selectedMetric === metricKey ? "all" : metricKey;
      onMetricChange(nextMetric);
      setTimeout(() => {
        document.getElementById("monthly-incident-drilldown")?.scrollIntoView({
          behavior: "smooth",
          block: "nearest",
        });
      }, 50);
    }
  };

  const handleMonthMetricClick = (monthStr: string, metricKey: string) => {
    onMonthChange(monthStr);
    if (showDrilldownTable) {
      onMetricChange(metricKey);
      setTimeout(() => {
        document.getElementById("monthly-incident-drilldown")?.scrollIntoView({
          behavior: "smooth",
          block: "nearest",
        });
      }, 50);
    }
  };

  return (
    <div className="space-y-4">
      {/* 1. TOP HEADER & MONTH SELECTOR BAR */}
      <div className="bg-white rounded-lg border border-slate-200/80 shadow-sm p-3.5 sm:p-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2.5">
              <span className="shrink-0 text-[#173F8A]">
                <Calendar className="h-4 w-4" />
              </span>
              <h2 className="text-[16px] font-bold text-slate-900 tracking-tight">
                Monthly Incident & SLA Lifecycle
              </h2>
            </div>
            <p className="text-[12px] text-slate-500 font-medium mt-0.5">
              Comprehensive lifecycle tracking of incident intake, resolution velocity, and service level compliance across monthly operational cycles.
            </p>
          </div>

          {/* Month Selector Controls */}
          <div className="flex items-center gap-2 shrink-0 self-start md:self-auto bg-slate-50 p-1.5 rounded-lg border border-slate-200">
            <button
              type="button"
              onClick={handlePrevMonth}
              disabled={currentMonthIndex === 0}
              className="p-1.5 rounded text-slate-600 hover:text-slate-900 hover:bg-white disabled:opacity-30 disabled:hover:bg-transparent cursor-pointer transition-colors"
              title="Previous Month"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>

            <select
              value={selectedMonth}
              onChange={(e) => onMonthChange(e.target.value)}
              className="bg-white border border-slate-200 text-slate-800 text-[13px] font-bold rounded-md px-3 py-1.5 focus:outline-none focus:ring-2 focus:ring-[#173F8A]/20 cursor-pointer"
            >
              {MONTH_OPTIONS.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={handleNextMonth}
              disabled={currentMonthIndex === MONTH_OPTIONS.length - 1}
              className="p-1.5 rounded text-slate-600 hover:text-slate-900 hover:bg-white disabled:opacity-30 disabled:hover:bg-transparent cursor-pointer transition-colors"
              title="Next Month"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>

      {/* 2. DUAL LIFECYCLE METRIC CONSOLE (Left Half: Customer Cards | Right Half: MSP Cards) */}
      <div className={`grid grid-cols-1 ${!hideTelemetryStrip ? "lg:grid-cols-2" : "grid-cols-1"} gap-3.5 items-stretch`}>
        {/* LEFT HALF: Customer Escalations to MSP (Telemetry Strip) */}
        {!hideTelemetryStrip && (
          <div className="h-full">
            <CustomerEscalatedTelemetryStrip
              monthlyData={data}
              isLoading={isLoading}
              isHalfWidth={true}
              className="h-full"
            />
          </div>
        )}

        {/* RIGHT HALF / FULL-WIDTH: Incident & SLA Lifecycle Metric Cards */}
        <div className="bg-white rounded-lg border border-slate-200/80 shadow-xs p-3 sm:p-3.5 flex flex-col justify-between h-full">
          <div className="flex items-center justify-between gap-2 mb-2.5">
            <div className="flex items-center gap-2 min-w-0">
              <Layers className="h-4 w-4 text-[#173F8A] shrink-0" />
              <div className="min-w-0">
                <h4 className="text-[12.5px] font-bold text-slate-800 tracking-tight truncate">
                  Monthly Incident & SLA Lifecycle
                </h4>
                <p className="text-[10.5px] text-slate-500 font-medium truncate">
                  Intake velocity, resolution, and service level compliance
                </p>
              </div>
            </div>
            <span className="text-[10px] font-bold px-2 py-0.5 rounded-[6px] bg-slate-100 text-slate-700 border border-slate-200 shrink-0">
              {selectedMonthData?.month_label || "Selected Month"}
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-7 gap-2.5 flex-1">
            {/* Metric 1: Total Incidents Raised */}
            <div
              onClick={() => handleCardClick("raised")}
              className={`bg-slate-50/70 rounded-lg p-2.5 border border-slate-200/80 flex flex-col justify-between ${showDrilldownTable ? "cursor-pointer hover:bg-blue-50/60 hover:border-blue-200 transition" : ""}`}
              title="Incidents created during that month"
            >
              <div className="flex items-center justify-between mb-1">
                <span className="text-[10px] font-bold tracking-wider text-slate-500 uppercase truncate">
                  Total Raised
                </span>
                <div className="shrink-0 text-blue-600">
                  <AlertCircle className="h-3.5 w-3.5" />
                </div>
              </div>
              <div className="text-[18px] sm:text-[19px] font-black text-slate-900 tracking-tight leading-tight my-0.5">
                {isLoading ? "-" : (selectedMonthData?.raised ?? 0)}
              </div>
              <p className="text-[9.5px] text-slate-400 font-medium truncate">
                Created during month
              </p>
            </div>

            {/* Metric 2: Total Incidents Resolved */}
            <div
              onClick={() => handleCardClick("resolved")}
              className={`bg-slate-50/70 rounded-lg p-2.5 border border-slate-200/80 flex flex-col justify-between ${showDrilldownTable ? "cursor-pointer hover:bg-emerald-50/60 hover:border-emerald-200 transition" : ""}`}
              title="Incidents resolved during that month"
            >
              <div className="flex items-center justify-between mb-1">
                <span className="text-[10px] font-bold tracking-wider text-slate-500 uppercase truncate">
                  Resolved
                </span>
                <div className="shrink-0 text-emerald-600">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                </div>
              </div>
              <div className="text-[18px] sm:text-[19px] font-black text-emerald-700 tracking-tight leading-tight my-0.5">
                {isLoading ? "-" : (selectedMonthData?.resolved ?? 0)}
              </div>
              <p className="text-[9.5px] text-slate-400 font-medium truncate">
                Resolved during month
              </p>
            </div>

            {/* Metric 3: Total Incidents Closed */}
            <div
              onClick={() => handleCardClick("closed")}
              className={`bg-slate-50/70 rounded-lg p-2.5 border border-slate-200/80 flex flex-col justify-between ${showDrilldownTable ? "cursor-pointer hover:bg-slate-100 hover:border-slate-300 transition" : ""}`}
              title="Incidents closed during that month"
            >
              <div className="flex items-center justify-between mb-1">
                <span className="text-[10px] font-bold tracking-wider text-slate-500 uppercase truncate">
                  Closed
                </span>
                <div className="shrink-0 text-slate-600">
                  <Archive className="h-3.5 w-3.5" />
                </div>
              </div>
              <div className="text-[18px] sm:text-[19px] font-black text-slate-700 tracking-tight leading-tight my-0.5">
                {isLoading ? "-" : (selectedMonthData?.closed ?? 0)}
              </div>
              <p className="text-[9.5px] text-slate-400 font-medium truncate">
                Closed during month
              </p>
            </div>

            {/* Metric 4: SLA Breached */}
            <div
              onClick={() => handleCardClick("new_breaches")}
              className={`bg-slate-50/70 rounded-lg p-2.5 border border-slate-200/80 flex flex-col justify-between ${showDrilldownTable ? "cursor-pointer hover:bg-rose-50/60 hover:border-rose-200 transition" : ""}`}
              title="Incidents whose SLA was breached during that month"
            >
              <div className="flex items-center justify-between mb-1">
                <span className="text-[10px] font-bold tracking-wider text-slate-500 uppercase truncate">
                  SLA Breached
                </span>
                <div className="shrink-0 text-rose-600">
                  <ShieldAlert className="h-3.5 w-3.5" />
                </div>
              </div>
              <div className="text-[18px] sm:text-[19px] font-black text-rose-600 tracking-tight leading-tight my-0.5">
                {isLoading ? "-" : (selectedMonthData?.new_breaches ?? 0)}
              </div>
              <p className="text-[9.5px] text-slate-400 font-medium truncate">
                Breached during month
              </p>
            </div>

            {/* Metric 5: Pending Carry Forward */}
            <div
              onClick={() => handleCardClick("pending")}
              className={`bg-slate-50/70 rounded-lg p-2.5 border border-slate-200/80 flex flex-col justify-between ${showDrilldownTable ? "cursor-pointer hover:bg-indigo-50/60 hover:border-indigo-200 transition" : ""}`}
              title="Unresolved incidents carried into the next month"
            >
              <div className="flex items-center justify-between mb-1">
                <span className="text-[10px] font-bold tracking-wider text-slate-500 uppercase truncate">
                  Pending Carry Fwd
                </span>
                <div className="shrink-0 text-indigo-600">
                  <Hourglass className="h-3.5 w-3.5" />
                </div>
              </div>
              <div className="text-[18px] sm:text-[19px] font-black text-indigo-700 tracking-tight leading-tight my-0.5">
                {isLoading ? "-" : (selectedMonthData?.pending ?? 0)}
              </div>
              <p className="text-[9.5px] text-slate-400 font-medium truncate">
                Carried into next month
              </p>
            </div>

            {/* Metric 6: Breached Carry Forward */}
            <div
              onClick={() => handleCardClick("prior_breached_unresolved")}
              className={`bg-slate-50/70 rounded-lg p-2.5 border border-slate-200/80 flex flex-col justify-between ${showDrilldownTable ? "cursor-pointer hover:bg-amber-50/60 hover:border-amber-200 transition" : ""}`}
              title="Unresolved incidents already breached and carried into the next month"
            >
              <div className="flex items-center justify-between mb-1">
                <span className="text-[10px] font-bold tracking-wider text-slate-500 uppercase truncate">
                  Breached Carry Fwd
                </span>
                <div className="shrink-0 text-amber-600">
                  <AlertTriangle className="h-3.5 w-3.5" />
                </div>
              </div>
              <div className="text-[18px] sm:text-[19px] font-black text-amber-700 tracking-tight leading-tight my-0.5">
                {isLoading ? "-" : (selectedMonthData?.prior_breached_unresolved ?? 0)}
              </div>
              <p className="text-[9.5px] text-slate-400 font-medium truncate">
                Breached & carried over
              </p>
            </div>

            {/* Metric 7: Previous Breaches Resolved */}
            <div
              onClick={() => handleCardClick("prev_breached_resolved")}
              className={`bg-slate-50/70 rounded-lg p-2.5 border border-slate-200/80 flex flex-col justify-between ${showDrilldownTable ? "cursor-pointer hover:bg-teal-50/60 hover:border-teal-200 transition" : ""}`}
              title="Previous-month breached incidents resolved in the current month"
            >
              <div className="flex items-center justify-between mb-1">
                <span className="text-[10px] font-bold tracking-wider text-slate-500 uppercase truncate">
                  Prev Breaches Res
                </span>
                <div className="shrink-0 text-teal-600">
                  <Clock className="h-3.5 w-3.5" />
                </div>
              </div>
              <div className="text-[18px] sm:text-[19px] font-black text-teal-700 tracking-tight leading-tight my-0.5">
                {isLoading ? "-" : (selectedMonthData?.prev_breached_resolved ?? 0)}
              </div>
              <p className="text-[9.5px] text-slate-400 font-medium truncate">
                Prior breached & resolved
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* 3. MULTI-MONTH LIFECYCLE SUMMARY GRID */}
      <div className="bg-white rounded-lg border border-slate-200/80 shadow-sm overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Layers className="h-4 w-4 text-[#173F8A]" />
            <h3 className="text-[14px] font-bold text-slate-900">
              Monthly Incident & SLA Overview
            </h3>
            <span className="text-[11px] font-bold px-2 py-0.5 rounded-[8px] bg-slate-100 text-slate-600 border border-slate-200">
              {showAllMonths ? "All 12 Months" : "Previous & Current Month"}
            </span>
          </div>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setShowAllMonths(!showAllMonths)}
              className="text-xs font-bold text-[#173F8A] hover:text-blue-800 bg-blue-50 hover:bg-blue-100 px-2.5 py-1 rounded-md transition cursor-pointer"
            >
              {showAllMonths ? "Show Active Months Only" : "View All 12 Months"}
            </button>
            <span className="text-xs text-slate-400 font-medium hidden md:inline">
              Click any count to drill down
            </span>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm border-collapse">
            <thead>
              <tr className="bg-slate-50/75 border-b border-slate-200/80 text-[11px] font-extrabold tracking-wider text-slate-500">
                <th className="px-3.5 py-3 text-left">Month</th>
                <th className="px-3 py-3 text-center">Total Raised</th>
                <th className="px-3 py-3 text-center text-emerald-700">Resolved</th>
                <th className="px-3 py-3 text-center text-slate-700">Closed</th>
                <th className="px-3 py-3 text-center text-rose-700">SLA Breached</th>
                <th className="px-3 py-3 text-center text-indigo-700">Pending Carry Fwd</th>
                <th className="px-3 py-3 text-center text-amber-700">Breached Carry Fwd</th>
                <th className="px-3 py-3 text-center text-teal-700">Prev Breaches Resolved</th>
                <th className="px-3 py-3 text-center">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-700">
              {displayedMonthsSummary.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-8 text-center text-slate-400 font-bold tracking-widest text-lg">
                    ...
                  </td>
                </tr>
              ) : (
                displayedMonthsSummary.map((m: MonthlySummaryItem) => {
                const isSelected = m.month_str === selectedMonth;
                return (
                  <tr
                    key={m.month_str}
                    onClick={() => onMonthChange(m.month_str)}
                    className={`transition-colors cursor-pointer text-[13px] ${
                      isSelected
                        ? "bg-blue-50/60 font-semibold"
                        : "hover:bg-slate-50/60"
                    }`}
                  >
                    <td className="px-3.5 py-3 font-bold text-slate-900 flex items-center gap-2">
                      <span className="whitespace-nowrap">{m.full_label}</span>
                      {m.month_str === currentCalendarMonth && (
                        <span className="px-2 py-0.5 text-[10px] font-extrabold bg-emerald-100 text-emerald-800 border border-emerald-200 rounded-[8px] whitespace-nowrap shrink-0">
                          Current Month
                        </span>
                      )}
                    </td>
                    <td
                      onClick={(e) => {
                        e.stopPropagation();
                        handleMonthMetricClick(m.month_str, "raised");
                      }}
                      title={`Click to view ${m.full_label} Total Raised`}
                      className="px-3 py-3 text-center font-bold text-slate-900 hover:bg-blue-100/60 transition-colors"
                    >
                      <span className="hover:underline">{m.raised}</span>
                    </td>
                    <td
                      onClick={(e) => {
                        e.stopPropagation();
                        handleMonthMetricClick(m.month_str, "resolved");
                      }}
                      title={`Click to view ${m.full_label} Resolved`}
                      className="px-3 py-3 text-center font-bold text-emerald-600 hover:bg-emerald-100/60 transition-colors"
                    >
                      <span className="hover:underline">{m.resolved}</span>
                    </td>
                    <td
                      onClick={(e) => {
                        e.stopPropagation();
                        handleMonthMetricClick(m.month_str, "closed");
                      }}
                      title={`Click to view ${m.full_label} Closed`}
                      className="px-3 py-3 text-center font-bold text-slate-700 hover:bg-slate-100/60 transition-colors"
                    >
                      <span className="hover:underline">{m.closed ?? 0}</span>
                    </td>
                    <td
                      onClick={(e) => {
                        e.stopPropagation();
                        handleMonthMetricClick(m.month_str, "new_breaches");
                      }}
                      title={`Click to view ${m.full_label} SLA Breached`}
                      className="px-3 py-3 text-center font-bold text-rose-600 hover:bg-rose-100/60 transition-colors"
                    >
                      <span className="hover:underline">{m.new_breaches}</span>
                    </td>
                    <td
                      onClick={(e) => {
                        e.stopPropagation();
                        handleMonthMetricClick(m.month_str, "pending");
                      }}
                      title={`Click to view ${m.full_label} Pending Carry Forward`}
                      className="px-3 py-3 text-center font-bold text-indigo-600 hover:bg-indigo-100/60 transition-colors"
                    >
                      <span className="hover:underline">{m.pending}</span>
                    </td>
                    <td
                      onClick={(e) => {
                        e.stopPropagation();
                        handleMonthMetricClick(m.month_str, "prior_breached_unresolved");
                      }}
                      title={`Click to view ${m.full_label} Breached Carry Forward`}
                      className="px-3 py-3 text-center font-bold text-amber-600 hover:bg-amber-100/60 transition-colors"
                    >
                      <span className="hover:underline">{m.prior_breached_unresolved ?? 0}</span>
                    </td>
                    <td
                      onClick={(e) => {
                        e.stopPropagation();
                        handleMonthMetricClick(m.month_str, "prev_breached_resolved");
                      }}
                      title={`Click to view ${m.full_label} Previous Breaches Resolved`}
                      className="px-3 py-3 text-center font-bold text-teal-600 hover:bg-teal-100/60 transition-colors"
                    >
                      <span className="hover:underline">{m.prev_breached_resolved}</span>
                    </td>
                    <td className="px-3 py-3 text-center">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onMonthChange(m.month_str);
                        }}
                        className={`text-xs px-2.5 py-1 rounded font-bold transition-colors cursor-pointer ${
                          isSelected
                            ? "bg-[#173F8A] text-white"
                            : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                        }`}
                      >
                        {isSelected ? "Viewing" : "Select"}
                      </button>
                    </td>
                  </tr>
                );
              }))}
            </tbody>
          </table>
        </div>
      </div>

      {/* 4. INCIDENT DRILL-DOWN TABLE */}
      {showDrilldownTable && (
        <div id="monthly-incident-drilldown" className="bg-white rounded-lg border border-slate-200/80 shadow-sm overflow-hidden scroll-mt-6">
        <div className="px-5 py-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Filter className="h-4 w-4 text-[#173F8A]" />
            <div>
              <h3 className="text-[15px] font-bold text-slate-900">
                Drill-Down Incident Records &mdash; {selectedMonthData?.month_label || selectedMonth}
              </h3>
              <p className="text-xs text-slate-500 font-medium mt-0.5">
                Showing <span className="font-bold text-[#173F8A]">{metricLabelMap[selectedMetric] || "All Incidents"}</span> ({drilldownSearchQuery.trim() ? `${filteredDrilldownItems.length} of ${tableData?.total ?? 0}` : `${tableData?.total ?? 0} total`})
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <div className="relative w-full sm:w-64">
              <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400 pointer-events-none" />
              <input
                type="text"
                placeholder="Search incidents..."
                value={drilldownSearchQuery}
                onChange={(e) => setDrilldownSearchQuery(e.target.value)}
                className="w-full rounded-lg border border-slate-200 pl-9 pr-8 py-1.5 text-xs font-semibold text-slate-800 bg-white focus:border-[#173F8A] focus:ring-2 focus:ring-[#173F8A]/20 shadow-xs outline-none transition"
              />
              {drilldownSearchQuery && (
                <button
                  type="button"
                  onClick={() => setDrilldownSearchQuery("")}
                  className="absolute right-2.5 top-2 text-slate-400 hover:text-slate-600 cursor-pointer"
                  title="Clear search"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            {selectedMetric !== "all" && (
              <button
                type="button"
                onClick={() => onMetricChange("all")}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-slate-100 text-slate-700 hover:bg-slate-200 cursor-pointer transition-colors whitespace-nowrap"
              >
                <X className="h-3.5 w-3.5" />
                Reset Metric Filter
              </button>
            )}
          </div>
        </div>

        {/* Table Content */}
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm border-collapse">
            <thead>
              <tr className="bg-slate-50/75 border-b border-slate-200/80 text-[11px] font-extrabold tracking-wider text-slate-500 select-none">
                <th className="px-3 py-2.5 text-left min-w-[110px]">Incident #</th>
                <th className="px-3 py-2.5 text-left min-w-[200px]">Title</th>
                <th className="px-3 py-2.5 text-left min-w-[130px]">Customer</th>
                <th className="px-3 py-2.5 text-center min-w-[90px]">Status</th>
                <th className="px-3 py-2.5 text-center min-w-[100px]">Priority</th>
                <th className="px-3 py-2.5 text-center min-w-[130px]">Created Date</th>
                <th className="px-3 py-2.5 text-center min-w-[130px]">SLA Due Date</th>
                <th className="px-3 py-2.5 text-center min-w-[130px]">SLA Breached</th>
                <th className="px-3 py-2.5 text-center min-w-[130px]">Resolved Date</th>
                <th className="px-3 py-2.5 text-left min-w-[140px]">Assigned Group</th>
                <th className="px-3 py-2.5 text-left min-w-[140px]">Assigned Agent</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-700">
              {isLoading ? (
                <tr>
                  <td colSpan={11} className="py-12 text-center text-slate-400">
                    <div className="inline-block h-6 w-6 animate-spin rounded-full border-2 border-solid border-[#173F8A] border-r-transparent mb-2" />
                    <p className="text-sm font-medium">Loading monthly lifecycle records...</p>
                  </td>
                </tr>
              ) : !filteredDrilldownItems || filteredDrilldownItems.length === 0 ? (
                <tr>
                  <td colSpan={11} className="py-8 text-center text-slate-400 font-medium text-sm">
                    {drilldownSearchQuery.trim() ? "No matching incidents found for your search." : "..."}
                  </td>
                </tr>
              ) : (
                filteredDrilldownItems.map((inc) => {
                  const statusColors = getStatusColor(inc.status);
                  const priorityColors = getPriorityColor(inc.priority);

                  return (
                    <tr
                      key={inc.id}
                      onClick={() => navigate(getIncidentDetailRoute(user, inc.id))}
                      className="hover:bg-blue-50/50 cursor-pointer transition-colors text-[12.5px] group"
                    >
                      {/* Ticket Number */}
                      <td className="px-3 py-2.5 font-bold text-[#173F8A] whitespace-nowrap">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            navigate(getIncidentDetailRoute(user, inc.id));
                          }}
                          className="flex items-center gap-1 cursor-pointer font-extrabold text-[#173F8A]"
                        >
                          <span>{inc.ticket_number}</span>
                          <ExternalLink className="h-3 w-3 opacity-60 group-hover:opacity-100" />
                        </button>
                      </td>

                      {/* Title */}
                      <td className="px-3 py-2.5 font-medium text-slate-900 max-w-[260px] truncate" title={inc.title}>
                        {inc.title}
                      </td>

                      {/* Customer */}
                      <td className="px-3 py-2.5 font-medium text-slate-700 whitespace-nowrap">
                        {inc.customer}
                      </td>

                      {/* Status Badge */}
                      <td className="px-3 py-2.5 text-center whitespace-nowrap">
                        <span
                          className="inline-flex items-center px-2 py-0.5 rounded-[8px] text-[11px] font-bold"
                          style={{
                            backgroundColor: statusColors.bg,
                            color: statusColors.text,
                            border: `1px solid ${statusColors.border}`,
                          }}
                        >
                          {inc.status}
                        </span>
                      </td>

                      {/* Priority Badge */}
                      <td className="px-3 py-2.5 text-center whitespace-nowrap">
                        <span
                          className="inline-flex items-center px-2 py-0.5 rounded-[8px] text-[11px] font-bold"
                          style={{
                            backgroundColor: priorityColors.bg,
                            color: priorityColors.text,
                            border: `1px solid ${priorityColors.border}`,
                          }}
                        >
                          {inc.priority}
                        </span>
                      </td>

                      {/* Created Date */}
                      <td className="px-3 py-2.5 text-center whitespace-nowrap text-slate-600 font-mono text-[11.5px]">
                        {formatDateDisplay(inc.created_at)}
                      </td>

                      {/* SLA Due Date */}
                      <td className="px-3 py-2.5 text-center whitespace-nowrap text-slate-600 font-mono text-[11.5px]">
                        {formatDateDisplay(inc.sla_due_at)}
                      </td>

                      {/* SLA Breached Date */}
                      <td className="px-3 py-2.5 text-center whitespace-nowrap text-slate-600 font-mono text-[11.5px]">
                        {inc.sla_breached_at ? (
                          <span className="inline-flex items-center gap-1 text-rose-700 font-bold bg-rose-50 px-2 py-0.5 rounded">
                            <ShieldAlert className="h-3 w-3" />
                            {formatDateDisplay(inc.sla_breached_at)}
                          </span>
                        ) : (
                          <span className="text-slate-400">-</span>
                        )}
                      </td>

                      {/* Resolved Date */}
                      <td className="px-3 py-2.5 text-center whitespace-nowrap text-slate-600 font-mono text-[11.5px]">
                        {inc.resolved_at ? (
                          <span className="inline-flex items-center gap-1 text-emerald-700 font-bold bg-emerald-50 px-2 py-0.5 rounded">
                            <CheckCircle2 className="h-3 w-3" />
                            {formatDateDisplay(inc.resolved_at)}
                          </span>
                        ) : (
                          <span className="text-slate-400">-</span>
                        )}
                      </td>

                      {/* Assigned Group */}
                      <td className="px-3 py-2.5 text-slate-700 whitespace-nowrap font-medium">
                        {inc.assigned_group}
                      </td>

                      {/* Assigned Agent */}
                      <td className="px-3 py-2.5 text-slate-700 whitespace-nowrap font-medium">
                        {inc.agent_name}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Controls */}
        {tableData && tableData.total > 0 && (
          <PaginationControl
            currentPage={page}
            totalPages={Math.ceil(tableData.total / pageSize) || 1}
            totalCount={tableData.total}
            pageSize={pageSize}
            onPageChange={onPageChange}
            onPageSizeChange={onPageSizeChange}
            pageSizeOptions={[10, 20, 50, 100]}
            itemLabel="records"
          />
        )}
      </div>
      )}
    </div>
  );
};

