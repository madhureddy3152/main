import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../lib/api";
import { useAuthStore } from "../store/authStore";

export interface SLAPriorityItem {
  id?: string;
  name: string;
  priority: string;
  response_time_minutes: number;
  resolution_time_minutes: number;
}

export interface SLAPolicy {
  id?: string;
  name: string;
  tier_name?: string;
  description?: string;
  customer_id?: string | null;
  msp_id?: string | null;
  business_hours_only?: boolean;
  business_hours_mode?: string;
  business_hours_text?: string;
  business_days?: string[];
  business_hours_start?: string;
  business_hours_end?: string;
  timezone?: string;
  reopen_window_hours?: number;
  reopen_window_unit?: string;
  reopen_timer_behavior?: string;
  reopen_assignment_route?: string;
  auto_close_days?: number;
  priorities?: SLAPriorityItem[];
  // Backwards compatibility for single priority policies:
  priority?: string;
  response_time_minutes?: number;
  resolution_time_minutes?: number;
}

export type SLATierGroup = SLAPolicy;

export interface PriorityTarget {
  respMins: number;
  resMins: number;
  reopenMins?: number;
}

export interface SLATierResponse {
  id: string;
  name: string;
  description?: string;
  customer_id?: string | null;
  msp_id?: string | null;
  business_hours_mode?: "24x7" | "8x5" | "custom" | string;
  business_hours_text?: string;
  reopen_window_hours?: number;
  reopen_window_unit?: "days" | "hrs" | "mins" | string;
  reopen_timer_behavior?: "resume" | "reset" | "grace";
  reopen_assignment_route?: "previous_engineer" | "support_group_queue";
  auto_close_days?: number;
  p1: PriorityTarget;
  p2: PriorityTarget;
  p3: PriorityTarget;
  p4: PriorityTarget;
}

export const useSLAPolicies = (customerId?: string) => {
  const user = useAuthStore((s) => s.user);
  return useQuery({
    queryKey: ["sla-policies", user?.id, user?.msp_id, user?.customer_id, customerId || "all"],
    queryFn: async () => {
      const url = customerId && customerId !== "all" && customerId !== "msp_internal" ? `/sla?customer_id=${customerId}` : "/sla";
      const { data } = await api.get<any>(url);
      if (Array.isArray(data)) return data;
      if (data && typeof data === "object") return [data];
      return [];
    },
  });
};

export const useSLATiers = (customerId?: string) => {
  const user = useAuthStore((s) => s.user);
  return useQuery<SLATierResponse[]>({
    queryKey: ["sla-tiers", user?.id, user?.msp_id, user?.customer_id, customerId || "all"],
    queryFn: async () => {
      const url = customerId && customerId !== "all" && customerId !== "msp_internal" ? `/sla/tiers?customer_id=${customerId}` : "/sla/tiers";
      const { data } = await api.get<SLATierResponse[]>(url);
      return data;
    },
  });
};

export const useUpdateSLAPolicy = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, updates }: { id: string; updates: Partial<SLAPolicy> }) => {
      const { data } = await api.put<SLAPolicy>(`/sla/${id}`, updates);
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["sla-policies"] });
      queryClient.invalidateQueries({ queryKey: ["sla-tiers"] });
      queryClient.invalidateQueries({ queryKey: ["incidents"] });
      queryClient.invalidateQueries({ queryKey: ["queues"] });
    },
  });
};

export interface SLABulkUpsertItem {
  name?: string;
  description?: string;
  priority: string;
  response_time_minutes: number;
  resolution_time_minutes: number;
  business_hours_only?: boolean;
}

export const useBulkUpsertSLAPolicies = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      name,
      tier_name,
      original_tier_name,
      description,
      items,
      customer_id,
      business_hours_mode,
      business_hours_text,
      reopen_window_hours,
      reopen_window_unit,
      reopen_timer_behavior,
      reopen_assignment_route,
      auto_close_days,
    }: {
      name?: string;
      tier_name?: string;
      original_tier_name?: string;
      description?: string;
      items: SLABulkUpsertItem[];
      customer_id?: string;
      business_hours_mode?: string;
      business_hours_text?: string;
      reopen_window_hours?: number;
      reopen_window_unit?: string;
      reopen_timer_behavior?: string;
      reopen_assignment_route?: string;
      auto_close_days?: number;
    }) => {
      const { data } = await api.post<any>("/sla/bulk-upsert", {
        name: name || tier_name,
        tier_name: tier_name || name,
        original_tier_name,
        description,
        items,
        customer_id: customer_id || undefined,
        business_hours_mode,
        business_hours_text,
        reopen_window_hours,
        reopen_window_unit,
        reopen_timer_behavior,
        reopen_assignment_route,
        auto_close_days,
      });
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["sla-tiers"] });
      queryClient.invalidateQueries({ queryKey: ["sla-policies"] });
      queryClient.invalidateQueries({ queryKey: ["incidents"] });
      queryClient.invalidateQueries({ queryKey: ["queues"] });
      queryClient.invalidateQueries({ queryKey: ["customers"] });
      queryClient.invalidateQueries({ queryKey: ["customer"] });
    },
  });
};

export const useDeleteSLATier = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ tierName, customerId }: { tierName: string; customerId?: string }) => {
      const url = customerId && customerId !== "all" && customerId !== "msp_internal"
        ? `/sla/tiers/${encodeURIComponent(tierName)}?customer_id=${customerId}`
        : `/sla/tiers/${encodeURIComponent(tierName)}`;
      const { data } = await api.delete(url);
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["sla-tiers"] });
      queryClient.invalidateQueries({ queryKey: ["sla-policies"] });
      queryClient.invalidateQueries({ queryKey: ["incidents"] });
      queryClient.invalidateQueries({ queryKey: ["queues"] });
      queryClient.invalidateQueries({ queryKey: ["customers"] });
      queryClient.invalidateQueries({ queryKey: ["customer"] });
    },
  });
};

export interface MSPInternalSLAConfig {
  internal_sla_tier: string;
  internal_sla_id?: string | null;
  available_tiers: string[];
}

export const useMSPInternalSLA = () => {
  return useQuery<MSPInternalSLAConfig>({
    queryKey: ["msp-internal-sla-config"],
    queryFn: async () => {
      const { data } = await api.get<MSPInternalSLAConfig>("/sla/internal-config");
      return data;
    },
  });
};

export const useUpdateMSPInternalSLA = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: { internal_sla_tier?: string | null; internal_sla_id?: string | null }) => {
      const { data } = await api.put<MSPInternalSLAConfig>("/sla/internal-config", payload);
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["msp-internal-sla-config"] });
      queryClient.invalidateQueries({ queryKey: ["sla-tiers"] });
      queryClient.invalidateQueries({ queryKey: ["sla-policies"] });
      queryClient.invalidateQueries({ queryKey: ["incidents"] });
      queryClient.invalidateQueries({ queryKey: ["queues"] });
      queryClient.invalidateQueries({ queryKey: ["incident"] });
    },
  });
};

export interface SLATierOption {
  id: string;
  name: string;
  label: string;
}

export const useAvailableSLATiers = (customerId?: string) => {
  const { data: tiers = [], isLoading: isLoadingTiers } = useSLATiers(customerId);
  const { isLoading: isLoadingInternal } = useMSPInternalSLA();

  const options: SLATierOption[] = [];
  const seen = new Set<string>();

  if (Array.isArray(tiers) && tiers.length > 0) {
    tiers.forEach((t) => {
      const cleanName = (t.name || "").trim();
      const norm = cleanName.toLowerCase();
      if (cleanName && !seen.has(norm)) {
        seen.add(norm);
        options.push({
          id: cleanName,
          name: cleanName,
          label: cleanName,
        });
      }
    });
  }

  return {
    slaTiers: options,
    isLoading: isLoadingTiers || isLoadingInternal,
  };
};

