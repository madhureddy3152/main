import * as XLSX from "xlsx";
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import type { ReportsFilterState } from "../hooks/useReports";
import { useAuthStore } from "../store/authStore";


export function getCustomerEscalatedMetrics(data: any) {
  const authUser = useAuthStore.getState().user;
  const isMspSide = !authUser?.customer_id;
  if (!isMspSide) return null;

  const mData = data?.monthlyData || (data?.selected_month ? data : undefined);
  const sm = mData?.selected_month || (mData?.months_summary && mData.months_summary[mData.months_summary.length - 1]);
  const custMetrics = sm?.customer_escalated;

  const mspName = (authUser?.msp_name || "").trim().toLowerCase();
  const fallbackItems = Array.isArray(mData?.table?.items) ? mData.table.items.filter((item: any) => {
    const c = (item.customer || "").trim().toLowerCase();
    const isMspSelf = mspName ? c.includes(mspName) : (c.includes("xevyte") || c.includes("internal"));
    const isCust = c && c !== "-" && c !== "null" && c !== "none" && c !== "internal" && !c.includes("internal") && !isMspSelf;
    return isCust || String(item.assigned_group || "").toLowerCase().includes("msp") || item.status === "Pending MSP";
  }) : [];

  const total = custMetrics?.total_incidents ?? (fallbackItems.length > 0 ? fallbackItems.length : (mData?.table?.total ?? 0));
  const resolvedCurrent = custMetrics?.resolved_current_month ?? fallbackItems.filter((i: any) => i.status === "Resolved" || i.status === "Closed").length;
  const lastMonthUnresolved = custMetrics?.last_month_unresolved ?? fallbackItems.filter((i: any) => i.status !== "Resolved" && i.status !== "Closed").length;
  const slaBreached = custMetrics?.sla_breached ?? fallbackItems.filter((i: any) => i.resolution_breached || Boolean(i.sla_breached_at)).length;

  return {
    isMspSide,
    total,
    resolvedCurrent,
    lastMonthUnresolved,
    slaBreached,
    monthLabel: sm?.month_label || "Current Month",
  };
}

export function renderCustomerEscalationsPdfTable(doc: any, data: any, startY: number, pageHeight: number): number {
  const custM = getCustomerEscalatedMetrics(data);
  if (!custM) return startY;

  let currentY = startY;
  if (currentY + 40 > pageHeight - 15) {
    doc.addPage();
    currentY = 20;
  }

  doc.setFillColor(30, 58, 138);
  doc.rect(12, currentY, 2.5, 7, "F");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.5);
  doc.setTextColor(30, 41, 59);
  doc.text(`Customer Escalations to MSP — Monthly Lifecycle (${custM.monthLabel})`, 17, currentY + 5.2);
  currentY += 8.5;

  autoTable(doc, {
    head: [["Metric", "Total Count", "Status / Scope", "Operational Description"]],
    body: [
      ["Customer Incidents", String(custM.total), "Active Inflow", "Customer escalated to MSP"],
      ["Customer Resolved (Current Month)", String(custM.resolvedCurrent), "Resolved", `Resolved by MSP in ${custM.monthLabel}`],
      ["Customer Last Month Unresolved", String(custM.lastMonthUnresolved), "Pending", "Prior month pending & carried forward"],
      ["Customer SLA Breached", String(custM.slaBreached), "Breached", "Customer escalated SLA breaches"],
    ],
    startY: currentY,
    theme: "grid",
    styles: { fontSize: 7, cellPadding: 1.8, lineColor: [226, 232, 240], lineWidth: 0.15, halign: "center", valign: "middle" },
    headStyles: { fillColor: [23, 63, 138], textColor: 255, fontSize: 7.5, fontStyle: "bold", halign: "center", valign: "middle" },
    columnStyles: {
      0: { cellWidth: 55, fontStyle: "bold", textColor: [71, 85, 105], halign: "center", valign: "middle" },
      1: { cellWidth: 35, fontStyle: "bold", textColor: [23, 63, 138], halign: "center", valign: "middle" },
      2: { cellWidth: 45, fontStyle: "bold", halign: "center", valign: "middle" },
      3: { cellWidth: "auto", halign: "center", valign: "middle" },
    },
    margin: { left: 12, right: 12 },
  });

  return (doc as any).lastAutoTable.finalY + 6;
}

export function getEmployeeProfile(data: any) {
  const authUser = useAuthStore.getState().user;
  const emp = data?.current_user_profile || {};
  const name = emp.name || authUser?.full_name || authUser?.email?.split("@")[0] || "Support Staff";
  const employeeId = emp.employee_id && emp.employee_id !== "-" ? emp.employee_id : (authUser?.employee_id || "-");
  const email = emp.email && emp.email !== "-" ? emp.email : (authUser?.email || "-");
  const role = emp.role || (authUser?.role ? authUser.role.replace(/_/g, " ").toUpperCase() : "Support Agent");
  const assignmentGroup = emp.assignment_group && emp.assignment_group !== "General" ? emp.assignment_group : (authUser?.assignment_group || authUser?.group_name || "General");
  const department = emp.department && emp.department !== "-" ? emp.department : (authUser?.customer_name || authUser?.msp_name || "IT Services");
  return { name, employeeId, email, role, assignmentGroup, department };
}

export function getTabFriendlyName(tab: string): string {
  const map: Record<string, string> = {
    overview: "Overview",
    monthly: "Monthly Incident & SLA Lifecycle",
    incidents: "Incidents",
    sla: "SLA Performance",
    assignment_groups: "Assignment Groups",
    agents: "Agent Performance",
    customers: "Customer Analytics",
    categories: "Categories & Classification",
    resolution: "Resolution Analytics",
    reopened: "Reopened Incidents",
  };
  return map[tab] || tab.toUpperCase();
}

export function formatReportDate(d: any): string {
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
    const yyyy = dt.getFullYear();
    const mm = String(dt.getMonth() + 1).padStart(2, "0");
    const dd = String(dt.getDate()).padStart(2, "0");
    const hh = String(dt.getHours()).padStart(2, "0");
    const min = String(dt.getMinutes()).padStart(2, "0");
    return `${yyyy}-${mm}-${dd} ${hh}:${min}`;
  } catch {
    return "-";
  }
}

/**
 * Extracts flattened table rows and columns suitable for Excel & PDF export
 * based on whichever tab is active.
 */
function extractTabExportData(tab: string, data: any): { headers: string[]; rows: any[][] } {
  if (!data) return { headers: [], rows: [] };

  switch (tab) {
    case "overview": {
      const headers = ["Metric", "Value"];
      const rows = [
        ["Total Incidents", data.total_incidents ?? 0],
        ["Active Incidents", data.open_incidents ?? 0],
        ["In Progress", data.in_progress ?? 0],
        ["On Hold", data.on_hold ?? 0],
        ["Resolved", data.resolved ?? 0],
        ["Closed", data.closed ?? 0],
        ["SLA Compliance Rate", `${data.sla_compliance_rate ?? 0}%`],
        ["Avg Resolution Time", data.avg_resolution_formatted || `${data.avg_resolution_hours ?? 0}h`],
      ];
      return { headers, rows };
    }

    case "monthly": {
      const headers = [
        "Incident #",
        "Title",
        "Customer",
        "Status",
        "Priority",
        "Created Date",
        "SLA Due Date",
        "SLA Breached Date",
        "Resolved Date",
        "Assigned Group",
        "Assigned Agent"
      ];
      const items = data.table?.items || [];
      const rows = items.map((t: any) => [
        t.ticket_number || "-",
        t.title || "-",
        t.customer || "-",
        t.status || "-",
        t.priority || "-",
        formatReportDate(t.created_at),
        formatReportDate(t.sla_due_at),
        formatReportDate(t.sla_breached_at),
        formatReportDate(t.resolved_at),
        t.assigned_group || "-",
        t.agent_name || "-"
      ]);
      return { headers, rows };
    }

    case "incidents": {
      const headers = [
        "Incident #",
        "Title",
        "Customer",
        "Priority",
        "Status",
        "Assignment Group",
        "Assigned Agent",
        "Created Date",
        "Resolved Date",
        "Response SLA",
        "Resolution SLA",
      ];
      const items = data.table?.items || [];
      const rows = items.map((t: any) => [
        t.ticket_number || "-",
        t.title || "-",
        t.customer || "-",
        t.priority || "-",
        t.status || "-",
        t.assignment_group || "Unassigned",
        t.assigned_agent || "Unassigned",
        formatReportDate(t.created_date),
        formatReportDate(t.resolved_date),
        t.response_sla || t.sla_status || "Met",
        t.resolution_sla || t.sla_status || "Met",
      ]);
      return { headers, rows };
    }

    case "sla": {
      const headers = [
        "Assignment Group",
        "Total Incidents",
        "SLA Met",
        "SLA Breached",
        "Compliance %",
        "Avg Response Time",
        "Avg Resolution Time",
      ];
      const items = data.table || [];
      const rows = items.map((r: any) => [
        r.assignment_group || "Unassigned",
        r.total_incidents ?? 0,
        r.sla_met ?? 0,
        r.sla_breached ?? 0,
        r.compliance_rate != null ? `${r.compliance_rate}%` : "N/A",
        r.avg_response_time || "-",
        r.avg_resolution_time || "-",
      ]);
      return { headers, rows };
    }

    case "assignment_groups": {
      const headers = [
        "Assignment Group",
        "Manager",
        "Group Agents",
        "Agent Count",
        "Prev Month Incidents",
        "Curr Month Incidents",
        "Total Incidents",
        "New",
        "In Progress",
        "On Hold",
        "Resolved",
        "SLA Met",
        "SLA Breached",
        "Compliance %",
        "Avg Response",
        "Avg Resolution",
      ];
      const items = data.table || [];
      const rows = items.map((r: any) => [
        r.assignment_group || "Unassigned",
        r.manager_name || "Unassigned",
        r.agent_names || "No agents",
        r.agent_count ?? (Array.isArray(r.agents) ? r.agents.length : 0),
        r.previous_month_count ?? 0,
        r.current_month_count ?? 0,
        r.total_incidents ?? 0,
        r.open ?? 0,
        r.in_progress ?? 0,
        r.on_hold ?? 0,
        r.resolved ?? 0,
        r.sla_met ?? Math.max(0, (r.total_incidents ?? 0) - (r.sla_breached || 0)),
        r.sla_breached ?? 0,
        r.compliance_rate != null ? `${r.compliance_rate}%` : "N/A",
        r.avg_response_time || "-",
        r.avg_resolution_time || "-",
      ]);
      return { headers, rows };
    }

    case "agents": {
      const headers = [
        "Agent Name",
        "Employee ID",
        "Email ID",
        "Assignment Group",
        "Assigned",
        "Active",
        "Resolved",
        "SLA Met",
        "SLA Breached",
        "SLA Compliance",
        "Avg Response",
        "Avg Resolution",
        "Reopened",
        "Current Workload",
      ];
      const items = data.table || [];
      const rows = items.map((r: any) => [
        r.agent || "-",
        r.employee_id || "-",
        r.email || "-",
        r.assignment_group || "General",
        r.assigned ?? 0,
        r.open ?? r.in_progress ?? 0,
        r.resolved ?? 0,
        r.sla_met ?? Math.max(0, (r.assigned ?? 0) - (r.sla_breached || 0)),
        r.sla_breached ?? 0,
        `${r.compliance_rate ?? 0}%`,
        r.avg_response_time || "-",
        r.avg_resolution_time || "-",
        r.reopened ?? 0,
        r.current_workload ?? r.open ?? 0,
      ]);
      return { headers, rows };
    }

    case "customers": {
      const headers = [
        "Customer",
        "Total Incidents",
        "Active",
        "Resolved",
        "SLA Compliance",
        "SLA Breached",
        "Avg Resolution",
        "P1/P2 Incidents",
      ];
      const items = data.table || [];
      const rows = items.map((r: any) => [
        r.customer || "-",
        r.total_incidents ?? 0,
        r.open ?? 0,
        r.resolved ?? 0,
        r.compliance_rate != null ? `${r.compliance_rate}%` : "N/A",
        r.sla_breached ?? 0,
        r.avg_resolution_time || "-",
        r.p1_p2_incidents ?? 0,
      ]);
      return { headers, rows };
    }

    case "categories": {
      const headers = [
        "Category",
        "Subcategory",
        "Total Incidents",
        "Active",
        "Resolved",
        "SLA Compliance",
        "Avg Resolution Time",
      ];
      const items = data.table || [];
      const rows = items.map((r: any) => [
        r.category || "-",
        r.subcategory || "-",
        r.total_incidents ?? 0,
        r.open ?? 0,
        r.resolved ?? 0,
        r.compliance_rate != null ? `${r.compliance_rate}%` : "N/A",
        r.avg_resolution_time || "-",
      ]);
      return { headers, rows };
    }

    case "resolution": {
      const headers = [
        "Assignment Group",
        "Resolved",
        "Avg Resolution Time",
        "Median Resolution Time",
        "SLA Compliance",
      ];
      const items = data.table || [];
      const rows = items.map((r: any) => [
        r.assignment_group || "Unassigned",
        r.resolved ?? 0,
        r.avg_resolution_time || "-",
        r.median_resolution_time || "-",
        r.compliance_rate != null ? `${r.compliance_rate}%` : "N/A",
      ]);
      return { headers, rows };
    }

    case "reopened": {
      const headers = [
        "Incident #",
        "Title",
        "Customer",
        "Priority",
        "Assignment Group",
        "Agent",
        "Resolved Date",
        "Reopened Date",
        "Reopen Count",
      ];
      const items = data.table?.items || [];
      const rows = items.map((r: any) => [
        r.ticket_number || "-",
        r.title || "-",
        r.customer || "-",
        r.priority || "-",
        r.assignment_group || "Unassigned",
        r.agent || "Unassigned",
        formatReportDate(r.resolved_at),
        formatReportDate(r.reopened_date),
        r.reopen_count ?? 0,
      ]);
      return { headers, rows };
    }

    default:
      return { headers: [], rows: [] };
  }
}

function formatBreachRows(items: any[]): any[][] {
  if (!Array.isArray(items) || items.length === 0) {
    return [["..."]];
  }
  return items.map((t: any) => [
    t.ticket_number || "-",
    t.title || "-",
    t.customer || "-",
    t.priority || "-",
    t.status || "-",
    formatReportDate(t.created_at || t.created_date),
    formatReportDate(t.sla_due_at || t.resolution_sla_due),
    formatReportDate(t.sla_breached_at),
    t.assigned_group || t.assignment_group || "Unassigned",
    t.agent_name || t.assigned_agent || "Unassigned",
  ]);
}

function formatResolvedBreachRows(items: any[]): any[][] {
  if (!Array.isArray(items) || items.length === 0) {
    return [["..."]];
  }
  return items.map((t: any) => [
    t.ticket_number || "-",
    t.title || "-",
    t.customer || "-",
    t.priority || "-",
    t.status || "-",
    formatReportDate(t.created_at || t.created_date),
    formatReportDate(t.sla_breached_at),
    formatReportDate(t.resolved_at || t.resolved_date),
    t.assigned_group || t.assignment_group || "Unassigned",
    t.agent_name || t.assigned_agent || "Unassigned",
  ]);
}

function formatResolvedRows(items: any[]): any[][] {
  if (!Array.isArray(items) || items.length === 0) {
    return [["..."]];
  }
  return items.map((t: any) => [
    t.ticket_number || "-",
    t.title || "-",
    t.customer || "-",
    t.priority || "-",
    t.status || "-",
    formatReportDate(t.created_at || t.created_date),
    formatReportDate(t.sla_due_at || t.resolution_sla_due),
    formatReportDate(t.sla_breached_at),
    formatReportDate(t.resolved_at || t.resolved_date),
    t.assigned_group || t.assignment_group || "Unassigned",
    t.agent_name || t.assigned_agent || "Unassigned",
  ]);
}

function formatPriorBreachedUnresolvedRows(items: any[]): any[][] {
  if (!Array.isArray(items) || items.length === 0) {
    return [["..."]];
  }
  return items.map((t: any) => [
    t.ticket_number || "-",
    t.title || "-",
    t.customer || "-",
    t.priority || "-",
    t.status || "-",
    formatReportDate(t.created_at || t.created_date),
    formatReportDate(t.sla_due_at || t.resolution_sla_due),
    formatReportDate(t.sla_breached_at),
    t.assigned_group || t.assignment_group || "Unassigned",
    t.agent_name || t.assigned_agent || "Unassigned",
  ]);
}

function formatStandardIncidentRows(items: any[]): any[][] {
  if (!Array.isArray(items) || items.length === 0) {
    return [["..."]];
  }
  return items.map((t: any) => [
    t.ticket_number || "-",
    t.title || "-",
    t.customer || "-",
    t.priority || "-",
    t.status || "-",
    formatReportDate(t.created_at || t.created_date),
    formatReportDate(t.sla_due_at || t.resolution_sla_due),
    formatReportDate(t.sla_breached_at),
    t.assigned_group || t.assignment_group || "Unassigned",
    t.agent_name || t.assigned_agent || "Unassigned",
  ]);
}

/**
 * EXPORT TO EXCEL (.xlsx)
 */
export function exportReportToExcel(tab: string, data: any, filters: ReportsFilterState) {
  const tabName = getTabFriendlyName(tab);
  const now = new Date();
  const dateStr = now.toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const filename = `${tabName.replace(/\s+/g, "_")}_Report_${dateStr}.xlsx`;

  const wb = XLSX.utils.book_new();

  // Sheet 1: Filter Metadata, Employee Profile & Summary
  const emp = getEmployeeProfile(data);
  const filterRows = [
    ["Report Name", `${tabName} Report`],
    ["Generated At", now.toLocaleString()],
    [],
    ["--- EMPLOYEE DETAILS ---", ""],
    ["Employee Name", emp.name],
    ["Employee ID", emp.employeeId],
    ["Email Address", emp.email],
    ["Role", emp.role],
    ["Assignment Group", emp.assignmentGroup],
    ["Department / Scope", emp.department],
    [],
    ["--- ACTIVE FILTERS ---", ""],
    ["Date Range Filter", filters.date_range || "All Time"],
    ["Customer Filter", filters.customer_id || "All Customers"],
    ["Group Filter", filters.group || "All Groups"],
    ["Agent Filter", filters.agent_id || "All Agents"],
    ["Priority Filter", filters.priority || "All Priorities"],
    ["Category Filter", filters.category || "All Categories"],
    ["Status Filter", filters.status || "All Statuses"],
    [],
  ];

  // Add KPI summary values to Sheet 1 if available
  if (data) {
    filterRows.push(["--- KEY PERFORMANCE INDICATORS ---", ""]);
    if (tab === "agents" && Array.isArray(data.table)) {
      const totAssigned = data.table.reduce((s: number, r: any) => s + (r.assigned || 0), 0);
      const totInProgress = data.table.reduce((s: number, r: any) => s + (r.in_progress ?? r.open ?? 0), 0);
      const totResolved = data.table.reduce((s: number, r: any) => s + (r.resolved || 0), 0);
      const totMet = data.table.reduce((s: number, r: any) => s + (r.sla_met ?? Math.max(0, (r.assigned || 0) - (r.sla_breached || 0))), 0);
      const totBreached = data.table.reduce((s: number, r: any) => s + (r.sla_breached || 0), 0);
      const overallSla = totAssigned > 0 ? ((totMet / totAssigned) * 100).toFixed(1) : "100.0";
      filterRows.push(["Total Assigned", totAssigned]);
      filterRows.push(["In Progress", totInProgress]);
      filterRows.push(["Resolved", totResolved]);
      filterRows.push(["SLA Met", totMet]);
      filterRows.push(["SLA Breached", totBreached]);
      filterRows.push(["SLA Compliance Rate", `${overallSla}%`]);
    } else if (tab === "assignment_groups") {
      const tot = data.total_assigned ?? (Array.isArray(data.table) ? data.table.reduce((s: number, r: any) => s + (r.total_incidents || 0), 0) : 0);
      const inProg = Array.isArray(data.table) ? data.table.reduce((s: number, r: any) => s + (r.in_progress || 0), 0) : 0;
      const res = data.resolved ?? (Array.isArray(data.table) ? data.table.reduce((s: number, r: any) => s + (r.resolved || 0), 0) : 0);
      const met = Array.isArray(data.table) ? data.table.reduce((s: number, r: any) => s + (r.sla_met ?? Math.max(0, (r.total_incidents || 0) - (r.sla_breached || 0))), 0) : 0;
      const breached = Array.isArray(data.table) ? data.table.reduce((s: number, r: any) => s + (r.sla_breached || 0), 0) : 0;
      const overallSla = tot > 0 ? ((met / tot) * 100).toFixed(1) : "100.0";
      filterRows.push(["Total Incidents", tot]);
      filterRows.push(["In Progress", inProg]);
      filterRows.push(["Resolved", res]);
      filterRows.push(["SLA Met", met]);
      filterRows.push(["SLA Breached", breached]);
      filterRows.push(["SLA Compliance Rate", `${overallSla}%`]);
    } else if (tab === "monthly" && data?.selected_month) {
      const sm = data.selected_month;
      filterRows.push(["Selected Month", sm.month_label || sm.month_str]);
      filterRows.push(["Total Incidents Raised", sm.raised ?? 0]);
      filterRows.push(["Total Incidents Resolved", sm.resolved ?? 0]);
      filterRows.push(["New SLA Breaches", sm.new_breaches ?? 0]);
      filterRows.push(["Previous Month Breached Resolved", sm.prev_breached_resolved ?? 0]);
      filterRows.push(["Pending at Month-End", sm.pending ?? 0]);
    } else {
      if (data.total_incidents !== undefined) filterRows.push(["Total Incidents", data.total_incidents]);
      if (data.open_incidents !== undefined) filterRows.push(["Active Incidents", data.open_incidents]);
      if (data.open !== undefined) filterRows.push(["Active Incidents", data.open]);
      if (data.resolved !== undefined) filterRows.push(["Resolved", data.resolved]);
      if (data.closed !== undefined) filterRows.push(["Closed", data.closed]);
      if (data.sla_compliance_rate !== undefined) filterRows.push(["SLA Compliance Rate", `${data.sla_compliance_rate}%`]);
      if (data.compliance_rate !== undefined) filterRows.push(["SLA Compliance Rate", `${data.compliance_rate}%`]);
      if (data.avg_resolution_formatted !== undefined) filterRows.push(["Avg Resolution Time", data.avg_resolution_formatted]);
      if (data.avg_resolution_time !== undefined) filterRows.push(["Avg Resolution Time", data.avg_resolution_time]);
      if (data.median_resolution_time !== undefined) filterRows.push(["Median Resolution Time", data.median_resolution_time]);
      if (data.total_reopened !== undefined) filterRows.push(["Total Reopened", data.total_reopened]);
      if (data.reopen_percentage !== undefined) filterRows.push(["Reopen Rate", `${data.reopen_percentage}%`]);

      const monthlyData = data.monthlyData || (tab === "monthly" ? data : undefined);
      const sm = monthlyData?.selected_month;
      if (sm) {
        filterRows.push(["--- MONTHLY LIFECYCLE SUMMARY ---", ""]);
        filterRows.push(["Selected Month", sm.month_label || sm.month_str]);
        filterRows.push(["Total Incidents Raised", sm.raised ?? 0]);
        filterRows.push(["Total Incidents Resolved", sm.resolved ?? 0]);
        filterRows.push(["New SLA Breaches", sm.new_breaches ?? 0]);
        filterRows.push(["Previous Month Breached Resolved", sm.prev_breached_resolved ?? 0]);
        filterRows.push(["Pending at Month-End", sm.pending ?? 0]);
      }

      const custM = getCustomerEscalatedMetrics(data);
      if (custM) {
        filterRows.push(["--- CUSTOMER ESCALATIONS TO MSP ---", ""]);
        filterRows.push(["Customer Incidents (Escalated to MSP)", custM.total]);
        filterRows.push(["Customer Resolved (Current Month)", custM.resolvedCurrent]);
        filterRows.push(["Customer Last Month Unresolved", custM.lastMonthUnresolved]);
        filterRows.push(["Customer SLA Breached", custM.slaBreached]);
      }
    }
  }

  const metaWs = XLSX.utils.aoa_to_sheet(filterRows);
  XLSX.utils.book_append_sheet(wb, metaWs, "Report Summary");

  const custMExcel = getCustomerEscalatedMetrics(data);
  if (custMExcel) {
    const custWs = XLSX.utils.aoa_to_sheet([
      ["Customer Escalations to MSP — Monthly Lifecycle", ""],
      ["Period", custMExcel.monthLabel],
      [],
      ["Metric", "Total Count", "Status / Scope", "Operational Description"],
      ["Customer Incidents", custMExcel.total, "Active Inflow", "Customer escalated to MSP"],
      ["Customer Resolved (Current Month)", custMExcel.resolvedCurrent, "Resolved", `Resolved by MSP in ${custMExcel.monthLabel}`],
      ["Customer Last Month Unresolved", custMExcel.lastMonthUnresolved, "Pending", "Prior month pending & carried forward"],
      ["Customer SLA Breached", custMExcel.slaBreached, "Breached", "Customer escalated SLA breaches"],
    ]);
    XLSX.utils.book_append_sheet(wb, custWs, "Customer Escalations");
  }

  if (tab === "overview") {
    // Sheet 2: Executive Key Metrics
    const kpiRows = [
      ["Metric", "Value"],
      ["Total Incidents", data.total_incidents ?? 0],
      ["Active Incidents", data.open_incidents ?? data.active_incidents ?? 0],
      ["In Progress", data.in_progress ?? 0],
      ["On Hold / Pending", data.on_hold ?? 0],
      ["Resolved", data.resolved ?? 0],
      ["Closed", data.closed ?? 0],
      ["SLA Compliance Rate", `${data.sla_compliance_rate ?? 0}%`],
      ["Avg Resolution Time", data.avg_resolution_formatted || `${data.avg_resolution_hours ?? 0}h`],
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(kpiRows), "Key Metrics");

    // Sheet 3: Assignment Groups Breakdown
    const groupRows = [
      ["Assignment Group", "Total Incidents", "Active / Backlog", "In Progress", "Resolved", "SLA Met", "SLA Breached", "Compliance %", "Avg Resolution Time"],
      ...(Array.isArray(data.group_breakdown) ? data.group_breakdown.map((g: any) => [
        g.assignment_group,
        g.total_incidents ?? 0,
        g.open ?? 0,
        g.in_progress ?? 0,
        g.resolved ?? 0,
        g.sla_met ?? 0,
        g.sla_breached ?? 0,
        `${g.compliance_rate ?? 0}%`,
        g.avg_resolution_time || "-",
      ]) : []),
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(groupRows), "Assignment Groups");

    // Sheet 4: Incident Category Breakdown
    const categoryRows = [
      ["Category", "Total Incidents", "Active", "Resolved", "SLA Met", "SLA Breached", "Compliance %", "Avg Resolution Time"],
      ...(Array.isArray(data.category_breakdown) ? data.category_breakdown.map((c: any) => [
        c.category,
        c.total_incidents ?? 0,
        c.open ?? 0,
        c.resolved ?? 0,
        c.sla_met ?? 0,
        c.sla_breached ?? 0,
        `${c.compliance_rate ?? 0}%`,
        c.avg_resolution_time || "-",
      ]) : []),
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(categoryRows), "Categories");

    // Sheet 5: SLA Performance by Priority Category
    const priRows = [
      ["Priority / SLA Category", "Total Incidents", "SLA Met", "SLA Breached", "Compliance Rate %"],
      ...(Array.isArray(data.priority_sla_breakdown) ? data.priority_sla_breakdown.map((p: any) => [
        p.priority,
        p.total ?? 0,
        p.sla_met ?? 0,
        p.sla_breached ?? 0,
        `${p.compliance_rate ?? 0}%`,
      ]) : []),
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(priRows), "SLA by Priority");

    // Sheet 6: Monthly Incident & SLA Overview (Previous & Current Month)
    const monthlyData = data.monthlyData || data;
    const allMonths = Array.isArray(monthlyData?.months_summary) ? monthlyData.months_summary : [];
    const targetMonthStr = (filters as any)?.month || data?.selected_month?.month_str || new Date().toISOString().slice(0, 7);
    const currIdx = allMonths.findIndex((m: any) => m.month_str === targetMonthStr);
    const monthsSummary = currIdx !== -1
      ? allMonths.slice(Math.max(0, currIdx - 1), currIdx + 1)
      : allMonths.slice(-2);

    if (monthsSummary.length > 0) {
      const monthlySummaryHeaders = [
        "Month",
        "Total Raised",
        "Total Resolved",
        "Total Closed",
        "New SLA Breaches",
        "Previous Month Breached Resolved",
        "Pending at Month-End"
      ];
      const monthlySummaryRows = monthsSummary.map((m: any) => [
        m.full_label || m.month_label,
        m.raised ?? 0,
        m.resolved ?? 0,
        m.closed ?? 0,
        m.new_breaches ?? 0,
        m.prev_breached_resolved ?? 0,
        m.pending ?? 0,
      ]);
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([monthlySummaryHeaders, ...monthlySummaryRows]), "Monthly Overview");
    }

    const currentMonthLabel = data.selectedMonthLabel || monthlyData?.selected_month?.full_label || monthlyData?.selected_month?.month_label || "Current Month";
    const prevMonthLabel = data.prevMonthLabel || "Previous Month";

    // 12 Overview Metrics Data
    const totalRaised = data.thisMonthRaised || [];
    const totalResolved = data.thisMonthResolved || [];
    const prevIncResolvedCurrent = data.prevIncidentsResolvedCurrent || [];
    const newBreaches = data.currentMonthBreaches || [];
    const prevBreachedResolved = data.lastMonthBreachesResolved || [];
    const prevMonthResolved = data.prevMonthResolved || [];

    const currMonthCreatedResolved = data.currMonthCreatedResolved || totalResolved.filter((t: any) => {
      if (!t.created_at) return true;
      return !prevIncResolvedCurrent.some((p: any) => p.id === t.id);
    });

    const currMonthBreaches = data.currentMonthBreaches || [];
    const lastMonthPending = data.lastMonthPending || data.prevMonthPending || [];
    const currentMonthPending = data.thisMonthPending || [];
    const lastMonthPendingStillUnres = data.lastMonthPendingStillUnresolved || lastMonthPending.filter((t: any) => {
      const s = String(t.status || "").toLowerCase();
      return s !== "resolved" && s !== "closed";
    });

    const lastMonthBreachesUnres = data.lastMonthBreachesUnresolved || (data.lastMonthBreaches || []).filter((t: any) => {
      const s = String(t.status || "").toLowerCase();
      return s !== "resolved" && s !== "closed";
    });

    const currMonthBreachesUnres = data.currMonthBreachesUnresolved || (data.currentMonthBreaches || []).filter((t: any) => {
      const s = String(t.status || "").toLowerCase();
      return s !== "resolved" && s !== "closed";
    });

    // Sheet: Overview Summary (12 metrics)
    const lifecycleSummaryRows = [
      ["Lifecycle Metric / Category", "Period", "Total Incidents", "Operational Scope / Description"],
      [`Total Raised Incidents — ${currentMonthLabel}`, currentMonthLabel, totalRaised.length, `Total incidents created in ${currentMonthLabel}`],
      [`Total Resolved Incidents — ${currentMonthLabel}`, currentMonthLabel, totalResolved.length, `Total incidents resolved in ${currentMonthLabel}`],
      [`Previous Month Incidents Resolved in Current Month — ${currentMonthLabel}`, currentMonthLabel, prevIncResolvedCurrent.length, `Incidents created prior to ${currentMonthLabel} and resolved in current month`],
      [`New SLA Breach Incidents — ${currentMonthLabel}`, currentMonthLabel, newBreaches.length, `Incidents whose SLA breached during ${currentMonthLabel}`],
      [`Previous Month Breached Resolved Incidents — ${currentMonthLabel}`, currentMonthLabel, prevBreachedResolved.length, `Incidents breached prior to ${currentMonthLabel} and resolved in ${currentMonthLabel}`],
      [`Previous Month Pending Incidents Still Unresolved in Current Month — ${currentMonthLabel}`, currentMonthLabel, lastMonthPendingStillUnres.length, `Incidents pending from ${prevMonthLabel} and still unresolved in ${currentMonthLabel}`],
      [`Current Month Incidents Resolved — ${currentMonthLabel}`, currentMonthLabel, currMonthCreatedResolved.length, `Incidents created and resolved in ${currentMonthLabel}`],
      [`Current Month SLA Breach Incidents — ${currentMonthLabel}`, currentMonthLabel, currMonthBreaches.length, `Incidents with SLA breach recorded in ${currentMonthLabel}`],
      [`Previous Month Pending Incidents — ${prevMonthLabel}`, prevMonthLabel, lastMonthPending.length, `Incidents pending from ${prevMonthLabel}`],
      [`Current Month Pending Incidents — ${currentMonthLabel}`, currentMonthLabel, currentMonthPending.length, `Active unresolved incidents pending at month-end`],
      [`Previous Month SLA Breach Unresolved Incidents — ${prevMonthLabel}`, prevMonthLabel, lastMonthBreachesUnres.length, `Incidents breached in ${prevMonthLabel} and still unresolved`],
      [`Current Month SLA Breach Unresolved Incidents — ${currentMonthLabel}`, currentMonthLabel, currMonthBreachesUnres.length, `Incidents breached in ${currentMonthLabel} and still unresolved`]
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(lifecycleSummaryRows), "Overview Summary");

    // Standard headers for incident sheets
    const stdIncidentHeaders = [
      "Incident #", "Title", "Customer", "Priority", "Status",
      "Created Date", "SLA Due Date", "SLA Breached Date", "Assigned Group", "Assigned Agent"
    ];
    const stdResolvedHeaders = [
      "Incident #", "Title", "Customer", "Priority", "Status",
      "Created Date", "SLA Due Date", "SLA Breached Date", "Resolved Date", "Assigned Group", "Assigned Agent"
    ];

    // 12 dedicated sheets
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([stdIncidentHeaders, ...formatStandardIncidentRows(totalRaised)]), "Total Incidents");
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([stdResolvedHeaders, ...formatResolvedRows(totalResolved)]), "Total Resolved");
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([stdResolvedHeaders, ...formatResolvedRows(prevIncResolvedCurrent)]), "Prev Mth Res in Curr Mth");
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([stdIncidentHeaders, ...formatBreachRows(newBreaches)]), "New SLA Breaches");
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([stdResolvedHeaders, ...formatResolvedBreachRows(prevBreachedResolved)]), "Prev Breached Resolved");
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([stdIncidentHeaders, ...formatStandardIncidentRows(lastMonthPendingStillUnres)]), "Prev Mth Pending Still Open");
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([stdResolvedHeaders, ...formatResolvedRows(currMonthCreatedResolved)]), "Curr Mth Incidents Res");
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([stdIncidentHeaders, ...formatBreachRows(currMonthBreaches)]), "Curr Mth SLA Breaches");
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([stdIncidentHeaders, ...formatStandardIncidentRows(lastMonthPending)]), "Prev Mth Pending");
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([stdIncidentHeaders, ...formatStandardIncidentRows(currentMonthPending)]), "Current Month Pending");
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([stdIncidentHeaders, ...formatBreachRows(lastMonthBreachesUnres)]), "Prev Mth Breach Unresolved");
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([stdIncidentHeaders, ...formatPriorBreachedUnresolvedRows(currMonthBreachesUnres)]), "Curr Mth Breach Unresolved");
  } else if (tab === "monthly") {
    // Sheet 2: Monthly Incident & SLA Overview (Previous & Current Month)
    const allMonths = Array.isArray(data?.months_summary) ? data.months_summary : [];
    const targetMonthStr = (filters as any)?.month || data?.selected_month?.month_str || new Date().toISOString().slice(0, 7);
    const currIdx = allMonths.findIndex((m: any) => m.month_str === targetMonthStr);
    const monthsSummary = currIdx !== -1
      ? allMonths.slice(Math.max(0, currIdx - 1), currIdx + 1)
      : allMonths.slice(-2);

    if (monthsSummary.length > 0) {
      const monthlySummaryHeaders = [
        "Month",
        "Total Raised",
        "Total Resolved",
        "Total Closed",
        "New SLA Breaches",
        "Previous Month Breached Resolved",
        "Pending at Month-End"
      ];
      const monthlySummaryRows = monthsSummary.map((m: any) => [
        m.full_label || m.month_label,
        m.raised ?? 0,
        m.resolved ?? 0,
        m.closed ?? 0,
        m.new_breaches ?? 0,
        m.prev_breached_resolved ?? 0,
        m.pending ?? 0,
      ]);
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([monthlySummaryHeaders, ...monthlySummaryRows]), "Monthly Overview");
    }

    // Standard headers for incident sheets
    const stdIncidentHeaders = [
      "Incident #", "Title", "Customer", "Priority", "Status",
      "Created Date", "SLA Due Date", "SLA Breached Date", "Assigned Group", "Assigned Agent"
    ];
    const stdResolvedHeaders = [
      "Incident #", "Title", "Customer", "Priority", "Status",
      "Created Date", "SLA Due Date", "SLA Breached Date", "Resolved Date", "Assigned Group", "Assigned Agent"
    ];

    // Sheet: Total Raised
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([stdIncidentHeaders, ...formatStandardIncidentRows(data.thisMonthRaised || [])]), "Total Raised");

    // Sheet: Total Resolved
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([stdResolvedHeaders, ...formatResolvedRows(data.thisMonthResolved || [])]), "Total Resolved");

    // Sheet: Prev Incidents Res in Curr
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([stdResolvedHeaders, ...formatResolvedRows(data.prevIncidentsResolvedCurrent || [])]), "Prev Incidents Res in Curr");

    // Sheet: Previous Month Resolved
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([stdResolvedHeaders, ...formatResolvedRows(data.prevMonthResolved || [])]), "Previous Month Resolved");

    // Sheet: Previous Month Pending Resolved in Current
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([stdResolvedHeaders, ...formatResolvedRows(data.lastMonthPendingResolvedCurrent || data.prevIncidentsResolvedCurrent || [])]), "Prev Mth Pending Res in Curr");

    // Sheet: New SLA Breaches
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([stdIncidentHeaders, ...formatBreachRows(data.currentMonthBreaches || [])]), "New SLA Breaches");

    // Sheet: Previous Month Breached Resolved
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([stdResolvedHeaders, ...formatResolvedBreachRows(data.lastMonthBreachesResolved || [])]), "Prev Breached Resolved");

    // Sheet: Pending at Month-End
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([stdIncidentHeaders, ...formatStandardIncidentRows(data.thisMonthPending || [])]), "Pending at Month-End");

    // Sheet: Previous Month SLA Breaches
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([stdIncidentHeaders, ...formatBreachRows(data.lastMonthBreaches || [])]), "Previous Month SLA Breaches");

    // Sheet: Prior Breached Still Open
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([stdIncidentHeaders, ...formatPriorBreachedUnresolvedRows(data.priorBreachedUnresolved || [])]), "Prior Breached Still Open");

    // Sheet: Drill-Down Incidents
    const { headers, rows } = extractTabExportData(tab, data);
    if (headers.length > 0) {
      const tableData = [headers, ...(rows.length > 0 ? rows : [["..."]])];
      const dataWs = XLSX.utils.aoa_to_sheet(tableData);
      XLSX.utils.book_append_sheet(wb, dataWs, "Drill-Down Incidents");
    }
  } else {
    // Sheet 2: Detailed Data Table
    const { headers, rows } = extractTabExportData(tab, data);
    if (headers.length > 0) {
      const tableData = [headers, ...(rows.length > 0 ? rows : [["..."]])];
      const dataWs = XLSX.utils.aoa_to_sheet(tableData);
      XLSX.utils.book_append_sheet(wb, dataWs, "Data Table");
    }

    const stdIncidentHeaders = [
      "Incident #", "Title", "Customer", "Priority", "Status",
      "Created Date", "SLA Due Date", "SLA Breached Date", "Assigned Group", "Assigned Agent"
    ];
    const stdResolvedHeaders = [
      "Incident #", "Title", "Customer", "Priority", "Status",
      "Created Date", "SLA Due Date", "SLA Breached Date", "Resolved Date", "Assigned Group", "Agent"
    ];

    const currentMonthLabel = data.selectedMonthLabel || "Current Month";
    const prevMonthLabel = data.prevMonthLabel || "Previous Month";

    if (tab === "resolution") {
      // Resolution module: exactly the 6 resolved incident sheets + Resolution Summary
      const allResolved = data.currMonthAllResolved || data.thisMonthResolved || [];
      const prevIncidentsRes = data.prevIncidentsResolvedCurrent || [];
      const currCreatedResolved = data.currMonthCreatedResolved || allResolved.filter((t: any) => {
        if (!t.created_at) return true;
        return !prevIncidentsRes.some((p: any) => p.id === t.id);
      });
      const prevResolved = data.prevMonthResolved || [];
      const prevSlaNotBreached = data.prevMonthSlaNotBreachedResolved || prevResolved.filter((t: any) => !t.resolution_breached && !t.sla_breached_at);
      const currSlaNotBreached = data.currMonthSlaNotBreachedResolved || allResolved.filter((t: any) => !t.resolution_breached && !t.sla_breached_at);

      const resSummaryRows = [
        ["Resolution Metric / Category", "Period", "Total Incidents", "Operational Scope / Description"],
        [`Current Month All Incidents Resolved — ${currentMonthLabel}`, currentMonthLabel, allResolved.length, `Total incidents resolved in ${currentMonthLabel}`],
        [`Current Month Resolved Incidents — ${currentMonthLabel}`, currentMonthLabel, currCreatedResolved.length, `Incidents created and resolved in ${currentMonthLabel}`],
        [`Previous Month Incidents Resolved in Current Month — ${currentMonthLabel}`, currentMonthLabel, prevIncidentsRes.length, `Incidents created prior to ${currentMonthLabel} and resolved in current month`],
        [`Previous Month Resolved Incidents — ${prevMonthLabel}`, prevMonthLabel, prevResolved.length, `Incidents resolved in ${prevMonthLabel}`],
        [`Previous Month SLA Not Breached Incidents Resolved — ${prevMonthLabel}`, prevMonthLabel, prevSlaNotBreached.length, `Incidents resolved in ${prevMonthLabel} without SLA breach`],
        [`Current Month SLA Not Breached Incidents Resolved — ${currentMonthLabel}`, currentMonthLabel, currSlaNotBreached.length, `Incidents resolved in ${currentMonthLabel} without SLA breach`],
      ];
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(resSummaryRows), "Resolution Summary");

      // 6 dedicated resolved incident sheets
      XLSX.utils.book_append_sheet(
        wb,
        XLSX.utils.aoa_to_sheet([stdResolvedHeaders, ...formatResolvedRows(allResolved)]),
        "Curr Mth All Incidents Res"
      );
      XLSX.utils.book_append_sheet(
        wb,
        XLSX.utils.aoa_to_sheet([stdResolvedHeaders, ...formatResolvedRows(currCreatedResolved)]),
        "Current Month Resolved"
      );
      XLSX.utils.book_append_sheet(
        wb,
        XLSX.utils.aoa_to_sheet([stdResolvedHeaders, ...formatResolvedRows(prevIncidentsRes)]),
        "Prev Incidents Res in Curr"
      );
      XLSX.utils.book_append_sheet(
        wb,
        XLSX.utils.aoa_to_sheet([stdResolvedHeaders, ...formatResolvedRows(prevResolved)]),
        "Previous Month Resolved"
      );
      XLSX.utils.book_append_sheet(
        wb,
        XLSX.utils.aoa_to_sheet([stdResolvedHeaders, ...formatResolvedRows(prevSlaNotBreached)]),
        "Prev Mth SLA Not Breached Res"
      );
      XLSX.utils.book_append_sheet(
        wb,
        XLSX.utils.aoa_to_sheet([stdResolvedHeaders, ...formatResolvedRows(currSlaNotBreached)]),
        "Curr Mth SLA Not Breached Res"
      );
    } else if (tab === "incidents") {
      // Incidents module: strictly the 12 requested incident sheets + Incident Summary
      const thisMonthRaised = data.thisMonthRaised || [];
      const thisMonthPending = data.thisMonthPending || [];
      const lastMonthPending = data.lastMonthPending || data.prevMonthPending || [];
      const currentMonthBreaches = data.currentMonthBreaches || [];
      const totalResolved = data.thisMonthResolved || [];
      const prevIncResolvedCurrent = data.prevIncidentsResolvedCurrent || [];
      const currMonthCreatedResolved = data.currMonthCreatedResolved || totalResolved.filter((t: any) => {
        if (!t.created_at) return true;
        return !prevIncResolvedCurrent.some((p: any) => p.id === t.id);
      });
      const lastMonthBreachesUnres = data.lastMonthBreachesUnresolved || (data.lastMonthBreaches || []).filter((t: any) => {
        const s = String(t.status || "").toLowerCase();
        return s !== "resolved" && s !== "closed";
      });
      const currMonthBreachesUnres = data.currMonthBreachesUnresolved || (data.currentMonthBreaches || []).filter((t: any) => {
        const s = String(t.status || "").toLowerCase();
        return s !== "resolved" && s !== "closed";
      });
      const lastMonthBreachesResolvedInCurrent = data.lastMonthBreachesResolved || data.lastMonthBreachesResolvedOnly || [];
      const lastMonthPendingResolvedCurrent = data.lastMonthPendingResolvedCurrent || prevIncResolvedCurrent;
      const currMonthCreatedPending = data.currMonthCreatedPending || thisMonthPending;
      const lastMonthPendingStillUnres = data.lastMonthPendingStillUnresolved || lastMonthPending.filter((t: any) => {
        const s = String(t.status || "").toLowerCase();
        return s !== "resolved" && s !== "closed";
      });

      const incSummaryRows = [
        ["Incident Metric / Category", "Period", "Total Incidents", "Operational Scope / Description"],
        [`Current Month Raised Incidents — ${currentMonthLabel}`, currentMonthLabel, thisMonthRaised.length, `Total incidents created in ${currentMonthLabel}`],
        [`Current Month Pending Incidents — ${currentMonthLabel}`, currentMonthLabel, thisMonthPending.length, `Active unresolved incidents at month-end`],
        [`Previous Month Pending Incidents — ${prevMonthLabel}`, prevMonthLabel, lastMonthPending.length, `Unresolved incidents remaining from ${prevMonthLabel}`],
        [`New SLA Breach Incidents — ${currentMonthLabel}`, currentMonthLabel, currentMonthBreaches.length, `Incidents whose SLA breached during ${currentMonthLabel}`],
        [`Total Resolved Incidents — ${currentMonthLabel}`, currentMonthLabel, totalResolved.length, `Total incidents resolved in ${currentMonthLabel}`],
        [`Total Resolved Incidents (This Month Created Only) — ${currentMonthLabel}`, currentMonthLabel, currMonthCreatedResolved.length, `Incidents created and resolved within ${currentMonthLabel}`],
        [`Previous Month SLA Breach Unresolved Incidents — ${prevMonthLabel}`, prevMonthLabel, lastMonthBreachesUnres.length, `Incidents breached in ${prevMonthLabel} and still open`],
        [`Current Month SLA Breach Unresolved Incidents — ${currentMonthLabel}`, currentMonthLabel, currMonthBreachesUnres.length, `Incidents breached in ${currentMonthLabel} and still open`],
        [`Previous Month SLA Breach Incidents Resolved in Current Month — ${currentMonthLabel}`, currentMonthLabel, lastMonthBreachesResolvedInCurrent.length, `Incidents breached in ${prevMonthLabel} and resolved in ${currentMonthLabel}`],
        [`Previous Month Pending Incidents Resolved in Current Month — ${currentMonthLabel}`, currentMonthLabel, lastMonthPendingResolvedCurrent.length, `Incidents pending from ${prevMonthLabel} and resolved in ${currentMonthLabel}`],
        [`Pending Incidents This Month — ${currentMonthLabel}`, currentMonthLabel, currMonthCreatedPending.length, `Incidents created this month and pending at month-end`],
        [`Previous Month Pending Incidents Still Unresolved — ${currentMonthLabel}`, currentMonthLabel, lastMonthPendingStillUnres.length, `Incidents pending from ${prevMonthLabel} and still unresolved in ${currentMonthLabel}`],
      ];
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(incSummaryRows), "Incident Summary");

      // 12 dedicated sheets
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([stdIncidentHeaders, ...formatStandardIncidentRows(thisMonthRaised)]), "Current Month Raised");
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([stdIncidentHeaders, ...formatStandardIncidentRows(thisMonthPending)]), "Current Month Pending");
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([stdIncidentHeaders, ...formatStandardIncidentRows(lastMonthPending)]), "Prev Mth Pending");
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([stdIncidentHeaders, ...formatBreachRows(currentMonthBreaches)]), "New SLA Breaches");
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([stdResolvedHeaders, ...formatResolvedRows(totalResolved)]), "Total Resolved");
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([stdResolvedHeaders, ...formatResolvedRows(currMonthCreatedResolved)]), "Curr Created & Resolved");
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([stdIncidentHeaders, ...formatBreachRows(lastMonthBreachesUnres)]), "Prev Mth Breach Unresolved");
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([stdIncidentHeaders, ...formatBreachRows(currMonthBreachesUnres)]), "Curr Mth Breach Unresolved");
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([stdResolvedHeaders, ...formatResolvedRows(lastMonthBreachesResolvedInCurrent)]), "Prev Mth Breach Res in Curr");
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([stdResolvedHeaders, ...formatResolvedRows(lastMonthPendingResolvedCurrent)]), "Prev Mth Pending Res in Curr");
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([stdIncidentHeaders, ...formatStandardIncidentRows(currMonthCreatedPending)]), "Pending Incidents This Month");
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([stdIncidentHeaders, ...formatStandardIncidentRows(lastMonthPendingStillUnres)]), "Prev Mth Pending Still Open");
    } else if (tab === "sla") {
      // SLA module: strictly the 4 requested breach sheets + SLA Summary
      const currMonthBreaches = data.currentMonthBreaches || [];
      const lastMonthBreachesUnres = data.lastMonthBreachesUnresolved || (data.lastMonthBreaches || []).filter((t: any) => {
        const s = String(t.status || "").toLowerCase();
        return s !== "resolved" && s !== "closed";
      });
      const lastMonthBreachesRes = data.lastMonthBreachesResolvedOnly || (data.lastMonthBreaches || []).filter((t: any) => {
        const s = String(t.status || "").toLowerCase();
        return s === "resolved" || s === "closed";
      });
      const prevBreachedResolved = data.lastMonthBreachesResolved || [];

      const slaSummaryRows = [
        ["SLA Metric / Category", "Period", "Total Incidents", "Operational Scope / Description"],
        [`Current Month SLA Breach Incidents — ${currentMonthLabel}`, currentMonthLabel, currMonthBreaches.length, `Incidents whose SLA breached during ${currentMonthLabel}`],
        [`Previous Month SLA Breach Incidents Not Resolved — ${prevMonthLabel}`, prevMonthLabel, lastMonthBreachesUnres.length, `Incidents breached in ${prevMonthLabel} and not resolved`],
        [`Previous Month SLA Breach Incidents Resolved — ${currentMonthLabel}`, currentMonthLabel, lastMonthBreachesRes.length, `Incidents breached in ${prevMonthLabel} and resolved in current month`],
        [`Previous Month Breached Resolved Incidents — ${currentMonthLabel}`, currentMonthLabel, prevBreachedResolved.length, `Incidents breached prior to ${currentMonthLabel} and resolved in ${currentMonthLabel}`],
      ];
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(slaSummaryRows), "SLA Summary");

      // 4 dedicated sheets
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([stdIncidentHeaders, ...formatBreachRows(currMonthBreaches)]), "Curr Mth SLA Breaches");
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([stdIncidentHeaders, ...formatBreachRows(lastMonthBreachesUnres)]), "Prev Mth Breach Not Resolved");
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([stdResolvedHeaders, ...formatResolvedRows(lastMonthBreachesRes)]), "Prev Mth Breach Resolved");
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([stdResolvedHeaders, ...formatResolvedBreachRows(prevBreachedResolved)]), "Prev Breached Resolved");
    }

  }
  // Trigger browser download
  XLSX.writeFile(wb, filename);
}

function getTabColumnStyles(tab: string): Record<number, any> {
  switch (tab) {
    case "monthly":
      return {
        0: { cellWidth: 22, halign: "center" },     // Incident #
        1: { cellWidth: 42, halign: "center" },     // Title
        2: { cellWidth: 26, halign: "center" },     // Customer
        3: { cellWidth: 18, halign: "center" },   // Status
        4: { cellWidth: 18, halign: "center" },   // Priority
        5: { cellWidth: 24, halign: "center" },   // Created Date
        6: { cellWidth: 24, halign: "center" },   // SLA Due Date
        7: { cellWidth: 24, halign: "center" },   // SLA Breached Date
        8: { cellWidth: 24, halign: "center" },   // Resolved Date
        9: { cellWidth: 28, halign: "center" },     // Assigned Group
        10: { cellWidth: 26, halign: "center" },    // Assigned Agent
      };
    case "incidents":
      return {
        0: { cellWidth: 22, halign: "center" },     // Incident #
        1: { cellWidth: 38, halign: "center" },     // Title
        2: { cellWidth: 30, halign: "center" },     // Customer
        3: { cellWidth: 16, halign: "center" },   // Priority
        4: { cellWidth: 18, halign: "center" },   // Status
        5: { cellWidth: 30, halign: "center" },     // Assignment Group
        6: { cellWidth: 27, halign: "center" },     // Assigned Agent
        7: { cellWidth: 26, halign: "center" },   // Created Date
        8: { cellWidth: 26, halign: "center" },   // Resolved Date
        9: { cellWidth: 20, halign: "center" },   // Response SLA
        10: { cellWidth: 20, halign: "center" },  // Resolution SLA
      };
    case "sla":
      return {
        0: { cellWidth: 50, halign: "center" },
        1: { cellWidth: 30, halign: "center" },
        2: { cellWidth: 28, halign: "center" },
        3: { cellWidth: 28, halign: "center" },
        4: { cellWidth: 32, halign: "center" },
        5: { cellWidth: 42, halign: "center" },
        6: { cellWidth: 42, halign: "center" },
      };
    case "assignment_groups":
      return {
        0: { cellWidth: 26, halign: "left" },      // Assignment Group
        1: { cellWidth: 23, halign: "left" },      // Manager
        2: { cellWidth: 28, halign: "left" },      // Group Agents
        3: { cellWidth: 13, halign: "center" },    // Agent Count
        4: { cellWidth: 16, halign: "center" },    // Prev Month Incidents
        5: { cellWidth: 16, halign: "center" },    // Curr Month Incidents
        6: { cellWidth: 15, halign: "center" },    // Total Incidents
        7: { cellWidth: 11, halign: "center" },    // New
        8: { cellWidth: 15, halign: "center" },    // In Progress
        9: { cellWidth: 13, halign: "center" },    // On Hold
        10: { cellWidth: 15, halign: "center" },   // Resolved
        11: { cellWidth: 14, halign: "center" },   // SLA Met
        12: { cellWidth: 16, halign: "center" },   // SLA Breached
        13: { cellWidth: 18, halign: "center" },   // Compliance %
        14: { cellWidth: 17, halign: "center" },   // Avg Response
        15: { cellWidth: 17, halign: "center" },   // Avg Resolution
      };
    case "agents":
      return {
        0: { cellWidth: 26, halign: "center" },     // Agent Name
        1: { cellWidth: 20, halign: "center" },     // Employee ID
        2: { cellWidth: 32, halign: "center" },     // Email ID
        3: { cellWidth: 26, halign: "center" },     // Assignment Group
        4: { cellWidth: 15, halign: "center" },   // Assigned
        5: { cellWidth: 16, halign: "center" },   // In Progress
        6: { cellWidth: 15, halign: "center" },   // Resolved
        7: { cellWidth: 15, halign: "center" },   // SLA Met
        8: { cellWidth: 16, halign: "center" },   // SLA Breached
        9: { cellWidth: 20, halign: "center" },   // SLA Compliance
        10: { cellWidth: 20, halign: "center" },  // Avg Response
        11: { cellWidth: 20, halign: "center" },  // Avg Resolution
        12: { cellWidth: 14, halign: "center" },  // Reopened
        13: { cellWidth: 16, halign: "center" },  // Current Workload
      };
    case "customers":
      return {
        0: { cellWidth: 65, halign: "center" },
        1: { cellWidth: 30, halign: "center" },
        2: { cellWidth: 26, halign: "center" },
        3: { cellWidth: 26, halign: "center" },
        4: { cellWidth: 34, halign: "center" },
        5: { cellWidth: 42, halign: "center" },
      };
    case "reopened":
      return {
        0: { cellWidth: 24, halign: "center" },
        1: { cellWidth: 50, halign: "center" },
        2: { cellWidth: 36, halign: "center" },
        3: { cellWidth: 20, halign: "center" },
        4: { cellWidth: 32, halign: "center" },
        5: { cellWidth: 28, halign: "center" },
        6: { cellWidth: 26, halign: "center" },
        7: { cellWidth: 26, halign: "center" },
        8: { cellWidth: 20, halign: "center" },
      };
    default:
      return {};
  }
}

/**
 * EXPORT TO PDF (.pdf)
 */
export function exportReportToPDF(tab: string, data: any, filters: ReportsFilterState) {
  const tabName = getTabFriendlyName(tab);
  const now = new Date();
  const dateStr = now.toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const filename = `${tabName.replace(/\s+/g, "_")}_Report_${dateStr}.pdf`;

  const { headers, rows } = extractTabExportData(tab, data);
  const isWide = tab === "overview" || tab === "monthly" || headers.length > 3;
  const doc = new jsPDF({
    orientation: isWide ? "landscape" : "portrait",
    unit: "mm",
    format: "a4",
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();

  // Helper function to draw top banner, employee profile, and filter context
  const drawPageHeader = (showBanner = true) => {
    const emp = getEmployeeProfile(data);

    if (showBanner) {
      doc.setFillColor(23, 63, 138); // Enterprise Deep Blue (#173F8A)
      doc.rect(0, 0, pageWidth, 18, "F");

      doc.setTextColor(255, 255, 255);
      doc.setFontSize(13);
      doc.setFont("helvetica", "bold");
      doc.text(`Scaloz ITSM — ${tabName} Report`, pageWidth / 2, 8.5, { align: "center" });

      doc.setFontSize(8);
      doc.setFont("helvetica", "normal");
      doc.text(`Generated on ${now.toLocaleString()}   |   Generated by: ${emp.name} (${emp.role})`, pageWidth / 2, 14.5, { align: "center" });
    }

    // 1. Prominent Employee Details Card at the TOP
    const cardWidth = pageWidth - 24;
    const isLandscape = pageWidth > 220;

    // doc.setFillColor(248, 250, 252); // Slate-50
    // doc.setDrawColor(203, 213, 225); // Slate-300
    // doc.roundedRect(12, 21, cardWidth, 13, 1.5, 1.5, "FD");

    doc.setFontSize(7.5);
    doc.setFont("helvetica", "bold");
    doc.setTextColor(23, 63, 138);
    doc.text("EMPLOYEE DETAILS:", 16, 25.5);

    doc.setFontSize(8);
    doc.setTextColor(51, 65, 85);

    if (isLandscape) {
      doc.setFont("helvetica", "bold");
      doc.text("Name: ", 78, 25.5);
      doc.setFont("helvetica", "normal");
      doc.text(emp.name, 89, 25.5);

      doc.setFont("helvetica", "bold");
      doc.text("Employee ID: ", 142, 25.5);
      doc.setFont("helvetica", "normal");
      doc.text(emp.employeeId, 163, 25.5);

      doc.setFont("helvetica", "bold");
      doc.text("Role: ", 210, 25.5);
      doc.setFont("helvetica", "normal");
      doc.text(emp.role, 220, 25.5);

      // Line 2
      doc.setFont("helvetica", "bold");
      doc.text("Assignment Group: ", 16, 30.8);
      doc.setFont("helvetica", "normal");
      doc.text(emp.assignmentGroup, 45, 30.8);

      doc.setFont("helvetica", "bold");
      doc.text("Email: ", 142, 30.8);
      doc.setFont("helvetica", "normal");
      doc.text(emp.email, 153, 30.8);

      doc.setFont("helvetica", "bold");
      doc.text("Department: ", 210, 30.8);
      doc.setFont("helvetica", "normal");
      doc.text(emp.department, 230, 30.8);
    } else {
      doc.setFont("helvetica", "bold");
      doc.text("Name: ", 78, 25.5);
      doc.setFont("helvetica", "normal");
      doc.text(emp.name, 88, 25.5);

      doc.setFont("helvetica", "bold");
      doc.text("Role: ", 145, 25.5);
      doc.setFont("helvetica", "normal");
      doc.text(emp.role, 154, 25.5);

      // Line 2
      doc.setFont("helvetica", "bold");
      doc.text("ID: ", 16, 30.8);
      doc.setFont("helvetica", "normal");
      doc.text(emp.employeeId, 22, 30.8);

      doc.setFont("helvetica", "bold");
      doc.text("Group: ", 65, 30.8);
      doc.setFont("helvetica", "normal");
      doc.text(emp.assignmentGroup, 77, 30.8);

      doc.setFont("helvetica", "bold");
      doc.text("Email: ", 120, 30.8);
      doc.setFont("helvetica", "normal");
      doc.text(emp.email, 130, 30.8);
    }

    // 2. Active Filters
    doc.setTextColor(51, 65, 85);
    doc.setFontSize(8);
    doc.setFont("helvetica", "bold");
    doc.text("Active Filters:", 12, 38);

    doc.setFont("helvetica", "normal");
    const filterDesc = `Date Range: ${filters.date_range || "All Time"} | Customer: ${filters.customer_id || "All"} | Group: ${filters.group || "All"} | Priority: ${filters.priority || "All"} | Status: ${filters.status || "All"}`;
    doc.text(filterDesc, 32, 38);
  };

  const drawIncidentLifecycleTable = (
    startY: number,
    items: any[],
    titleText: string,
    headerColor: [number, number, number] = [23, 63, 138],
    altColor: [number, number, number] = [248, 250, 252],
    includeResolvedDate: boolean = false
  ): number => {
    let y = startY;
    if (y + 35 > pageHeight) {
      doc.addPage();
      y = 20;
    }

    doc.setFontSize(9);
    doc.setFont("helvetica", "bold");
    doc.setTextColor(headerColor[0], headerColor[1], headerColor[2]);
    doc.text(`${titleText} [${Array.isArray(items) ? items.length : 0} total]`, 12, y);
    y += 3.5;

    const headers = includeResolvedDate
      ? [
        "Incident #", "Title", "Customer", "Priority", "Status",
        "Created Date", "SLA Due Date", "SLA Breached Date", "Resolved Date", "Assigned Group", "Agent"
      ]
      : [
        "Incident #", "Title", "Customer", "Priority", "Status",
        "Created Date", "SLA Due Date", "SLA Breached Date", "Assigned Group", "Agent"
      ];

    const bodyRows = (!Array.isArray(items) || items.length === 0)
      ? [[{ content: "...", colSpan: headers.length, styles: { halign: "center", fontStyle: "bold", fontSize: 9, textColor: [148, 163, 184] } }]]
      : items.map((t: any) => {
        if (includeResolvedDate) {
          return [
            t.ticket_number || "-",
            t.title || "-",
            t.customer || "-",
            t.priority || "-",
            t.status || "-",
            formatReportDate(t.created_at || t.created_date),
            formatReportDate(t.sla_due_at || t.resolution_sla_due),
            formatReportDate(t.sla_breached_at),
            formatReportDate(t.resolved_at || t.resolved_date),
            t.assigned_group || t.assignment_group || "Unassigned",
            t.agent_name || t.assigned_agent || "Unassigned",
          ];
        }
        return [
          t.ticket_number || "-",
          t.title || "-",
          t.customer || "-",
          t.priority || "-",
          t.status || "-",
          formatReportDate(t.created_at || t.created_date),
          formatReportDate(t.sla_due_at || t.resolution_sla_due),
          formatReportDate(t.sla_breached_at),
          t.assigned_group || t.assignment_group || "Unassigned",
          t.agent_name || t.assigned_agent || "Unassigned",
        ];
      });

    const colStyles = includeResolvedDate
      ? {
        0: { cellWidth: 22, halign: "center" },
        1: { cellWidth: 42, halign: "center" },
        2: { cellWidth: 26, halign: "center" },
        3: { cellWidth: 18, halign: "center" },
        4: { cellWidth: 18, halign: "center" },
        5: { cellWidth: 24, halign: "center" },
        6: { cellWidth: 24, halign: "center" },
        7: { cellWidth: 24, halign: "center" },
        8: { cellWidth: 24, halign: "center" },
        9: { cellWidth: 26, halign: "center" },
        10: { cellWidth: 25, halign: "center" },
      }
      : {
        0: { cellWidth: 24, halign: "center" },
        1: { cellWidth: 44, halign: "center" },
        2: { cellWidth: 28, halign: "center" },
        3: { cellWidth: 18, halign: "center" },
        4: { cellWidth: 18, halign: "center" },
        5: { cellWidth: 26, halign: "center" },
        6: { cellWidth: 26, halign: "center" },
        7: { cellWidth: 26, halign: "center" },
        8: { cellWidth: 32, halign: "center" },
        9: { cellWidth: 31, halign: "center" },
      };

    autoTable(doc, {
      head: [headers],
      body: bodyRows,
      startY: y,
      theme: "grid",
      styles: {
        fontSize: 6.5,
        cellPadding: 1.5,
        overflow: "linebreak",
        valign: "middle",
        halign: "center",
        lineColor: [226, 232, 240],
        lineWidth: 0.15,
      },
      headStyles: {
        fillColor: headerColor,
        textColor: 255,
        fontSize: 7,
        fontStyle: "bold",
        halign: "center",
        minCellHeight: 6,
      },
      bodyStyles: { textColor: [51, 65, 85] },
      alternateRowStyles: { fillColor: altColor },
      columnStyles: colStyles as any,
      margin: { left: 12, right: 12 },
    });

    return (doc as any).lastAutoTable.finalY + 6;
  };

  const drawBreachTable = (startY: number, items: any[], titleText: string): number => {
    return drawIncidentLifecycleTable(startY, items, titleText, [190, 24, 93], [255, 241, 242], false);
  };

  const drawLastMonthBreachesResolvedTable = (startY: number, items: any[], scopeLabel?: string): number => {
    return drawIncidentLifecycleTable(
      startY,
      items,
      `Previous Month SLA Breach Incidents Resolved${scopeLabel ? ` — ${scopeLabel}` : ""}`,
      [4, 120, 87],
      [240, 253, 244],
      true
    );
  };

  const drawThisMonthResolvedTable = (startY: number, items: any[], scopeLabel?: string): number => {
    return drawIncidentLifecycleTable(
      startY,
      items,
      `This Month Resolved Incidents${scopeLabel ? ` — ${scopeLabel}` : ""}`,
      [16, 185, 129],
      [236, 253, 245],
      true
    );
  };

  const drawPriorBreachedUnresolvedTable = (startY: number, items: any[], scopeLabel?: string): number => {
    return drawIncidentLifecycleTable(
      startY,
      items,
      `Prior Breached Still Unresolved Incidents${scopeLabel ? ` — ${scopeLabel}` : ""}`,
      [225, 29, 72],
      [255, 241, 242],
      false
    );
  };

  const drawLifecycleSummaryOverviewTable = (
    startYPos: number,
    scopeMonthLabel: string,
    scopePrevLabel: string,
    sectionNumber?: string
  ): number => {
    let currentY = startYPos;
    if (currentY + 65 > pageHeight - 15) {
      doc.addPage();
      currentY = 20;
    }

    doc.setFillColor(30, 58, 138);
    doc.rect(12, currentY, 2.5, 7, "F");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.5);
    doc.setTextColor(30, 41, 59);
    const prefix = sectionNumber ? `${sectionNumber} ` : "";
    doc.text(`${prefix}Monthly Incident & SLA Lifecycle Overview Summary — ${scopeMonthLabel}`, 17, currentY + 5.2);
    currentY += 8.5;

    const lifecycleOverviewHeaders = [
      "Lifecycle Metric / Category",
      "Period",
      "Total Incidents",
      "Operational Scope / Description"
    ];

    const sm = data?.monthlyData?.selected_month || data?.selected_month || {};
    const raisedCount = Array.isArray(data.thisMonthRaised) ? data.thisMonthRaised.length : (sm.raised ?? 0);
    const resolvedCount = Array.isArray(data.thisMonthResolved) ? data.thisMonthResolved.length : (sm.resolved ?? 0);
    const prevIncidentsResCurrentCount = Array.isArray(data.prevIncidentsResolvedCurrent) ? data.prevIncidentsResolvedCurrent.length : 0;
    const prevMonthResCount = Array.isArray(data.prevMonthResolved) ? data.prevMonthResolved.length : 0;
    const lastMonthPendingResCurrentCount = Array.isArray(data.lastMonthPendingResolvedCurrent || data.prevIncidentsResolvedCurrent)
      ? (data.lastMonthPendingResolvedCurrent || data.prevIncidentsResolvedCurrent).length
      : 0;
    const newBreachesCount = Array.isArray(data.currentMonthBreaches) ? data.currentMonthBreaches.length : (sm.new_breaches ?? 0);
    const prevBreachedResCount = Array.isArray(data.lastMonthBreachesResolved) ? data.lastMonthBreachesResolved.length : (sm.prev_breached_resolved ?? 0);
    const pendingCount = Array.isArray(data.thisMonthPending) ? data.thisMonthPending.length : (sm.pending ?? 0);
    const lastMonthBreachesCount = Array.isArray(data.lastMonthBreaches) ? data.lastMonthBreaches.length : 0;
    const priorBreachedUnresCount = Array.isArray(data.priorBreachedUnresolved) ? data.priorBreachedUnresolved.length : (sm.prior_breached_unresolved ?? 0);
    const dDownItems = data?.monthlyData?.table?.items || data?.table?.items || [];

    const lifecycleOverviewRows = [
      [
        `Total Raised Incidents — ${scopeMonthLabel}`,
        scopeMonthLabel,
        String(raisedCount),
        `Total incidents created in ${scopeMonthLabel}`
      ],
      [
        `Total Resolved Incidents — ${scopeMonthLabel}`,
        scopeMonthLabel,
        String(resolvedCount),
        `Total incidents resolved in ${scopeMonthLabel}`
      ],
      [
        `Previous Month Incidents Resolved in Current Month — ${scopeMonthLabel}`,
        scopeMonthLabel,
        String(prevIncidentsResCurrentCount),
        `Incidents created prior to ${scopeMonthLabel} and resolved in ${scopeMonthLabel}`
      ],
      [
        `Previous Month Resolved Incidents — ${scopePrevLabel}`,
        scopePrevLabel,
        String(prevMonthResCount),
        `Incidents resolved in ${scopePrevLabel}`
      ],
      [
        `Previous Month Pending Incidents Resolved in Current Month — ${scopeMonthLabel}`,
        scopeMonthLabel,
        String(lastMonthPendingResCurrentCount),
        `Incidents pending from ${scopePrevLabel} and resolved in ${scopeMonthLabel}`
      ],
      [
        `New SLA Breach Incidents — ${scopeMonthLabel}`,
        scopeMonthLabel,
        String(newBreachesCount),
        `Incidents whose SLA breached during ${scopeMonthLabel}`
      ],
      [
        `Previous Month Breached Resolved Incidents — ${scopeMonthLabel}`,
        scopeMonthLabel,
        String(prevBreachedResCount),
        `Incidents breached prior to ${scopeMonthLabel} and resolved in ${scopeMonthLabel}`
      ],
      [
        `Pending Incidents at Month-End — ${scopeMonthLabel}`,
        scopeMonthLabel,
        String(pendingCount),
        `Active unresolved incidents at month-end`
      ],
      [
        `Previous Month SLA Breach Incidents — ${scopePrevLabel}`,
        scopePrevLabel,
        String(lastMonthBreachesCount),
        `Incidents with SLA breaches in ${scopePrevLabel}`
      ],
      [
        `Prior Breached Still Unresolved Incidents — ${scopeMonthLabel}`,
        scopeMonthLabel,
        String(priorBreachedUnresCount),
        `Incidents breached prior to ${scopeMonthLabel} and still open`
      ]
    ];

    if (dDownItems.length > 0) {
      lifecycleOverviewRows.push([
        `Monthly Drill-Down Incidents — ${scopeMonthLabel}`,
        scopeMonthLabel,
        String(dDownItems.length),
        `Drill-down incident records for ${scopeMonthLabel}`
      ]);
    }

    autoTable(doc, {
      head: [lifecycleOverviewHeaders],
      body: lifecycleOverviewRows,
      startY: currentY,
      theme: "grid",
      styles: {
        fontSize: 7.2,
        cellPadding: 2,
        halign: "center",
        valign: "middle",
        lineColor: [226, 232, 240],
        lineWidth: 0.15,
        textColor: [30, 41, 59]
      },
      headStyles: {
        fillColor: [30, 58, 138],
        textColor: 255,
        fontSize: 7.4,
        halign: "center",
        valign: "middle",
        fontStyle: "bold"
      },
      alternateRowStyles: {
        fillColor: [248, 250, 252]
      },
      columnStyles: {
        0: { cellWidth: 105, halign: "center", fontStyle: "bold" },
        1: { cellWidth: 44, halign: "center" },
        2: { cellWidth: 32, halign: "center", fontStyle: "bold" },
        3: { cellWidth: 92, halign: "center" }
      },
      margin: { left: 12, right: 12 },
    });

    return (doc as any).lastAutoTable.finalY + 8;
  };

  const drawResolutionSummaryTable = (startYPos: number, scopeMonthLabel: string, scopePrevLabel: string): number => {
    let currentY = startYPos;
    if (currentY + 50 > pageHeight - 15) {
      doc.addPage();
      currentY = 20;
    }

    doc.setFillColor(4, 120, 87);
    doc.rect(12, currentY, 2.5, 7, "F");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.5);
    doc.setTextColor(30, 41, 59);
    doc.text(`Monthly Resolution Overview Summary — ${scopeMonthLabel}`, 17, currentY + 5.2);
    currentY += 8.5;

    const resOverviewHeaders = [
      "Resolution Metric / Category",
      "Period",
      "Total Incidents",
      "Operational Scope / Description"
    ];

    const allResolved = data.currMonthAllResolved || data.thisMonthResolved || [];
    const prevIncidentsRes = data.prevIncidentsResolvedCurrent || [];
    const currCreatedResolved = data.currMonthCreatedResolved || allResolved.filter((t: any) => {
      if (!t.created_at) return true;
      return !prevIncidentsRes.some((p: any) => p.id === t.id);
    });
    const prevResolved = data.prevMonthResolved || [];
    const prevSlaNotBreached = data.prevMonthSlaNotBreachedResolved || prevResolved.filter((t: any) => !t.resolution_breached && !t.sla_breached_at);
    const currSlaNotBreached = data.currMonthSlaNotBreachedResolved || allResolved.filter((t: any) => !t.resolution_breached && !t.sla_breached_at);

    const resOverviewRows = [
      [
        `Current Month All Incidents Resolved — ${scopeMonthLabel}`,
        scopeMonthLabel,
        String(allResolved.length),
        `Total incidents resolved in ${scopeMonthLabel}`
      ],
      [
        `Current Month Resolved Incidents — ${scopeMonthLabel}`,
        scopeMonthLabel,
        String(currCreatedResolved.length),
        `Incidents created and resolved in ${scopeMonthLabel}`
      ],
      [
        `Previous Month Incidents Resolved in Current Month — ${scopeMonthLabel}`,
        scopeMonthLabel,
        String(prevIncidentsRes.length),
        `Incidents created prior to ${scopeMonthLabel} and resolved in current month`
      ],
      [
        `Previous Month Resolved Incidents — ${scopePrevLabel}`,
        scopePrevLabel,
        String(prevResolved.length),
        `Incidents resolved in ${scopePrevLabel}`
      ],
      [
        `Previous Month SLA Not Breached Incidents Resolved — ${scopePrevLabel}`,
        scopePrevLabel,
        String(prevSlaNotBreached.length),
        `Incidents resolved in ${scopePrevLabel} without SLA breach`
      ],
      [
        `Current Month SLA Not Breached Incidents Resolved — ${scopeMonthLabel}`,
        scopeMonthLabel,
        String(currSlaNotBreached.length),
        `Incidents resolved in ${scopeMonthLabel} without SLA breach`
      ]
    ];

    autoTable(doc, {
      head: [resOverviewHeaders],
      body: resOverviewRows,
      startY: currentY,
      theme: "grid",
      styles: {
        fontSize: 7.2,
        cellPadding: 2,
        halign: "center",
        valign: "middle",
        lineColor: [226, 232, 240],
        lineWidth: 0.15,
        textColor: [30, 41, 59]
      },
      headStyles: {
        fillColor: [4, 120, 87],
        textColor: 255,
        fontSize: 7.4,
        fontStyle: "bold"
      },
      alternateRowStyles: {
        fillColor: [240, 253, 244]
      },
      columnStyles: {
        0: { cellWidth: 105, halign: "center", fontStyle: "bold" },
        1: { cellWidth: 44, halign: "center" },
        2: { cellWidth: 32, halign: "center", fontStyle: "bold" },
        3: { cellWidth: 92, halign: "center" }
      },
      margin: { left: 12, right: 12 },
    });

    return (doc as any).lastAutoTable.finalY + 8;
  };

  const drawIncidentsSummaryTable = (startYPos: number, scopeMonthLabel: string, scopePrevLabel: string): number => {
    let currentY = startYPos;
    if (currentY + 70 > pageHeight - 15) {
      doc.addPage();
      currentY = 20;
    }

    doc.setFillColor(30, 58, 138);
    doc.rect(12, currentY, 2.5, 7, "F");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.5);
    doc.setTextColor(30, 41, 59);
    doc.text(`Incidents & Intake Overview Summary — ${scopeMonthLabel}`, 17, currentY + 5.2);
    currentY += 8.5;

    const thisMonthRaised = data.thisMonthRaised || [];
    const thisMonthPending = data.thisMonthPending || [];
    const lastMonthPending = data.lastMonthPending || data.prevMonthPending || [];
    const currentMonthBreaches = data.currentMonthBreaches || [];
    const totalResolved = data.thisMonthResolved || [];
    const prevIncResolvedCurrent = data.prevIncidentsResolvedCurrent || [];
    const currMonthCreatedResolved = data.currMonthCreatedResolved || totalResolved.filter((t: any) => {
      if (!t.created_at) return true;
      return !prevIncResolvedCurrent.some((p: any) => p.id === t.id);
    });
    const lastMonthBreachesUnres = data.lastMonthBreachesUnresolved || (data.lastMonthBreaches || []).filter((t: any) => {
      const s = String(t.status || "").toLowerCase();
      return s !== "resolved" && s !== "closed";
    });
    const currMonthBreachesUnres = data.currMonthBreachesUnresolved || (data.currentMonthBreaches || []).filter((t: any) => {
      const s = String(t.status || "").toLowerCase();
      return s !== "resolved" && s !== "closed";
    });
    const lastMonthBreachesResolvedInCurrent = data.lastMonthBreachesResolved || data.lastMonthBreachesResolvedOnly || [];
    const lastMonthPendingResolvedCurrent = data.lastMonthPendingResolvedCurrent || prevIncResolvedCurrent;
    const currMonthCreatedPending = data.currMonthCreatedPending || thisMonthPending;
    const lastMonthPendingStillUnres = data.lastMonthPendingStillUnresolved || lastMonthPending.filter((t: any) => {
      const s = String(t.status || "").toLowerCase();
      return s !== "resolved" && s !== "closed";
    });

    const incOverviewHeaders = [
      "Incident Metric / Category",
      "Period",
      "Total Incidents",
      "Operational Scope / Description"
    ];

    const incOverviewRows = [
      [`Current Month Raised Incidents — ${scopeMonthLabel}`, scopeMonthLabel, String(thisMonthRaised.length), `Total incidents created in ${scopeMonthLabel}`],
      [`Current Month Pending Incidents — ${scopeMonthLabel}`, scopeMonthLabel, String(thisMonthPending.length), `Active unresolved incidents at month-end`],
      [`Previous Month Pending Incidents — ${scopePrevLabel}`, scopePrevLabel, String(lastMonthPending.length), `Unresolved incidents remaining from ${scopePrevLabel}`],
      [`New SLA Breach Incidents — ${scopeMonthLabel}`, scopeMonthLabel, String(currentMonthBreaches.length), `Incidents whose SLA breached during ${scopeMonthLabel}`],
      [`Total Resolved Incidents — ${scopeMonthLabel}`, scopeMonthLabel, String(totalResolved.length), `Total incidents resolved in ${scopeMonthLabel}`],
      [`Total Resolved Incidents (This Month Created Only) — ${scopeMonthLabel}`, scopeMonthLabel, String(currMonthCreatedResolved.length), `Incidents created and resolved within ${scopeMonthLabel}`],
      [`Previous Month SLA Breach Unresolved Incidents — ${scopePrevLabel}`, scopePrevLabel, String(lastMonthBreachesUnres.length), `Incidents breached in ${scopePrevLabel} and still open`],
      [`Current Month SLA Breach Unresolved Incidents — ${scopeMonthLabel}`, scopeMonthLabel, String(currMonthBreachesUnres.length), `Incidents breached in ${scopeMonthLabel} and still open`],
      [`Previous Month SLA Breach Incidents Resolved in Current Month — ${scopeMonthLabel}`, scopeMonthLabel, String(lastMonthBreachesResolvedInCurrent.length), `Incidents breached in ${scopePrevLabel} and resolved in ${scopeMonthLabel}`],
      [`Previous Month Pending Incidents Resolved in Current Month — ${scopeMonthLabel}`, scopeMonthLabel, String(lastMonthPendingResolvedCurrent.length), `Incidents pending from ${scopePrevLabel} and resolved in ${scopeMonthLabel}`],
      [`Pending Incidents This Month — ${scopeMonthLabel}`, scopeMonthLabel, String(currMonthCreatedPending.length), `Incidents created this month and pending at month-end`],
      [`Previous Month Pending Incidents Still Unresolved — ${scopeMonthLabel}`, scopeMonthLabel, String(lastMonthPendingStillUnres.length), `Incidents pending from ${scopePrevLabel} and still unresolved in ${scopeMonthLabel}`]
    ];

    autoTable(doc, {
      head: [incOverviewHeaders],
      body: incOverviewRows,
      startY: currentY,
      theme: "grid",
      styles: {
        fontSize: 7.2,
        cellPadding: 2,
        halign: "center",
        valign: "middle",
        lineColor: [226, 232, 240],
        lineWidth: 0.15,
        textColor: [30, 41, 59]
      },
      headStyles: {
        fillColor: [30, 58, 138],
        textColor: 255,
        fontSize: 7.4,
        halign: "center",
        valign: "middle",
        fontStyle: "bold"
      },
      alternateRowStyles: {
        fillColor: [248, 250, 252]
      },
      columnStyles: {
        0: { cellWidth: 105, halign: "center", fontStyle: "bold" },
        1: { cellWidth: 44, halign: "center" },
        2: { cellWidth: 32, halign: "center", fontStyle: "bold" },
        3: { cellWidth: 92, halign: "center" }
      },
      margin: { left: 12, right: 12 },
    });

    return (doc as any).lastAutoTable.finalY + 8;
  };

  const drawSLASummaryTable = (startYPos: number, scopeMonthLabel: string, scopePrevLabel: string): number => {
    let currentY = startYPos;
    if (currentY + 45 > pageHeight - 15) {
      doc.addPage();
      currentY = 20;
    }

    doc.setFillColor(190, 24, 93);
    doc.rect(12, currentY, 2.5, 7, "F");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.5);
    doc.setTextColor(30, 41, 59);
    doc.text(`SLA Breach & Compliance Overview Summary — ${scopeMonthLabel}`, 17, currentY + 5.2);
    currentY += 8.5;

    const currMonthBreaches = data.currentMonthBreaches || [];
    const lastMonthBreachesUnres = data.lastMonthBreachesUnresolved || (data.lastMonthBreaches || []).filter((t: any) => {
      const s = String(t.status || "").toLowerCase();
      return s !== "resolved" && s !== "closed";
    });
    const lastMonthBreachesRes = data.lastMonthBreachesResolvedOnly || (data.lastMonthBreaches || []).filter((t: any) => {
      const s = String(t.status || "").toLowerCase();
      return s === "resolved" || s === "closed";
    });
    const prevBreachedResolved = data.lastMonthBreachesResolved || [];

    const slaOverviewHeaders = [
      "SLA Metric / Category",
      "Period",
      "Total Incidents",
      "Operational Scope / Description"
    ];

    const slaOverviewRows = [
      [`Current Month SLA Breach Incidents — ${scopeMonthLabel}`, scopeMonthLabel, String(currMonthBreaches.length), `Incidents whose SLA breached during ${scopeMonthLabel}`],
      [`Previous Month SLA Breach Incidents Not Resolved — ${scopePrevLabel}`, scopePrevLabel, String(lastMonthBreachesUnres.length), `Incidents breached in ${scopePrevLabel} and not resolved`],
      [`Previous Month SLA Breach Incidents Resolved — ${scopeMonthLabel}`, scopeMonthLabel, String(lastMonthBreachesRes.length), `Incidents breached in ${scopePrevLabel} and resolved in current month`],
      [`Previous Month Breached Resolved Incidents — ${scopeMonthLabel}`, scopeMonthLabel, String(prevBreachedResolved.length), `Incidents breached prior to ${scopeMonthLabel} and resolved in ${scopeMonthLabel}`]
    ];

    autoTable(doc, {
      head: [slaOverviewHeaders],
      body: slaOverviewRows,
      startY: currentY,
      theme: "grid",
      styles: {
        fontSize: 7.2,
        cellPadding: 2,
        halign: "center",
        valign: "middle",
        lineColor: [226, 232, 240],
        lineWidth: 0.15,
        textColor: [30, 41, 59]
      },
      headStyles: {
        fillColor: [190, 24, 93],
        textColor: 255,
        fontSize: 7.4,
        fontStyle: "bold"
      },
      alternateRowStyles: {
        fillColor: [255, 241, 242]
      },
      columnStyles: {
        0: { cellWidth: 105, halign: "center", fontStyle: "bold" },
        1: { cellWidth: 44, halign: "center" },
        2: { cellWidth: 32, halign: "center", fontStyle: "bold" },
        3: { cellWidth: 92, halign: "center" }
      },
      margin: { left: 12, right: 12 },
    });

    return (doc as any).lastAutoTable.finalY + 8;
  };

  const drawMonthlyDrillDownTable = (startY: number, items: any[], monthTitle: string = "Selected Month"): number => {
    let y = startY;

    if (y + 35 > pageHeight) {
      doc.addPage();
      y = 20;
    }

    doc.setFontSize(9);
    doc.setFont("helvetica", "bold");
    doc.setTextColor(23, 63, 138);
    doc.text(`Monthly Lifecycle Drill-Down Incidents — ${monthTitle} [${items?.length || 0} total]`, 12, y);
    y += 3.5;

    const dHeaders = [
      "Incident #", "Title", "Customer", "Status", "Priority",
      "Created Date", "SLA Due Date", "SLA Breached Date", "Resolved Date", "Assigned Group", "Agent"
    ];
    const dRows = (!Array.isArray(items) || items.length === 0)
      ? [[{ content: "...", colSpan: dHeaders.length, styles: { halign: "center", fontStyle: "bold", fontSize: 9, textColor: [148, 163, 184] } }]]
      : items.map((t: any) => [
        t.ticket_number || "-",
        t.title || "-",
        t.customer || "-",
        t.status || "-",
        t.priority || "-",
        formatReportDate(t.created_at),
        formatReportDate(t.sla_due_at),
        formatReportDate(t.sla_breached_at),
        formatReportDate(t.resolved_at),
        t.assigned_group || "-",
        t.agent_name || "-"
      ]);

    autoTable(doc, {
      head: [dHeaders],
      body: dRows,
      startY: y,
      theme: "grid",
      styles: {
        fontSize: 6.5,
        cellPadding: 1.5,
        overflow: "linebreak",
        valign: "middle",
        halign: "center",
        lineColor: [226, 232, 240],
        lineWidth: 0.15,
      },
      headStyles: {
        fillColor: [23, 63, 138],
        textColor: 255,
        fontSize: 7,
        fontStyle: "bold",
        halign: "center",
        minCellHeight: 6,
      },
      bodyStyles: { textColor: [51, 65, 85] },
      alternateRowStyles: { fillColor: [248, 250, 252] },
      columnStyles: getTabColumnStyles("monthly"),
      margin: { left: 12, right: 12, bottom: 14 },
    });

    return (doc as any).lastAutoTable.finalY + 6;
  };

  drawPageHeader(true);

  if (tab === "overview") {
    let currentY = 43;

    // 1. Executive Key Performance Indicators
    doc.setFontSize(9);
    doc.setFont("helvetica", "bold");
    doc.setTextColor(23, 63, 138);
    doc.text("1. Executive Key Performance Indicators", 12, currentY);
    currentY += 3;

    const kpiRows = [
      ["Total Incidents", String(data.total_incidents ?? 0), "Resolved Incidents", String(data.resolved ?? 0)],
      ["Active Incidents", String(data.active_incidents ?? data.open_incidents ?? 0), "Closed Incidents", String(data.closed ?? 0)],
      ["In Progress", String(data.in_progress ?? 0), "SLA Compliance Rate", data.sla_compliance_rate != null ? `${data.sla_compliance_rate}%` : "N/A"],
      ["On Hold / Pending", String(data.on_hold ?? 0), "Avg Resolution Time", String(data.avg_resolution_formatted || `${data.avg_resolution_hours ?? 0}h`)],
    ];
    autoTable(doc, {
      head: [["Key Metric", "Count / Value", "Key Metric", "Count / Value"]],
      body: kpiRows,
      startY: currentY,
      theme: "grid",
      styles: { fontSize: 7, cellPadding: 1.6, lineColor: [226, 232, 240], lineWidth: 0.15, halign: "center", valign: "middle" },
      headStyles: { fillColor: [23, 63, 138], textColor: 255, fontSize: 7.5, fontStyle: "bold", halign: "center", valign: "middle" },
      columnStyles: {
        0: { cellWidth: 50, fontStyle: "bold", textColor: [71, 85, 105], halign: "center", valign: "middle" },
        1: { cellWidth: 86, fontStyle: "bold", textColor: [23, 63, 138], halign: "center", valign: "middle" },
        2: { cellWidth: 50, fontStyle: "bold", textColor: [71, 85, 105], halign: "center", valign: "middle" },
        3: { cellWidth: 86, fontStyle: "bold", textColor: [23, 63, 138], halign: "center", valign: "middle" },
      },
      margin: { left: 12, right: 12 },
    });
    currentY = (doc as any).lastAutoTable.finalY + 5;

    // 2. Assignment Groups Breakdown
    const groupBreakdown = data.group_breakdown || [];
    if (groupBreakdown.length > 0) {
      if (currentY + 40 > pageHeight - 15) {
        doc.addPage();
        currentY = 20;
      }
      doc.setFontSize(9);
      doc.setFont("helvetica", "bold");
      doc.setTextColor(23, 63, 138);
      doc.text("2. Assignment Groups Breakdown", 12, currentY);
      currentY += 3;

      const grpHeaders = ["Assignment Group", "Total", "Active", "In Progress", "Resolved", "SLA Met", "SLA Breached", "Compliance %", "Avg Resolution"];
      const grpRows = groupBreakdown.map((g: any) => [
        g.assignment_group || "Unassigned",
        g.total_incidents ?? 0,
        g.open ?? 0,
        g.in_progress ?? 0,
        g.resolved ?? 0,
        g.sla_met ?? 0,
        g.sla_breached ?? 0,
        g.compliance_rate != null ? `${g.compliance_rate}%` : "N/A",
        g.avg_resolution_time || "-",
      ]);
      autoTable(doc, {
        head: [grpHeaders],
        body: grpRows,
        startY: currentY,
        theme: "grid",
        styles: { fontSize: 6.8, cellPadding: 1.6, lineColor: [226, 232, 240], lineWidth: 0.15, halign: "center", valign: "middle" },
        headStyles: { fillColor: [30, 58, 138], textColor: 255, fontSize: 7.2, fontStyle: "bold", halign: "center", valign: "middle" },
        columnStyles: {
          0: { cellWidth: 56, halign: "center" },
          1: { cellWidth: 24, halign: "center" },
          2: { cellWidth: 24, halign: "center" },
          3: { cellWidth: 24, halign: "center" },
          4: { cellWidth: 24, halign: "center" },
          5: { cellWidth: 24, halign: "center" },
          6: { cellWidth: 24, halign: "center" },
          7: { cellWidth: 28, halign: "center" },
          8: { cellWidth: 44, halign: "center" },
        },
        margin: { left: 12, right: 12 },
      });
      currentY = (doc as any).lastAutoTable.finalY + 5;
    }

    // 3. Category Breakdown
    const categoryBreakdown = data.category_breakdown || [];
    if (categoryBreakdown.length > 0) {
      if (currentY + 40 > pageHeight - 15) {
        doc.addPage();
        currentY = 20;
      }
      doc.setFontSize(9);
      doc.setFont("helvetica", "bold");
      doc.setTextColor(23, 63, 138);
      doc.text("3. Incident Category & Classification Breakdown", 12, currentY);
      currentY += 3;

      const catHeaders = ["Category", "Total Incidents", "Active", "Resolved", "SLA Met", "SLA Breached", "Compliance %", "Avg Resolution"];
      const catRows = categoryBreakdown.map((c: any) => [
        c.category || "-",
        c.total_incidents ?? 0,
        c.open ?? 0,
        c.resolved ?? 0,
        c.sla_met ?? 0,
        c.sla_breached ?? 0,
        c.compliance_rate != null ? `${c.compliance_rate}%` : "N/A",
        c.avg_resolution_time || "-",
      ]);
      autoTable(doc, {
        head: [catHeaders],
        body: catRows,
        startY: currentY,
        theme: "grid",
        styles: { fontSize: 6.8, cellPadding: 1.6, lineColor: [226, 232, 240], lineWidth: 0.15, halign: "center", valign: "middle" },
        headStyles: { fillColor: [30, 58, 138], textColor: 255, fontSize: 7.2, fontStyle: "bold", halign: "center", valign: "middle" },
        columnStyles: {
          0: { cellWidth: 65, halign: "center" },
          1: { cellWidth: 28, halign: "center" },
          2: { cellWidth: 28, halign: "center" },
          3: { cellWidth: 28, halign: "center" },
          4: { cellWidth: 26, halign: "center" },
          5: { cellWidth: 26, halign: "center" },
          6: { cellWidth: 32, halign: "center" },
          7: { cellWidth: 39, halign: "center" },
        },
        margin: { left: 12, right: 12 },
      });
      currentY = (doc as any).lastAutoTable.finalY + 5;
    }

    // 4. SLA Performance by Priority Category
    const priSla = data.priority_sla_breakdown || [];
    if (priSla.length > 0) {
      if (currentY + 40 > pageHeight - 15) {
        doc.addPage();
        currentY = 20;
      }
      doc.setFontSize(9);
      doc.setFont("helvetica", "bold");
      doc.setTextColor(23, 63, 138);
      doc.text("4. SLA Performance by Priority (SLA Category)", 12, currentY);
      currentY += 3;

      const priHeaders = ["Priority / SLA Tier", "Total Incidents", "SLA Met", "SLA Breached", "Compliance Rate %"];
      const priRows = priSla.map((p: any) => [
        p.priority || "-",
        p.total ?? 0,
        p.sla_met ?? 0,
        p.sla_breached ?? 0,
        p.compliance_rate != null ? `${p.compliance_rate}%` : "N/A",
      ]);
      autoTable(doc, {
        head: [priHeaders],
        body: priRows,
        startY: currentY,
        theme: "grid",
        styles: { fontSize: 6.8, cellPadding: 1.6, lineColor: [226, 232, 240], lineWidth: 0.15, halign: "center", valign: "middle" },
        headStyles: { fillColor: [30, 58, 138], textColor: 255, fontSize: 7.2, fontStyle: "bold", halign: "center", valign: "middle" },
        columnStyles: {
          0: { cellWidth: 72, halign: "center" },
          1: { cellWidth: 50, halign: "center" },
          2: { cellWidth: 50, halign: "center" },
          3: { cellWidth: 50, halign: "center" },
          4: { cellWidth: 50, halign: "center" },
        },
        margin: { left: 12, right: 12 },
      });
      currentY = (doc as any).lastAutoTable.finalY + 6;
    }

    // 5. Monthly Incident & SLA Overview (Previous & Current Month)
    const monthlyData = data.monthlyData || data;
    const allMonths = Array.isArray(monthlyData?.months_summary) ? monthlyData.months_summary : [];
    const targetMonthStr = (filters as any)?.month || data?.selected_month?.month_str || new Date().toISOString().slice(0, 7);
    const currIdx = allMonths.findIndex((m: any) => m.month_str === targetMonthStr);
    const monthsSummary = currIdx !== -1
      ? allMonths.slice(Math.max(0, currIdx - 1), currIdx + 1)
      : allMonths.slice(-2);

    if (monthsSummary.length > 0) {
      if (currentY + 45 > pageHeight) {
        doc.addPage();
        currentY = 20;
      }
      doc.setFontSize(9);
      doc.setFont("helvetica", "bold");
      doc.setTextColor(23, 63, 138);
      doc.text("5. Monthly Incident & SLA Overview (Previous & Current Month)", 12, currentY);
      currentY += 3;

      const monthlyHeaders = [
        "Month",
        "Total Raised",
        "Total Resolved",
        "Total Closed",
        "New SLA Breaches",
        "Previous Month Breached Resolved",
        "Pending at Month-End"
      ];
      const monthlyRows = monthsSummary.map((m: any) => [
        m.full_label || m.month_label || "-",
        String(m.raised ?? 0),
        String(m.resolved ?? 0),
        String(m.closed ?? 0),
        String(m.new_breaches ?? 0),
        String(m.prev_breached_resolved ?? 0),
        String(m.pending ?? 0),
      ]);

      autoTable(doc, {
        head: [monthlyHeaders],
        body: monthlyRows,
        startY: currentY,
        theme: "grid",
        styles: { fontSize: 6.8, cellPadding: 1.6, lineColor: [226, 232, 240], lineWidth: 0.15, halign: "center", valign: "middle" },
        headStyles: { fillColor: [30, 58, 138], textColor: 255, fontSize: 7.2, fontStyle: "bold", halign: "center", valign: "middle" },
        columnStyles: {
          0: { cellWidth: 45, halign: "center" },
          1: { cellWidth: 36, halign: "center" },
          2: { cellWidth: 36, halign: "center" },
          3: { cellWidth: 36, halign: "center" },
          4: { cellWidth: 38, halign: "center" },
          5: { cellWidth: 44, halign: "center" },
          6: { cellWidth: 38, halign: "center" },
        },
        margin: { left: 12, right: 12 },
      });
      currentY = (doc as any).lastAutoTable.finalY + 6;
    }

    const currentMonthLabel = data.selectedMonthLabel || monthlyData?.selected_month?.full_label || monthlyData?.selected_month?.month_label || "Current Month";
    const prevMonthLabel = data.prevMonthLabel || "Previous Month";

    // 12 Overview Metrics Data
    const totalRaised = data.thisMonthRaised || [];
    const totalResolved = data.thisMonthResolved || [];
    const prevIncResolvedCurrent = data.prevIncidentsResolvedCurrent || [];
    const newBreaches = data.currentMonthBreaches || [];
    const prevBreachedResolved = data.lastMonthBreachesResolved || [];

    const currMonthCreatedResolved = data.currMonthCreatedResolved || totalResolved.filter((t: any) => {
      if (!t.created_at) return true;
      return !prevIncResolvedCurrent.some((p: any) => p.id === t.id);
    });

    const currMonthBreaches = data.currentMonthBreaches || [];
    const lastMonthPending = data.lastMonthPending || data.prevMonthPending || [];
    const currentMonthPending = data.thisMonthPending || [];
    const lastMonthPendingStillUnres = data.lastMonthPendingStillUnresolved || lastMonthPending.filter((t: any) => {
      const s = String(t.status || "").toLowerCase();
      return s !== "resolved" && s !== "closed";
    });

    const lastMonthBreachesUnres = data.lastMonthBreachesUnresolved || (data.lastMonthBreaches || []).filter((t: any) => {
      const s = String(t.status || "").toLowerCase();
      return s !== "resolved" && s !== "closed";
    });

    const currMonthBreachesUnres = data.currMonthBreachesUnresolved || (data.currentMonthBreaches || []).filter((t: any) => {
      const s = String(t.status || "").toLowerCase();
      return s !== "resolved" && s !== "closed";
    });

    // 6. Consolidated Overview Summary Table (Listing all 12 metrics)
    const overviewSummaryHeaders = [
      "Lifecycle Metric / Category",
      "Period",
      "Total Incidents",
      "Operational Scope / Description"
    ];

    const overviewSummaryRows = [
      [`Total Raised Incidents — ${currentMonthLabel}`, currentMonthLabel, String(totalRaised.length), `Total incidents created in ${currentMonthLabel}`],
      [`Total Resolved Incidents — ${currentMonthLabel}`, currentMonthLabel, String(totalResolved.length), `Total incidents resolved in ${currentMonthLabel}`],
      [`Previous Month Incidents Resolved in Current Month — ${currentMonthLabel}`, currentMonthLabel, String(prevIncResolvedCurrent.length), `Incidents created prior to ${currentMonthLabel} and resolved in current month`],
      [`New SLA Breach Incidents — ${currentMonthLabel}`, currentMonthLabel, String(newBreaches.length), `Incidents whose SLA breached during ${currentMonthLabel}`],
      [`Previous Month Breached Resolved Incidents — ${currentMonthLabel}`, currentMonthLabel, String(prevBreachedResolved.length), `Incidents breached prior to ${currentMonthLabel} and resolved in ${currentMonthLabel}`],
      [`Previous Month Pending Incidents Still Unresolved in Current Month — ${currentMonthLabel}`, currentMonthLabel, String(lastMonthPendingStillUnres.length), `Incidents pending from ${prevMonthLabel} and still unresolved in ${currentMonthLabel}`],
      [`Current Month Incidents Resolved — ${currentMonthLabel}`, currentMonthLabel, String(currMonthCreatedResolved.length), `Incidents created and resolved in ${currentMonthLabel}`],
      [`Current Month SLA Breach Incidents — ${currentMonthLabel}`, currentMonthLabel, String(currMonthBreaches.length), `Incidents with SLA breach recorded in ${currentMonthLabel}`],
      [`Previous Month Pending Incidents — ${prevMonthLabel}`, prevMonthLabel, String(lastMonthPending.length), `Incidents pending from ${prevMonthLabel}`],
      [`Current Month Pending Incidents — ${currentMonthLabel}`, currentMonthLabel, String(currentMonthPending.length), `Active unresolved incidents pending at month-end`],
      [`Previous Month SLA Breach Unresolved Incidents — ${prevMonthLabel}`, prevMonthLabel, String(lastMonthBreachesUnres.length), `Incidents breached in ${prevMonthLabel} and still unresolved`],
      [`Current Month SLA Breach Unresolved Incidents — ${currentMonthLabel}`, currentMonthLabel, String(currMonthBreachesUnres.length), `Incidents breached in ${currentMonthLabel} and still unresolved`]
    ];

    if (currentY + 70 > pageHeight - 15) {
      doc.addPage();
      currentY = 20;
    }

    doc.setFillColor(30, 58, 138);
    doc.rect(12, currentY, 2.5, 7, "F");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.5);
    doc.setTextColor(30, 41, 59);
    doc.text(`6. Monthly Incident & SLA Overview Summary — ${currentMonthLabel}`, 17, currentY + 5.2);
    currentY += 8.5;

    autoTable(doc, {
      head: [overviewSummaryHeaders],
      body: overviewSummaryRows,
      startY: currentY,
      theme: "grid",
      styles: {
        fontSize: 7.2,
        cellPadding: 2,
        halign: "center",
        valign: "middle",
        lineColor: [226, 232, 240],
        lineWidth: 0.15,
        textColor: [30, 41, 59]
      },
      headStyles: {
        fillColor: [30, 58, 138],
        textColor: 255,
        fontSize: 7.4,
        halign: "center",
        valign: "middle",
        fontStyle: "bold"
      },
      alternateRowStyles: {
        fillColor: [248, 250, 252]
      },
      columnStyles: {
        0: { cellWidth: 105, halign: "center", fontStyle: "bold" },
        1: { cellWidth: 44, halign: "center" },
        2: { cellWidth: 32, halign: "center", fontStyle: "bold" },
        3: { cellWidth: 92, halign: "center" }
      },
      margin: { left: 12, right: 12 },
    });

    currentY = (doc as any).lastAutoTable.finalY + 8;
  } else if (tab === "monthly") {
    let currentY = 43;
    currentY = renderCustomerEscalationsPdfTable(doc, data, currentY, pageHeight);

    // 1. Monthly Incident & SLA Overview (Previous & Current Month only)
    const allMonths = Array.isArray(data?.months_summary) ? data.months_summary : [];
    const targetMonthStr = (filters as any)?.month || data?.selected_month?.month_str || new Date().toISOString().slice(0, 7);
    const currIdx = allMonths.findIndex((m: any) => m.month_str === targetMonthStr);
    const monthsSummary = currIdx !== -1
      ? allMonths.slice(Math.max(0, currIdx - 1), currIdx + 1)
      : allMonths.slice(-2);

    const sm = data?.selected_month || {};
    const monthTitle = data.selectedMonthLabel || sm.full_label || sm.month_label || "Selected Month";
    const prevMonthLabel = data.prevMonthLabel || "Previous Month";

    if (monthsSummary.length > 0) {
      if (currentY + 45 > pageHeight) {
        doc.addPage();
        currentY = 20;
      }
      doc.setFontSize(9);
      doc.setFont("helvetica", "bold");
      doc.setTextColor(23, 63, 138);
      doc.text("Monthly Incident & SLA Overview (Previous & Current Month)", 12, currentY);
      currentY += 3;

      const monthlyHeaders = [
        "Month",
        "Total Raised",
        "Total Resolved",
        "Total Closed",
        "New SLA Breaches",
        "Previous Month Breached Resolved",
        "Pending at Month-End"
      ];
      const monthlyRows = monthsSummary.map((m: any) => [
        m.full_label || m.month_label,
        String(m.raised ?? 0),
        String(m.resolved ?? 0),
        String(m.closed ?? 0),
        String(m.new_breaches ?? 0),
        String(m.prev_breached_resolved ?? 0),
        String(m.pending ?? 0),
      ]);

      autoTable(doc, {
        head: [monthlyHeaders],
        body: monthlyRows,
        startY: currentY,
        theme: "grid",
        styles: { fontSize: 6.8, cellPadding: 1.6, lineColor: [226, 232, 240], lineWidth: 0.15, halign: "center", valign: "middle" },
        headStyles: { fillColor: [30, 58, 138], textColor: 255, fontSize: 7.2, fontStyle: "bold", halign: "center", valign: "middle" },
        columnStyles: {
          0: { cellWidth: 45, halign: "center" },
          1: { cellWidth: 36, halign: "center" },
          2: { cellWidth: 36, halign: "center" },
          3: { cellWidth: 36, halign: "center" },
          4: { cellWidth: 38, halign: "center" },
          5: { cellWidth: 44, halign: "center" },
          6: { cellWidth: 38, halign: "center" },
        },
        margin: { left: 12, right: 12 },
      });
      currentY = (doc as any).lastAutoTable.finalY + 6;
    }

    const raisedCount = Array.isArray(data.thisMonthRaised) ? data.thisMonthRaised.length : (sm.raised ?? 0);
    const resolvedCount = Array.isArray(data.thisMonthResolved) ? data.thisMonthResolved.length : (sm.resolved ?? 0);
    const prevIncidentsResCurrentCount = Array.isArray(data.prevIncidentsResolvedCurrent) ? data.prevIncidentsResolvedCurrent.length : 0;
    const prevMonthResCount = Array.isArray(data.prevMonthResolved) ? data.prevMonthResolved.length : 0;
    const lastMonthPendingResCurrentCount = Array.isArray(data.lastMonthPendingResolvedCurrent)
      ? data.lastMonthPendingResolvedCurrent.length
      : prevIncidentsResCurrentCount;
    const newBreachesCount = Array.isArray(data.currentMonthBreaches) ? data.currentMonthBreaches.length : (sm.new_breaches ?? 0);
    const prevBreachedResCount = Array.isArray(data.lastMonthBreachesResolved) ? data.lastMonthBreachesResolved.length : (sm.prev_breached_resolved ?? 0);
    const pendingCount = Array.isArray(data.thisMonthPending) ? data.thisMonthPending.length : (sm.pending ?? 0);
    const lastMonthBreachesCount = Array.isArray(data.lastMonthBreaches) ? data.lastMonthBreaches.length : 0;
    const priorBreachedUnresCount = Array.isArray(data.priorBreachedUnresolved) ? data.priorBreachedUnresolved.length : (sm.prior_breached_unresolved ?? 0);
    const drillDownItems = data?.table?.items || [];
    const drillDownCount = drillDownItems.length;

    // 2. Consolidated Monthly Incident & SLA Lifecycle Overview Summary Table
    if (currentY + 65 > pageHeight - 15) {
      doc.addPage();
      currentY = 20;
    }

    doc.setFillColor(30, 58, 138);
    doc.rect(12, currentY, 2.5, 7, "F");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.5);
    doc.setTextColor(30, 41, 59);
    doc.text(`2. Monthly Incident & SLA Lifecycle Overview Summary — ${monthTitle}`, 17, currentY + 5.2);
    currentY += 8.5;

    const lifecycleOverviewHeaders = [
      "Lifecycle Metric / Category",
      "Period",
      "Total Incidents",
      "Operational Scope / Description"
    ];

    const lifecycleOverviewRows = [
      [
        `Total Raised Incidents — ${monthTitle}`,
        monthTitle,
        String(raisedCount),
        `Total incidents created in ${monthTitle}`
      ],
      [
        `Total Resolved Incidents — ${monthTitle}`,
        monthTitle,
        String(resolvedCount),
        `Total incidents resolved in ${monthTitle}`
      ],
      [
        `Previous Month Incidents Resolved in Current Month — ${monthTitle}`,
        monthTitle,
        String(prevIncidentsResCurrentCount),
        `Incidents created prior to ${monthTitle} and resolved in ${monthTitle}`
      ],
      [
        `Previous Month Resolved Incidents — ${prevMonthLabel}`,
        prevMonthLabel,
        String(prevMonthResCount),
        `Incidents resolved in ${prevMonthLabel}`
      ],
      [
        `Previous Month Pending Incidents Resolved in Current Month — ${monthTitle}`,
        monthTitle,
        String(lastMonthPendingResCurrentCount),
        `Incidents pending from ${prevMonthLabel} and resolved in ${monthTitle}`
      ],
      [
        `New SLA Breach Incidents — ${monthTitle}`,
        monthTitle,
        String(newBreachesCount),
        `Incidents whose SLA breached during ${monthTitle}`
      ],
      [
        `Previous Month Breached Resolved Incidents — ${monthTitle}`,
        monthTitle,
        String(prevBreachedResCount),
        `Incidents breached prior to ${monthTitle} and resolved in ${monthTitle}`
      ],
      [
        `Pending Incidents at Month-End — ${monthTitle}`,
        monthTitle,
        String(pendingCount),
        `Active unresolved incidents at month-end`
      ],
      [
        `Previous Month SLA Breach Incidents — ${prevMonthLabel}`,
        prevMonthLabel,
        String(lastMonthBreachesCount),
        `Incidents with SLA breaches in ${prevMonthLabel}`
      ],
      [
        `Prior Breached Still Unresolved Incidents — ${monthTitle}`,
        monthTitle,
        String(priorBreachedUnresCount),
        `Incidents breached prior to ${monthTitle} and still open`
      ]
    ];

    if (drillDownCount > 0) {
      lifecycleOverviewRows.push([
        `Monthly Drill-Down Incidents — ${monthTitle}`,
        monthTitle,
        String(drillDownCount),
        `Drill-down incident records for ${monthTitle}`
      ]);
    }

    autoTable(doc, {
      head: [lifecycleOverviewHeaders],
      body: lifecycleOverviewRows,
      startY: currentY,
      theme: "grid",
      styles: {
        fontSize: 7.2,
        cellPadding: 2,
        halign: "center",
        valign: "middle",
        lineColor: [226, 232, 240],
        lineWidth: 0.15,
        textColor: [30, 41, 59]
      },
      headStyles: {
        fillColor: [30, 58, 138],
        textColor: 255,
        fontSize: 7.4,
        halign: "center",
        valign: "middle",
        fontStyle: "bold"
      },
      alternateRowStyles: {
        fillColor: [248, 250, 252]
      },
      columnStyles: {
        0: { cellWidth: 105, halign: "center", fontStyle: "bold" },
        1: { cellWidth: 44, halign: "center" },
        2: { cellWidth: 32, halign: "center", fontStyle: "bold" },
        3: { cellWidth: 92, halign: "center" }
      },
      margin: { left: 12, right: 12 },
    });

    currentY = (doc as any).lastAutoTable.finalY + 8;

    // 3. Dedicated Lifecycle Incident Tables
    // (a) Total Raised Incidents
    currentY = drawIncidentLifecycleTable(
      currentY,
      data.thisMonthRaised || [],
      `Total Raised Incidents — ${monthTitle}`,
      [30, 58, 138],
      [239, 246, 255],
      false
    );

    // (b) Total Resolved Incidents
    currentY = drawIncidentLifecycleTable(
      currentY,
      data.thisMonthResolved || [],
      `Total Resolved Incidents — ${monthTitle}`,
      [4, 120, 87],
      [236, 253, 245],
      true
    );

    // Previous Month Incidents Resolved in Current Month Table
    currentY = drawIncidentLifecycleTable(
      currentY,
      data.prevIncidentsResolvedCurrent || [],
      `Previous Month Incidents Resolved in Current Month — ${monthTitle}`,
      [16, 185, 129],
      [240, 253, 244],
      true
    );

    // Previous Month Resolved Incidents Table
    currentY = drawIncidentLifecycleTable(
      currentY,
      data.prevMonthResolved || [],
      `Previous Month Resolved Incidents — ${prevMonthLabel}`,
      [5, 150, 105],
      [240, 253, 244],
      true
    );

    // Previous Month Pending Incidents Resolved in Current Month Table
    currentY = drawIncidentLifecycleTable(
      currentY,
      data.lastMonthPendingResolvedCurrent || data.prevIncidentsResolvedCurrent || [],
      `Previous Month Pending Incidents Resolved in Current Month — ${monthTitle}`,
      [14, 165, 233],
      [240, 249, 255],
      true
    );

    // (c) New SLA Breach Incidents
    currentY = drawIncidentLifecycleTable(
      currentY,
      data.currentMonthBreaches || [],
      `New SLA Breach Incidents — ${monthTitle}`,
      [190, 24, 93],
      [255, 241, 242],
      false
    );

    // (d) Previous Month Breached Resolved Incidents
    currentY = drawIncidentLifecycleTable(
      currentY,
      data.lastMonthBreachesResolved || [],
      `Previous Month Breached Resolved Incidents — ${monthTitle}`,
      [180, 83, 9],
      [254, 243, 199],
      true
    );

    // (e) Pending Incidents at Month-End
    currentY = drawIncidentLifecycleTable(
      currentY,
      data.thisMonthPending || [],
      `Pending Incidents at Month-End — ${monthTitle}`,
      [67, 56, 202],
      [238, 242, 255],
      false
    );

    // (f) Previous Month SLA Breach Incidents
    currentY = drawIncidentLifecycleTable(
      currentY,
      data.lastMonthBreaches || [],
      `Previous Month SLA Breach Incidents — ${prevMonthLabel}`,
      [159, 18, 57],
      [255, 241, 242],
      false
    );

    // (g) Prior Breached Still Unresolved Incidents
    currentY = drawIncidentLifecycleTable(
      currentY,
      data.priorBreachedUnresolved || [],
      `Prior Breached Still Unresolved Incidents — ${monthTitle}`,
      [225, 29, 72],
      [255, 241, 242],
      false
    );

    // (h) Drill-Down Incident Records Table
    if (headers.length > 0) {
      if (currentY + 35 > pageHeight) {
        doc.addPage();
        currentY = 20;
      }
      doc.setFontSize(9);
      doc.setFont("helvetica", "bold");
      doc.setTextColor(23, 63, 138);
      const metricLabel = data?.table?.metric ? ` (${data.table.metric.replace(/_/g, " ").toUpperCase()})` : "";
      doc.text(`Drill-Down Incident Records — ${monthTitle}${metricLabel} [${rows.length} total]`, 12, currentY);
      currentY += 3;

      const drillBody = rows.length > 0
        ? rows
        : [[{ content: "...", colSpan: headers.length, styles: { halign: "center", fontStyle: "bold", fontSize: 9, textColor: [148, 163, 184] } }]];

      autoTable(doc, {
        head: [headers],
        body: drillBody,
        startY: currentY,
        theme: "grid",
        styles: {
          fontSize: 6.8,
          cellPadding: 1.8,
          overflow: "linebreak",
          valign: "middle",
          lineColor: [226, 232, 240],
          lineWidth: 0.15,
        },
        headStyles: {
          fillColor: [23, 63, 138],
          textColor: 255,
          fontSize: 7.2,
          fontStyle: "bold",
          halign: "center",
          valign: "middle",
          minCellHeight: 6.5,
        },
        bodyStyles: {
          textColor: [51, 65, 85],
        },
        alternateRowStyles: {
          fillColor: [248, 250, 252],
        },
        columnStyles: getTabColumnStyles("monthly"),
        margin: { left: 12, right: 12, bottom: 14 },
      });
    }
  } else {
    // Other tabs: standard table
    let startY = 44;

    const kpis: string[] = [];
    if (tab === "agents" && Array.isArray(data.table)) {
      const totAssigned = data.table.reduce((s: number, r: any) => s + (r.assigned || 0), 0);
      const totInProgress = data.table.reduce((s: number, r: any) => s + (r.in_progress ?? r.open ?? 0), 0);
      const totResolved = data.table.reduce((s: number, r: any) => s + (r.resolved || 0), 0);
      const totMet = data.table.reduce((s: number, r: any) => s + (r.sla_met ?? Math.max(0, (r.assigned || 0) - (r.sla_breached || 0))), 0);
      const totBreached = data.table.reduce((s: number, r: any) => s + (r.sla_breached || 0), 0);
      const overallSla = totAssigned > 0 ? ((totMet / totAssigned) * 100).toFixed(1) : "100.0";
      kpis.push(`Assigned: ${totAssigned}`);
      kpis.push(`In Progress: ${totInProgress}`);
      kpis.push(`Resolved: ${totResolved}`);
      kpis.push(`SLA Met: ${totMet}`);
      kpis.push(`SLA Breached: ${totBreached}`);
      kpis.push(`SLA: ${overallSla}%`);
    } else if (tab === "assignment_groups") {
      const tot = data.total_assigned ?? (Array.isArray(data.table) ? data.table.reduce((s: number, r: any) => s + (r.total_incidents || 0), 0) : 0);
      const inProg = Array.isArray(data.table) ? data.table.reduce((s: number, r: any) => s + (r.in_progress || 0), 0) : 0;
      const res = data.resolved ?? (Array.isArray(data.table) ? data.table.reduce((s: number, r: any) => s + (r.resolved || 0), 0) : 0);
      const met = Array.isArray(data.table) ? data.table.reduce((s: number, r: any) => s + (r.sla_met ?? Math.max(0, (r.total_incidents || 0) - (r.sla_breached || 0))), 0) : 0;
      const breached = Array.isArray(data.table) ? data.table.reduce((s: number, r: any) => s + (r.sla_breached || 0), 0) : 0;
      const overallSla = tot > 0 ? ((met / tot) * 100).toFixed(1) : "100.0";
      kpis.push(`Total: ${tot}`);
      kpis.push(`In Progress: ${inProg}`);
      kpis.push(`Resolved: ${res}`);
      kpis.push(`SLA Met: ${met}`);
      kpis.push(`SLA Breached: ${breached}`);
      kpis.push(`SLA: ${overallSla}%`);
    } else if (data) {
      if (data.total_incidents !== undefined) kpis.push(`Total: ${data.total_incidents}`);
      if (data.open !== undefined) kpis.push(`Active: ${data.open}`);
      if (data.resolved !== undefined) kpis.push(`Resolved: ${data.resolved}`);
      if (data.compliance_rate !== undefined) kpis.push(`SLA: ${data.compliance_rate}%`);
      if (data.avg_resolution_time !== undefined) kpis.push(`Avg Res: ${data.avg_resolution_time}`);
      if (data.total_reopened !== undefined) kpis.push(`Reopened: ${data.total_reopened}`);
    }

    if (kpis.length > 0) {
      doc.setFillColor(241, 245, 249);
      doc.roundedRect(12, startY, pageWidth - 24, 7, 1.5, 1.5, "F");
      doc.setFontSize(7.5);
      doc.setFont("helvetica", "bold");
      doc.setTextColor(23, 63, 138);
      doc.text(kpis.join("    •    "), 16, startY + 4.8);
      startY += 10;
    }

    if (headers.length > 0) {
      const standardBody = rows.length > 0
        ? rows
        : [[{ content: "...", colSpan: headers.length, styles: { halign: "center", fontStyle: "bold", fontSize: 9, textColor: [148, 163, 184] } }]];

      const isCompactGroupTable = tab === "assignment_groups";
      autoTable(doc, {
        head: [headers],
        body: standardBody,
        startY: startY,
        theme: "grid",
        styles: {
          fontSize: isCompactGroupTable ? 6.8 : 7.2,
          cellPadding: isCompactGroupTable ? 1.3 : 2,
          overflow: "linebreak",
          valign: "middle",
          lineColor: [226, 232, 240],
          lineWidth: 0.15,
        },
        headStyles: {
          fillColor: [23, 63, 138],
          textColor: 255,
          fontSize: isCompactGroupTable ? 6.6 : 7.5,
          fontStyle: "bold",
          halign: "center",
          valign: "middle",
          minCellHeight: 7,
        },
        bodyStyles: {
          textColor: [51, 65, 85],
        },
        alternateRowStyles: {
          fillColor: [248, 250, 252],
        },
        columnStyles: getTabColumnStyles(tab),
        margin: { left: 12, right: 12, bottom: 14 },
      });
    }
  }

  // Global Page Footer
  const totalPages = (doc.internal as any).getNumberOfPages();
  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i);
    doc.setFontSize(7.5);
    doc.setFont("helvetica", "normal");
    doc.setTextColor(148, 163, 184);
    const pageText = `Page ${i} of ${totalPages}`;
    doc.text(pageText, pageWidth - 24, pageHeight - 6);
    doc.text("Scaloz ITSM Enterprise Reporting Platform • Confidential", 12, pageHeight - 6);
  }

  doc.save(filename);
}
