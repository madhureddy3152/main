import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../lib/api";
import { useAuthStore } from "../store/authStore";

export interface ProblemSLAPolicy {
  id: string;
  msp_id: string;
  customer_id?: string | null;
  customer_name?: string | null;
  name: string;
  description?: string | null;
  is_active: boolean;
  is_default: boolean;

  business_hours_mode: "24x7" | "8x5" | "custom" | string;
  business_hours_text?: string | null;
  business_days?: string[] | null;
  business_hours_start?: string | null;
  business_hours_end?: string | null;
  timezone?: string | null;

  p1_assessment_minutes: number;
  p2_assessment_minutes: number;
  p3_assessment_minutes: number;
  p4_assessment_minutes: number;

  p1_rca_minutes: number;
  p2_rca_minutes: number;
  p3_rca_minutes: number;
  p4_rca_minutes: number;

  p1_resolution_minutes: number;
  p2_resolution_minutes: number;
  p3_resolution_minutes: number;
  p4_resolution_minutes: number;

  allow_pause: boolean;
  max_pause_days?: number | null;
  pause_reasons?: string[] | null;

  created_at?: string;
  updated_at?: string;
}

export interface ProblemSLAPolicyCreate {
  name: string;
  description?: string;
  customer_id?: string | null;
  is_active?: boolean;
  is_default?: boolean;

  business_hours_mode?: string;
  business_hours_text?: string;
  business_days?: string[];
  business_hours_start?: string;
  business_hours_end?: string;
  timezone?: string;

  p1_assessment_minutes: number;
  p2_assessment_minutes: number;
  p3_assessment_minutes: number;
  p4_assessment_minutes: number;

  p1_rca_minutes: number;
  p2_rca_minutes: number;
  p3_rca_minutes: number;
  p4_rca_minutes: number;

  p1_resolution_minutes: number;
  p2_resolution_minutes: number;
  p3_resolution_minutes: number;
  p4_resolution_minutes: number;

  allow_pause?: boolean;
  max_pause_days?: number;
  pause_reasons?: string[];
}

export interface ProblemSLAPolicyUpdate {
  name?: string;
  description?: string;
  customer_id?: string | null;
  is_active?: boolean;
  is_default?: boolean;

  business_hours_mode?: string;
  business_hours_text?: string;
  business_days?: string[];
  business_hours_start?: string;
  business_hours_end?: string;
  timezone?: string;

  p1_assessment_minutes?: number;
  p2_assessment_minutes?: number;
  p3_assessment_minutes?: number;
  p4_assessment_minutes?: number;

  p1_rca_minutes?: number;
  p2_rca_minutes?: number;
  p3_rca_minutes?: number;
  p4_rca_minutes?: number;

  p1_resolution_minutes?: number;
  p2_resolution_minutes?: number;
  p3_resolution_minutes?: number;
  p4_resolution_minutes?: number;

  allow_pause?: boolean;
  max_pause_days?: number;
  pause_reasons?: string[];
}

export const useProblemSLAPolicies = (customerId?: string | null) => {
  const user = useAuthStore((s) => s.user);
  return useQuery<ProblemSLAPolicy[]>({
    queryKey: ["problem-sla-policies", user?.id, user?.msp_id, user?.customer_id, customerId || "all"],
    queryFn: async () => {
      let url = "/problem-sla";
      if (customerId && customerId !== "all") {
        url += `?customer_id=${customerId}`;
      }
      const { data } = await api.get<ProblemSLAPolicy[]>(url);
      return data;
    },
  });
};

export const useCreateProblemSLAPolicy = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: ProblemSLAPolicyCreate) => {
      const { data } = await api.post<ProblemSLAPolicy>("/problem-sla", payload);
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["problem-sla-policies"] });
      queryClient.invalidateQueries({ queryKey: ["problems"] });
      queryClient.invalidateQueries({ queryKey: ["problem"] });
    },
  });
};

export const useUpdateProblemSLAPolicy = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, updates }: { id: string; updates: ProblemSLAPolicyUpdate }) => {
      const { data } = await api.put<ProblemSLAPolicy>(`/problem-sla/${id}`, updates);
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["problem-sla-policies"] });
      queryClient.invalidateQueries({ queryKey: ["problems"] });
      queryClient.invalidateQueries({ queryKey: ["problem"] });
    },
  });
};

export const useToggleProblemSLAPolicyActive = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { data } = await api.patch<ProblemSLAPolicy>(`/problem-sla/${id}/toggle-active`);
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["problem-sla-policies"] });
      queryClient.invalidateQueries({ queryKey: ["problems"] });
      queryClient.invalidateQueries({ queryKey: ["problem"] });
    },
  });
};

export const useDeleteProblemSLAPolicy = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { data } = await api.delete(`/problem-sla/${id}`);
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["problem-sla-policies"] });
      queryClient.invalidateQueries({ queryKey: ["problems"] });
      queryClient.invalidateQueries({ queryKey: ["problem"] });
    },
  });
};

