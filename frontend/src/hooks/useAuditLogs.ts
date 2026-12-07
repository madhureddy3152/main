import { useQuery } from "@tanstack/react-query";
import { api } from "../lib/api";
import { useAuthStore } from "../store/authStore";

export interface AuditLogItem {
  id: string;
  action: string;
  entity_type: string;
  entity_id?: string;
  actor_email?: string;
  details?: string;
  ip_address?: string;
  created_at: string;
}

export const useAuditLogs = (actionFilter?: string) => {
  const user = useAuthStore((s) => s.user);
  return useQuery({
    queryKey: ["audit-logs", user?.id, user?.msp_id, user?.customer_id, actionFilter],
    queryFn: async () => {
      const { data } = await api.get<AuditLogItem[]>("/audit-logs", {
        params: { action: actionFilter },
      });
      return data;
    },
  });
};
