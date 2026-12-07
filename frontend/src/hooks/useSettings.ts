import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../lib/api";

export interface PlatformSettings {
  organization_name: string;
  ticket_prefix: string;
  business_hours_start: string;
  business_hours_end: string;
  timezone: string;
  auto_escalation_enabled: boolean;
  email_notifications_enabled: boolean;
  support_team_available?: boolean;
  msp_support_team_enabled?: boolean;
}

import { useAuthStore } from "../store/authStore";

export const usePlatformSettings = () => {
  const user = useAuthStore((s) => s.user);
  return useQuery({
    queryKey: ["platform-settings", user?.id, user?.msp_id, user?.customer_id],
    queryFn: async () => {
      const { data } = await api.get<PlatformSettings>("/settings");
      return data;
    },
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: false,
  });
};

export const useUpdatePlatformSettings = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (newSettings: PlatformSettings) => {
      const { data } = await api.put<PlatformSettings>("/settings", newSettings);
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["platform-settings"] });
    },
  });
};
