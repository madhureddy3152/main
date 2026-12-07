import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../lib/api";
import { useAuthStore } from "../store/authStore";

export interface EscalationRule {
  id: string;
  name: string;
  description?: string;
  trigger_type: string; // "unassigned_time", "sla_percent", "inactivity_time", "sla_breached", "time_before_breach"
  trigger_value: number; // minutes or SLA %
  priority: string; // "P1", "P2", "P3", "P4", "All"
  category?: string; // "*", or specific category
  source_group_id?: string;
  target_group_id?: string;
  source_group_name?: string;
  target_group_name?: string;
  assignment_strategy?: string; // "Manual Claim", "Round Robin", "Least Loaded", "Skill-Based", "Load Balancing", "Preferred Engineer"
  action_type: string; // "reassign_group", "notify_manager", "raise_priority", "escalate_full"
  notify_roles_json?: string;
  notification_channels_json?: string;
  increase_priority?: boolean;
  require_manager_approval?: boolean;
  work_note_template?: string;
  // SLA Behavior on escalation: "carry_forward" | "restart_resolution" | "restart_all"
  sla_behavior?: string;
  // SLA Scope: which SLA timer the rule monitors: "response" | "resolution" | "both"
  sla_scope?: string;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export function useEscalationRules(assignment_group_id?: string) {
  const user = useAuthStore((s) => s.user);
  return useQuery<EscalationRule[]>({
    queryKey: ["escalationRules", user?.id, user?.msp_id, user?.customer_id, assignment_group_id],
    queryFn: async () => {
      const url = assignment_group_id
        ? `/admin/escalation-rules?assignment_group_id=${assignment_group_id}`
        : "/admin/escalation-rules";
      const res = await api.get(url);
      return res.data;
    },
  });
}

export function useCreateEscalationRule() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (newRule: Partial<EscalationRule>) => {
      const res = await api.post("/admin/escalation-rules", newRule);
      return res.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["escalationRules"] });
    },
  });
}

export function useUpdateEscalationRule() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, updates }: { id: string; updates: Partial<EscalationRule> }) => {
      const res = await api.put(`/admin/escalation-rules/${id}`, updates);
      return res.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["escalationRules"] });
    },
  });
}

export function useToggleEscalationRule() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const res = await api.patch(`/admin/escalation-rules/${id}/toggle`);
      return res.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["escalationRules"] });
    },
  });
}

export function useDeleteEscalationRule() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const res = await api.delete(`/admin/escalation-rules/${id}`);
      return res.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["escalationRules"] });
    },
  });
}

export function useEvaluateEscalationRules() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const res = await api.post("/admin/escalation-rules/evaluate");
      return res.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["queues"] });
      queryClient.invalidateQueries({ queryKey: ["incidents"] });
      queryClient.invalidateQueries({ queryKey: ["escalationRules"] });
    },
  });
}
