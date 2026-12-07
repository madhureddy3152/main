import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../lib/api";
import { useAuthStore } from "../store/authStore";

export interface IncidentFormField {
  id: string;
  field_name: string;
  field_label: string;
  field_type: string;
  section?: string;
  display_order: number;
  is_visible: boolean;
  is_required: boolean;
  is_read_only: boolean;
  is_active: boolean;
  default_value?: string;
  placeholder?: string;
  help_text?: string;
  width: string;
  max_length?: number;
  min_length?: number;
  role_visibility?: string;
  editable_after_creation: boolean;
  options?: string[];
  is_custom?: boolean;
}

export interface IncidentConditionalRule {
  id: string;
  rule_name: string;
  trigger_field: string;
  trigger_value: string;
  target_field: string;
  action: string;
  priority_order: number;
  is_active: boolean;
}

export interface IncidentPriorityMatrixItem {
  id: string;
  impact: string;
  urgency: string;
  priority: string;
  priority_code: string;
  color?: string;
}

export interface IncidentReportedForOption {
  id: string;
  option_key: string;
  option_label: string;
  option_icon?: string;
  is_active: boolean;
  display_order: number;
  role_visibility?: string;
}

export interface PaginatedIncidentConfig<T> {
  items: T[];
  total: number;
  page: number;
  page_size: number;
  total_pages: number;
}

export interface IncidentFormConfigBundle {
  fields: IncidentFormField[];
  conditional_rules: IncidentConditionalRule[];
  priority_matrix: IncidentPriorityMatrixItem[];
  reported_for_options: IncidentReportedForOption[];
}

const getBundleQueryKey = (user: any, customerId?: string) => [
  "incident-form-config-bundle",
  user?.id,
  user?.msp_id,
  user?.customer_id,
  customerId || "all",
];

const fetchConfigBundle = async (customerId?: string): Promise<IncidentFormConfigBundle> => {
  const { data } = await api.get<IncidentFormConfigBundle>("/incident-form-config/config", {
    params: customerId ? { customer_id: customerId } : {},
  });
  return data;
};

const invalidateAllIncidentFormConfig = (queryClient: any) => {
  queryClient.invalidateQueries({ queryKey: ["incident-form-config-bundle"], refetchType: "all" });
  queryClient.invalidateQueries({ queryKey: ["incident-form-fields"], refetchType: "all" });
  queryClient.invalidateQueries({ queryKey: ["incident-conditional-rules"], refetchType: "all" });
  queryClient.invalidateQueries({ queryKey: ["incident-reported-for"], refetchType: "all" });
  queryClient.invalidateQueries({ queryKey: ["incident-priority-matrix"], refetchType: "all" });
};

// ── Combined Config Bundle (Profile Cards + Fields + Rules + Matrix in 1 API) ──
export const useIncidentFormConfigBundle = (customerId?: string) => {
  const user = useAuthStore((s) => s.user);
  return useQuery({
    queryKey: getBundleQueryKey(user, customerId),
    queryFn: () => fetchConfigBundle(customerId),
    staleTime: 10 * 60 * 1000,
    refetchOnWindowFocus: false,
  });
};

// ── Fields (backed by shared single bundle request) ────────────────────
export const useIncidentFormFields = (customerId?: string) => {
  const user = useAuthStore((s) => s.user);
  return useQuery({
    queryKey: getBundleQueryKey(user, customerId),
    queryFn: () => fetchConfigBundle(customerId),
    select: (data) => data.fields,
    staleTime: 10 * 60 * 1000,
    refetchOnWindowFocus: false,
  });
};

export const useCreateIncidentFormField = (customerId?: string) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: Partial<IncidentFormField>) => {
      const { data } = await api.post<IncidentFormField>("/incident-form-config/fields", payload, {
        params: customerId ? { customer_id: customerId } : {},
      });
      return data;
    },
    onSuccess: () => {
      invalidateAllIncidentFormConfig(queryClient);
    },
  });
};

export const useDeleteIncidentFormField = (customerId?: string) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      await api.delete(`/incident-form-config/fields/${id}`, {
        params: customerId ? { customer_id: customerId } : {},
      });
    },
    onSuccess: () => {
      invalidateAllIncidentFormConfig(queryClient);
    },
  });
};

export const useUpdateIncidentFormField = (customerId?: string) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, payload }: { id: string; payload: Partial<IncidentFormField> }) => {
      const { data } = await api.put<IncidentFormField>(`/incident-form-config/fields/${id}`, payload, {
        params: customerId ? { customer_id: customerId } : {},
      });
      return data;
    },
    onSuccess: () => {
      invalidateAllIncidentFormConfig(queryClient);
    },
  });
};

export const useReorderIncidentFormFields = (customerId?: string) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (fieldIds: string[]) => {
      const { data } = await api.post<IncidentFormField[]>("/incident-form-config/fields/reorder", fieldIds, {
        params: customerId ? { customer_id: customerId } : {},
      });
      return data;
    },
    onSuccess: () => {
      invalidateAllIncidentFormConfig(queryClient);
    },
  });
};

// ── Conditional Rules (backed by shared single bundle request) ─────────
export const useIncidentConditionalRules = (customerId?: string) => {
  const user = useAuthStore((s) => s.user);
  return useQuery({
    queryKey: getBundleQueryKey(user, customerId),
    queryFn: () => fetchConfigBundle(customerId),
    select: (data) => data.conditional_rules,
    staleTime: 10 * 60 * 1000,
    refetchOnWindowFocus: false,
  });
};

export const useCreateIncidentConditionalRule = (customerId?: string) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: Omit<IncidentConditionalRule, "id">) => {
      const { data } = await api.post<IncidentConditionalRule>("/incident-form-config/conditional-rules", payload, {
        params: customerId ? { customer_id: customerId } : {},
      });
      return data;
    },
    onSuccess: () => {
      invalidateAllIncidentFormConfig(queryClient);
    },
  });
};

export const useUpdateIncidentConditionalRule = (customerId?: string) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, payload }: { id: string; payload: Partial<IncidentConditionalRule> }) => {
      const { data } = await api.put<IncidentConditionalRule>(`/incident-form-config/conditional-rules/${id}`, payload, {
        params: customerId ? { customer_id: customerId } : {},
      });
      return data;
    },
    onSuccess: () => {
      invalidateAllIncidentFormConfig(queryClient);
    },
  });
};

export const useDeleteIncidentConditionalRule = (customerId?: string) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      await api.delete(`/incident-form-config/conditional-rules/${id}`, {
        params: customerId ? { customer_id: customerId } : {},
      });
    },
    onSuccess: () => {
      invalidateAllIncidentFormConfig(queryClient);
    },
  });
};

// ── Priority Matrix (backed by shared single bundle request) ───────────
export const useIncidentPriorityMatrix = (customerId?: string) => {
  const user = useAuthStore((s) => s.user);
  return useQuery({
    queryKey: getBundleQueryKey(user, customerId),
    queryFn: () => fetchConfigBundle(customerId),
    select: (data) => data.priority_matrix,
    staleTime: 10 * 60 * 1000,
    refetchOnWindowFocus: false,
  });
};

export const useUpdateIncidentPriorityMatrix = (customerId?: string) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, payload }: { id: string; payload: { priority: string; priority_code: string; color?: string } }) => {
      const { data } = await api.put<IncidentPriorityMatrixItem>(`/incident-form-config/priority-matrix/${id}`, payload, {
        params: customerId ? { customer_id: customerId } : {},
      });
      return data;
    },
    onSuccess: () => {
      invalidateAllIncidentFormConfig(queryClient);
    },
  });
};

// ── Reported For Options (backed by shared single bundle request) ──────
export const useIncidentReportedForOptions = (customerId?: string) => {
  const user = useAuthStore((s) => s.user);
  return useQuery({
    queryKey: getBundleQueryKey(user, customerId),
    queryFn: () => fetchConfigBundle(customerId),
    select: (data) => data.reported_for_options,
    staleTime: 10 * 60 * 1000,
    refetchOnWindowFocus: false,
  });
};

export const useUpdateIncidentReportedForOption = (customerId?: string) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, payload }: { id: string; payload: Partial<IncidentReportedForOption> }) => {
      const { data } = await api.put<IncidentReportedForOption>(`/incident-form-config/reported-for/${id}`, payload, {
        params: customerId ? { customer_id: customerId } : {},
      });
      return data;
    },
    onSuccess: () => {
      invalidateAllIncidentFormConfig(queryClient);
    },
  });
};

export const useCreateIncidentReportedForOption = (customerId?: string) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: Omit<IncidentReportedForOption, "id">) => {
      const { data } = await api.post<IncidentReportedForOption>("/incident-form-config/reported-for", payload, {
        params: customerId ? { customer_id: customerId } : {},
      });
      return data;
    },
    onSuccess: () => {
      invalidateAllIncidentFormConfig(queryClient);
    },
  });
};

export const useDeleteIncidentReportedForOption = (customerId?: string) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      await api.delete(`/incident-form-config/reported-for/${id}`, {
        params: customerId ? { customer_id: customerId } : {},
      });
    },
    onSuccess: () => {
      invalidateAllIncidentFormConfig(queryClient);
    },
  });
};

export const usePaginatedIncidentFormFields = (params?: { customerId?: string; page?: number; pageSize?: number; search?: string }) => {
  const user = useAuthStore((s) => s.user);
  return useQuery({
    queryKey: ["incident-form-fields-paginated", user?.id, user?.msp_id, user?.customer_id, params?.customerId || "all", params?.page, params?.pageSize, params?.search],
    queryFn: async () => {
      const { data } = await api.get<PaginatedIncidentConfig<IncidentFormField>>("/incident-form-config/fields", {
        params: {
          customer_id: params?.customerId,
          page: params?.page || 1,
          page_size: params?.pageSize || 10,
          search: params?.search || undefined,
        },
      });
      return data;
    },
    staleTime: 10 * 60 * 1000,
    refetchOnWindowFocus: false,
  });
};

export const usePaginatedIncidentConditionalRules = (params?: { customerId?: string; page?: number; pageSize?: number; search?: string }) => {
  const user = useAuthStore((s) => s.user);
  return useQuery({
    queryKey: ["incident-conditional-rules-paginated", user?.id, user?.msp_id, user?.customer_id, params?.customerId || "all", params?.page, params?.pageSize, params?.search],
    queryFn: async () => {
      const { data } = await api.get<PaginatedIncidentConfig<IncidentConditionalRule>>("/incident-form-config/conditional-rules", {
        params: {
          customer_id: params?.customerId,
          page: params?.page || 1,
          page_size: params?.pageSize || 10,
          search: params?.search || undefined,
        },
      });
      return data;
    },
    staleTime: 10 * 60 * 1000,
    refetchOnWindowFocus: false,
  });
};

export const usePaginatedIncidentReportedForOptions = (params?: { customerId?: string; page?: number; pageSize?: number; search?: string }) => {
  const user = useAuthStore((s) => s.user);
  return useQuery({
    queryKey: ["incident-reported-for-paginated", user?.id, user?.msp_id, user?.customer_id, params?.customerId || "all", params?.page, params?.pageSize, params?.search],
    queryFn: async () => {
      const { data } = await api.get<PaginatedIncidentConfig<IncidentReportedForOption>>("/incident-form-config/reported-for", {
        params: {
          customer_id: params?.customerId,
          page: params?.page || 1,
          page_size: params?.pageSize || 10,
          search: params?.search || undefined,
        },
      });
      return data;
    },
    staleTime: 10 * 60 * 1000,
    refetchOnWindowFocus: false,
  });
};
