import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../lib/api";
import { useAuthStore } from "../store/authStore";
import type { UserAdmin } from "./useUsers";

export interface GroupMemberUser {
  id: string;
  email: string;
  full_name?: string;
  employee_id?: string;
  role: string;
}

export interface GroupMember {
  id: string;
  group_id: string;
  user_id: string;
  member_role?: string;
  user?: GroupMemberUser;
}

export interface MemberRoleAssignment {
  user_id: string;
  member_role: string;
}

export interface AssignmentGroup {
  id: string;
  name: string;
  module_type?: "incident" | "problem" | "both";
  owner_type?: "MSP" | "CUSTOMER";
  support_level?: string;
  support_level_id?: string;
  description?: string;
  assignment_method: string;
  auto_assign_enabled?: boolean;
  max_active_tickets?: number;
  max_active_ticket_cap?: number;
  business_hours?: string;
  escalation_policy?: string;
  queue_policy?: string;
  sla_policy?: string;
  is_active?: boolean;
  escalation_target_group_id?: string;
  escalation_target_group_name?: string;
  escalation_sla_minutes?: number;
  customer_id?: string;
  customer_name?: string;
  created_at: string;
  updated_at: string;
  managers?: GroupMemberUser[];
  members?: GroupMember[];
  team_leads?: GroupMemberUser[];
  engineers?: GroupMemberUser[];
  manager_ids?: string[];
  member_assignments?: MemberRoleAssignment[];
}

export interface ManagerHierarchyGroup {
  manager_id: string;
  manager_name: string;
  manager_email: string;
  manager_role: string;
  members: UserAdmin[];
}

export interface GroupHierarchyResponse {
  assignment_group_id: string;
  assignment_group_name: string;
  managers: ManagerHierarchyGroup[];
  unassigned_members: UserAdmin[];
}

export interface ManagerDashboardMetrics {
  manager_id: string;
  manager_name: string;
  total_team_members: number;
  open_tickets_count: number;
  assigned_tickets_count: number;
  pending_customer_count: number;
  on_hold_count: number;
  resolved_today_count: number;
  closed_today_count: number;
  near_sla_breach_count: number;
  response_sla_breached_count?: number;
  sla_breached_count: number;
  avg_resolution_time_minutes: number;
  engineer_workload: Array<{
    engineer_id: string;
    engineer_name: string;
    open_tickets: number;
    resolved_today: number;
    sla_breached: number;
    capacity_limit?: number;
    max_active_tickets?: number;
    utilization_percentage?: number;
  }>;
  team_tickets: Array<any>;
  avg_team_utilization?: number;
}

export const useAssignmentGroups = (params?: { owner_type?: string; customer_id?: string }) => {
  const user = useAuthStore((s) => s.user);
  return useQuery({
    queryKey: ["assignment-groups", user?.id, user?.msp_id, user?.customer_id, params],
    queryFn: async () => {
      const { data } = await api.get<AssignmentGroup[]>("/assignment-groups", { params });
      if (Array.isArray(data)) return data;
      if (Array.isArray((data as any)?.items)) return (data as any).items;
      return [];
    },
    staleTime: 60000,
    placeholderData: (prev) => prev,
  });
};

export const useMyAssignmentGroups = () => {
  const user = useAuthStore((s) => s.user);
  return useQuery({
    queryKey: ["my-assignment-groups", user?.id, user?.msp_id, user?.customer_id],
    queryFn: async () => {
      const { data } = await api.get<AssignmentGroup[]>("/assignment-groups/my-groups");
      if (Array.isArray(data)) return data;
      if (Array.isArray((data as any)?.items)) return (data as any).items;
      return [];
    },
    enabled: !!user?.id,
    staleTime: 30000,
    placeholderData: (prev) => prev,
  });
};

export const useAssignmentGroup = (id: string) => {
  return useQuery({
    queryKey: ["assignment-groups", id],
    queryFn: async () => {
      const { data } = await api.get<AssignmentGroup>(`/assignment-groups/${id}`);
      return data;
    },
    enabled: !!id,
  });
};

export const useGroupHierarchy = (groupId?: string) => {
  return useQuery({
    queryKey: ["group-hierarchy", groupId],
    queryFn: async () => {
      if (!groupId) return null;
      const { data } = await api.get<GroupHierarchyResponse>(`/assignment-groups/hierarchy/${groupId}`);
      return data;
    },
    enabled: !!groupId,
  });
};

export const useManagerDashboard = (managerId?: string) => {
  return useQuery({
    queryKey: ["manager-dashboard", managerId],
    queryFn: async () => {
      if (!managerId) return null;
      const { data } = await api.get<ManagerDashboardMetrics>(`/managers/${managerId}/dashboard`);
      return data;
    },
    enabled: !!managerId,
  });
};

export const useCreateAssignmentGroup = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (newGroup: Partial<AssignmentGroup>) => {
      const { data } = await api.post<AssignmentGroup>("/assignment-groups", newGroup);
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["assignment-groups"], refetchType: "all" });
      queryClient.invalidateQueries({ queryKey: ["supportLevels"], refetchType: "all" });
      queryClient.refetchQueries({ queryKey: ["assignment-groups"] });
      queryClient.refetchQueries({ queryKey: ["supportLevels"] });
    },
  });
};

export const useUpdateAssignmentGroup = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, updates }: { id: string; updates: Partial<AssignmentGroup> }) => {
      const { data } = await api.put<AssignmentGroup>(`/assignment-groups/${id}`, updates);
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["assignment-groups"], refetchType: "all" });
      queryClient.invalidateQueries({ queryKey: ["myAssignmentGroups"], refetchType: "all" });
      queryClient.invalidateQueries({ queryKey: ["managerDashboard"], refetchType: "all" });
      queryClient.invalidateQueries({ queryKey: ["supportLevels"], refetchType: "all" });
      queryClient.invalidateQueries({ queryKey: ["group-hierarchy"], refetchType: "all" });
      queryClient.invalidateQueries({ queryKey: ["queues"], refetchType: "all" });
      queryClient.invalidateQueries({ queryKey: ["incidents"], refetchType: "all" });
      queryClient.invalidateQueries({ queryKey: ["available-queue"], refetchType: "all" });
      queryClient.invalidateQueries({ queryKey: ["users"], refetchType: "all" });
      queryClient.invalidateQueries({ queryKey: ["reports-summary"], refetchType: "all" });
      queryClient.invalidateQueries({ queryKey: ["reports"], refetchType: "all" });
      queryClient.refetchQueries({ queryKey: ["assignment-groups"] });
      queryClient.refetchQueries({ queryKey: ["supportLevels"] });
      queryClient.refetchQueries({ queryKey: ["reports-summary"] });
      queryClient.refetchQueries({ queryKey: ["managerDashboard"] });
    },
  });
};

export const useDeleteAssignmentGroup = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { data } = await api.delete(`/assignment-groups/${id}`);
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["assignment-groups"], refetchType: "all" });
      queryClient.invalidateQueries({ queryKey: ["supportLevels"], refetchType: "all" });
      queryClient.invalidateQueries({ queryKey: ["admin-users"], refetchType: "all" });
      queryClient.invalidateQueries({ queryKey: ["managers-list"], refetchType: "all" });
      queryClient.invalidateQueries({ queryKey: ["group-hierarchy"], refetchType: "all" });
      queryClient.refetchQueries({ queryKey: ["assignment-groups"] });
      queryClient.refetchQueries({ queryKey: ["supportLevels"] });
      queryClient.refetchQueries({ queryKey: ["admin-users"] });
      queryClient.refetchQueries({ queryKey: ["managers-list"] });
    },
  });
};

export const useAddGroupMember = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ groupId, userId, memberRole }: { groupId: string; userId: string; memberRole?: string }) => {
      const { data } = await api.post(`/assignment-groups/${groupId}/members`, { user_id: userId, member_role: memberRole || "Engineer" });
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["assignment-groups"], refetchType: "all" });
      queryClient.invalidateQueries({ queryKey: ["myAssignmentGroups"], refetchType: "all" });
      queryClient.invalidateQueries({ queryKey: ["managerDashboard"], refetchType: "all" });
      queryClient.invalidateQueries({ queryKey: ["group-hierarchy"], refetchType: "all" });
      queryClient.invalidateQueries({ queryKey: ["queues"], refetchType: "all" });
      queryClient.invalidateQueries({ queryKey: ["users"], refetchType: "all" });
      queryClient.refetchQueries({ queryKey: ["assignment-groups"] });
      queryClient.refetchQueries({ queryKey: ["managerDashboard"] });
    },
  });
};

export const useRemoveGroupMember = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ groupId, userId }: { groupId: string; userId: string }) => {
      const { data } = await api.delete(`/assignment-groups/${groupId}/members/${userId}`);
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["assignment-groups"], refetchType: "all" });
      queryClient.invalidateQueries({ queryKey: ["myAssignmentGroups"], refetchType: "all" });
      queryClient.invalidateQueries({ queryKey: ["managerDashboard"], refetchType: "all" });
      queryClient.invalidateQueries({ queryKey: ["group-hierarchy"], refetchType: "all" });
      queryClient.invalidateQueries({ queryKey: ["queues"], refetchType: "all" });
      queryClient.invalidateQueries({ queryKey: ["users"], refetchType: "all" });
      queryClient.refetchQueries({ queryKey: ["assignment-groups"] });
      queryClient.refetchQueries({ queryKey: ["managerDashboard"] });
    },
  });
};

export const useGroupMembers = (groupId?: string) => {
  return useQuery({
    queryKey: ["assignment-groups", groupId, "members"],
    queryFn: async () => {
      if (!groupId) return [];
      const { data } = await api.get<GroupMemberUser[]>(`/assignment-groups/${groupId}/members`);
      return data;
    },
    enabled: !!groupId,
  });
};

export const useEligibleManagers = (moduleType: string = "incident", customerId?: string) => {
  return useQuery({
    queryKey: ["eligible-managers", moduleType, customerId],
    queryFn: async () => {
      const params: Record<string, any> = { module_type: moduleType };
      if (customerId) params.customer_id = customerId;
      const { data } = await api.get<GroupMemberUser[]>("/assignment-groups/eligible-managers", { params });
      return data;
    },
  });
};

export const useEligibleMembers = (moduleType: string = "incident", customerId?: string) => {
  return useQuery({
    queryKey: ["eligible-members", moduleType, customerId],
    queryFn: async () => {
      const params: Record<string, any> = { module_type: moduleType };
      if (customerId) params.customer_id = customerId;
      const { data } = await api.get<GroupMemberUser[]>("/assignment-groups/eligible-members", { params });
      return data;
    },
  });
};
