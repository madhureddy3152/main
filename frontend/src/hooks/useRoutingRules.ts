import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../lib/api";
import { useAuthStore } from "../store/authStore";

export interface TargetGroupItem {
  id: string;
  name: string;
}

export interface RoutingRule {
  id: string;
  rule_name: string;
  priority_order: number;
  is_active: boolean;
  module_type?: "incident" | "problem";
  problem_type?: string;

  incident_source?: string;
  category_name: string;
  subcategory_name: string;
  priority?: string;
  impact?: string;
  urgency?: string;
  site_name?: string;
  department?: string;
  asset_type?: string;
  business_service?: string;
  is_vip_user?: boolean;
  organization_id?: string;

  target_assignment_group_id: string;
  target_assignment_group_name: string;
  target_groups: TargetGroupItem[];
  enable_auto_assignment: boolean;
  assignment_strategy: string;

  created_at: string;
  updated_at: string;
  created_by_id?: string;
}

export interface RoutingRuleCreatePayload {
  rule_name: string;
  module_type?: "incident" | "problem";
  problem_type?: string;
  customer_id?: string | null;
  customer_name?: string;
  priority_order?: number;
  is_active?: boolean;

  incident_source?: string;
  category_name: string;
  subcategory_name?: string;
  priority?: string;
  impact?: string;
  urgency?: string;
  site_name?: string;
  department?: string;
  asset_type?: string;
  business_service?: string;
  is_vip_user?: boolean;

  target_assignment_group_id: string;
  target_assignment_group_name: string;
  target_groups: TargetGroupItem[];
  enable_auto_assignment?: boolean;
  assignment_strategy?: string;
}

export interface TestRoutingPayload {
  source?: string;
  incident_source?: string;
  category?: string;
  subcategory?: string;
  priority?: string;
  impact?: string;
  urgency?: string;
  site_name?: string;
  department?: string;
  asset_type?: string;
  business_service?: string;
  is_vip_user?: boolean;
}

export interface TestRoutingResult {
  matched: boolean;
  matched_rule_id?: string;
  matched_rule_name?: string;
  target_assignment_group_id?: string;
  target_assignment_group_name?: string;
  target_groups: TargetGroupItem[];
  enable_auto_assignment: boolean;
  assignment_strategy: string;
  matched_conditions: string[];
  evaluation_logs: string[];
}

export interface RoutingAuditLog {
  id: string;
  rule_id?: string;
  rule_name: string;
  action_type: string;
  changed_by_name: string;
  changes_json?: string;
  timestamp: string;
}

// GET all rules
export const useRoutingRules = (params?: { customer_id?: string; msp_only?: boolean; module_type?: string }) => {
  const user = useAuthStore((s) => s.user);
  return useQuery({
    queryKey: ["routing-rules", user?.id, user?.msp_id, user?.customer_id, params],
    queryFn: async () => {
      const { data } = await api.get<RoutingRule[]>("/routing-rules", { params });
      return data;
    },
  });
};

// CREATE rule
export const useCreateRoutingRule = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: RoutingRuleCreatePayload) => {
      const { data } = await api.post<RoutingRule>("/routing-rules", payload);
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["routing-rules"] });
      queryClient.invalidateQueries({ queryKey: ["routing-audit-logs"] });
    },
  });
};

// UPDATE rule
export const useUpdateRoutingRule = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, payload }: { id: string; payload: Partial<RoutingRuleCreatePayload> & { is_active?: boolean; target_groups?: TargetGroupItem[] } }) => {
      const { data } = await api.put<RoutingRule>(`/routing-rules/${id}`, payload);
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["routing-rules"] });
      queryClient.invalidateQueries({ queryKey: ["routing-audit-logs"] });
    },
  });
};

// DELETE rule
export const useDeleteRoutingRule = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { data } = await api.delete(`/routing-rules/${id}`);
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["routing-rules"] });
      queryClient.invalidateQueries({ queryKey: ["routing-audit-logs"] });
    },
  });
};

// REORDER rules
export const useReorderRoutingRules = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (rule_ids: string[]) => {
      const { data } = await api.post<RoutingRule[]>("/routing-rules/reorder", { rule_ids });
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["routing-rules"] });
      queryClient.invalidateQueries({ queryKey: ["routing-audit-logs"] });
    },
  });
};

// TEST routing simulator
export const useTestRoutingSimulator = () => {
  return useMutation({
    mutationFn: async (payload: TestRoutingPayload) => {
      const { data } = await api.post<TestRoutingResult>("/routing-rules/test-routing", payload);
      return data;
    },
  });
};

// GET audit logs
export const useRoutingAuditLogs = () => {
  return useQuery({
    queryKey: ["routing-audit-logs"],
    queryFn: async () => {
      const { data } = await api.get<RoutingAuditLog[]>("/routing-rules/audit-logs");
      return data;
    },
  });
};
