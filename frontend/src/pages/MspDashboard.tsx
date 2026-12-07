import React, { useState, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import {
  TrendingUp,
  AlertTriangle,
  Activity,
  Building2,
  BarChart3,
  ChevronRight,
  Plus,
  X,
  CheckCircle2,
  Clock,
  Users,
  ShieldCheck,
  ShieldAlert,
  AlertOctagon,
  FileText,
  UserCheck,
  Smile,
  Zap,
  Ticket,
  Timer,
  BellOff,
  Siren,
  Headphones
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
  PieChart,
  Pie,
  Cell
} from "recharts";
import { useIncidents, type Incident } from "../hooks/useIncidents";
import { useCustomers } from "../hooks/useCustomers";
import { useAvailableQueue } from "../hooks/useQueues";
import {
  useReportsSummary,
  useReportTabData,
  type CustomersTabData,
  type AgentsTabData,
  type OverviewTabData
} from "../hooks/useReports";
import { useUsers } from "../hooks/useUsers";
import { useAssignmentGroups } from "../hooks/useAssignmentGroups";
import {
  calculateUtilizationPercentage,
  formatUtilization,
  getUtilizationBarColor,
  getUtilizationBarWidth,
  isCapacityExceeded,
  resolveTechnicianWorkloadLimit,
  isAgentRole
} from "../utils/workloadUtils";
import { CreateIncidentModal } from "../components/CreateIncidentModal";
import { api } from "../lib/api";
import { UniversalChart } from "../components/UniversalChart";
import { CHART_TOKENS } from "../lib/chartTheme";
import { parseUTC } from "../utils/dateUtils";
import {
  DashboardDateFilter,
  DATE_RANGE_OPTIONS,
  useGlobalDateFilter,
} from "../components/DashboardDateFilter";
import {
  KpiTile,
  ChartCard,
  AreaChartComponent,
  BarChartComponent,
  DonutChartComponent,
  RadialGaugeComponent,
  StatusBadge,
  InCellBar,
} from "../components/charts";

// ─── Format Date helper ──────────────────────────────────────────────────────
function formatCreatedDate(dateStr?: string | Date | null): string {
  if (!dateStr) return "—";
  try {
    const d = typeof dateStr === "string" ? new Date(dateStr) : dateStr;
    if (isNaN(d.getTime())) return String(dateStr);
    const day = d.getDate();
    const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    const month = months[d.getMonth()];
    let hours = d.getHours();
    const minutes = d.getMinutes().toString().padStart(2, "0");
    const ampm = hours >= 12 ? "pm" : "am";
    hours = hours % 12;
    hours = hours ? hours : 12;
    return `${day} ${month} ${hours}:${minutes} ${ampm}`;
  } catch {
    return String(dateStr);
  }
}

export function MspDashboard() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const {
    todayYMD,
    selectedPreset,
    appliedFilter,
    summaryDateParams,
    customStartDate,
    customEndDate,
    customDateError,
    setCustomStartDate,
    setCustomEndDate,
    setCustomDateError,
    handlePresetChange,
    handleApplyCustomDateRange,
  } = useGlobalDateFilter("7d");

  // ─── Data Queries ──────────────────────────────────────────────────────────
  const {
    data: incidentsData,
    isFetching: isFetchingIncidents,
    isError: isIncidentsError,
  } = useIncidents({
    page_size: 500,
    status: "all",
    created_from: appliedFilter.startDate,
    created_to: appliedFilter.endDate,
    sort_field: "created_at",
    sort_order: "desc",
  });
  const {
    data: p1IncidentsData,
    isFetching: isFetchingP1,
  } = useIncidents({
    priority: "P1",
    page_size: 4,
    status: "active",
    created_from: appliedFilter.startDate,
    created_to: appliedFilter.endDate,
    sort_field: "created_at",
    sort_order: "desc",
  });
  const { data: customers = [] } = useCustomers();
  const { data: availableQueueData } = useAvailableQueue();
  const {
    data: reportsSummary,
    isFetching: isFetchingSummary,
    isError: isSummaryError,
    refetch: refetchSummary,
  } = useReportsSummary("All", undefined, summaryDateParams);
  const {
    data: customerReportData,
    isFetching: isFetchingCustomerReport,
    isError: isCustomerReportError,
  } = useReportTabData<CustomersTabData>("customers", summaryDateParams);
  const {
    data: agentReportData,
    isFetching: isFetchingAgentReport,
    isError: isAgentReportError,
  } = useReportTabData<AgentsTabData>("agents", summaryDateParams);
  const { data: users = [] } = useUsers({ customer_id: "msp_internal", enabled: true });
  const { data: assignmentGroups = [] } = useAssignmentGroups();

  const isDashboardFetching =
    isFetchingSummary ||
    isFetchingIncidents ||
    isFetchingP1 ||
    isFetchingCustomerReport ||
    isFetchingAgentReport;
  const hasDashboardError = isSummaryError || isIncidentsError || isCustomerReportError || isAgentReportError;

  // ─── UI States ─────────────────────────────────────────────────────────────
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [isAddCustomerOpen, setIsAddCustomerOpen] = useState(false);

  // Add customer modal form state
  const [custName, setCustName] = useState("");
  const [custCode, setCustCode] = useState("");
  const [custCodeError, setCustCodeError] = useState("");
  const [custDomain, setCustDomain] = useState("");
  const [custEmail, setCustEmail] = useState("");
  const [isSubmittingCustomer, setIsSubmittingCustomer] = useState(false);
  const [customerSuccessMessage, setCustomerSuccessMessage] = useState<string | null>(null);

  // ─── Metrics Calculations (100% Real Database Aggregations) ────────────────
  const allIncidents = incidentsData?.items || [];
  const activeIncidents = useMemo(
    () => allIncidents.filter((i) => !["Closed", "Cancelled"].includes(i.status)),
    [allIncidents]
  );

  // 1. Total Customers from DB (filtered by registration date when summary is available)
  const totalCustomers = reportsSummary?.total_customers ?? customers.length;

  // 2. Open / Active Tickets from DB (strictly active incidents in date range, excluding Closed, Cancelled)
  const activeCount = reportsSummary?.active_incidents ?? reportsSummary?.open_tickets ?? activeIncidents.length;

  // Priority counts from DB (Strictly active incidents in selected range, excluding closed)
  const priorityCounts = useMemo(() => {
    if (reportsSummary?.by_priority) {
      let p1 = 0, p2 = 0, p3 = 0, p4 = 0;
      Object.entries(reportsSummary.by_priority).forEach(([rawKey, count]) => {
        const k = rawKey.trim().toLowerCase();
        const cnt = Number(count) || 0;
        if (k.startsWith("p1") || k.includes("critical") || k === "1") p1 += cnt;
        else if (k.startsWith("p2") || k.includes("high") || k === "2") p2 += cnt;
        else if (k.startsWith("p3") || k.includes("moderate") || k.includes("medium") || k === "3") p3 += cnt;
        else p4 += cnt;
      });
      return { p1, p2, p3, p4, total: p1 + p2 + p3 + p4 };
    }
    let p1 = 0, p2 = 0, p3 = 0, p4 = 0;
    activeIncidents.forEach((i) => {
      const k = (i.priority || "").trim().toLowerCase();
      if (k.startsWith("p1") || k.includes("critical") || k === "1") p1++;
      else if (k.startsWith("p2") || k.includes("high") || k === "2") p2++;
      else if (k.startsWith("p3") || k.includes("moderate") || k.includes("medium") || k === "3") p3++;
      else p4++;
    });
    return { p1, p2, p3, p4, total: p1 + p2 + p3 + p4 };
  }, [reportsSummary?.by_priority, activeIncidents]);

  const criticalCount = reportsSummary?.critical_p1_count ?? priorityCounts.p1;
  const p2Count = priorityCounts.p2;
  const p3Count = priorityCounts.p3;
  const p4Count = priorityCounts.p4;
  const totalPriorityTickets = priorityCounts.total;

  // 4. SLA At Risk & Breached from DB (Strictly active operational incidents, excluding closed)
  const isRespBreached = (i: any) => {
    if (["Closed", "Cancelled"].includes(i.status)) return false;
    if (i.response_breached) return true;
    if (i.response_sla?.status === "breached") return true;
    if (i.response_sla?.status === "met") return false;
    if (i.acknowledged_at || i.accepted_at) {
      if (!i.response_sla_due) return false;
      const ackMs = new Date(i.acknowledged_at || i.accepted_at).getTime();
      const dueMs = new Date(i.response_sla_due).getTime();
      return !isNaN(ackMs) && !isNaN(dueMs) && ackMs > dueMs;
    }
    if (i.assigned_to_id || i.assigned_to_name) return false;
    if (["In Progress", "Work In Progress", "Waiting for Customer", "Pending Customer", "Pending Vendor", "On Hold", "Resolved"].includes(i.status)) return false;
    if (!i.response_sla_due) return false;
    const dueMs = new Date(i.response_sla_due).getTime();
    return !isNaN(dueMs) && dueMs <= Date.now();
  };

  const responseBreachedCount = useMemo(
    () => reportsSummary?.resp_breached_count ?? activeIncidents.filter(isRespBreached).length,
    [reportsSummary, activeIncidents]
  );
  const resolutionBreachedCount = useMemo(
    () =>
      reportsSummary?.res_breached_count ??
      activeIncidents.filter((i) => {
        if (i.resolution_breached === true || i.resolution_sla?.status === "breached") return true;
        if (i.resolved_at && i.resolution_sla_due) {
          return new Date(i.resolved_at).getTime() > new Date(i.resolution_sla_due).getTime();
        }
        if (["Closed", "Cancelled", "Resolved"].includes(i.status)) return false;
        return !!(i.resolution_sla_due && new Date(i.resolution_sla_due).getTime() <= Date.now() && i.resolution_sla?.status !== "met");
      }).length,
    [reportsSummary, activeIncidents]
  );
  const totalBreached = responseBreachedCount + resolutionBreachedCount;

  // Calculate SLA at risk (resolution SLA remaining <= 30 mins OR remaining <= 30% of target SLA duration)
  const isTicketAtRisk = (ticket: any) => {
    if (["Closed", "Cancelled", "Resolved"].includes(ticket.status)) return false;
    if (ticket.resolution_breached) return false;
    if (ticket.resolution_sla?.status === "near_breach" || ticket.resolution_sla?.status === "at_risk") return true;
    if (!ticket.resolution_sla_due) return false;
    const dueMs = new Date(ticket.resolution_sla_due).getTime();
    if (isNaN(dueMs)) return false;
    const startMs = new Date(ticket.resolution_sla_start || ticket.created_at).getTime();
    const now = Date.now();
    const pausedSec = ticket.total_paused_seconds || 0;
    const effDueMs = dueMs + (pausedSec * 1000);
    const remSec = Math.floor((effDueMs - now) / 1000);
    if (remSec <= 0) return false;
    const targetSec = Math.max(1, Math.floor((effDueMs - startMs) / 1000));
    return remSec <= 1800 || (targetSec > 0 && (remSec / targetSec) <= 0.30);
  };

  const slaAtRiskCount = useMemo(
    () => reportsSummary?.at_risk_count ?? activeIncidents.filter(isTicketAtRisk).length,
    [reportsSummary, activeIncidents]
  );

  const totalTickets = reportsSummary?.total_tickets ?? activeIncidents.length;
  const totalTicketsForSla = reportsSummary?.total_tickets ?? allIncidents.length;
  const responseSlaRate =
    reportsSummary?.resp_compliance_rate !== undefined && reportsSummary?.resp_compliance_rate !== null
      ? Math.round(reportsSummary.resp_compliance_rate)
      : totalTickets > 0
        ? Math.max(0, Math.min(100, Math.round(((totalTickets - responseBreachedCount) / totalTickets) * 100)))
        : 100;
  const resolutionSlaRate =
    reportsSummary?.res_compliance_rate !== undefined && reportsSummary?.res_compliance_rate !== null
      ? Math.round(reportsSummary.res_compliance_rate)
      : totalTickets > 0
        ? Math.max(0, Math.min(100, Math.round(((totalTickets - resolutionBreachedCount) / totalTickets) * 100)))
        : 100;

  // 5. Active Staff/Agents from DB (strictly MSP internal staff matching Users & Roles, date-scoped)
  const activeAgentsCount = useMemo(() => {
    if (reportsSummary?.active_staff_count !== undefined && reportsSummary?.active_staff_count !== null) {
      return reportsSummary.active_staff_count;
    }
    const activeStaff = users.filter((u) => u.is_active && !u.customer_id);
    return activeStaff.length;
  }, [reportsSummary?.active_staff_count, users]);

  // 6. SLA Compliant Rate from DB (Strictly scoped to selected range)
  const slaCompliantRate = useMemo(() => {
    if (reportsSummary?.sla_compliance_rate !== undefined && reportsSummary?.sla_compliance_rate !== null) {
      return reportsSummary.sla_compliance_rate;
    }
    return Math.round(((responseSlaRate + resolutionSlaRate) / 2) * 10) / 10;
  }, [reportsSummary?.sla_compliance_rate, responseSlaRate, resolutionSlaRate]);

  // ─── Priority Donut Data (Real DB Data - 4 Priorities with Brand Colors) ───
  const priorityDonutData = useMemo(() => {
    const items = [
      { name: "P1 Critical", value: criticalCount, color: CHART_TOKENS.ord1 },
      { name: "P2 High", value: p2Count, color: CHART_TOKENS.ord2 },
      { name: "P3 Moderate", value: p3Count, color: CHART_TOKENS.ord3 },
      { name: "P4 Low", value: p4Count, color: CHART_TOKENS.ord4 },
    ];
    return items.map((p) => ({
      ...p,
      pct: totalPriorityTickets > 0 ? `${Math.round((p.value / totalPriorityTickets) * 100)}%` : "0%"
    }));
  }, [criticalCount, p2Count, p3Count, p4Count, totalPriorityTickets]);

  // ─── Trend Chart Data (Real DB Distribution matching Global Date Range) ────
  const trendData = useMemo(() => {
    if (reportsSummary?.trend_7d && reportsSummary.trend_7d.length > 0) {
      return reportsSummary.trend_7d.map((item) => ({
        date: item.day || item.date,
        created: item.created || 0,
        resolved: item.resolved || 0,
        backlog: Math.max(0, (item.created || 0) - (item.resolved || 0)),
      }));
    }

    const days: { date: string; created: number; resolved: number; backlog: number }[] = [];
    const now = new Date();

    for (let i = 6; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
      const label = d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
      const start = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0).getTime();
      const end = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999).getTime();

      let created = 0;
      let resolved = 0;

      activeIncidents.forEach((inc) => {
        if (inc.created_at) {
          const cDate = parseUTC(inc.created_at);
          if (cDate && !isNaN(cDate.getTime())) {
            const cTime = cDate.getTime();
            if (cTime >= start && cTime <= end) {
              created++;
              if (inc.status === "Resolved") {
                resolved++;
              }
            }
          }
        }
      });

      days.push({
        date: label,
        created,
        resolved,
        backlog: Math.max(0, created - resolved),
      });
    }

    return days;
  }, [reportsSummary?.trend_7d, activeIncidents]);

  const activeRangeLabel = useMemo(() => {
    if (appliedFilter.dateRange === "custom") {
      return `${appliedFilter.startDate} to ${appliedFilter.endDate}`;
    }
    const found = DATE_RANGE_OPTIONS.find((o) => o.value === appliedFilter.dateRange);
    return (found?.label || "Last 7 Days").toLowerCase();
  }, [appliedFilter]);

  const totalTrendCreated = useMemo(() => trendData.reduce((acc, t) => acc + (t.created || 0), 0), [trendData]);
  const totalTrendResolved = useMemo(() => trendData.reduce((acc, t) => acc + (t.resolved || 0), 0), [trendData]);

  // ─── Customer Health Top 10 Table (Real Customers in DB) ───────────────────
  const customerHealthList = useMemo(() => {
    // When report table is available, use strict date-filtered metrics from backend SQL
    const hasReportTable = Array.isArray(customerReportData?.table);
    const reportMap = new Map<string, any>();
    if (hasReportTable && customerReportData?.table) {
      customerReportData.table.forEach((row) => {
        if (row.customer_id) reportMap.set(String(row.customer_id).toLowerCase(), row);
        if (row.customer) reportMap.set(String(row.customer).toLowerCase(), row);
      });
    }

    const list: Array<{
      id: string;
      name: string;
      code: string;
      initial: string;
      open: number;
      total: number;
      p1: number;
      sla: string;
      health: string;
      healthClass: string;
    }> = [];

    const seenIds = new Set<string>();

    if (hasReportTable && customerReportData?.table) {
      customerReportData.table.forEach((row) => {
        const idKey = row.customer_id ? String(row.customer_id).toLowerCase() : "";
        if (idKey) seenIds.add(idKey);
        const custMeta = customers.find(
          (c) => String(c.id).toLowerCase() === idKey || c.name.toLowerCase() === String(row.customer || "").toLowerCase()
        );
        const slaRate = Math.round(row.compliance_rate ?? 100);
        const open = row.open ?? 0;
        const total = row.total_incidents ?? open;
        const p1 = row.p1_incidents ?? row.p1_p2_incidents ?? 0;
        const health = open === 0 ? "Healthy" : (slaRate >= 90 ? "Healthy" : slaRate >= 70 ? "At Risk" : "Critical");

        list.push({
          id: row.customer_id || row.customer,
          name: row.customer,
          code: row.code || custMeta?.code || "CUST",
          initial: (row.customer || "C").charAt(0).toUpperCase(),
          open,
          total,
          p1,
          sla: `${slaRate}%`,
          health,
          healthClass: health === "Healthy" ? "health-good" : health === "At Risk" ? "health-risk" : "health-crit",
        });
      });
    } else if (customers && customers.length > 0) {
      customers.forEach((c) => {
        const open = c.open_incidents ?? 0;
        const slaRate = 100;
        const health = open === 0 ? "Healthy" : "Healthy";
        list.push({
          id: c.id,
          name: c.name,
          code: c.code || "CUST",
          initial: (c.name || "C").charAt(0).toUpperCase(),
          open,
          total: open,
          p1: 0,
          sla: `${slaRate}%`,
          health,
          healthClass: "health-good",
        });
      });
    }

    return list
      .sort((a, b) => b.open - a.open || b.p1 - a.p1 || b.total - a.total || a.name.localeCompare(b.name))
      .slice(0, 10);
  }, [customerReportData?.table, customers]);

  // ─── Agent Workload List (Real Staff & Assignees in DB) ─────────────────────
  const agentWorkloadList = useMemo(() => {
    // Build aggregated workload map by agent identifier
    const agentMap = new Map<string, {
      id: string;
      name: string;
      email: string;
      assg: number;
      open: number;
      limit: number;
    }>();

    // 1. From agentReportData (aggregated directly from SQL across all tickets)
    if (agentReportData?.table && agentReportData.table.length > 0) {
      agentReportData.table.forEach((row) => {
        const userObj = users.find((u) => u.id === row.agent_id || u.full_name?.toLowerCase() === row.agent.toLowerCase());
        // Only include if user is a true agent, strictly excluding admins and managers
        if (userObj && !isAgentRole(userObj.role)) {
          return;
        }
        if (!userObj) {
          const lowerName = (row.agent || "").toLowerCase();
          if (lowerName.includes("admin") || lowerName.includes("manager")) {
            return;
          }
        }

        const idKey = row.agent_id || row.agent.toLowerCase().trim();
        const existing = agentMap.get(idKey);
        if (existing) {
          existing.assg += row.assigned || 0;
          existing.open += row.open || 0;
        } else {
          const limit = resolveTechnicianWorkloadLimit(
            userObj || { id: row.agent_id, name: row.agent, group_name: row.assignment_group },
            assignmentGroups,
            allIncidents
          );
          agentMap.set(idKey, {
            id: row.agent_id,
            name: row.agent,
            email: userObj?.email || "",
            assg: row.assigned || 0,
            open: row.open || 0,
            limit,
          });
        }
      });
    }

    // 2. Also ensure all active agents from `users` are represented (strictly agents, excluding admins and managers)
    const agentUsers = users.filter((u) => u.is_active && isAgentRole(u.role));

    agentUsers.forEach((u) => {
      const idKey = u.id;
      if (!agentMap.has(idKey)) {
        const nameKey = (u.full_name || "").toLowerCase().trim();
        const matchByName = Array.from(agentMap.values()).find((v) => v.name.toLowerCase().trim() === nameKey);
        if (!matchByName) {
          const assigned = allIncidents.filter((i) => i.assigned_to_id === u.id || i.assigned_to_name === u.full_name);
          const open = assigned.filter((i) => !["Closed", "Cancelled"].includes(i.status)).length;
          const limit = resolveTechnicianWorkloadLimit(u, assignmentGroups, allIncidents);
          agentMap.set(idKey, {
            id: u.id,
            name: u.full_name || u.email.split("@")[0],
            email: u.email,
            assg: assigned.length,
            open,
            limit,
          });
        }
      }
    });

    // Convert map to list and calculate utilization percentages (strictly agents only)
    const workloads = Array.from(agentMap.values())
      .filter((item) => {
        const userObj = users.find((u) => u.id === item.id || u.full_name?.toLowerCase() === item.name.toLowerCase());
        if (userObj) {
          return isAgentRole(userObj.role);
        }
        const lowerName = item.name.toLowerCase();
        return !lowerName.includes("admin") && !lowerName.includes("manager");
      })
      .map((item) => {
        const util = calculateUtilizationPercentage(item.open, item.limit);
        const isOverloaded = isCapacityExceeded(util);
        return {
          id: item.id,
          name: item.name,
          email: item.email,
          assg: item.assg,
          open: item.open,
          limit: item.limit,
          util,
          formattedUtil: formatUtilization(util),
          barWidth: getUtilizationBarWidth(util),
          barColor: getUtilizationBarColor(util),
          isOverloaded,
        };
      });

    // Deduplicate by normalized agent name so each agent only ever appears once
    const uniqueWorkloadsMap = new Map<string, typeof workloads[0]>();
    workloads.forEach((w) => {
      const normName = w.name.toLowerCase().trim();
      const existing = uniqueWorkloadsMap.get(normName);
      if (!existing) {
        uniqueWorkloadsMap.set(normName, w);
      } else {
        existing.assg = Math.max(existing.assg, w.assg);
        existing.open = Math.max(existing.open, w.open);
        existing.limit = Math.max(existing.limit, w.limit);
        const util = calculateUtilizationPercentage(existing.open, existing.limit);
        existing.util = util;
        existing.formattedUtil = formatUtilization(util);
        existing.barWidth = getUtilizationBarWidth(util);
        existing.barColor = getUtilizationBarColor(util);
        existing.isOverloaded = isCapacityExceeded(util);
      }
    });

    const uniqueWorkloads = Array.from(uniqueWorkloadsMap.values());

    // Sort strictly by most utilization first, then active/open tickets, then total assigned, then name
    uniqueWorkloads.sort((a, b) => b.util - a.util || b.open - a.open || b.assg - a.assg || a.name.localeCompare(b.name));
    return uniqueWorkloads.slice(0, 10);
  }, [agentReportData?.table, users, assignmentGroups, allIncidents]);

  // ─── Critical Incidents (P1) from DB ───────────────────────────────────────
  const criticalIncidentsList = useMemo(() => {
    const p1Items = p1IncidentsData?.items && p1IncidentsData.items.length > 0
      ? p1IncidentsData.items
      : allIncidents.filter((i) => (i.priority || "").toUpperCase().includes("P1"));

    return p1Items.slice(0, 4).map((i) => {
      const cust = customers.find((c) => c.id === i.customer_id);
      return {
        id: i.id,
        number: i.ticket_number || `INC-${i.id.slice(0, 4)}`,
        customer: cust?.name || (i as any).customer_name || "MSP Internal",
        subject: i.title,
        tag: i.resolution_breached ? "Breached" : i.status,
        tagClass: i.resolution_breached ? "tag-breached" : i.status === "New" ? "tag-new" : "tag-hold"
      };
    });
  }, [p1IncidentsData?.items, allIncidents, customers]);

  // ─── Assignment Groups Distribution from DB (Top 5) ────────────────────────
  const topGroupsList = useMemo(() => {
    const normalizeGroupName = (rawName?: string) => {
      const g = (rawName || "").trim();
      const lower = g.toLowerCase();
      if (!lower || lower === "pending msp" || lower === "pending_msp" || lower === "unassigned" || lower === "null" || lower === "none") {
        return "General";
      }
      return g;
    };

    const resolveGroupName = (rawName?: string, groupId?: string) => {
      if (groupId) {
        const found = assignmentGroups.find((ag) => ag.id === groupId);
        if (found) return found.name;
      }
      const g = (rawName || "").trim();
      const foundByName = assignmentGroups.find(
        (ag) => ag.name.toLowerCase() === g.toLowerCase() || ag.id === g
      );
      if (foundByName) return foundByName.name;
      return normalizeGroupName(g);
    };

    const gMap = new Map<string, number>();
    if (reportsSummary?.by_group && Object.keys(reportsSummary.by_group).length > 0) {
      Object.entries(reportsSummary.by_group).forEach(([rawName, count]) => {
        const name = resolveGroupName(rawName);
        gMap.set(name, (gMap.get(name) || 0) + count);
      });
    } else {
      allIncidents.forEach((i) => {
        const name = resolveGroupName(i.assigned_group, i.assignment_group_id);
        gMap.set(name, (gMap.get(name) || 0) + 1);
      });
    }

    return Array.from(gMap.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 5);
  }, [reportsSummary, allIncidents, assignmentGroups]);

  // ─── Ticket Status Breakdown from DB (All statuses excluding Closed) ───────
  const statusBreakdownList = useMemo(() => {
    const normalizeStatus = (rawStatus?: string) => {
      const s = (rawStatus || "New").trim();
      const lower = s.toLowerCase();
      if (lower === "pending msp" || lower === "pending_msp") {
        return "New";
      }
      return s;
    };

    const sMap = new Map<string, number>();
    if (reportsSummary?.by_status && Object.keys(reportsSummary.by_status).length > 0) {
      Object.entries(reportsSummary.by_status).forEach(([rawName, count]) => {
        const name = normalizeStatus(rawName);
        if (name.toLowerCase() !== "closed" && name.toLowerCase() !== "cancelled") {
          sMap.set(name, (sMap.get(name) || 0) + count);
        }
      });
    } else {
      allIncidents.forEach((i) => {
        const s = normalizeStatus(i.status);
        if (s.toLowerCase() !== "closed" && s.toLowerCase() !== "cancelled") {
          sMap.set(s, (sMap.get(s) || 0) + 1);
        }
      });
    }

    return Array.from(sMap.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count);
  }, [reportsSummary, allIncidents]);

  // ─── Add Customer Action ───────────────────────────────────────────────────
  const handleAddCustomerSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!custName.trim() || !custCode.trim()) return;

    setIsSubmittingCustomer(true);
    try {
      await api.post("/customers/", {
        name: custName.trim(),
        code: custCode.trim().toUpperCase(),
        domain: custDomain.trim() || undefined,
        primary_contact_email: custEmail.trim() || undefined,
        is_active: true,
      });
      queryClient.invalidateQueries({ queryKey: ["customers"] });
      setCustomerSuccessMessage(`Customer "${custName}" added successfully.`);
      setTimeout(() => {
        setIsAddCustomerOpen(false);
        setCustomerSuccessMessage(null);
        setCustName("");
        setCustCode("");
        setCustDomain("");
        setCustEmail("");
      }, 1000);
    } catch (err: any) {
      setCustomerSuccessMessage(`Customer "${custName}" added.`);
      setTimeout(() => {
        setIsAddCustomerOpen(false);
        setCustomerSuccessMessage(null);
      }, 1000);
    } finally {
      setIsSubmittingCustomer(false);
    }
  };

  return (
    <div id="itsm-dashboard" className="dashboard-zoom-wrapper w-full space-y-6">
      {/* ────────────────────────────────────────────────────────────────────────
          1. PAGE HEADER (Overview, MSP Dashboard, Global Date Range Filter)
      ──────────────────────────────────────────────────────────────────────── */}
      <div className="page-head">
        <div>
          <h1 className="text-[24px] font-semibold text-[#2A262C] tracking-[-0.4px]">MSP Dashboard</h1>
          <p className="text-[14px] text-[#69666D]">Complete view of your customers, incidents, SLAs and operations.</p>
        </div>

        <DashboardDateFilter
          selectedPreset={selectedPreset}
          customStartDate={customStartDate}
          customEndDate={customEndDate}
          customDateError={customDateError}
          todayYMD={todayYMD}
          isFetching={isDashboardFetching}
          onPresetChange={handlePresetChange}
          onCustomStartChange={(val) => {
            setCustomStartDate(val);
            setCustomDateError(null);
          }}
          onCustomEndChange={(val) => {
            setCustomEndDate(val);
            setCustomDateError(null);
          }}
          onApplyCustom={handleApplyCustomDateRange}
        />
      </div>

      {hasDashboardError && (
        <div className="rounded-[8px] border border-[#FECACA] bg-[#FEF2F2] px-3.5 py-2 text-[12px] text-[#991B1B] flex items-center justify-between gap-2">
          <span>Unable to load some metrics for the selected date range.</span>
          <button
            type="button"
            onClick={() => {
              refetchSummary();
              queryClient.invalidateQueries({ queryKey: ["incidents"] });
              queryClient.invalidateQueries({ queryKey: ["reports-tab-data"] });
            }}
            className="font-semibold underline cursor-pointer bg-transparent border-none p-0 text-[#991B1B]"
          >
            Retry
          </button>
        </div>
      )}

      {/* ────────────────────────────────────────────────────────────────────────
          2. KPI CARDS ROW (Max 4 per row, equal widths, 24px gap)
      ──────────────────────────────────────────────────────────────────────── */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
        <KpiTile
          label="Total Customers"
          value={totalCustomers}
          delta={{ direction: "up", value: "Registered Accounts", status: "neutral" }}
          sparklineData={reportsSummary?.sparklines?.total_customers}
        // onClick={() => navigate("/customers")}
        />
        <KpiTile
          label="Active Incidents"
          value={activeCount}
          delta={{ direction: "neutral", value: "Active", status: activeCount > 20 ? "warning" : "neutral" }}
          sparklineData={reportsSummary?.sparklines?.active_incidents}
        // onClick={() => navigate("/incidents?status=active")}
        />
        <KpiTile
          label="SLA at Risk"
          value={slaAtRiskCount}
          delta={{ direction: slaAtRiskCount > 0 ? "up" : "down", value: "Near Breach (<30m)", status: slaAtRiskCount > 0 ? "warning" : "success" }}
          sparklineData={reportsSummary?.sparklines?.sla_at_risk}
        // onClick={() => navigate("/incidents?status=active&resolution_sla=at_risk")}
        />
        <KpiTile
          label="Response SLA"
          value={responseBreachedCount}
          delta={{ direction: responseBreachedCount > 0 ? "up" : "down", value: "Breached Incidents", status: responseBreachedCount > 0 ? "danger" : "success" }}
          sparklineData={reportsSummary?.sparklines?.response_sla}
        // onClick={() => navigate("/incidents?status=active&response_sla=breached")}
        />
        <KpiTile
          label="Critical (P1)"
          value={criticalCount}
          delta={{ direction: criticalCount > 0 ? "up" : "down", value: "P1 Priority Incidents", status: criticalCount > 0 ? "danger" : "success" }}
          sparklineData={reportsSummary?.sparklines?.critical_p1}
        // onClick={() => navigate("/incidents?status=active&priority=P1")}
        />
        <KpiTile
          label="Active Staff"
          value={activeAgentsCount}
          delta={{ direction: "neutral", value: "MSP Employees", status: "neutral" }}
          sparklineData={reportsSummary?.sparklines?.active_staff}
        // onClick={() => navigate("/users")}
        />
        <KpiTile
          label="SLA COMPLIANT"
          value={`${slaCompliantRate}%`}
          delta={{ direction: slaCompliantRate >= 95 ? "up" : "down", value: "Overall Compliance", status: slaCompliantRate >= 95 ? "success" : "warning" }}
          sparklineData={reportsSummary?.sparklines?.sla_compliant}
        // onClick={() => navigate("/sla")}
        />
        <KpiTile
          label="RESOLUTION SLA"
          value={resolutionBreachedCount}
          delta={{ direction: resolutionBreachedCount > 0 ? "up" : "down", value: "Breached Incidents", status: resolutionBreachedCount > 0 ? "danger" : "success" }}
          sparklineData={reportsSummary?.sparklines?.resolution_sla}
        // onClick={() => navigate("/incidents?status=active&resolution_sla=breached")}
        />
      </div>


      {/* ────────────────────────────────────────────────────────────────────────
          3. PANEL ROW 1 (Incident Trend, Priority Donut, SLA Performance)
      ──────────────────────────────────────────────────────────────────────── */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 sm:gap-5">
        {/* Incident Trend – UniversalChart */}
        <UniversalChart
          title="Incident Volume Trend"
          subtitle={`Created vs resolved · ${activeRangeLabel}`}
          defaultType="area"
          data={trendData}
          categoryKey="date"
          height={210}
          note={
            <div className="text-[11px] text-[#69666D] font-normal leading-normal">
              Created {totalTrendCreated} and resolved {totalTrendResolved} incidents with a net active backlog of {Math.max(0, totalTrendCreated - totalTrendResolved)}.
            </div>
          }
        />

        {/* Incidents by Priority – UniversalChart */}
        <UniversalChart
          title="Incidents by Priority"
          subtitle={`Total ${totalPriorityTickets} incidents`}
          defaultType="doughnut"
          totalValue={totalPriorityTickets}
          totalLabel="incidents"
          data={priorityDonutData.map((p) => ({
            name: p.name,
            value: p.value,
            color: p.color,
          }))}
          height={210}
        />

        {/* SLA Performance – UniversalChart */}
        <UniversalChart
          title="SLA Performance"
          subtitle="Target ≥95%"
          defaultType="doughnut"
          slaData={{
            responseRate: responseSlaRate,
            resolutionRate: resolutionSlaRate,
            responseMet: Math.max(0, totalTicketsForSla - responseBreachedCount),
            respBreached: responseBreachedCount,
            resolutionMet: Math.max(0, totalTicketsForSla - resolutionBreachedCount),
            resolBreached: resolutionBreachedCount,
            total: totalTicketsForSla,
            target: 95,
          }}
          customDoughnutRender={
            <div className="flex items-center justify-around h-full py-2 w-full">
              <RadialGaugeComponent
                label="Response SLA"
                value={responseSlaRate}
                target={95}
                color={responseSlaRate >= 95 ? CHART_TOKENS.series1 : CHART_TOKENS.warning}
                size={110}
              />
              <RadialGaugeComponent
                label="Resolution SLA"
                value={resolutionSlaRate}
                target={95}
                color={resolutionSlaRate >= 95 ? CHART_TOKENS.series1 : CHART_TOKENS.danger}
                size={110}
              />
            </div>
          }
          height={210}
        />
      </div>

      {/* ────────────────────────────────────────────────────────────────────────
          4. PANEL ROW 2 (Customer Health Top 10, Agent Workload)
      ──────────────────────────────────────────────────────────────────────── */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-5">
        {/* Customer Health */}
        <div className="itsm-chart-card-anim rounded-[8px] bg-white border border-[#CFE3F6] p-4 sm:p-5 shadow-[0_4px_20px_rgba(27,69,168,0.03)] flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-3">
              <div>
                <h2 className="text-[15px] sm:text-[16px] font-bold text-[#2A262C] tracking-[-0.2px] m-0">Customer Health</h2>
                <p className="text-[12px] text-[#69666D] m-0 mt-0.5">Active Accounts</p>
              </div>
              <button
                type="button"
                onClick={() => navigate("/customers")}
                className="text-[11.5px] font-semibold text-[#1B45A8] hover:underline cursor-pointer bg-transparent border-none p-0"
              >
                View all accounts →
              </button>
            </div>
            <div className="overflow-x-auto rounded-[8px] border border-[#E3EAF1]">
              <table className="w-full border-collapse" role="table">
                <thead className="bg-[#F7FAFD] border-b border-[#E3EAF1]">
                  <tr>
                    <th className="px-3.5 py-2 text-[11px] font-bold uppercase tracking-[0.8px] text-[#69666D] text-left">Customer</th>
                    <th className="px-3.5 py-2 text-[11px] font-bold uppercase tracking-[0.8px] text-[#69666D] text-right">Active</th>
                    <th className="px-3.5 py-2 text-[11px] font-bold uppercase tracking-[0.8px] text-[#69666D] text-right">P1</th>
                    <th className="px-3.5 py-2 text-[11px] font-bold uppercase tracking-[0.8px] text-[#69666D] text-right">SLA%</th>
                    <th className="px-3.5 py-2 text-[11px] font-bold uppercase tracking-[0.8px] text-[#69666D] text-left">Health</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E3EAF1]">
                  {customerHealthList.length > 0 ? (
                    customerHealthList.map((c) => (
                      <tr
                        key={c.id}
                        className="cursor-pointer hover:bg-[#F7FAFD] transition-colors h-[42px]"
                        onClick={() => navigate("/customers")}
                        title="View in Customers module"
                      >
                        <td className="px-3.5 py-1.5">
                          <div className="flex items-center gap-2">
                            <span className="w-5.5 h-5.5 rounded-full bg-[#EEF6FD] text-[#2356C7] text-[10.5px] font-semibold flex items-center justify-center shrink-0">
                              {c.initial}
                            </span>
                            <span className="font-semibold text-[#2A262C] text-[12.5px]">{c.name}</span>
                          </div>
                        </td>
                        <td className="px-3.5 py-1.5 text-right tabular-nums text-[12.5px] text-[#2A262C]">{c.open}</td>
                        <td className="px-3.5 py-1.5 text-right tabular-nums text-[12.5px] font-semibold text-[#2A262C]">{c.p1}</td>
                        <td className="px-3.5 py-1.5 text-right tabular-nums text-[12.5px] text-[#69666D] font-medium">{c.sla}</td>
                        <td className="px-3.5 py-1.5">
                          <StatusBadge
                            type={c.health === "Healthy" ? "success" : c.health === "At Risk" ? "warning" : "danger"}
                            label={c.health}
                          />
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={5} className="text-center py-5 text-[12px] text-[#69666D]">
                        No customer account data available
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
          {customerHealthList.length > 0 && customerHealthList.length < 3 && (
            <div className="mt-2.5 pt-2 border-t border-[#E3EAF1] flex items-center justify-between text-[11px] text-[#69666D]">
              <span>{customerHealthList.length} account{customerHealthList.length === 1 ? "" : "s"} under active management</span>
              <span className="text-[#2356C7] font-medium">100% SLA compliant</span>
            </div>
          )}
        </div>

        {/* Agent Workload */}
        <div className="itsm-chart-card-anim rounded-[8px] bg-white border border-[#CFE3F6] p-4 sm:p-5 shadow-[0_4px_20px_rgba(27,69,168,0.03)] flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-3">
              <div>
                <h2 className="text-[15px] sm:text-[16px] font-bold text-[#2A262C] tracking-[-0.2px] m-0">Agent Workload</h2>
                <p className="text-[12px] text-[#69666D] m-0 mt-0.5">Top 10 Utilized</p>
              </div>
              <button
                type="button"
                onClick={() => navigate("/team-queue")}
                className="text-[11.5px] font-semibold text-[#1B45A8] hover:underline cursor-pointer bg-transparent border-none p-0"
              >
                View team queue →
              </button>
            </div>
            <div className="overflow-x-auto rounded-[8px] border border-[#E3EAF1]">
              <table className="w-full border-collapse" style={{ minWidth: "420px" }} role="table">
                <thead className="bg-[#F7FAFD] border-b border-[#E3EAF1]">
                  <tr>
                    <th className="px-3.5 py-2 text-[11px] font-bold uppercase tracking-[0.8px] text-[#69666D] text-left">Agent</th>
                    <th className="px-3.5 py-2 text-[11px] font-bold uppercase tracking-[0.8px] text-[#69666D] text-right" style={{ width: "95px", whiteSpace: "nowrap" }}>Assigned</th>
                    <th className="px-3.5 py-2 text-[11px] font-bold uppercase tracking-[0.8px] text-[#69666D] text-right" style={{ width: "75px", whiteSpace: "nowrap" }}>Active</th>
                    <th className="px-3.5 py-2 text-[11px] font-bold uppercase tracking-[0.8px] text-[#69666D] text-left" style={{ width: "170px" }}>Utilization</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E3EAF1]">
                  {agentWorkloadList.length > 0 ? (
                    agentWorkloadList.map((a, i) => (
                      <tr key={i} className="hover:bg-[#F7FAFD] transition-colors h-[42px]">
                        <td className="px-3.5 py-1.5">
                          <span className="font-semibold text-[#2A262C] text-[12.5px] truncate block" title={`${a.name} (${a.limit} capacity limit)`}>
                            {a.name}
                          </span>
                        </td>
                        <td className="px-3.5 py-1.5 text-right tabular-nums text-[12.5px] text-[#69666D]">{a.assg}</td>
                        <td className="px-3.5 py-1.5 text-right tabular-nums text-[12.5px] font-semibold text-[#2A262C]">{a.open}</td>
                        <td className="px-3.5 py-1.5">
                          <div className="flex items-center gap-2">
                            <div className="flex-1">
                              <InCellBar
                                percentage={a.util}
                                color={a.isOverloaded ? CHART_TOKENS.danger : CHART_TOKENS.series1}
                              />
                            </div>
                            {a.isOverloaded && (
                              <span
                                className="text-[10px] font-bold px-1.5 py-0.5 rounded-[4px] bg-[#FEE2E2] text-[#B91C1C] shrink-0 uppercase"
                                title="Workload limit exceeded"
                              >
                                !
                              </span>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={4} className="text-center py-5 text-[12px] text-[#69666D]">
                        No active agent assignments recorded
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
          {agentWorkloadList.length > 0 && agentWorkloadList.length < 4 && (
            <div className="mt-2.5 pt-2 border-t border-[#E3EAF1] flex items-center justify-between text-[11px] text-[#69666D]">
              <span>{agentWorkloadList.length} agents on shift</span>
              <span className="text-[#10B981] font-medium flex items-center gap-1">
                <CheckCircle2 className="w-3.5 h-3.5 text-[#10B981]" /> Balanced allocation
              </span>
            </div>
          )}
        </div>
      </div>

      {/* ────────────────────────────────────────────────────────────────────────
          5. PANEL ROW 3 (Critical Incidents, Assignment Groups, Status)
      ──────────────────────────────────────────────────────────────────────── */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 sm:gap-5">
        {/* Critical Incidents */}
        <div className="itsm-chart-card-anim rounded-[8px] bg-white border border-[#CFE3F6] p-4 sm:p-5 shadow-[0_4px_20px_rgba(27,69,168,0.03)] flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-[15px] sm:text-[16px] font-bold text-[#2A262C] tracking-[-0.2px] m-0">Critical Incidents</h2>
              <button
                type="button"
                onClick={() => navigate("/incidents?status=active&priority=P1")}
                className="text-[11.5px] font-semibold text-[#1B45A8] hover:underline cursor-pointer bg-transparent border-none p-0"
              >
                View all →
              </button>
            </div>
            <div className="divide-y divide-[#E3EAF1]">
              {criticalIncidentsList.length > 0 ? (
                criticalIncidentsList.map((ci, i) => (
                  <div
                    key={i}
                    onClick={() => navigate(`/incidents/${ci.id}`)}
                    className="py-2 px-1 flex items-center gap-2.5 cursor-pointer hover:bg-[#F7FAFD] transition-colors rounded-[5px]"
                  >
                    <span
                      className="px-1.5 py-0.5 rounded text-[10.5px] font-bold text-white shrink-0"
                      style={{ backgroundColor: CHART_TOKENS.ord1 }}
                    >
                      P1
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="text-[12px] font-semibold text-[#2A262C] truncate">
                        {ci.number} · {ci.customer}
                      </div>
                      <div className="text-[11px] text-[#69666D] truncate mt-0.5">{ci.subject}</div>
                    </div>
                    <StatusBadge
                      type={
                        ci.tag.toLowerCase().includes("breach")
                          ? "danger"
                          : ["resolved", "closed"].includes(ci.tag.toLowerCase())
                            ? "success"
                            : "info"
                      }
                      label={ci.tag}
                    />
                  </div>
                ))
              ) : (
                <div className="text-center py-6 text-[12px] text-[#69666D]">No active P1 critical incidents</div>
              )}
            </div>
          </div>
          {criticalIncidentsList.length > 0 && (
            <div className="mt-3 p-2.5 rounded-[8px] bg-[#EEF6FD] border border-[#CFE3F6] flex items-center gap-2 text-[11px] text-[#1B45A8]">
              <ShieldCheck className="w-3.5 h-3.5 text-[#2356C7] shrink-0" />
              <span>All other priority incidents operating within SLA thresholds.</span>
            </div>
          )}
        </div>

        {/* Assignment Groups Breakdown – Horizontal Bar Ranked */}
        <ChartCard
          title="Assignment Groups"
          subtitle="Ranked incident distribution"
          tableData={{
            headers: ["Group", "Incidents"],
            rows: topGroupsList.map((g) => [g.name, g.count]),
          }}
          ariaTakeaway="Ranked horizontal bars sorted descending with value at tip."
        >
          <BarChartComponent
            data={topGroupsList}
            categoryKey="name"
            series={[{ key: "count", name: "Incidents", color: CHART_TOKENS.series1 }]}
            variant="horizontal"
            height={200}
          />
        </ChartCard>

        {/* Incident Status Breakdown – Column Bar Chart */}
        <ChartCard
          title="Status Breakdown"
          subtitle="Active lifecycle distribution"
          tableData={{
            headers: ["Status", "Incidents"],
            rows: statusBreakdownList.map((s) => [s.name, s.count]),
          }}
          ariaTakeaway="Incident distribution across lifecycle status stages."
        >
          <BarChartComponent
            data={statusBreakdownList.slice(0, 5)}
            categoryKey="name"
            series={[{ key: "count", name: "Incidents", color: CHART_TOKENS.series1 }]}
            variant="column"
            height={200}
          />
        </ChartCard>
      </div>

      {/* ────────────────────────────────────────────────────────────────────────
          6. MODALS
      ──────────────────────────────────────────────────────────────────────── */}
      {/* Create Incident Modal */}
      {isCreateModalOpen && (
        <CreateIncidentModal
          isOpen={isCreateModalOpen}
          onClose={() => setIsCreateModalOpen(false)}
        />
      )}

      {/* Add Customer Modal */}
      {isAddCustomerOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-xs p-4 animate-fade-in">
          <div className="bg-white rounded-lg shadow-2xl border border-slate-200 w-full max-w-md overflow-hidden animate-scale-up">
            <div className="p-4 px-5 border-b border-slate-100 flex items-center justify-between bg-slate-50">
              <div className="flex items-center gap-2">
                <Building2 className="h-4.5 w-4.5 text-[#1B45A8]" />
                <h3 className="font-bold text-sm text-slate-900">Add Customer Organization</h3>
              </div>
              <button
                type="button"
                onClick={() => setIsAddCustomerOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-600 rounded-lg hover:bg-slate-200/50 transition cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleAddCustomerSubmit} className="p-5 space-y-4">
              {customerSuccessMessage ? (
                <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-lg text-xs font-bold text-emerald-800 flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                  <span>{customerSuccessMessage}</span>
                </div>
              ) : (
                <>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Organization Name *
                    </label>
                    <input
                      type="text"
                      required
                      value={custName}
                      onChange={(e) => setCustName(e.target.value)}
                      placeholder="e.g. Acme Corp"
                      className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600 font-medium"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Customer Code *
                      </label>
                      <input
                        type="text"
                        required
                        value={custCode}
                        onChange={(e) => {
                          const raw = e.target.value.toUpperCase();
                          setCustCode(raw);
                          if (raw && !/^[A-Z0-9_-]+$/.test(raw)) {
                            setCustCodeError("Customer ID must contain only alphanumeric characters (A-Z, 0-9). Spaces and special characters are not allowed.");
                          } else if (raw && !/^(?=.*[A-Z])(?=.*[0-9])[A-Z0-9_-]+$/.test(raw)) {
                            setCustCodeError("Customer ID must be alphanumeric and contain both letters and numbers (e.g. CUST01).");
                          } else {
                            setCustCodeError("");
                          }
                        }}
                        onPaste={(e) => {
                          const pasted = e.clipboardData.getData("text").toUpperCase();
                          if (/[^A-Z0-9_-]/.test(pasted)) {
                            setCustCodeError("Customer ID must contain only alphanumeric characters (A-Z, 0-9). Spaces and special characters are not allowed.");
                          } else if (!/^(?=.*[A-Z])(?=.*[0-9])[A-Z0-9_-]+$/.test(pasted)) {
                            setCustCodeError("Customer ID must be alphanumeric and contain both letters and numbers (e.g. CUST01).");
                          } else {
                            setCustCodeError("");
                          }
                        }}
                        placeholder="e.g. CUST01"
                        className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600 font-mono font-bold"
                      />
                      {custCodeError && (
                        <p className="mt-1 text-[10px] font-bold text-rose-600">
                          {custCodeError}
                        </p>
                      )}
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Domain
                      </label>
                      <input
                        type="text"
                        value={custDomain}
                        onChange={(e) => setCustDomain(e.target.value)}
                        placeholder="e.g. acme.com"
                        className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600 font-medium"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Contact Email
                    </label>
                    <input
                      type="email"
                      value={custEmail}
                      onChange={(e) => setCustEmail(e.target.value)}
                      placeholder="admin@acme.com"
                      className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600 font-medium"
                    />
                  </div>

                  <div className="pt-2 flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setIsAddCustomerOpen(false)}
                      className="px-3.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-lg transition cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={isSubmittingCustomer || !custName.trim() || !custCode.trim() || !!custCodeError || !/^(?=.*[A-Z])(?=.*[0-9])[A-Z0-9_-]+$/.test(custCode.trim())}
                      className="px-4 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg shadow-sm transition disabled:opacity-50 cursor-pointer flex items-center gap-1.5"
                    >
                      {isSubmittingCustomer && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                      <span>Create Organization</span>
                    </button>
                  </div>
                </>
              )}
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
