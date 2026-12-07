import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../lib/api";
import { useAuthStore } from "../store/authStore";

export interface RequesterInfo {
  id: string;
  full_name?: string;
  email: string;
  employee_id?: string;
  phone_number?: string;
  department?: string;
  organization_name?: string;
  site_name?: string;
  job_title?: string;
  manager_name?: string;
  assignment_group?: any;
  created_at: string;
  last_login?: string;
  custom_fields?: Record<string, any>;
}

export interface SLADetail {
  status: "running" | "near_breach" | "met" | "breached" | "paused";
  remaining_seconds?: number;
  remaining_formatted?: string;
  completed_in_minutes?: number;
  completed_in_formatted?: string;
  breached_by_seconds?: number;
  breached_by_formatted?: string;
  due_at?: string;
}

export interface Incident {
  id: string;
  ticket_number: string;
  title: string;
  description: string;
  category?: string;
  subcategory?: string;
  product_service?: string;
  priority: string;
  impact: string;
  urgency: string;
  severity: string;
  status: string;
  ticket_type?: string;
  assignment_group_id?: string;
  assigned_group?: string;
  assigned_to_id?: string;
  assigned_to_name?: string;
  accepted_at?: string;
  acknowledged_at?: string;
  escalation_level?: number;
  is_escalated?: boolean;
  escalated_at?: string;
  response_sla_start?: string;
  resolution_sla_start?: string;
  waiting_for_msp?: boolean;
  requester_id?: string;
  created_by_user_id?: string;
  requested_for_user_id?: string;
  requester?: RequesterInfo;
  created_by?: RequesterInfo;
  created_by_user?: RequesterInfo;
  requested_for_user?: RequesterInfo;
  assigned_to_user?: RequesterInfo;
  created_by_name?: string;
  requested_for_name?: string;
  requester_name?: string;
  on_behalf_of_name?: string;
  on_behalf_of_email?: string;
  on_behalf_of_phone?: string;
  reported_for_type?: string;
  custom_fields?: Record<string, any>;
  support_level?: string;
  response_breached?: boolean;
  resolution_breached?: boolean;
  site_id?: string;
  asset_id?: string;
  department?: string;
  source?: string;
  hold_reason?: string;
  customer_waiting?: boolean;
  response_sla_due?: string;
  resolution_sla_due?: string;
  sla_paused?: boolean;
  sla_paused_at?: string;
  total_paused_seconds?: number;
  response_sla?: SLADetail;
  resolution_sla?: SLADetail;
  resolved_by?: string;
  resolved_by_name?: string;
  resolved_at?: string;
  closed_by?: string;
  closed_by_name?: string;
  closed_at?: string;
  resolution_summary?: string;
  resolution_code?: string;
  root_cause?: string;
  time_spent?: number;
  created_at: string;
  updated_at: string;
  customer_id?: string;
  customer_name?: string;
  linked_problems?: Array<{
    id: string;
    problem_id?: string;
    problem_number: string;
    title?: string;
    problem_title?: string;
    status: string;
    priority?: string;
  }>;
  investigation_requests?: Array<{
    id: string;
    request_number: string;
    title: string;
    status: string;
    priority?: string;
    affected_service?: string;
    category?: string;
    created_at?: string;
    linked_problem_id?: string;
    linked_problem_number?: string;
    requested_by_id?: string;
    assigned_reviewer_id?: string;
    reviewed_by_name?: string;
    reviewed_date?: string;
    target_assignment_group_name?: string;
    rejection_reason?: string;
    more_info_notes?: string;
    manager_comments?: string;
  }>;
}

export interface TicketAttachment {
  id: string;
  ticket_id: string;
  comment_id?: string;
  work_note_id?: string;
  filename: string;
  file_path: string;
  file_size: number;
  content_type: string;
  created_at: string;
  uploaded_by_id?: string;
  uploaded_by_name?: string;
}

export interface WorkNote {
  id: string;
  ticket_id: string;
  content: string;
  is_public: boolean;
  created_at: string;
  created_by?: string;
  author_name?: string;
  attachments?: TicketAttachment[];
}

export interface TicketComment {
  id: string;
  ticket_id: string;
  content: string;
  created_at: string;
  author_id?: string;
  author_name?: string;
  author_role?: string;
  attachments?: TicketAttachment[];
}

export interface TicketTimelineEntry {
  id: string;
  ticket_id: string;
  action_type: string;
  description: string;
  created_at: string;
  actor_id?: string;
  actor_name?: string;
  actor_role?: string;
  actor_email?: string;
}

export interface PaginatedResponse<T> {
  items: T[];
  total_count: number;
  total_pages: number;
  current_page: number;
  page_size: number;
}

export interface IncidentQueryParams {
  page?: number;
  page_size?: number;
  search?: string;
  status?: string;
  priority?: string;
  category?: string;
  ticket_type?: string;
  assignment_group_id?: string;
  assigned_group?: string;
  assigned_to_id?: string;
  assigned_to_name?: string;
  unassigned_only?: boolean;
  created_by_only?: boolean;
  customer_id?: string;
  created_date?: string;
  created_from?: string;
  created_to?: string;
  closed_date?: string;
  resolved_date?: string;
  status_filter?: string;
  sla?: string;
  response_sla?: string;
  resolution_sla?: string;
  escalated?: string;
  sort_field?: string;
  sort_order?: string;
}

// GET incidents with server-side pagination
export const useIncidents = (
  params?: IncidentQueryParams,
  options?: { enabled?: boolean; refetchInterval?: number | false; staleTime?: number }
) => {
  const user = useAuthStore((s) => s.user);
  return useQuery({
    queryKey: ["incidents", user?.id, user?.msp_id, user?.customer_id, params],
    queryFn: async () => {
      const { data } = await api.get<PaginatedResponse<Incident>>("/incidents", { params });
      return data;
    },
    staleTime: options?.staleTime ?? 10000,
    refetchInterval: options?.refetchInterval !== undefined ? options.refetchInterval : false,
    refetchOnWindowFocus: false,
    placeholderData: (previousData) => previousData,
    enabled: options?.enabled !== undefined ? options.enabled : true,
  });
};

// GET single incident
export const useIncident = (id: string) => {
  const user = useAuthStore((s) => s.user);
  return useQuery({
    queryKey: ["incidents", user?.id, user?.msp_id, user?.customer_id, id],
    queryFn: async () => {
      const { data } = await api.get<Incident>(`/incidents/${id}`);
      return data;
    },
    enabled: !!id,
    staleTime: 10000,
    refetchInterval: false, // Rely on mutation invalidations rather than continuous 5s polling
    refetchOnWindowFocus: false,
  });
};

export const invalidateAllIncidentQueries = (queryClient: any, ticketId?: string) => {
  queryClient.invalidateQueries({ queryKey: ["incidents"], refetchType: "all" });
  queryClient.invalidateQueries({ queryKey: ["queues"], refetchType: "all" });
  queryClient.invalidateQueries({ queryKey: ["dashboard"], refetchType: "all" });
  queryClient.invalidateQueries({ queryKey: ["managerDashboard"], refetchType: "all" });
  queryClient.invalidateQueries({ queryKey: ["platform-analytics"], refetchType: "all" });
  queryClient.invalidateQueries({ queryKey: ["reports"], refetchType: "all" });
  queryClient.invalidateQueries({ queryKey: ["reports-summary"], refetchType: "all" });
  queryClient.invalidateQueries({ queryKey: ["notifications"], refetchType: "all" });
  queryClient.refetchQueries({ queryKey: ["incidents"] });
  queryClient.refetchQueries({ queryKey: ["queues"] });
  queryClient.refetchQueries({ queryKey: ["reports-summary"] });
  queryClient.refetchQueries({ queryKey: ["managerDashboard"] });
  queryClient.refetchQueries({ queryKey: ["notifications"] });
  setTimeout(() => {
    queryClient.invalidateQueries({ queryKey: ["notifications"], refetchType: "all" });
  }, 1200);
  if (ticketId) {
    queryClient.invalidateQueries({
      predicate: (query: any) => Array.isArray(query.queryKey) && query.queryKey.includes(ticketId),
      refetchType: "all",
    });
    queryClient.refetchQueries({
      predicate: (query: any) => Array.isArray(query.queryKey) && query.queryKey.includes(ticketId),
    });
    queryClient.invalidateQueries({ queryKey: ["incidents", ticketId], refetchType: "all" });
    queryClient.invalidateQueries({ queryKey: ["incident", ticketId], refetchType: "all" });
    queryClient.invalidateQueries({ queryKey: ["timeline", ticketId], refetchType: "all" });
    queryClient.invalidateQueries({ queryKey: ["work-notes", ticketId], refetchType: "all" });
    queryClient.invalidateQueries({ queryKey: ["comments", ticketId], refetchType: "all" });
    queryClient.invalidateQueries({ queryKey: ["attachments", ticketId], refetchType: "all" });
  }
};

// CREATE incident
export const useCreateIncident = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (newIncident: Partial<Incident>) => {
      const { data } = await api.post<Incident>("/incidents", newIncident);
      return data;
    },
    onSuccess: (data) => {
      invalidateAllIncidentQueries(queryClient, data?.id);
    },
  });
};

// UPDATE incident
export const useUpdateIncident = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, updates }: { id: string; updates: Partial<Incident> }) => {
      const { data } = await api.put<Incident>(`/incidents/${id}`, updates);
      return data;
    },
    onSuccess: (_, variables) => {
      invalidateAllIncidentQueries(queryClient, variables.id);
    },
  });
};

// DELETE incident
export const useDeleteIncident = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { data } = await api.delete(`/incidents/${id}`);
      return data;
    },
    onSuccess: (_, id) => {
      invalidateAllIncidentQueries(queryClient, id);
    },
  });
};

// ACTION: Request Customer Info
export const useRequestInfo = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ ticketId, message }: { ticketId: string; message: string }) => {
      const { data } = await api.post<Incident>(`/incidents/${ticketId}/request-info`, { message });
      return data;
    },
    onSuccess: (_, variables) => {
      invalidateAllIncidentQueries(queryClient, variables.ticketId);
    },
  });
};

// ACTION: Put On Hold
export const usePutOnHold = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ ticketId, hold_reason }: { ticketId: string; hold_reason: string }) => {
      const { data } = await api.post<Incident>(`/incidents/${ticketId}/hold`, { hold_reason });
      return data;
    },
    onSuccess: (_, variables) => {
      invalidateAllIncidentQueries(queryClient, variables.ticketId);
    },
  });
};

// ACTION: Resume Ticket
export const useResumeTicket = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (ticketId: string) => {
      const { data } = await api.post<Incident>(`/incidents/${ticketId}/resume`);
      return data;
    },
    onSuccess: (_, ticketId) => {
      invalidateAllIncidentQueries(queryClient, ticketId);
    },
  });
};

// ACTION: Transfer Ticket
export const useTransferTicket = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ ticketId, assignment_group_id, transfer_reason }: { ticketId: string; assignment_group_id: string; transfer_reason?: string }) => {
      const { data } = await api.post<Incident>(`/incidents/${ticketId}/transfer`, { assignment_group_id, transfer_reason });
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

// ACTION: Resolve Ticket
export const useResolveTicket = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      ticketId, resolution_summary, resolution_code, time_spent, root_cause, resolution_notes
    }: {
      ticketId: string;
      resolution_summary: string;
      resolution_code: string;
      time_spent: number;
      root_cause?: string;
      resolution_notes?: string;
    }) => {
      const { data } = await api.post<Incident>(`/incidents/${ticketId}/resolve`, {
        resolution_summary,
        resolution_code,
        time_spent,
        root_cause,
        resolution_notes
      });
      return data;
    },
    onSuccess: (_, variables) => {
      invalidateAllIncidentQueries(queryClient, variables.ticketId);
    },
  });
};

// ACTION: Close Ticket
export const useCloseTicket = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ ticketId, notes }: { ticketId: string; notes?: string }) => {
      const { data } = await api.post<Incident>(`/incidents/${ticketId}/close`, { notes });
      return data;
    },
    onSuccess: (_, variables) => {
      invalidateAllIncidentQueries(queryClient, variables.ticketId);
    },
  });
};

// GET work notes (Internal - Staff Only)
export const useWorkNotes = (ticketId: string, enabled: boolean = true) => {
  return useQuery({
    queryKey: ["work-notes", ticketId],
    queryFn: async () => {
      const { data } = await api.get<WorkNote[]>(`/incidents/${ticketId}/work-notes`);
      if (Array.isArray(data)) return data;
      if (Array.isArray((data as any)?.items)) return (data as any).items;
      return [];
    },
    enabled: !!ticketId && enabled,
    staleTime: 10000,
    refetchInterval: false,
    refetchOnWindowFocus: false,
  });
};

// CREATE work note
export const useAddWorkNote = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ ticketId, content, attachmentIds }: { ticketId: string; content: string; attachmentIds?: string[] }) => {
      const { data } = await api.post<WorkNote>(`/incidents/${ticketId}/work-notes`, {
        content,
        is_public: false,
        attachment_ids: attachmentIds || [],
      });
      return data;
    },
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ["work-notes", variables.ticketId] });
      queryClient.invalidateQueries({ queryKey: ["attachments", variables.ticketId] });
      queryClient.invalidateQueries({ queryKey: ["timeline", variables.ticketId] });
      queryClient.invalidateQueries({ queryKey: ["notifications"] });
    },
  });
};

// GET customer comments (Customer Discussion Thread)
export const useTicketComments = (ticketId: string) => {
  return useQuery({
    queryKey: ["comments", ticketId],
    queryFn: async () => {
      const { data } = await api.get<TicketComment[]>(`/incidents/${ticketId}/comments`);
      if (Array.isArray(data)) return data;
      if (Array.isArray((data as any)?.items)) return (data as any).items;
      return [];
    },
    enabled: !!ticketId,
    staleTime: 10000,
    refetchInterval: false,
    refetchOnWindowFocus: false,
  });
};

// CREATE customer comment
export const useAddTicketComment = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ ticketId, content, attachmentIds }: { ticketId: string; content: string; attachmentIds?: string[] }) => {
      const { data } = await api.post<TicketComment>(`/incidents/${ticketId}/comments`, { 
        content,
        attachment_ids: attachmentIds || []
      });
      return data;
    },
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ["comments", variables.ticketId] });
      queryClient.invalidateQueries({ queryKey: ["attachments", variables.ticketId] });
      queryClient.invalidateQueries({ queryKey: ["incidents", variables.ticketId] });
      queryClient.invalidateQueries({ queryKey: ["timeline", variables.ticketId] });
      queryClient.invalidateQueries({ queryKey: ["notifications"] });
      setTimeout(() => queryClient.invalidateQueries({ queryKey: ["notifications"] }), 1200);
    },
  });
};

// GET attachments
export const useTicketAttachments = (ticketId: string) => {
  return useQuery({
    queryKey: ["attachments", ticketId],
    queryFn: async () => {
      const { data } = await api.get<TicketAttachment[]>(`/incidents/${ticketId}/attachments`);
      if (Array.isArray(data)) return data;
      if (Array.isArray((data as any)?.items)) return (data as any).items;
      return [];
    },
    enabled: !!ticketId,
    staleTime: 15000,
    refetchInterval: false,
    refetchOnWindowFocus: false,
  });
};

// UPLOAD attachment
export const useUploadAttachment = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ ticketId, file, commentId, workNoteId }: { ticketId: string; file: File; commentId?: string; workNoteId?: string }) => {
      const formData = new FormData();
      formData.append("file", file);
      if (commentId) formData.append("comment_id", commentId);
      if (workNoteId) formData.append("work_note_id", workNoteId);
      const { data } = await api.post<TicketAttachment>(`/incidents/${ticketId}/attachments`, formData, {
        headers: { "Content-Type": undefined }  // Let browser set multipart/form-data with correct boundary
      });
      return data;
    },
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ["attachments", variables.ticketId] });
      queryClient.invalidateQueries({ queryKey: ["comments", variables.ticketId] });
      queryClient.invalidateQueries({ queryKey: ["work-notes", variables.ticketId] });
      queryClient.invalidateQueries({ queryKey: ["timeline", variables.ticketId] });
    },
  });
};

// DELETE attachment
export const useDeleteAttachment = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ ticketId, attachmentId }: { ticketId: string; attachmentId: string }) => {
      const { data } = await api.delete(`/incidents/${ticketId}/attachments/${attachmentId}`);
      return data;
    },
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ["attachments", variables.ticketId] });
      queryClient.invalidateQueries({ queryKey: ["timeline", variables.ticketId] });
    },
  });
};

// GET timeline

export const useTicketTimeline = (ticketId: string) => {
  return useQuery({
    queryKey: ["timeline", ticketId],
    queryFn: async () => {
      const { data } = await api.get<TicketTimelineEntry[]>(`/incidents/${ticketId}/timeline`);
      if (Array.isArray(data)) return data;
      if (Array.isArray((data as any)?.items)) return (data as any).items;
      return [];
    },
    enabled: !!ticketId,
    staleTime: 10000,
    refetchInterval: false,
    refetchOnWindowFocus: false,
  });
};

// ACKNOWLEDGE ticket
export const useAcknowledgeTicket = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (ticketId: string) => {
      const { data } = await api.post<Incident>(`/incidents/${ticketId}/acknowledge`);
      return data;
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["incidents"] });
      queryClient.invalidateQueries({ queryKey: ["queues"] });
      queryClient.invalidateQueries({ queryKey: ["managerDashboard"] });
      queryClient.invalidateQueries({ queryKey: ["incident", data.id] });
      queryClient.invalidateQueries({ queryKey: ["timeline", data.id] });
    },
  });
};

// REOPEN ticket
export const useReopenTicket = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ ticketId, reopen_reason, comment }: { ticketId: string; reopen_reason: string; comment?: string }) => {
      const { data } = await api.post<Incident>(`/incidents/${ticketId}/reopen`, { reopen_reason, comment });
      return data;
    },
    onSuccess: (data, variables) => {
      queryClient.invalidateQueries({ queryKey: ["incidents"], refetchType: "all" });
      queryClient.invalidateQueries({ queryKey: ["incident", variables.ticketId], refetchType: "all" });
      queryClient.invalidateQueries({ queryKey: ["timeline", variables.ticketId], refetchType: "all" });
      queryClient.invalidateQueries({ queryKey: ["comments", variables.ticketId], refetchType: "all" });
      queryClient.invalidateQueries({ queryKey: ["timeline"], refetchType: "all" });
      if (data?.id) {
        queryClient.invalidateQueries({ queryKey: ["incident", data.id] });
        queryClient.invalidateQueries({ queryKey: ["timeline", data.id] });
        queryClient.invalidateQueries({ queryKey: ["comments", data.id] });
      }
      queryClient.invalidateQueries({ queryKey: ["notifications"] });
      setTimeout(() => queryClient.invalidateQueries({ queryKey: ["notifications"] }), 1200);
    },
  });
};

// ESCALATE ticket to MSP
export const useEscalateTicket = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ ticketId, reason }: { ticketId: string; reason: string }) => {
      const { data } = await api.post<Incident>(`/incidents/${ticketId}/escalate`, { reason });
      return data;
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["incidents"], refetchType: "all" });
      queryClient.invalidateQueries({ queryKey: ["queues"], refetchType: "all" });
      queryClient.invalidateQueries({ queryKey: ["timeline"], refetchType: "all" });
      queryClient.invalidateQueries({ queryKey: ["work-notes"], refetchType: "all" });
      queryClient.invalidateQueries({ queryKey: ["managerDashboard"], refetchType: "all" });
      queryClient.invalidateQueries({ queryKey: ["platform-analytics"], refetchType: "all" });
      if (data?.id) {
        queryClient.invalidateQueries({ queryKey: ["incidents", data.id], refetchType: "all" });
      }
      queryClient.refetchQueries({ queryKey: ["incidents"] });
      queryClient.refetchQueries({ queryKey: ["queues"] });
      queryClient.invalidateQueries({ queryKey: ["notifications"] });
      setTimeout(() => queryClient.invalidateQueries({ queryKey: ["notifications"] }), 1200);
    },
  });
};

// RECALL ticket from MSP
export const useRecallTicket = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ ticketId, reason }: { ticketId: string; reason?: string }) => {
      const { data } = await api.post<Incident>(`/incidents/${ticketId}/recall-msp`, null, {
        params: { reason }
      });
      return data;
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["incidents"] });
      queryClient.invalidateQueries({ queryKey: ["incident", data.id] });
      queryClient.invalidateQueries({ queryKey: ["timeline", data.id] });
      queryClient.invalidateQueries({ queryKey: ["work-notes", data.id] });
      queryClient.invalidateQueries({ queryKey: ["queues"] });
    },
  });
};
