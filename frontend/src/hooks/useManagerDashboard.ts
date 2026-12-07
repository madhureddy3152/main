import { useQuery } from "@tanstack/react-query";
import { api } from "../lib/api";

export interface ManagedGroupOption {
  id: string;
  name: string;
  support_level: string;
  open_tickets_count: number;
  engineers_count: number;
}

export interface TeamBreakdownItem {
  group_id: string;
  group_name: string;
  support_level: string;
  open_tickets: number;
  sla_breached: number;
  response_sla_breached?: number;
  near_sla_count?: number;
  avg_mttr_minutes: number;
  engineers_count: number;
  unassigned_count: number;
  max_active_tickets?: number;
  utilization_percentage?: number;
}

export interface EngineerWorkload {
  engineer_id: string;
  engineer_name: string;
  team_name?: string;
  group_id?: string;
  open_tickets: number;
  resolved_today: number;
  sla_breached: number;
  response_sla_breached?: number;
  near_sla_count?: number;
  last_assigned?: string;
  capacity_limit?: number;
  max_active_tickets?: number;
  utilization_percentage?: number;
}

export interface ManagerDashboardMetrics {
  manager_id: string;
  manager_name: string;
  total_team_members: number;
  open_tickets_count: number;
  unassigned_queue_count?: number;
  in_progress_count?: number;
  assigned_tickets_count: number;
  pending_customer_count: number;
  on_hold_count: number;
  resolved_today_count: number;
  closed_today_count: number;
  near_sla_breach_count: number;
  response_sla_breached_count: number;
  sla_breached_count: number;
  avg_resolution_time_minutes: number;
  selected_group_id?: string;
  managed_teams: ManagedGroupOption[];
  teams_breakdown: TeamBreakdownItem[];
  engineer_workload: EngineerWorkload[];
  team_tickets: any[];
  avg_team_utilization?: number;
  sparklines?: Record<string, number[]>;
}


import { useAuthStore } from "../store/authStore";
import type { ReportsSummaryDateParams } from "./useReports";

export function useManagerDashboard(
  managerId?: string,
  groupId: string = "all",
  dateParams?: ReportsSummaryDateParams
) {
  const user = useAuthStore((s) => s.user);
  const cleanGroupId = groupId ? groupId.split(":")[0] : "all";
  return useQuery<ManagerDashboardMetrics>({
    queryKey: [
      "managerDashboard",
      user?.id,
      user?.msp_id,
      user?.customer_id,
      managerId,
      cleanGroupId,
      dateParams?.date_range,
      dateParams?.start_date,
      dateParams?.end_date,
    ],
    queryFn: async () => {
      if (!managerId) throw new Error("Manager ID is required");
      const res = await api.get(`/managers/${managerId}/dashboard`, {
        params: {
          group_id: cleanGroupId,
          ...(dateParams?.date_range ? { date_range: dateParams.date_range } : {}),
          ...(dateParams?.start_date ? { start_date: dateParams.start_date } : {}),
          ...(dateParams?.end_date ? { end_date: dateParams.end_date } : {}),
        },
      });
      return res.data;
    },
    enabled: !!managerId,
    placeholderData: (prev) => prev,
  });
}
