import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../lib/api";

export interface CustomerDTO {
  id: string;
  msp_id: string;
  name: string;
  code: string;
  slug?: string;
  portal_url?: string;
  domain?: string;
  contact_email?: string;
  is_active: boolean;

  primary_group_id?: string;
  backup_group_id?: string;
  escalation_group_id?: string;
  assignment_strategy?: string;
  csm_id?: string;
  business_hours?: string;
  sla_contract?: string;
  sla_response_time_minutes?: number;
  contract_tier?: string;
  dedicated_engineer_ids?: string[];
  support_team_available?: boolean;
  timezone?: string;
  hq_address?: string;

  primary_group_name?: string;
  backup_group_name?: string;
  escalation_group_name?: string;
  csm_name?: string;
  primary_group_member_count?: number;
  backup_group_member_count?: number;
  escalation_group_member_count?: number;
  open_incidents?: number;
}

export type Customer = CustomerDTO;

import { useAuthStore } from "../store/authStore";

export function useCustomers() {
  const user = useAuthStore((s) => s.user);
  return useQuery({
    queryKey: ["customers", user?.id, user?.msp_id, user?.customer_id],
    queryFn: async () => {
      const { data } = await api.get<CustomerDTO[]>("/customers");
      return data;
    },
    enabled: !!user,
    staleTime: 60000,
    placeholderData: (prev) => prev,
  });
}

export function useUpdateCustomer() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, data }: { id: string; data: Partial<CustomerDTO> }) => {
      const response = await api.put<CustomerDTO>(`/customers/${id}`, data);
      return response.data;
    },
    onSuccess: (updatedCust, variables) => {
      queryClient.invalidateQueries({ queryKey: ["customers"], refetchType: "all" });
      queryClient.invalidateQueries({ queryKey: ["customer", variables.id], refetchType: "all" });
      queryClient.setQueryData(["customer", variables.id], updatedCust);
      queryClient.refetchQueries({ queryKey: ["customers"] });
    },
  });
}
