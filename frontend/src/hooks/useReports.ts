import { useQuery } from "@tanstack/react-query";
import { api } from "../lib/api";
import { useAuthStore } from "../store/authStore";

export interface TrendItem {
  day: string;
  date: string;
  created: number;
  resolved: number;
}

export interface ReportsSummary {
  total_tickets: number;
  open_tickets: number;
  resolved_tickets: number;
  sla_compliance_rate: number;
  avg_resolution_hours: number;
  by_priority: Record<string, number>;
  by_group: Record<string, number>;
  by_status: Record<string, number>;
  resp_breached_count?: number;
  res_breached_count?: number;
  at_risk_count?: number;
  resp_compliance_rate?: number;
  res_compliance_rate?: number;
  total_customers?: number;
  active_staff_count?: number;
  active_incidents?: number;
  critical_p1_count?: number;
  trend_7d?: TrendItem[];
  sparklines?: Record<string, number[]>;
}


export interface ReportsSummaryDateParams {
  date_range?: string;
  start_date?: string;
  end_date?: string;
}

export const useReportsSummary = (
  group: string = "All",
  customer_id?: string,
  dateParams?: ReportsSummaryDateParams
) => {
  const user = useAuthStore((s) => s.user);
  return useQuery({
    queryKey: [
      "reports-summary",
      user?.id,
      user?.msp_id,
      user?.customer_id,
      group,
      customer_id,
      dateParams?.date_range,
      dateParams?.start_date,
      dateParams?.end_date,
    ],
    queryFn: async () => {
      const { data } = await api.get<ReportsSummary>("/reports/summary", {
        params: {
          group,
          ...(customer_id ? { customer_id } : {}),
          ...(dateParams?.date_range ? { date_range: dateParams.date_range } : {}),
          ...(dateParams?.start_date ? { start_date: dateParams.start_date } : {}),
          ...(dateParams?.end_date ? { end_date: dateParams.end_date } : {}),
        },
      });
      return data;
    },
    staleTime: 30000,
    placeholderData: (prev) => prev,
  });
};

// ─────────────────────────────────────────────────────────────────────────────
// Enterprise Reporting Interfaces & Hooks
// ─────────────────────────────────────────────────────────────────────────────

export interface ReportsFilterState {
  date_range: string;
  start_date?: string;
  end_date?: string;
  customer_id?: string;
  group?: string;
  agent_id?: string;
  priority?: string;
  category?: string;
  status?: string;
  month?: string;
  year?: number;
  metric?: string;
}

export interface CustomerEscalatedMetrics {
  total_incidents: number;
  raised_current_month: number;
  resolved_current_month: number;
  last_month_unresolved: number;
  sla_breached: number;
}

export interface MonthlySummaryItem {
  year: number;
  month: number;
  month_str: string;
  month_label: string;
  full_label: string;
  raised: number;
  resolved: number;
  closed?: number;
  new_breaches: number;
  prev_breached_resolved: number;
  prior_breached_unresolved?: number;
  pending: number;
  customer_escalated?: CustomerEscalatedMetrics;
}

export interface MonthlyIncidentItem {
  id: string;
  ticket_number: string;
  title: string;
  customer: string;
  priority: string;
  status: string;
  created_at: string | null;
  sla_due_at: string | null;
  sla_breached_at: string | null;
  resolved_at: string | null;
  assigned_group: string;
  agent_name: string;
  resolution_breached: boolean;
}

export interface MonthlyReportData {
  selected_month: MonthlySummaryItem;
  months_summary: MonthlySummaryItem[];
  table: {
    total: number;
    page: number;
    page_size: number;
    metric: string;
    items: MonthlyIncidentItem[];
  };
}

export interface ReportsMetadata {
  customers: Array<{ id: string; name: string }>;
  assignment_groups: Array<{ id: string; name: string }>;
  agents: Array<{ id: string; name: string }>;
  categories: string[];
  subcategories: Record<string, string[]>;
  priorities: string[];
  statuses: string[];
  rbac: {
    reporting_role?: "msp_admin" | "customer_admin" | "manager" | "agent" | "end_user";
    is_msp_admin: boolean;
    is_customer_admin: boolean;
    is_manager?: boolean;
    is_agent?: boolean;
    is_msp_staff?: boolean;
    customer_id?: string;
  };
}

export const useReportsMeta = () => {
  const user = useAuthStore((s) => s.user);
  return useQuery({
    queryKey: ["reports-meta", user?.id, user?.role, user?.msp_id, user?.customer_id],
    queryFn: async () => {
      const { data } = await api.get<ReportsMetadata>("/reports/meta");
      return data;
    },
    staleTime: 60000,
  });
};

export interface OverviewGroupBreakdownItem {
  assignment_group: string;
  total_incidents: number;
  open: number;
  in_progress: number;
  resolved: number;
  sla_met: number;
  sla_breached: number;
  compliance_rate: number;
  avg_resolution_time: string;
}

export interface OverviewCategoryBreakdownItem {
  category: string;
  total_incidents: number;
  open: number;
  resolved: number;
  sla_met: number;
  sla_breached: number;
  compliance_rate: number;
  avg_resolution_time: string;
}

export interface OverviewPrioritySlaItem {
  priority: string;
  total: number;
  sla_met: number;
  sla_breached: number;
  compliance_rate: number;
}

export interface OverviewAgentSummaryItem {
  agent_id: string;
  agent: string;
  email: string;
  employee_id: string;
  assignment_group: string;
  assigned: number;
  in_progress: number;
  resolved: number;
  sla_met: number;
  sla_breached: number;
  compliance_rate: number;
  avg_resolution_time: string;
}

export interface OverviewTabData {
  total_incidents: number;
  open_incidents: number;
  active_incidents?: number;
  in_progress: number;
  on_hold: number;
  resolved: number;
  closed: number;
  reopened?: number;
  sla_compliance_rate: number;
  resp_compliance_rate?: number;
  res_compliance_rate?: number;
  avg_resolution_hours: number;
  avg_resolution_formatted: string;
  priority_distribution: Array<{ name: string; count: number }>;
  status_distribution: Array<{ name: string; count: number }>;
  group_load: Array<{ name: string; count: number }>;
  volume_trend: Array<{ date: string; created: number; resolved: number }>;
  group_breakdown?: OverviewGroupBreakdownItem[];
  category_breakdown?: OverviewCategoryBreakdownItem[];
  priority_sla_breakdown?: OverviewPrioritySlaItem[];
  agents_summary?: OverviewAgentSummaryItem[];
}

export interface IncidentsTableItem {
  id: string;
  ticket_number: string;
  title: string;
  customer: string;
  priority: string;
  status: string;
  assignment_group: string;
  assigned_agent: string;
  created_date: string | null;
  resolved_date: string | null;
  sla_status: string;
  response_sla?: string;
  resolution_sla?: string;
}

export interface IncidentsTabData {
  total_incidents: number;
  open: number;
  resolved: number;
  closed: number;
  reopened: number;
  unassigned: number;
  created_trend: Array<{ date: string; count: number }>;
  resolved_trend: Array<{ date: string; count: number }>;
  created_vs_resolved: Array<{ date: string; created: number; resolved: number }>;
  status_distribution: Array<{ name: string; count: number }>;
  priority_distribution: Array<{ name: string; count: number }>;
  table: {
    total: number;
    page: number;
    page_size: number;
    items: IncidentsTableItem[];
  };
}

export interface SLATabData {
  total_incidents?: number;
  compliance_rate: number;
  sla_met: number;
  sla_breached: number;
  sla_at_risk: number;
  response_sla?: {
    evaluated: number;
    met: number;
    breached: number;
    compliance_rate: number;
    avg_time: string;
  };
  resolution_sla?: {
    evaluated: number;
    met: number;
    breached: number;
    compliance_rate: number;
    avg_time: string;
  };
  avg_first_response_time: string;
  avg_resolution_time: string;
  compliance_trend: Array<{
    date: string;
    compliance: number;
    response_compliance?: number;
    resolution_compliance?: number;
  }>;
  breach_trend: Array<{
    date: string;
    breached: number;
    response_breached?: number;
    resolution_breached?: number;
    met: number;
  }>;
  status_distribution: Array<{ name: string; count: number }>;
  priority_performance: Array<{
    priority: string;
    total: number;
    met: number;
    breached: number;
    compliance: number;
    response_breached?: number;
    response_met?: number;
    response_compliance?: number;
    resolution_breached?: number;
    resolution_met?: number;
    resolution_compliance?: number;
  }>;
  group_performance: Array<{
    group: string;
    total: number;
    met: number;
    breached: number;
    compliance: number;
    response_breached?: number;
    response_compliance?: number;
    resolution_breached?: number;
    resolution_compliance?: number;
  }>;
  table: Array<{
    assignment_group: string;
    total_incidents: number;
    sla_met: number;
    sla_breached: number;
    compliance_rate: number;
    response_breached?: number;
    response_compliance?: number;
    resolution_breached?: number;
    resolution_compliance?: number;
    avg_response_time: string;
    avg_resolution_time: string;
  }>;
}

export interface GroupMemberPerson {
  id: string;
  name: string;
  email?: string;
  employee_id?: string;
  role?: string;
}

export interface GroupMonthlyIncidentItem {
  id: string;
  ticket_number: string;
  title: string;
  customer: string;
  priority: string;
  status: string;
  assignment_group: string;
  assigned_agent: string;
  created_date: string | null;
  resolved_date: string | null;
  updated_date?: string | null;
  sla_status: string;
  response_sla?: string;
  resolution_sla?: string;
}

export interface AssignmentGroupsTabData {
  total_groups: number;
  active_groups?: number;
  total_members?: number;
  total_assigned: number;
  unassigned: number;
  open_backlog: number;
  resolved: number;
  heaviest_group?: { name: string; count: number };
  lightest_group?: { name: string; count: number };
  avg_tickets_per_group?: number;
  group_load: Array<{ name: string; count: number }>;
  group_backlog?: Array<{ name: string; count: number }>;
  group_sla: Array<{ name: string; compliance: number }>;
  group_resolution: Array<{ name: string; avg_hours: number }>;
  previous_month_label?: string;
  current_month_label?: string;
  selected_group?: {
    id?: string | null;
    name: string;
    managers: GroupMemberPerson[];
    manager_name: string;
    agents: GroupMemberPerson[];
    agent_names: string;
    agent_count: number;
  } | null;
  previous_month_incidents?: GroupMonthlyIncidentItem[];
  current_month_incidents?: GroupMonthlyIncidentItem[];
  table: Array<{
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
  }>;
}

export interface AgentsTabData {
  table: Array<{
    agent_id: string;
    agent: string;
    email?: string;
    employee_id?: string;
    assignment_group: string;
    assignment_groups?: string[];
    assigned: number;
    open: number;
    in_progress?: number;
    resolved: number;
    sla_met?: number;
    sla_breached?: number;
    compliance_rate: number;
    avg_response_time: string;
    avg_resolution_time: string;
    reopened: number;
    current_workload: number;
  }>;
  agent_workload: Array<{ name: string; count: number }>;
  agent_resolution: Array<{ name: string; count: number }>;
  agent_sla: Array<{ name: string; compliance: number }>;
  current_user_profile?: {
    name: string;
    employee_id: string;
    email: string;
    role: string;
    department: string;
    assignment_group: string;
    assignment_groups?: string[];
    is_agent?: boolean;
  };
  is_agent?: boolean;
}

export interface CustomersTabData {
  table: Array<{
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
  }>;
  incidents_by_customer: Array<{ name: string; count: number }>;
  sla_by_customer: Array<{ name: string; compliance: number }>;
  customer_trend: Array<Record<string, any>>;
}

export interface CategoriesTabData {
  top_categories: Array<{ name: string; count: number }>;
  top_subcategories: Array<{ name: string; count: number }>;
  category_count_chart: Array<{ name: string; count: number }>;
  category_sla_chart: Array<{ name: string; compliance: number }>;
  category_resolution_chart: Array<{ name: string; avg_hours: number }>;
  table: Array<{
    category: string;
    subcategory: string;
    total_incidents: number;
    open: number;
    resolved: number;
    compliance_rate: number;
    avg_resolution_time: string;
  }>;
}

export interface AgingTabData {
  total_unresolved: number;
  buckets: Array<{
    bucket: string;
    count: number;
    percentage: number;
    p1_p2_count: number;
  }>;
  chart: Array<{
    bucket: string;
    count: number;
    p1_p2: number;
  }>;
  table: {
    total: number;
    page: number;
    page_size: number;
    items: Array<{
      id: string;
      ticket_number: string;
      title: string;
      priority: string;
      customer: string;
      assignment_group: string;
      assigned_agent: string;
      created_date: string | null;
      age: string;
      sla_status: string;
    }>;
  };
}

export interface ResolutionTabData {
  avg_resolution_time: string;
  avg_resolution_hours: number;
  median_resolution_time: string;
  median_resolution_hours: number;
  fastest_resolution: string;
  longest_resolution: string;
  total_resolved: number;
  resolution_trend: Array<{ date: string; avg_mins: number }>;
  by_priority: Array<{ priority: string; avg_mins: number }>;
  by_category: Array<{ category: string; avg_mins: number }>;
  by_group: Array<{ group: string; avg_mins: number }>;
  table: Array<{
    assignment_group: string;
    resolved: number;
    avg_resolution_time: string;
    median_resolution_time: string;
    compliance_rate: number;
  }>;
}

export interface ReopenedTabData {
  total_reopened: number;
  reopen_percentage: number;
  reopened_trend: Array<{ date: string; count: number }>;
  by_category: Array<{ name: string; count: number }>;
  by_group: Array<{ name: string; count: number }>;
  by_priority: Array<{ name: string; count: number }>;
  table: {
    total: number;
    page: number;
    page_size: number;
    items: Array<{
      id: string;
      ticket_number: string;
      title: string;
      customer: string;
      priority: string;
      assignment_group: string;
      agent: string;
      resolved_at: string | null;
      reopened_date: string | null;
      reopen_count: number;
    }>;
  };
}

export const useReportTabData = <T = any>(
  tab: string,
  filters: ReportsFilterState,
  page: number = 1,
  pageSize: number = 10,
  enabled: boolean = true
) => {
  const user = useAuthStore((s) => s.user);
  return useQuery({
    queryKey: ["reports-tab-data", user?.id, user?.role, user?.msp_id, user?.customer_id, tab, filters, page, pageSize],
    queryFn: async () => {
      const params: Record<string, any> = {
        tab,
        date_range: filters.date_range || "all",
        page,
        page_size: pageSize,
      };
      if (filters.start_date) params.start_date = filters.start_date;
      if (filters.end_date) params.end_date = filters.end_date;
      if (filters.customer_id && filters.customer_id !== "all") params.customer_id = filters.customer_id;
      if (filters.group && filters.group !== "All") params.group = filters.group;
      if (filters.agent_id && filters.agent_id !== "All") params.agent_id = filters.agent_id;
      if (filters.priority && filters.priority !== "All") params.priority = filters.priority;
      if (filters.category && filters.category !== "All") params.category = filters.category;
      if (filters.status && filters.status !== "All") params.status = filters.status;
      if (filters.month) params.month = filters.month;
      if (filters.year) params.year = filters.year;
      if (filters.metric) params.metric = filters.metric;

      const { data } = await api.get<T>("/reports/tab-data", { params });
      return data;
    },
    enabled,
    staleTime: 10000,
  });
};

export async function fetchFullReportTabData<T = any>(
  tab: string,
  filters: ReportsFilterState,
  limit: number = 1000
): Promise<T> {
  const params: Record<string, any> = {
    tab,
    date_range: filters.date_range || "all",
    page: 1,
    page_size: limit,
  };
  if (filters.start_date) params.start_date = filters.start_date;
  if (filters.end_date) params.end_date = filters.end_date;
  if (filters.customer_id && filters.customer_id !== "all") params.customer_id = filters.customer_id;
  if (filters.group && filters.group !== "All") params.group = filters.group;
  if (filters.agent_id && filters.agent_id !== "All") params.agent_id = filters.agent_id;
  if (filters.priority && filters.priority !== "All") params.priority = filters.priority;
  if (filters.category && filters.category !== "All") params.category = filters.category;
  if (filters.status && filters.status !== "All") params.status = filters.status;
  if (filters.month) params.month = filters.month;
  if (filters.year) params.year = filters.year;
  if (filters.metric) params.metric = filters.metric;

  const { data } = await api.get<T>("/reports/tab-data", { params });
  return data;
}
