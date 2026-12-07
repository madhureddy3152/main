import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../lib/api";
import { useAuthStore } from "../store/authStore";

export interface SupportLevelItem {
  id: string;
  level_code: string;
  level_name: string;
  description?: string;
  display_order: number;
  badge_color?: string;
  is_active: boolean;
  assigned_groups_count: number;
  created_at?: string;
  updated_at?: string;
}

export interface SupportLevelCreatePayload {
  level_code: string;
  level_name: string;
  description?: string;
  display_order?: number;
  badge_color?: string;
  is_active?: boolean;
}

export interface SupportLevelUpdatePayload {
  level_code?: string;
  level_name?: string;
  description?: string;
  display_order?: number;
  badge_color?: string;
  is_active?: boolean;
}

export function useSupportLevels(activeOnly: boolean = false) {
  const user = useAuthStore((s) => s.user);
  return useQuery<SupportLevelItem[]>({
    queryKey: ["supportLevels", user?.id, user?.msp_id, user?.customer_id, { activeOnly }],
    queryFn: async () => {
      const response = await api.get("/support-levels", {
        params: { active_only: activeOnly }
      });
      return response.data;
    },
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: false,
  });
}

export function useCreateSupportLevel() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: SupportLevelCreatePayload) => {
      const response = await api.post("/support-levels", payload);
      return response.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["supportLevels"], refetchType: "all" });
      queryClient.invalidateQueries({ queryKey: ["assignment-groups"], refetchType: "all" });
      queryClient.refetchQueries({ queryKey: ["supportLevels"] });
    },
  });
}

export function useUpdateSupportLevel() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, payload }: { id: string; payload: SupportLevelUpdatePayload }) => {
      const response = await api.put(`/support-levels/${id}`, payload);
      return response.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["supportLevels"], refetchType: "all" });
      queryClient.invalidateQueries({ queryKey: ["assignment-groups"], refetchType: "all" });
      queryClient.refetchQueries({ queryKey: ["supportLevels"] });
    },
  });
}

export function useDeleteSupportLevel() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      await api.delete(`/support-levels/${id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["supportLevels"], refetchType: "all" });
      queryClient.invalidateQueries({ queryKey: ["assignment-groups"], refetchType: "all" });
      queryClient.refetchQueries({ queryKey: ["supportLevels"] });
    },
  });
}

export function useReorderSupportLevels() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (levelIds: string[]) => {
      const response = await api.post("/support-levels/reorder", { level_ids: levelIds });
      return response.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["supportLevels"] });
    },
  });
}
