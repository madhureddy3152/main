import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../lib/api";

export interface UserAdmin {
  id: string;
  email: string;
  full_name?: string;
  employee_id?: string;
  department?: string;
  role: string;
  module_roles?: string[];
  has_itsm_access?: boolean;
  applications?: string[];
  is_active: boolean;
  is_superuser: boolean;
  is_primary_admin?: boolean;
  group_name?: string;
  assignment_group_id?: string;
  problem_group_name?: string;
  problem_assignment_group_id?: string;
  reports_to_user_id?: string;
  reports_to_name?: string;
  support_level?: string;
  active_tickets_count?: number;
  customer_id?: string;
  customer_name?: string;
  activation_status?: string;
  user_type?: string;
}

import { useAuthStore } from "../store/authStore";

export interface UseUsersOptions {
  enabled?: boolean;
  customer_id?: string;
  limit?: number;
}

export const useUsers = (options?: UseUsersOptions) => {
  const user = useAuthStore((s) => s.user);
  const customerId = options?.customer_id ?? (user?.customer_id || undefined);
  const limit = options?.limit;

  return useQuery({
    queryKey: [
      "admin-users",
      user?.id,
      user?.msp_id,
      user?.customer_id,
      customerId,
      limit,
    ],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (limit) {
        params.append("limit", String(limit));
      }
      if (customerId && customerId !== "msp" && customerId !== "msp_internal") {
        params.append("customer_id", customerId);
      } else if (customerId === "msp" || customerId === "msp_internal") {
        params.append("customer_id", "msp_internal");
      }
      const qs = params.toString();
      const { data } = await api.get<UserAdmin[]>(`/users${qs ? `?${qs}` : ""}`);
      return data;
    },
    enabled: options?.enabled !== undefined ? options.enabled : !!user,
    staleTime: 60000,
  });
};

export interface UserStats {
  total_users: number;
  active_users: number;
  active_agents: number;
  active_managers: number;
}

export const useUserStats = (customerId?: string) => {
  const user = useAuthStore((s) => s.user);
  const effectiveCustId = customerId ?? (user?.customer_id || undefined);

  return useQuery({
    queryKey: [
      "users-stats",
      user?.id,
      user?.msp_id,
      user?.customer_id,
      effectiveCustId,
    ],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (effectiveCustId && effectiveCustId !== "msp" && effectiveCustId !== "msp_internal") {
        params.append("customer_id", effectiveCustId);
      } else if (effectiveCustId === "msp" || effectiveCustId === "msp_internal") {
        params.append("customer_id", "msp_internal");
      }
      const qs = params.toString();
      const { data } = await api.get<UserStats>(`/users/stats${qs ? `?${qs}` : ""}`);
      return data;
    },
    staleTime: 60000,
  });
};

export const useManagers = (customerId?: string) => {
  const user = useAuthStore((s) => s.user);
  const effectiveCustId = customerId ?? (user?.customer_id || undefined);

  return useQuery({
    queryKey: [
      "managers-list",
      user?.id,
      user?.msp_id,
      user?.customer_id,
      effectiveCustId,
    ],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (effectiveCustId && effectiveCustId !== "msp" && effectiveCustId !== "msp_internal") {
        params.append("customer_id", effectiveCustId);
      } else if (effectiveCustId === "msp" || effectiveCustId === "msp_internal") {
        params.append("customer_id", "msp_internal");
      }
      const qs = params.toString();
      const { data } = await api.get<UserAdmin[]>(`/managers${qs ? `?${qs}` : ""}`);
      return data;
    },
    enabled: !!user,
    staleTime: 60000,
  });
};

export const useCreateUser = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (newUser: Partial<UserAdmin> & { password?: string }) => {
      const { data } = await api.post<UserAdmin>("/users", newUser);
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-users"] });
      queryClient.invalidateQueries({ queryKey: ["users-stats"] });
      queryClient.invalidateQueries({ queryKey: ["assignment-groups"] });
      queryClient.invalidateQueries({ queryKey: ["managers-list"] });
      queryClient.invalidateQueries({ queryKey: ["group-hierarchy"] });
    },
  });
};

export const useUpdateUser = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, updates }: { id: string; updates: Partial<UserAdmin> & { password?: string; assignment_group_id?: string | null; reports_to_user_id?: string | null } }) => {
      const { data } = await api.put<UserAdmin>(`/users/${id}`, updates);
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-users"] });
      queryClient.invalidateQueries({ queryKey: ["users-stats"] });
      queryClient.invalidateQueries({ queryKey: ["assignment-groups"] });
      queryClient.invalidateQueries({ queryKey: ["managers-list"] });
      queryClient.invalidateQueries({ queryKey: ["group-hierarchy"] });
    },
  });
};

export const useUpdateUserRole = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ userId, role }: { userId: string; role: string }) => {
      const { data } = await api.patch<UserAdmin>(`/users/${userId}/role`, { role });
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-users"] });
      queryClient.invalidateQueries({ queryKey: ["users-stats"] });
      queryClient.invalidateQueries({ queryKey: ["assignment-groups"] });
      queryClient.invalidateQueries({ queryKey: ["managers-list"] });
      queryClient.invalidateQueries({ queryKey: ["group-hierarchy"] });
    },
  });
};

export const useUpdateUserManager = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ userId, managerId, assignmentGroupId }: { userId: string; managerId?: string; assignmentGroupId?: string }) => {
      const { data } = await api.put<UserAdmin>(`/users/${userId}/manager`, null, {
        params: { manager_id: managerId, assignment_group_id: assignmentGroupId }
      });
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-users"] });
      queryClient.invalidateQueries({ queryKey: ["users-stats"] });
      queryClient.invalidateQueries({ queryKey: ["assignment-groups"] });
      queryClient.invalidateQueries({ queryKey: ["group-hierarchy"] });
      queryClient.invalidateQueries({ queryKey: ["managers-list"] });
    },
  });
};

export const useDeleteUser = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { data } = await api.delete(`/users/${id}`);
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-users"], refetchType: "all" });
      queryClient.invalidateQueries({ queryKey: ["users-stats"], refetchType: "all" });
      queryClient.invalidateQueries({ queryKey: ["managers-list"], refetchType: "all" });
      queryClient.invalidateQueries({ queryKey: ["assignment-groups"], refetchType: "all" });
      queryClient.invalidateQueries({ queryKey: ["group-hierarchy"], refetchType: "all" });
      queryClient.refetchQueries({ queryKey: ["admin-users"] });
      queryClient.refetchQueries({ queryKey: ["users-stats"] });
      queryClient.refetchQueries({ queryKey: ["managers-list"] });
      queryClient.refetchQueries({ queryKey: ["assignment-groups"] });
    },
  });
};

export const checkActiveIncidentsCount = async (userId: string): Promise<number> => {
  const { data } = await api.get<{ active_count: number }>(`/users/${userId}/active-incidents/count`);
  return data.active_count;
};
