import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../lib/api";
import type { Incident, PaginatedResponse, IncidentQueryParams } from "./useIncidents";
import { invalidateAllIncidentQueries } from "./useIncidents";
import { useAuthStore } from "../store/authStore";

export const useAvailableQueue = (params?: IncidentQueryParams) => {
  const user = useAuthStore((s) => s.user);
  const isStaff = user && !["user", "end_user", "employee"].includes((user.role || "").toLowerCase());
  return useQuery({
    queryKey: ["queues", "available", user?.id, user?.msp_id, user?.customer_id, params],
    queryFn: async () => {
      const { data } = await api.get<PaginatedResponse<Incident>>("/queues/available", { params });
      return data;
    },
    enabled: !!isStaff,
    staleTime: 10000,
    refetchInterval: 30000, // relaxed auto-refresh queue every 30s
    refetchOnWindowFocus: false,
    placeholderData: (previousData) => previousData,
  });
};

export const useAvailableQueueCount = (params?: IncidentQueryParams) => {
  const user = useAuthStore((s) => s.user);
  const isStaff = user && !["user", "end_user", "employee"].includes((user.role || "").toLowerCase());
  return useQuery({
    queryKey: ["queues", "available-count", user?.id, user?.msp_id, user?.customer_id, params],
    queryFn: async () => {
      const { data } = await api.get<{ count: number }>("/queues/available-count", { params });
      return data.count;
    },
    enabled: !!isStaff,
    staleTime: 15000,
    refetchInterval: 30000, // poll count every 30s instead of 10s
    refetchOnWindowFocus: false,
    placeholderData: (previousData) => previousData,
  });
};

export const useMyQueue = (params?: IncidentQueryParams) => {
  const user = useAuthStore((s) => s.user);
  const isStaff = user && !["user", "end_user", "employee"].includes((user.role || "").toLowerCase());
  return useQuery({
    queryKey: ["queues", "my", user?.id, user?.msp_id, user?.customer_id, params],
    queryFn: async () => {
      const { data } = await api.get<PaginatedResponse<Incident>>("/queues/my", { params });
      return data;
    },
    enabled: !!isStaff,
    staleTime: 10000,
    refetchInterval: 30000, // relaxed auto-refresh queue every 30s
    refetchOnWindowFocus: false,
    placeholderData: (previousData) => previousData,
  });
};

export const useTeamQueue = (params?: IncidentQueryParams & { assignment_group_id?: string; category?: string; sla?: string; customer?: string; assignment_group_name?: string }) => {
  const user = useAuthStore((s) => s.user);
  const isStaff = user && !["user", "end_user", "employee"].includes((user.role || "").toLowerCase());
  return useQuery({
    queryKey: ["queues", "team", user?.id, user?.msp_id, user?.customer_id, params],
    queryFn: async () => {
      const { data } = await api.get<PaginatedResponse<Incident>>("/queues/team", { params });
      return data;
    },
    enabled: !!isStaff,
    staleTime: 10000,
    refetchInterval: 30000, // relaxed auto-refresh queue every 30s
    refetchOnWindowFocus: false,
    placeholderData: (previousData) => previousData,
  });
};


export const useAcceptTicket = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (ticketId: string) => {
      const { data } = await api.post<Incident>(`/tickets/${ticketId}/accept`);
      return data;
    },
    onSuccess: (data, ticketId) => {
      invalidateAllIncidentQueries(queryClient, ticketId || data?.id);
    },
  });
};

export const useAssignTicket = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      ticketId,
      assignment_group_id,
      assigned_to_id,
      priority,
      notes,
    }: {
      ticketId: string;
      assignment_group_id?: string;
      assigned_to_id?: string;
      priority?: string;
      notes?: string;
    }) => {
      const { data } = await api.post<Incident>(`/tickets/${ticketId}/assign`, {
        assignment_group_id,
        assigned_to_id,
        priority,
        notes,
      });
      return data;
    },
    onSuccess: (data, variables) => {
      invalidateAllIncidentQueries(queryClient, variables.ticketId || data?.id);
      if (data) {
        queryClient.setQueriesData(
          {
            predicate: (query: any) =>
              Array.isArray(query.queryKey) && query.queryKey.includes(variables.ticketId || data.id),
          },
          data
        );
      }
    },
  });
};

export const useBulkAssignTickets = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      ticketIds,
      assignment_group_id,
      assigned_to_id,
      priority,
      notes,
    }: {
      ticketIds: string[];
      assignment_group_id?: string;
      assigned_to_id?: string;
      priority?: string;
      notes?: string;
    }) => {
      const { data } = await api.post<Incident[]>(`/tickets/bulk-assign`, {
        ticket_ids: ticketIds,
        assignment_group_id,
        assigned_to_id,
        priority,
        notes,
      });
      return data;
    },
    onSuccess: () => {
      invalidateAllIncidentQueries(queryClient);
    },
  });
};

export const useEscalateTicket = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ ticketId, target_group_id, target_group_name, reason }: { ticketId: string; target_group_id?: string; target_group_name?: string; reason?: string }) => {
      try {
        const { data } = await api.post<Incident>(`/incidents/${ticketId}/escalate`, {
          target_group_id,
          target_group_name,
          reason,
        });
        return data;
      } catch {
        const { data } = await api.post<Incident>(`/tickets/${ticketId}/escalate`, {
          target_group_id,
          target_group_name,
          reason,
        });
        return data;
      }
    },
    onSuccess: (data, variables) => {
      invalidateAllIncidentQueries(queryClient, variables.ticketId || data?.id);
      if (data) {
        queryClient.setQueriesData(
          {
            predicate: (query: any) =>
              Array.isArray(query.queryKey) && query.queryKey.includes(variables.ticketId || data.id),
          },
          data
        );
      }
    },
  });
};
