import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../lib/api";

export interface AdminSystemConfig {
  reopen_sla_policy: string; // "continue" or "restart"
  reopen_assignment_policy: string; // "previous_engineer", "team_queue", "available_queue"
  auto_close_enabled: boolean;
  auto_close_days: number;
  acknowledgement_sla_enabled: boolean;
  acknowledgement_target_minutes: number;
  default_business_hours_mode: string;
  business_hours_start: string;
  business_hours_end: string;
  business_days: string;
  timezone?: string;
  priority_matrix?: Record<string, any>;

  default_intake_group_id?: string;
  default_assignment_strategy?: string;
  allow_manual_assignment?: boolean;
  allow_auto_claim?: boolean;
}

import { useAuthStore } from "../store/authStore";

export function useAdminConfig() {
  const user = useAuthStore((s) => s.user);
  return useQuery<AdminSystemConfig>({
    queryKey: ["adminConfig", user?.id, user?.msp_id, user?.customer_id],
    queryFn: async () => {
      const res = await api.get("/admin/config");
      return res.data;
    },
  });
}

export function useUpdateAdminConfig() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (updates: Partial<AdminSystemConfig>) => {
      const res = await api.put("/admin/config", updates);
      return res.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["adminConfig"] });
    },
  });
}
