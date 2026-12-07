import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../lib/api";
import { invalidateAllIncidentQueries } from "./useIncidents";

export interface ProblemTask {
  id: string;
  msp_id?: string;
  customer_id?: string;
  problem_id: string;
  problem_number?: string;
  problem_title?: string;
  task_number: string;
  task_type?: string; // "application_investigation" | "database_investigation" | "network_investigation" | "rca_task" | "workaround_task" | "permanent_fix_task" | "fix_verification_task"
  title: string;
  description: string;
  task_instructions?: string;
  task_data?: Record<string, any>;
  attachments?: any[];
  due_date?: string;
  status: string; // "New" | "Accepted" | "In Progress" | "Pending Review" | "Completed" | "Rework Required" | "Cancelled"
  priority: string;
  assignment_group_id?: string;
  assignment_group_name?: string;
  assigned_to_id?: string;
  assigned_to_name?: string;
  assigned_by_id?: string;
  assigned_by_name?: string;
  work_notes?: string;
  completion_notes?: string;
  review_notes?: string;
  reviewed_by_id?: string;
  reviewed_by_name?: string;
  reviewed_at?: string;
  rework_count?: number;
  completed_by_id?: string;
  completed_by_name?: string;
  completed_at?: string;
  created_at: string;
  updated_at?: string;
}

// Runtime export placeholder to guarantee compatibility with ESM imports
export const ProblemTask = {} as unknown as ProblemTask;

export interface ProblemTaskCreate {
  title: string;
  description: string;
  task_type?: string;
  task_instructions?: string;
  task_data?: Record<string, any>;
  attachments?: any[];
  due_date?: string;
  priority?: string;
  assignment_group_id?: string;
  assigned_to_id?: string;
}

export interface ProblemTaskUpdate {
  title?: string;
  description?: string;
  task_type?: string;
  task_instructions?: string;
  task_data?: Record<string, any>;
  attachments?: any[];
  due_date?: string;
  status?: string;
  priority?: string;
  assignment_group_id?: string;
  assigned_to_id?: string;
  work_notes?: string;
  completion_notes?: string;
  review_notes?: string;
}

export interface ProblemTaskSubmitReviewRequest {
  findings_summary?: string;
  task_data?: Record<string, any>;
  work_note?: string;
}

export interface ProblemTaskReviewActionRequest {
  action: "approve" | "rework";
  review_notes: string;
}

export interface ProblemVerifyRequest {
  verification_status: "Verified" | "Failed";
  verification_notes: string;
  resolution_code?: string;
  resolve_linked_incidents?: boolean;
}

export interface ProblemIncidentLink {
  id: string;
  problem_id: string;
  incident_id: string;
  incident_number?: string;
  incident_title?: string;
  incident_status?: string;
  incident_priority?: string;
  incident_assigned_to?: string;
  incident_created_at?: string;
  created_at: string;
}

export interface ProblemTimelineItem {
  id: string;
  problem_id: string;
  actor_id?: string;
  actor_name?: string;
  action_type: string;
  description: string;
  details?: Record<string, any>;
  created_at: string;
}

export interface ProblemChildSummary {
  id: string;
  problem_number: string;
  title: string;
  status: string;
  priority: string;
  target_assignment_group_id?: string;
  target_assignment_group_name?: string;
  customer_id?: string;
  customer_name?: string;
  assigned_to_name?: string;
  assignment_group_name?: string;
  created_at?: string;
}

export interface Problem {
  id: string;
  msp_id?: string;
  target_assignment_group_id?: string;
  target_assignment_group_name?: string;
  customer_id?: string;
  customer_name?: string;
  problem_number: string;
  title: string;
  description: string;
  problem_type: string; // "Reactive" | "Proactive"
  source: string; // "Manual" | "Related Incidents" | "Major Incident" | "Monitoring/NMT" | "Failed Change" | "Proactive Investigation"
  category: string;
  subcategory?: string;
  priority: string;
  impact: string;
  urgency: string;
  status: string;
  affected_service?: string;
  configuration_item?: string;

  assignment_group_id?: string;
  assignment_group_name?: string;
  assigned_to_id?: string;
  assigned_to_name?: string;
  problem_manager_id?: string;
  problem_manager_name?: string;
  problem_manager_email?: string;
  problem_manager_ownership_history?: Array<{
    previous_manager_id?: string;
    previous_manager_name?: string;
    new_manager_id: string;
    new_manager_name: string;
    transferred_by_id?: string;
    transferred_by_name?: string;
    reason?: string;
    comments?: string;
    effective_date?: string;
    transferred_at?: string;
    timestamp?: string;
  }>;
  transfer_history?: Array<{
    transfer_id?: string;
    previous_group_id?: string;
    previous_group_name?: string;
    new_group_id: string;
    new_group_name: string;
    previous_assigned_to_id?: string;
    previous_assigned_to_name?: string;
    new_assigned_to_id?: string;
    new_assigned_to_name?: string;
    previous_manager_id?: string;
    previous_manager_name?: string;
    new_manager_id?: string;
    new_manager_name?: string;
    transferred_by_id?: string;
    transferred_by_name?: string;
    transfer_reason: string;
    comments?: string;
    transferred_at?: string;
  }>;

  // Problem Ownership & Multi-Agent Workflows
  primary_technical_owner_id?: string;
  primary_technical_owner_name?: string;
  primary_technical_owner_email?: string;
  work_mode?: string; // "Individual Resolution" | "Delegated Resolution"
  target_resolution_date?: string;
  task_summary?: {
    total: number;
    unassigned: number;
    in_progress: number;
    pending_review: number;
    completed: number;
    overdue: number;
  };

  // Parent / Child & Correlation
  is_parent?: boolean;
  parent_id?: string;
  parent_number?: string;
  parent_title?: string;
  child_problems_count?: number;
  child_problems?: ProblemChildSummary[];
  auto_resolve_children?: boolean;
  verification_required?: boolean;

  // Duplicate Merging
  duplicate_of_id?: string;
  duplicate_of_number?: string;
  duplicate_of_title?: string;
  merged_at?: string;
  merged_by_name?: string;
  merged_reason?: string;

  // Investigation & Root Cause
  suspected_cause?: string;
  root_cause?: string;
  rca_category?: string;
  rca_status?: string;
  rca_approved_by?: string;
  rca_approved_by_name?: string;
  rca_approved_at?: string;
  rca_rejection_reason?: string;
  contributing_factors?: string;
  evidence_references?: string;
  investigation_findings?: string;
  investigation_owner_id?: string;
  investigation_owner_name?: string;

  // Mandatory Investigation Approval Lifecycle
  investigation_approval_status?: "Draft" | "Pending Approval" | "Approved" | "Rework Required";
  investigation_submitted_by?: string;
  investigation_submitted_by_name?: string;
  investigation_submitted_at?: string;
  investigation_approved_by?: string;
  investigation_approved_by_name?: string;
  investigation_approved_at?: string;
  investigation_rejection_reason?: string;
  investigation_review_comments?: string;
  investigation_checklist?: Record<string, any>;
  investigation_summary?: string;
  technical_findings?: string;
  investigation_evidence?: string;
  investigation_agent_comments?: string;

  // Mandatory RCA Approval Lifecycle
  rca_approval_status?: "Draft" | "Pending Approval" | "Approved" | "Rework Required";
  rca_submitted_by?: string;
  rca_submitted_by_name?: string;
  rca_submitted_at?: string;
  rca_review_comments?: string;
  rca_title?: string;
  rca_description?: string;
  technical_explanation?: string;
  why_occurred?: string;
  corrective_actions?: string;
  preventive_actions?: string;
  permanent_fix_recommendation?: string;
  rca_evidence?: string;

  // Workaround
  workaround_title?: string;
  workaround_available: boolean;
  workaround?: string;
  workaround_instructions?: string;
  workaround_prerequisites?: string;
  workaround_risks?: string;
  workaround_validation_evidence?: string;
  workaround_rejection_reason?: string;
  workaround_submitted_by?: string;
  workaround_submitted_by_name?: string;
  workaround_submitted_at?: string;
  workaround_status?: string;
  workaround_reviewed_at?: string;
  workaround_reviewed_by_id?: string;
  workaround_reviewed_by_name?: string;
  workaround_published_at?: string;
  workaround_published_by?: string;
  workaround_published_by_name?: string;
  approval_history?: ProblemApprovalHistoryItem[];
  is_known_error: boolean;
  known_error_details?: string;
  known_error_approved_by?: string;
  known_error_approved_by_name?: string;
  known_error_approved_at?: string;
  known_error_rejection_reason?: string;
  kb_article_id?: string;

  // Related Changes & Permanent Fix Tracking
  fix_status?: string;
  fix_owner_id?: string;
  fix_owner_name?: string;
  fix_plan?: string;
  planned_start_date?: string;
  planned_completion_date?: string;
  actual_completion_date?: string;
  related_change_number?: string;
  related_change_title?: string;
  related_change_status?: string;

  // Resolution & Closure
  permanent_fix_description?: string;
  permanent_resolution?: string;
  verification_result?: string;
  resolution_code?: string;
  resolution_notes?: string;
  resolved_by?: string;
  resolved_by_name?: string;
  resolved_at?: string;

  closure_reason?: string;
  closure_notes?: string;
  closed_by?: string;
  closed_by_name?: string;
  closed_at?: string;
  hold_reason?: string;
  reopen_reason?: string;

  tasks_count?: number;
  tasks?: ProblemTask[];
  verification_status?: string;
  verification_notes?: string;
  verified_by_name?: string;
  verified_at?: string;

  linked_incidents_count: number;
  linked_incidents?: ProblemIncidentLink[];
  timeline?: ProblemTimelineItem[];
  work_notes?: ProblemWorkNote[];
  sla?: ProblemSLADetails;
  created_at: string;
  updated_at?: string;
  created_by?: string;
  created_by_name?: string;
}

export const Problem = {} as unknown as Problem;

export interface ProblemWorkNote {
  id: string;
  problem_id: string;
  author_id?: string;
  author_name?: string;
  author_email?: string;
  author_role?: string;
  content: string;
  created_at: string;
}
export const ProblemWorkNote = {} as unknown as ProblemWorkNote;

export interface ProblemSLATarget {
  stage: string; // "Assessment" | "RCA" | "Resolution"
  start_time?: string;
  due_time?: string;
  completed_at?: string;
  target_minutes: number;
  elapsed_minutes: number;
  remaining_seconds: number;
  is_breached: boolean;
  is_completed: boolean;
  is_active: boolean;
  percentage: number;
}
export const ProblemSLATarget = {} as unknown as ProblemSLATarget;

export interface ProblemSLADetails {
  sla_name?: string;
  priority: string;
  business_hours_mode: string;
  timezone: string;
  is_paused: boolean;
  paused_at?: string;
  pause_reason?: string;
  total_paused_minutes: number;
  assessment?: ProblemSLATarget;
  rca?: ProblemSLATarget;
  resolution?: ProblemSLATarget;
  overall_breached: boolean;
}
export const ProblemSLADetails = {} as unknown as ProblemSLADetails;

export interface ProblemTransitionRequest {
  target_status: string; // "Assess" | "RCA" | "Fix in Progress" | "Resolved" | "Closed"
  notes?: string;
  root_cause?: string;
  permanent_fix_description?: string;
  resolution_code?: string;
  closure_reason?: string;
  closure_notes?: string;
  reopen_reason?: string;
}
export const ProblemTransitionRequest = {} as unknown as ProblemTransitionRequest;

export interface ProblemListResponse {
  items: Problem[];
  total: number;
  page: number;
  size: number;
  total_pages: number;
}

export interface ProblemListParams {
  search?: string;
  status?: string;
  priority?: string;
  problem_type?: string;
  source?: string;
  category?: string;
  assignment_group_id?: string;
  assigned_to_id?: string;
  is_known_error?: boolean;
  customer_id?: string;
  created_from?: string;
  created_to?: string;
  page?: number;
  size?: number;
  sort_by?: string;
  sort_order?: string;
}

export interface ProblemReportsSummary {
  total_problems: number;
  open_problems: number;
  by_status: Record<string, number>;
  by_priority: Record<string, number>;
  by_group: Record<string, number>;
  by_customer: Record<string, number>;
  by_type: Record<string, number>;
  aging: Record<string, number>;
  known_errors_count: number;
  with_workaround_count: number;
  awaiting_changes_count: number;
  reopened_count: number;
}

export function useProblems(params?: ProblemListParams, options?: { enabled?: boolean }) {
  return useQuery<ProblemListResponse>({
    queryKey: ["problems", params],
    queryFn: async () => {
      const cleanParams: Record<string, any> = {};
      if (params) {
        Object.entries(params).forEach(([key, val]) => {
          if (val !== undefined && val !== null && val !== "" && val !== "all") {
            cleanParams[key] = val;
          }
        });
      }
      const res = await api.get<ProblemListResponse>("/problems", { params: cleanParams });
      return res.data;
    },
    staleTime: 1000 * 15,
    enabled: options?.enabled ?? true,
  });
}

export interface ProblemAgentDashboardMetrics {
  my_active_problems: number;
  available_problems: number;
  in_investigation: number;
  rca_pending: number;
  rca_rework_required: number;
  fix_in_progress: number;
  resolved_by_me: number;
  team_problems: number;
  published_known_errors: number;
}

export function useProblemAgentDashboardMetrics(dateParams?: {
  date_range?: string;
  start_date?: string;
  end_date?: string;
}) {
  return useQuery<ProblemAgentDashboardMetrics>({
    queryKey: [
      "problem-agent-dashboard-metrics",
      dateParams?.date_range,
      dateParams?.start_date,
      dateParams?.end_date,
    ],
    queryFn: async () => {
      const res = await api.get<ProblemAgentDashboardMetrics>("/problems/agent-dashboard", {
        params: {
          ...(dateParams?.date_range ? { date_range: dateParams.date_range } : {}),
          ...(dateParams?.start_date ? { start_date: dateParams.start_date } : {}),
          ...(dateParams?.end_date ? { end_date: dateParams.end_date } : {}),
        },
      });
      return res.data;
    },
    refetchInterval: 30000,
    placeholderData: (prev) => prev,
  });
}

export function useProblemReportsSummary(customer_id?: string) {
  return useQuery<ProblemReportsSummary>({
    queryKey: ["problem-reports-summary", customer_id],
    queryFn: async () => {
      const res = await api.get<ProblemReportsSummary>("/problems/reports/summary", {
        params: customer_id ? { customer_id } : undefined,
      });
      return res.data;
    },
    staleTime: 1000 * 30,
  });
}

export function useProblem(id?: string) {
  return useQuery<Problem>({
    queryKey: ["problem", id],
    queryFn: async () => {
      if (!id) throw new Error("Problem ID is required");
      const res = await api.get<Problem>(`/problems/${id}`);
      return res.data;
    },
    enabled: !!id,
    staleTime: 1000 * 10,
  });
}

export function useProblemTimeline(id?: string) {
  return useQuery<ProblemTimelineItem[]>({
    queryKey: ["problem-timeline", id],
    queryFn: async () => {
      if (!id) throw new Error("Problem ID is required");
      const res = await api.get<ProblemTimelineItem[]>(`/problems/${id}/timeline`);
      return res.data;
    },
    enabled: !!id,
  });
}

export function useCreateProblem() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: {
      title: string;
      description: string;
      problem_type?: string;
      source?: string;
      category?: string;
      subcategory?: string;
      priority?: string;
      impact?: string;
      urgency?: string;
      affected_service?: string;
      configuration_item?: string;
      customer_id?: string;
      assignment_group_id?: string;
      assigned_to_id?: string;
      primary_technical_owner_id?: string;
      problem_manager_id?: string;
      work_mode?: string;
      target_resolution_date?: string;
      initial_investigation_notes?: string;
      initial_workaround?: string;
      workaround?: string;
      linked_incident_ids?: string[];
    }) => {
      const res = await api.post<Problem>("/problems", payload);
      return res.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["problems"] });
      queryClient.invalidateQueries({ queryKey: ["problem-reports-summary"] });
    },
  });
}

export function useUpdateProblem() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, data }: { id: string; data: Partial<Problem> }) => {
      const res = await api.put<Problem>(`/problems/${id}`, data);
      return res.data;
    },
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ["problems"] });
      queryClient.invalidateQueries({ queryKey: ["problem", variables.id] });
      queryClient.invalidateQueries({ queryKey: ["problem-timeline", variables.id] });
      queryClient.invalidateQueries({ queryKey: ["problem-reports-summary"] });
      queryClient.invalidateQueries({ queryKey: ["incidents"] });
      queryClient.invalidateQueries({ queryKey: ["incident"] });
    },
  });
}

export function useUpdateProblemInvestigation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      id,
      data,
    }: {
      id: string;
      data: {
        suspected_cause?: string;
        root_cause?: string;
        contributing_factors?: string;
        evidence_references?: string;
        investigation_findings?: string;
        investigation_owner_id?: string;
      };
    }) => {
      const res = await api.put<Problem>(`/problems/${id}/investigation`, data);
      return res.data;
    },
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ["problems"] });
      queryClient.invalidateQueries({ queryKey: ["problem", variables.id] });
      queryClient.invalidateQueries({ queryKey: ["problem-timeline", variables.id] });
    },
  });
}

export function useUpdateProblemWorkaround() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      id,
      data,
    }: {
      id: string;
      data: {
        workaround_available?: boolean;
        workaround?: string;
        workaround_instructions?: string;
        workaround_status?: string;
        is_known_error?: boolean;
        known_error_details?: string;
        kb_article_id?: string;
      };
    }) => {
      const res = await api.put<Problem>(`/problems/${id}/workaround`, data);
      return res.data;
    },
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ["problems"] });
      queryClient.invalidateQueries({ queryKey: ["problem", variables.id] });
      queryClient.invalidateQueries({ queryKey: ["problem-timeline", variables.id] });
      queryClient.invalidateQueries({ queryKey: ["problem-reports-summary"] });
      queryClient.invalidateQueries({ queryKey: ["incidents"] });
      queryClient.invalidateQueries({ queryKey: ["incident"] });
    },
  });
}

export function useResolveProblem() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      id,
      data,
    }: {
      id: string;
      data: {
        permanent_resolution?: string;
        permanent_fix_description?: string;
        resolution_code: string;
        resolution_notes?: string;
        verification_result?: string;
        root_cause?: string;
        workaround?: string;
        related_change_number?: string;
        resolve_linked_incidents?: boolean;
        auto_resolve_children?: boolean;
      };
    }) => {
      const res = await api.post<Problem>(`/problems/${id}/resolve`, data);
      return res.data;
    },
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ["problems"] });
      queryClient.invalidateQueries({ queryKey: ["problem", variables.id] });
      queryClient.invalidateQueries({ queryKey: ["problem-timeline", variables.id] });
      queryClient.invalidateQueries({ queryKey: ["problem-reports-summary"] });
      invalidateAllIncidentQueries(queryClient);
    },
  });
}

export function useCloseProblem() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      id,
      closure_reason,
      closure_notes,
    }: {
      id: string;
      closure_reason: string;
      closure_notes: string;
    }) => {
      const res = await api.post<Problem>(`/problems/${id}/close`, {
        closure_reason,
        closure_notes,
      });
      return res.data;
    },
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ["problems"] });
      queryClient.invalidateQueries({ queryKey: ["problem", variables.id] });
      queryClient.invalidateQueries({ queryKey: ["problem-timeline", variables.id] });
      queryClient.invalidateQueries({ queryKey: ["problem-reports-summary"] });
      invalidateAllIncidentQueries(queryClient);
    },
  });
}

export function useReopenProblem() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, reopen_reason }: { id: string; reopen_reason: string }) => {
      const res = await api.post<Problem>(`/problems/${id}/reopen`, { reopen_reason });
      return res.data;
    },
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ["problems"] });
      queryClient.invalidateQueries({ queryKey: ["problem", variables.id] });
      queryClient.invalidateQueries({ queryKey: ["problem-timeline", variables.id] });
      queryClient.invalidateQueries({ queryKey: ["problem-reports-summary"] });
      queryClient.invalidateQueries({ queryKey: ["incidents"] });
      queryClient.invalidateQueries({ queryKey: ["incident"] });
    },
  });
}

export function useCancelProblem() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, cancellation_reason }: { id: string; cancellation_reason: string }) => {
      const res = await api.post<Problem>(`/problems/${id}/cancel`, { cancellation_reason });
      return res.data;
    },
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ["problems"] });
      queryClient.invalidateQueries({ queryKey: ["problem", variables.id] });
      queryClient.invalidateQueries({ queryKey: ["problem-timeline", variables.id] });
      queryClient.invalidateQueries({ queryKey: ["problem-reports-summary"] });
      queryClient.invalidateQueries({ queryKey: ["incidents"] });
      queryClient.invalidateQueries({ queryKey: ["incident"] });
    },
  });
}

export function useLinkIncidentToProblem() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ problemId, incidentId }: { problemId: string; incidentId: string }) => {
      const res = await api.post<ProblemIncidentLink>(`/problems/${problemId}/incidents`, {
        incident_id: incidentId,
      });
      return res.data;
    },
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ["problem", variables.problemId] });
      queryClient.invalidateQueries({ queryKey: ["problem-timeline", variables.problemId] });
      queryClient.invalidateQueries({ queryKey: ["problems"] });
      queryClient.invalidateQueries({ queryKey: ["incident", variables.incidentId] });
    },
  });
}


export function useUnlinkIncidentFromProblem() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ problemId, incidentId, reason }: { problemId: string; incidentId: string; reason?: string }) => {
      const res = await api.delete(`/problems/${problemId}/incidents/${incidentId}`, {
        params: reason ? { reason } : undefined,
      });
      return res.data;
    },
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ["problem", variables.problemId] });
      queryClient.invalidateQueries({ queryKey: ["problem-timeline", variables.problemId] });
      queryClient.invalidateQueries({ queryKey: ["problems"] });
      queryClient.invalidateQueries({ queryKey: ["incident", variables.incidentId] });
    },
  });
}

export function useResolveAllLinkedIncidents() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (problemId: string) => {
      const res = await api.post<Problem>(`/problems/${problemId}/incidents/resolve-all`);
      return res.data;
    },
    onSuccess: (_, problemId) => {
      queryClient.invalidateQueries({ queryKey: ["problem", problemId] });
      queryClient.invalidateQueries({ queryKey: ["problem-timeline", problemId] });
      queryClient.invalidateQueries({ queryKey: ["problems"] });
      invalidateAllIncidentQueries(queryClient);
    },
  });
}

export function useBatchLinkIncidentsToProblem() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      problemId,
      incidentIds,
      linkReason,
    }: {
      problemId: string;
      incidentIds: string[];
      linkReason?: string;
    }) => {
      const res = await api.post<ProblemIncidentLink[]>(`/problems/${problemId}/incidents/batch`, {
        incident_ids: incidentIds,
        link_reason: linkReason,
      });
      return res.data;
    },
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ["problem", variables.problemId] });
      queryClient.invalidateQueries({ queryKey: ["problem-timeline", variables.problemId] });
      queryClient.invalidateQueries({ queryKey: ["problems"] });
      queryClient.invalidateQueries({ queryKey: ["incidents"] });
    },
  });
}

export function useUpdateProblemChange() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      id,
      data,
    }: {
      id: string;
      data: {
        related_change_number?: string;
        related_change_title?: string;
        related_change_status?: string;
      };
    }) => {
      const res = await api.put<Problem>(`/problems/${id}/change`, data);
      return res.data;
    },
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ["problems"] });
      queryClient.invalidateQueries({ queryKey: ["problem", variables.id] });
      queryClient.invalidateQueries({ queryKey: ["problem-timeline", variables.id] });
    },
  });
}

export function useAddProblemFinding() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, finding }: { id: string; finding: string }) => {
      const res = await api.post<Problem>(`/problems/${id}/findings`, { finding });
      return res.data;
    },
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ["problems"] });
      queryClient.invalidateQueries({ queryKey: ["problem", variables.id] });
      queryClient.invalidateQueries({ queryKey: ["problem-timeline", variables.id] });
    },
  });
}

export function useCreateParentProblem() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: {
      title: string;
      description: string;
      child_problem_ids: string[];
      problem_type?: string;
      source?: string;
      category?: string;
      assignment_group_id?: string;
      assigned_to_id?: string;
      auto_resolve_children?: boolean;
    }) => {
      const res = await api.post<Problem>("/problems/parent", payload);
      return res.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["problems"] });
      queryClient.invalidateQueries({ queryKey: ["problem-reports-summary"] });
    },
  });
}

export function useLinkChildProblems() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      parentId,
      childProblemIds,
      linkReason,
    }: {
      parentId: string;
      childProblemIds: string[];
      linkReason?: string;
    }) => {
      const res = await api.post<Problem>(`/problems/${parentId}/children`, {
        child_problem_ids: childProblemIds,
        link_reason: linkReason,
      });
      return res.data;
    },
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ["problems"] });
      queryClient.invalidateQueries({ queryKey: ["problem", variables.parentId] });
      queryClient.invalidateQueries({ queryKey: ["problem-timeline", variables.parentId] });
    },
  });
}

export function useUnlinkChildProblem() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      parentId,
      childId,
      reason,
    }: {
      parentId: string;
      childId: string;
      reason: string;
    }) => {
      const res = await api.delete<Problem>(`/problems/${parentId}/children/${childId}`, {
        params: { reason },
      });
      return res.data;
    },
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ["problems"] });
      queryClient.invalidateQueries({ queryKey: ["problem", variables.parentId] });
      queryClient.invalidateQueries({ queryKey: ["problem", variables.childId] });
      queryClient.invalidateQueries({ queryKey: ["problem-timeline", variables.parentId] });
    },
  });
}

export function useMergeDuplicateProblems() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: {
      surviving_problem_id: string;
      duplicate_problem_ids: string[];
      merge_reason: string;
    }) => {
      const res = await api.post<Problem>("/problems/merge-duplicates", payload);
      return res.data;
    },
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ["problems"] });
      queryClient.invalidateQueries({ queryKey: ["problem", variables.surviving_problem_id] });
      queryClient.invalidateQueries({ queryKey: ["problem-reports-summary"] });
    },
  });
}

// ── Problem Tasks Hooks ──────────────────────────────────────────────────────

export function useProblemTasks(problemId?: string) {
  return useQuery({
    queryKey: ["problem-tasks", problemId],
    queryFn: async () => {
      if (!problemId) return [];
      const res = await api.get<ProblemTask[]>(`/problems/${problemId}/tasks`);
      return res.data;
    },
    enabled: Boolean(problemId),
  });
}

export function useCreateProblemTask() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ problemId, data }: { problemId: string; data: ProblemTaskCreate }) => {
      const res = await api.post<ProblemTask>(`/problems/${problemId}/tasks`, data);
      return res.data;
    },
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ["problem-tasks", variables.problemId] });
      queryClient.invalidateQueries({ queryKey: ["problem", variables.problemId] });
      queryClient.invalidateQueries({ queryKey: ["problem-timeline", variables.problemId] });
      queryClient.invalidateQueries({ queryKey: ["problems"] });
    },
  });
}

export function useUpdateProblemTask() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ taskId, problemId, data }: { taskId: string; problemId?: string; data: ProblemTaskUpdate }) => {
      const res = await api.put<ProblemTask>(`/problems/tasks/${taskId}`, data);
      return res.data;
    },
    onSuccess: (_, variables) => {
      if (variables.problemId) {
        queryClient.invalidateQueries({ queryKey: ["problem-tasks", variables.problemId] });
        queryClient.invalidateQueries({ queryKey: ["problem", variables.problemId] });
        queryClient.invalidateQueries({ queryKey: ["problem-timeline", variables.problemId] });
      }
      queryClient.invalidateQueries({ queryKey: ["problem-tasks"] });
      queryClient.invalidateQueries({ queryKey: ["problems"] });
    },
  });
}

export function useDeleteProblemTask() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ taskId, problemId }: { taskId: string; problemId: string }) => {
      const res = await api.delete(`/problems/tasks/${taskId}`);
      return res.data;
    },
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ["problem-tasks", variables.problemId] });
      queryClient.invalidateQueries({ queryKey: ["problem", variables.problemId] });
      queryClient.invalidateQueries({ queryKey: ["problem-timeline", variables.problemId] });
      queryClient.invalidateQueries({ queryKey: ["problems"] });
    },
  });
}

// ── Child Problem Verification Hook ──────────────────────────────────────────

export function useVerifyProblem() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ problemId, data }: { problemId: string; data: ProblemVerifyRequest }) => {
      const res = await api.post<Problem>(`/problems/${problemId}/verify`, data);
      return res.data;
    },
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ["problem", variables.problemId] });
      queryClient.invalidateQueries({ queryKey: ["problem-timeline", variables.problemId] });
      queryClient.invalidateQueries({ queryKey: ["problems"] });
      invalidateAllIncidentQueries(queryClient);
    },
  });
}

// ── Problem Lifecycle Workflow & Problem SLA Hooks ─────────────────────────

export function useAddProblemWorkNote() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ problemId, content }: { problemId: string; content: string }) => {
      const res = await api.post<ProblemWorkNote>(`/problems/${problemId}/work-notes`, { content });
      return res.data;
    },
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ["problem", variables.problemId] });
      queryClient.invalidateQueries({ queryKey: ["problem-work-notes", variables.problemId] });
      queryClient.invalidateQueries({ queryKey: ["problem-timeline", variables.problemId] });
    },
  });
}

export function useTransitionProblemStatus() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ problemId, data }: { problemId: string; data: ProblemTransitionRequest }) => {
      const res = await api.post<Problem>(`/problems/${problemId}/transition`, data);
      return res.data;
    },
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ["problem", variables.problemId] });
      queryClient.invalidateQueries({ queryKey: ["problem-timeline", variables.problemId] });
      queryClient.invalidateQueries({ queryKey: ["problems"] });
      queryClient.invalidateQueries({ queryKey: ["problem-reports-summary"] });
    },
  });
}

export function usePauseProblemSLA() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ problemId, pause_reason }: { problemId: string; pause_reason: string }) => {
      const res = await api.post<Problem>(`/problems/${problemId}/sla/pause`, { pause_reason });
      return res.data;
    },
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ["problem", variables.problemId] });
      queryClient.invalidateQueries({ queryKey: ["problem-timeline", variables.problemId] });
      queryClient.invalidateQueries({ queryKey: ["problems"] });
    },
  });
}

export function useResumeProblemSLA() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ problemId }: { problemId: string }) => {
      const res = await api.post<Problem>(`/problems/${problemId}/sla/resume`, {});
      return res.data;
    },
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ["problem", variables.problemId] });
      queryClient.invalidateQueries({ queryKey: ["problem-timeline", variables.problemId] });
      queryClient.invalidateQueries({ queryKey: ["problems"] });
    },
  });
}

export interface IncidentProblemLinkCheck {
  is_linked: boolean;
  problem_id?: string;
  problem_number?: string;
  problem_title?: string;
  problem_status?: string;
  problem_priority?: string;
  incident_id?: string;
  incident_number?: string;
}

export interface CheckIncidentsBatchResponse {
  has_linked: boolean;
  linked_items: IncidentProblemLinkCheck[];
}

export function useCheckIncidentProblemLink(incidentId?: string) {
  return useQuery({
    queryKey: ["problems", "check-incident-link", incidentId],
    queryFn: async () => {
      if (!incidentId) return null;
      const res = await api.get<IncidentProblemLinkCheck>(
        `/problems/check-incident-link/${incidentId}`
      );
      return res.data;
    },
    enabled: Boolean(incidentId),
  });
}

export async function checkIncidentProblemLinkApi(incidentId: string): Promise<IncidentProblemLinkCheck> {
  const res = await api.get<IncidentProblemLinkCheck>(
    `/problems/check-incident-link/${incidentId}`
  );
  return res.data;
}

export async function checkIncidentsBatchApi(incidentIds: string[]): Promise<CheckIncidentsBatchResponse> {
  const res = await api.post<CheckIncidentsBatchResponse>(
    `/problems/check-incidents-links`,
    { incident_ids: incidentIds }
  );
  return res.data;
}


// -------------------------------------------------------------
// Problem Investigation Requests (PIR) Types & Hooks
// -------------------------------------------------------------

export interface ProblemInvestigationRequest {
  id: string;
  request_number: string;
  title: string;
  description: string;
  affected_service?: string;
  category?: string;
  subcategory?: string;
  impact: string;
  urgency: string;
  priority: string;
  affected_users_count?: number;
  supporting_evidence?: string;
  investigation_notes?: string;
  status: string; // Draft, Submitted, Under Review, More Information Required, Approved, Linked to Existing Problem, Rejected
  requested_by_id?: string;
  requested_by_name?: string;
  requested_date?: string;
  reviewed_by_id?: string;
  reviewed_by_name?: string;
  reviewed_date?: string;
  assigned_reviewer_id?: string;
  assigned_reviewer_name?: string;
  relationship_type?: string;
  linking_justification?: string;
  transfer_history?: Array<{
    transferred_from_id?: string;
    transferred_from_name?: string;
    transferred_to_id?: string;
    transferred_to_name?: string;
    reason?: string;
    comments?: string;
    transferred_at?: string;
  }>;
  review_history?: Array<{
    action?: string;
    actor_id?: string;
    actor_name?: string;
    notes?: string;
    reason?: string;
    timestamp?: string;
    target_reviewer_id?: string;
    target_reviewer_name?: string;
    target_problem_id?: string;
    target_problem_number?: string;
    relationship_type?: string;
    justification?: string;
  }>;
  assessment?: Record<string, any>;
  sla_start_date?: string;
  sla_due_date?: string;
  sla_paused?: boolean;
  total_paused_seconds?: number;
  rejection_reason?: string;
  more_info_notes?: string;
  linked_problem_id?: string;
  linked_problem_number?: string;
  source_incident_id?: string;
  source_incident_number?: string;
  target_assignment_group_id?: string;
  target_assignment_group_name?: string;
  customer_id?: string;
  customer_name?: string;
  created_at: string;
  updated_at?: string;
}

export interface ProblemInvestigationRequestCreate {
  title: string;
  description: string;
  affected_service?: string;
  category?: string;
  subcategory?: string;
  impact?: string;
  urgency?: string;
  priority?: string;
  affected_users_count?: number;
  supporting_evidence?: string;
  investigation_notes?: string;
  source_incident_id?: string;
  target_assignment_group_id?: string;
  target_assignment_group_name?: string;
  customer_id?: string;
  customer_name?: string;
}

export interface ProblemInvestigationRequestReview {
  action: "approve" | "reject" | "request_info" | "link_existing" | "transfer";
  rejection_reason?: string;
  more_info_notes?: string;
  linked_problem_id?: string;
  relationship_type?: string;
  linking_justification?: string;
  problem_type?: "Reactive" | "Proactive";
  assignment_group_id?: string;
  assigned_to_id?: string;
  new_reviewer_id?: string;
  transfer_reason?: string;
  additional_comments?: string;
  assessment?: Record<string, any>;
  exception_justification?: string;
}

export interface ProblemInvestigationRequestTransfer {
  new_reviewer_id: string;
  transfer_reason: string;
  additional_comments?: string;
}

export interface ProblemInvestigationRequestProvideInfo {
  additional_info: string;
  supporting_evidence?: string;
}

export interface ProblemOwnershipTransferRequest {
  new_problem_manager_id: string;
  transfer_reason: string;
  effective_date?: string;
  comments?: string;
}

export interface ProblemTransferRequest {
  new_assignment_group_id: string;
  new_assigned_to_id?: string;
  new_problem_manager_id?: string;
  transfer_reason: string;
  comments?: string;
}

export interface ProblemRelationship {
  id: string;
  source_problem_id: string;
  target_problem_id: string;
  relationship_type: string;
  reason: string;
  created_by_id?: string;
  created_by_name?: string;
  created_at: string;
  target_problem_number?: string;
  target_problem_title?: string;
  target_problem_status?: string;
}

export interface ProblemRelationshipCreate {
  target_problem_id: string;
  relationship_type: string;
  reason: string;
}

export interface EligibleReviewer {
  id: string;
  full_name?: string;
  email: string;
  role: string;
  is_active: boolean;
}

export function useProblemInvestigationRequests(status?: string, scope?: string) {
  return useQuery({
    queryKey: ["problem-investigation-requests", status, scope],
    queryFn: async () => {
      const params: Record<string, string> = {};
      if (status) params.status = status;
      if (scope) params.scope = scope;
      const res = await api.get<ProblemInvestigationRequest[]>("/problems/investigation-requests", { params });
      return res.data;
    },
  });
}

export function useProblemInvestigationRequest(id?: string) {
  return useQuery({
    queryKey: ["problem-investigation-request", id],
    queryFn: async () => {
      if (!id) return null;
      const res = await api.get<ProblemInvestigationRequest>(`/problems/investigation-requests/${id}`);
      return res.data;
    },
    enabled: Boolean(id),
  });
}

export function useCreateInvestigationRequest() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (data: ProblemInvestigationRequestCreate) => {
      const res = await api.post<ProblemInvestigationRequest>("/problems/investigation-requests", data);
      return res.data;
    },
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ["problem-investigation-requests"] });
      if (variables.source_incident_id) {
        invalidateAllIncidentQueries(queryClient, variables.source_incident_id);
      } else {
        invalidateAllIncidentQueries(queryClient);
      }
    },
  });
}

export function useReviewInvestigationRequest() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, review }: { id: string; review: ProblemInvestigationRequestReview }) => {
      const res = await api.post<ProblemInvestigationRequest>(`/problems/investigation-requests/${id}/review`, review);
      return res.data;
    },
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ["problem-investigation-requests"] });
      queryClient.invalidateQueries({ queryKey: ["problem-investigation-request", variables.id] });
      queryClient.invalidateQueries({ queryKey: ["problems"] });
      invalidateAllIncidentQueries(queryClient);
    },
  });
}

export function useTransferInvestigationRequest() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, data }: { id: string; data: ProblemInvestigationRequestTransfer }) => {
      const res = await api.post<ProblemInvestigationRequest>(`/problems/investigation-requests/${id}/transfer`, data);
      return res.data;
    },
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ["problem-investigation-requests"] });
      queryClient.invalidateQueries({ queryKey: ["problem-investigation-request", variables.id] });
    },
  });
}

export function useProvideInvestigationRequestInfo() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, data }: { id: string; data: ProblemInvestigationRequestProvideInfo }) => {
      const res = await api.post<ProblemInvestigationRequest>(`/problems/investigation-requests/${id}/provide-info`, data);
      return res.data;
    },
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ["problem-investigation-requests"] });
      queryClient.invalidateQueries({ queryKey: ["problem-investigation-request", variables.id] });
      invalidateAllIncidentQueries(queryClient);
    },
  });
}

export interface BulkCreateProblemFromPIRsRequest {
  pir_ids: string[];
  title: string;
  description: string;
  category?: string;
  subcategory?: string;
  affected_service?: string;
  priority?: string;
  impact?: string;
  urgency?: string;
  assignment_group_id?: string;
  assigned_to_id?: string;
  problem_type?: string;
}

export interface BulkLinkPIRsToProblemRequest {
  pir_ids: string[];
  target_problem_id: string;
  relationship_type?: string;
  linking_justification: string;
}

export interface BulkPIRActionResponse {
  success: boolean;
  processed_count: number;
  problem_id: string;
  problem_number: string;
  message: string;
}

export function useBulkCreateProblemFromPIRs() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (data: BulkCreateProblemFromPIRsRequest) => {
      const res = await api.post<BulkPIRActionResponse>("/problems/pir-requests/bulk-create-problem", data);
      return res.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["problem-investigation-requests"] });
      queryClient.invalidateQueries({ queryKey: ["problems"] });
      queryClient.invalidateQueries({ queryKey: ["incidents"] });
      queryClient.invalidateQueries({ queryKey: ["tickets"] });
    },
  });
}

export function useBulkLinkPIRsToProblem() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (data: BulkLinkPIRsToProblemRequest) => {
      const res = await api.post<BulkPIRActionResponse>("/problems/pir-requests/bulk-link-existing", data);
      return res.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["problem-investigation-requests"] });
      queryClient.invalidateQueries({ queryKey: ["problems"] });
      queryClient.invalidateQueries({ queryKey: ["incidents"] });
      queryClient.invalidateQueries({ queryKey: ["tickets"] });
    },
  });
}

export function useEligibleReviewers() {
  return useQuery({
    queryKey: ["eligible-reviewers"],
    queryFn: async () => {
      const res = await api.get<EligibleReviewer[]>("/problems/eligible-reviewers");
      return res.data;
    },
  });
}

export function useTransferProblemOwnership() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ problemId, data }: { problemId: string; data: ProblemOwnershipTransferRequest }) => {
      const res = await api.post<Problem>(`/problems/${problemId}/transfer-ownership`, data);
      return res.data;
    },
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ["problem", variables.problemId] });
      queryClient.invalidateQueries({ queryKey: ["problems"] });
    },
  });
}

export function useTransferProblem() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ problemId, data }: { problemId: string; data: ProblemTransferRequest }) => {
      const res = await api.post<Problem>(`/problems/${problemId}/transfer`, data);
      return res.data;
    },
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ["problem", variables.problemId] });
      queryClient.invalidateQueries({ queryKey: ["problems"] });
      queryClient.invalidateQueries({ queryKey: ["team-problems"] });
      queryClient.invalidateQueries({ queryKey: ["my-investigations"] });
    },
  });
}

export function useProblemRelationships(problemId?: string) {
  return useQuery({
    queryKey: ["problem-relationships", problemId],
    queryFn: async () => {
      if (!problemId) return [];
      const res = await api.get<ProblemRelationship[]>(`/problems/${problemId}/relationships`);
      return res.data;
    },
    enabled: Boolean(problemId),
  });
}

export function useCreateProblemRelationship() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ problemId, data }: { problemId: string; data: ProblemRelationshipCreate }) => {
      const res = await api.post<ProblemRelationship>(`/problems/${problemId}/relationships`, data);
      return res.data;
    },
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ["problem-relationships", variables.problemId] });
      queryClient.invalidateQueries({ queryKey: ["problem", variables.problemId] });
      queryClient.invalidateQueries({ queryKey: ["problems"] });
    },
  });
}

export function useDeleteProblemRelationship() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ problemId, relationshipId }: { problemId: string; relationshipId: string }) => {
      await api.delete(`/problems/${problemId}/relationships/${relationshipId}`);
    },
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ["problem-relationships", variables.problemId] });
      queryClient.invalidateQueries({ queryKey: ["problem", variables.problemId] });
    },
  });
}


// -------------------------------------------------------------
// Incident Workaround Execution Types & Hooks
// -------------------------------------------------------------

export interface IncidentWorkaroundExecution {
  id: string;
  incident_id: string;
  incident_number?: string;
  problem_id: string;
  problem_number?: string;
  executed_by_id?: string;
  executed_by_name?: string;
  executed_at: string;
  workaround_summary: string;
  execution_notes?: string;
  outcome: "Successful" | "Partially Successful" | "Failed";
}

export interface IncidentWorkaroundExecutionCreate {
  incident_id: string;
  problem_id: string;
  workaround_summary: string;
  execution_notes?: string;
  outcome?: "Successful" | "Partially Successful" | "Failed";
}

export function useIncidentWorkaroundExecutions(incidentId?: string) {
  return useQuery({
    queryKey: ["incident-workaround-executions", incidentId],
    queryFn: async () => {
      if (!incidentId) return [];
      const res = await api.get<IncidentWorkaroundExecution[]>(`/problems/incidents/${incidentId}/workarounds`);
      return res.data;
    },
    enabled: Boolean(incidentId),
  });
}

export function useApplyWorkaroundToIncident() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ incidentId, data }: { incidentId: string; data: IncidentWorkaroundExecutionCreate }) => {
      const res = await api.post<IncidentWorkaroundExecution>(`/problems/incidents/${incidentId}/apply-workaround`, data);
      return res.data;
    },
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ["incident-workaround-executions", variables.incidentId] });
      queryClient.invalidateQueries({ queryKey: ["incident", variables.incidentId] });
      queryClient.invalidateQueries({ queryKey: ["incident-timeline", variables.incidentId] });
      queryClient.invalidateQueries({ queryKey: ["incidents"] });
      invalidateAllIncidentQueries(queryClient, variables.incidentId);
    },
  });
}


// -------------------------------------------------------------
// RCA & Known Error Governance Hooks
// -------------------------------------------------------------

export interface RCAUpdateRequest {
  rca_category?: string;
  root_cause: string;
  contributing_factors?: string;
  evidence_references?: string;
  investigation_findings?: string;
  submit_for_review?: boolean;
}

export function useUpdateRCA() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ problemId, data }: { problemId: string; data: RCAUpdateRequest }) => {
      const res = await api.post<Problem>(`/problems/${problemId}/rca`, data);
      return res.data;
    },
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ["problem", variables.problemId] });
      queryClient.invalidateQueries({ queryKey: ["problem-timeline", variables.problemId] });
      queryClient.invalidateQueries({ queryKey: ["problems"] });
    },
  });
}

export function useReviewRCA() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ problemId, action, rejection_reason }: { problemId: string; action: "approve" | "reject"; rejection_reason?: string }) => {
      const res = await api.post<Problem>(`/problems/${problemId}/rca/review`, { action, rejection_reason });
      return res.data;
    },
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ["problem", variables.problemId] });
      queryClient.invalidateQueries({ queryKey: ["problem-timeline", variables.problemId] });
      queryClient.invalidateQueries({ queryKey: ["problems"] });
    },
  });
}

export function useReviewKnownError() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ problemId, action, known_error_details, rejection_reason }: { problemId: string; action: "approve" | "reject"; known_error_details?: string; rejection_reason?: string }) => {
      const res = await api.post<Problem>(`/problems/${problemId}/known-error/review`, { action, known_error_details, rejection_reason });
      return res.data;
    },
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ["problem", variables.problemId] });
      queryClient.invalidateQueries({ queryKey: ["problem-timeline", variables.problemId] });
      queryClient.invalidateQueries({ queryKey: ["problems"] });
    },
  });
}

export interface PermanentFixUpdateRequest {
  fix_status: string;
  fix_plan?: string;
  fix_owner_id?: string;
  planned_start_date?: string;
  planned_completion_date?: string;
  actual_completion_date?: string;
  related_change_number?: string;
  verification_result?: string;
}

export function useUpdatePermanentFix() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ problemId, data }: { problemId: string; data: PermanentFixUpdateRequest }) => {
      const res = await api.post<Problem>(`/problems/${problemId}/permanent-fix`, data);
      return res.data;
    },
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ["problem", variables.problemId] });
      queryClient.invalidateQueries({ queryKey: ["problem-timeline", variables.problemId] });
      queryClient.invalidateQueries({ queryKey: ["problems"] });
    },
  });
}

// ─── AGENT PROBLEM MANAGEMENT & TASK WORKFLOW HOOKS ─────────────────────────

export function useMyProblemInvestigations(params?: {
  page?: number;
  page_size?: number;
  created_from?: string;
  created_to?: string;
  date_range?: string;
}) {
  return useQuery({
    queryKey: ["my-problem-investigations", params],
    queryFn: async () => {
      const res = await api.get<{ items: Problem[]; total: number }>("/problems/my-investigations", { params });
      return res.data;
    },
    placeholderData: (prev) => prev,
  });
}

export function useTeamProblems(params?: {
  page?: number;
  page_size?: number;
  created_from?: string;
  created_to?: string;
  date_range?: string;
}) {
  return useQuery({
    queryKey: ["team-problems", params],
    queryFn: async () => {
      const res = await api.get<{ items: Problem[]; total: number }>("/problems/team-problems", { params });
      return res.data;
    },
    placeholderData: (prev) => prev,
  });
}

export function useAvailableProblems(params?: { page?: number; page_size?: number }) {
  return useQuery({
    queryKey: ["available-problems", params],
    queryFn: async () => {
      const res = await api.get<{ items: Problem[]; total: number }>("/problems/available-problems", { params });
      return res.data;
    },
  });
}

export function useMyProblemTasks(params?: { status?: string; page?: number; page_size?: number }) {
  return useQuery({
    queryKey: ["my-problem-tasks", params],
    queryFn: async () => {
      const res = await api.get<ProblemTask[]>("/problems/tasks/my", { params });
      return res.data;
    },
  });
}

export function useTeamProblemTasks(params?: { group_id?: string; status?: string; page?: number; page_size?: number }) {
  return useQuery({
    queryKey: ["team-problem-tasks", params],
    queryFn: async () => {
      const res = await api.get<ProblemTask[]>("/problems/tasks/team", { params });
      return res.data;
    },
  });
}

export function useAcceptProblemTask() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ taskId }: { taskId: string }) => {
      const res = await api.post<ProblemTask>(`/problems/tasks/${taskId}/accept`);
      return res.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["problem-tasks"] });
      queryClient.invalidateQueries({ queryKey: ["my-problem-tasks"] });
      queryClient.invalidateQueries({ queryKey: ["team-problem-tasks"] });
      queryClient.invalidateQueries({ queryKey: ["problem"] });
      queryClient.invalidateQueries({ queryKey: ["problems"] });
    },
  });
}

export function useStartProblemTask() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ taskId }: { taskId: string }) => {
      const res = await api.post<ProblemTask>(`/problems/tasks/${taskId}/start`);
      return res.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["problem-tasks"] });
      queryClient.invalidateQueries({ queryKey: ["my-problem-tasks"] });
      queryClient.invalidateQueries({ queryKey: ["team-problem-tasks"] });
      queryClient.invalidateQueries({ queryKey: ["problem"] });
      queryClient.invalidateQueries({ queryKey: ["problems"] });
    },
  });
}

export function useSubmitProblemTaskReview() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ taskId, data }: { taskId: string; data: ProblemTaskSubmitReviewRequest }) => {
      const res = await api.post<ProblemTask>(`/problems/tasks/${taskId}/submit-review`, data);
      return res.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["problem-tasks"] });
      queryClient.invalidateQueries({ queryKey: ["my-problem-tasks"] });
      queryClient.invalidateQueries({ queryKey: ["team-problem-tasks"] });
      queryClient.invalidateQueries({ queryKey: ["problem"] });
      queryClient.invalidateQueries({ queryKey: ["problems"] });
    },
  });
}

export function useReviewProblemTask() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ taskId, data }: { taskId: string; data: ProblemTaskReviewActionRequest }) => {
      const res = await api.post<ProblemTask>(`/problems/tasks/${taskId}/review`, data);
      return res.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["problem-tasks"] });
      queryClient.invalidateQueries({ queryKey: ["my-problem-tasks"] });
      queryClient.invalidateQueries({ queryKey: ["team-problem-tasks"] });
      queryClient.invalidateQueries({ queryKey: ["problem"] });
      queryClient.invalidateQueries({ queryKey: ["problems"] });
    },
  });
}

export function useClaimProblem() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (problemId: string) => {
      const res = await api.post<Problem>(`/problems/${problemId}/claim`);
      return res.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["problem"] });
      queryClient.invalidateQueries({ queryKey: ["problems"] });
      queryClient.invalidateQueries({ queryKey: ["my-problem-investigations"] });
      queryClient.invalidateQueries({ queryKey: ["team-problems"] });
      queryClient.invalidateQueries({ queryKey: ["available-problems"] });
      queryClient.invalidateQueries({ queryKey: ["problem-agent-dashboard-metrics"] });
    },
  });
}





// ─── KEDB (Known Error Database) Types & Hooks ──────────────────────────────

export interface KnownError {
  id: string;
  kedb_number: string;
  title: string;
  problem_id: string;
  problem_number?: string;
  problem_title?: string;
  category?: string;
  subcategory?: string;
  affected_service?: string;
  configuration_item?: string;
  priority?: string;
  symptoms?: string;
  error_messages?: string;
  root_cause: string;
  technical_diagnosis?: string;
  evidence_references?: string;
  attachments?: any[];
  workaround_status: string; // Draft, Pending Approval, Approved, Published, Rejected, Withdrawn
  workaround_instructions?: string;
  workaround_prerequisites?: string;
  workaround_risks?: string;
  workaround_verification_steps?: string;
  workaround_approved_by_id?: string;
  workaround_approved_by_name?: string;
  workaround_approved_at?: string;
  workaround_rejection_reason?: string;
  workaround_approval_history?: any[];
  fix_status: string; // Not Started, Planned, In Progress, Pending Verification, Verified, Failed, Cancelled
  permanent_fix_description?: string;
  fix_owner_id?: string;
  fix_owner_name?: string;
  target_date?: string;
  related_change_number?: string;
  related_change_id?: string;
  fix_implementation_evidence?: string;
  fix_verification_result?: string;
  fix_verified_by_id?: string;
  fix_verified_by_name?: string;
  fix_verified_at?: string;
  status: string; // Active, Retired
  retirement_reason?: string;
  retired_by_id?: string;
  retired_by_name?: string;
  retired_at?: string;
  published_by_id?: string;
  published_by_name?: string;
  published_at?: string;
  msp_id?: string;
  customer_id?: string;
  customer_name?: string;
  created_at?: string;
  updated_at?: string;
  workaround_executions_count?: number;
}

export interface KnownErrorListMetrics {
  total_count: number;
  active_count: number;
  with_approved_workaround_count: number;
  fix_pending_count: number;
  fix_verified_count: number;
  retired_count: number;
}

export interface KnownErrorListResponse {
  items: KnownError[];
  total: number;
  page: number;
  size: number;
  total_pages: number;
  metrics: KnownErrorListMetrics;
}

export interface KnownErrorCreate {
  title: string;
  symptoms?: string;
  error_messages?: string;
  root_cause: string;
  technical_diagnosis?: string;
  evidence_references?: string;
  category?: string;
  subcategory?: string;
  affected_service?: string;
  configuration_item?: string;
  priority?: string;
  workaround_status?: string;
  workaround_instructions?: string;
  workaround_prerequisites?: string;
  workaround_risks?: string;
  workaround_verification_steps?: string;
  permanent_fix_description?: string;
  fix_owner_id?: string;
  target_date?: string;
  related_change_number?: string;
  fix_status?: string;
  attachments?: any[];
}

export interface KnownErrorUpdate {
  title?: string;
  symptoms?: string;
  error_messages?: string;
  technical_diagnosis?: string;
  evidence_references?: string;
  category?: string;
  subcategory?: string;
  affected_service?: string;
  configuration_item?: string;
  priority?: string;
  workaround_instructions?: string;
  workaround_prerequisites?: string;
  workaround_risks?: string;
  workaround_verification_steps?: string;
  permanent_fix_description?: string;
  fix_owner_id?: string;
  target_date?: string;
  related_change_number?: string;
  attachments?: any[];
}

export interface KnownErrorWorkaroundReview {
  action: 'approve' | 'publish' | 'reject' | 'withdraw';
  rejection_reason?: string;
}

export interface KnownErrorPermanentFixUpdate {
  fix_status?: string;
  permanent_fix_description?: string;
  fix_owner_id?: string;
  target_date?: string;
  related_change_number?: string;
  related_change_id?: string;
  fix_implementation_evidence?: string;
  fix_verification_result?: string;
  fix_verified_by_id?: string;
  mark_verified?: boolean;
}

export interface KnownErrorRetireRequest {
  retirement_reason: string;
}

export interface ApplyKEDBWorkaroundRequest {
  kedb_id: string;
  incident_id: string;
  workaround_summary: string;
  execution_notes?: string;
  outcome?: string;
  link_incident_to_problem?: boolean;
}

export interface KEDBSearchResult {
  id: string;
  kedb_number: string;
  title: string;
  problem_id: string;
  problem_number?: string;
  category?: string;
  subcategory?: string;
  affected_service?: string;
  configuration_item?: string;
  symptoms?: string;
  error_messages?: string;
  root_cause: string;
  workaround_status: string;
  workaround_instructions?: string;
  fix_status: string;
  status: string;
  published_at?: string;
}

// Hook: list known errors with filters
export function useKnownErrors(params?: {
  page?: number;
  size?: number;
  search?: string;
  status?: string;
  customer_id?: string;
  category?: string;
  workaround_status?: string;
  fix_status?: string;
  priority?: string;
}) {
  return useQuery<KnownErrorListResponse>({
    queryKey: ['known-errors', params],
    queryFn: async () => {
      const query = new URLSearchParams();
      if (params?.page) query.set('page', String(params.page));
      if (params?.size) query.set('size', String(params.size));
      if (params?.search) query.set('search', params.search);
      if (params?.status) query.set('status', params.status);
      if (params?.customer_id) query.set('customer_id', params.customer_id);
      if (params?.category) query.set('category', params.category);
      if (params?.workaround_status) query.set('workaround_status', params.workaround_status);
      if (params?.fix_status) query.set('fix_status', params.fix_status);
      if (params?.priority) query.set('priority', params.priority);
      const res = await api.get<KnownErrorListResponse>(`/problems/kedb?${query.toString()}`);
      return res.data;
    },
  });
}

// Hook: get single known error
export function useKnownError(kedbId: string | undefined) {
  return useQuery<KnownError>({
    queryKey: ['known-error', kedbId],
    queryFn: async () => {
      const res = await api.get<KnownError>(`/problems/kedb/${kedbId}`);
      return res.data;
    },
    enabled: !!kedbId,
  });
}

// Hook: create known error from problem
export function useCreateKnownError() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ problemId, data }: { problemId: string; data: KnownErrorCreate }) => {
      const res = await api.post<KnownError>(`/problems/${problemId}/kedb`, data);
      return res.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['known-errors'] });
      queryClient.invalidateQueries({ queryKey: ['problems'] });
    },
  });
}

// Hook: update known error
export function useUpdateKnownError() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ kedbId, data }: { kedbId: string; data: KnownErrorUpdate }) => {
      const res = await api.put<KnownError>(`/problems/kedb/${kedbId}`, data);
      return res.data;
    },
    onSuccess: (_data, variables) => {
      queryClient.invalidateQueries({ queryKey: ['known-error', variables.kedbId] });
      queryClient.invalidateQueries({ queryKey: ['known-errors'] });
    },
  });
}

// Hook: review workaround (approve/publish/reject/withdraw)
export function useReviewKEDBWorkaround() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ kedbId, data }: { kedbId: string; data: KnownErrorWorkaroundReview }) => {
      const res = await api.post<KnownError>(`/problems/kedb/${kedbId}/workaround/review`, data);
      return res.data;
    },
    onSuccess: (_data, variables) => {
      queryClient.invalidateQueries({ queryKey: ['known-error', variables.kedbId] });
      queryClient.invalidateQueries({ queryKey: ['known-errors'] });
    },
  });
}

// Hook: update permanent fix
export function useUpdateKEDBPermanentFix() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ kedbId, data }: { kedbId: string; data: KnownErrorPermanentFixUpdate }) => {
      const res = await api.put<KnownError>(`/problems/kedb/${kedbId}/permanent-fix`, data);
      return res.data;
    },
    onSuccess: (_data, variables) => {
      queryClient.invalidateQueries({ queryKey: ['known-error', variables.kedbId] });
      queryClient.invalidateQueries({ queryKey: ['known-errors'] });
    },
  });
}

// Hook: retire known error
export function useRetireKnownError() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ kedbId, data }: { kedbId: string; data: KnownErrorRetireRequest }) => {
      const res = await api.post<KnownError>(`/problems/kedb/${kedbId}/retire`, data);
      return res.data;
    },
    onSuccess: (_data, variables) => {
      queryClient.invalidateQueries({ queryKey: ['known-error', variables.kedbId] });
      queryClient.invalidateQueries({ queryKey: ['known-errors'] });
    },
  });
}

// Hook: reactivate known error
export function useReactivateKnownError() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ kedbId }: { kedbId: string }) => {
      const res = await api.post<KnownError>(`/problems/kedb/${kedbId}/reactivate`, {});
      return res.data;
    },
    onSuccess: (_data, variables) => {
      queryClient.invalidateQueries({ queryKey: ['known-error', variables.kedbId] });
      queryClient.invalidateQueries({ queryKey: ['known-errors'] });
    },
  });
}

// Hook: search KEDB for incident agents
export function useSearchKEDBForIncident(params?: {
  q?: string;
  category?: string;
  subcategory?: string;
  affected_service?: string;
  configuration_item?: string;
  enabled?: boolean;
}) {
  return useQuery<KEDBSearchResult[]>({
    queryKey: ['kedb-search-incident', params],
    queryFn: async () => {
      const query = new URLSearchParams();
      if (params?.q) query.set('q', params.q);
      if (params?.category) query.set('category', params.category);
      if (params?.subcategory) query.set('subcategory', params.subcategory);
      if (params?.affected_service) query.set('affected_service', params.affected_service);
      if (params?.configuration_item) query.set('configuration_item', params.configuration_item);
      const res = await api.get<KEDBSearchResult[]>(`/problems/kedb/search-for-incident?${query.toString()}`);
      return res.data;
    },
    enabled: params?.enabled !== undefined ? params.enabled : true,
  });
}

export interface KEDBUsageStatsItem {
  kedb_id: string;
  kedb_number: string;
  title: string;
  total_executions: number;
  successful_count: number;
  partially_successful_count: number;
  failed_count: number;
  success_rate: number;
  workaround_status: string;
}

export interface WorkaroundFailureRateItem {
  kedb_id: string;
  kedb_number: string;
  title: string;
  total_executions: number;
  failed_count: number;
  failure_rate: number;
  workaround_instructions?: string;
}

export interface KEDBOperationalMetrics {
  total_applications: number;
  total_incidents_with_workaround: number;
  successful_applications: number;
  partially_successful_applications: number;
  failed_applications: number;
  incidents_resolved_with_workaround: number;
  top_used_known_errors: KEDBUsageStatsItem[];
  high_failure_known_errors: WorkaroundFailureRateItem[];
}

export function useKEDBOperationalMetrics() {
  return useQuery<KEDBOperationalMetrics>({
    queryKey: ['kedb-operational-metrics'],
    queryFn: async () => {
      const res = await api.get<KEDBOperationalMetrics>('/problems/kedb/operational-metrics');
      return res.data;
    },
  });
}

// Hook: apply KEDB workaround to incident
export function useApplyKEDBWorkaroundToIncident() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ incidentId, data }: { incidentId: string; data: ApplyKEDBWorkaroundRequest }) => {
      const res = await api.post(`/problems/incidents/${incidentId}/apply-kedb-workaround`, data);
      return res.data;
    },
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ['known-errors'] });
      invalidateAllIncidentQueries(queryClient, variables.incidentId);
    },
  });
}

export interface KEDBWorkaroundExecutionResponse {
  id: string;
  incident_id: string;
  incident_number?: string;
  kedb_id?: string;
  kedb_number?: string;
  problem_id: string;
  executed_at: string;
  workaround_summary: string;
  execution_notes?: string;
  outcome: string;
  executed_by_name?: string;
}

// Hook: get workaround executions for a KEDB record
export function useKEDBWorkaroundExecutions(kedbId: string | undefined) {
  return useQuery<KEDBWorkaroundExecutionResponse[]>({
    queryKey: ['kedb-workaround-executions', kedbId],
    queryFn: async () => {
      const res = await api.get<KEDBWorkaroundExecutionResponse[]>(`/problems/kedb/${kedbId}/workaround-executions`);
      return res.data;
    },
    enabled: !!kedbId,
  });
}

export interface ProblemApprovalHistoryItem {
  id: string;
  problem_id: string;
  stage: "Investigation" | "RCA" | "Workaround";
  action: "Draft Saved" | "Submitted" | "Approved" | "Rework Required" | "Published" | "Rejected" | "Withdrawn";
  actor_id?: string;
  actor_name?: string;
  actor_role?: string;
  comments?: string;
  rejection_reason?: string;
  snapshot_data?: Record<string, any>;
  created_at: string;
}

export interface ProblemInvestigationSubmitRequest {
  investigation_summary: string;
  technical_findings: string;
  investigation_evidence?: string;
  investigation_checklist?: Record<string, any>;
  investigation_agent_comments?: string;
  save_as_draft?: boolean;
}

export interface ProblemInvestigationReviewRequest {
  action: "approve" | "rework";
  review_comments?: string;
  rejection_reason?: string;
}

export interface ProblemRCASubmitRequest {
  rca_title: string;
  rca_description: string;
  technical_explanation: string;
  why_occurred: string;
  contributing_factors?: string;
  corrective_actions?: string;
  preventive_actions?: string;
  permanent_fix_recommendation?: string;
  rca_evidence?: string;
  rca_category?: string;
  save_as_draft?: boolean;
}

export interface ProblemRCAReviewRequest {
  action: "approve" | "rework";
  review_comments?: string;
  rejection_reason?: string;
}

export interface ProblemWorkaroundSubmitRequest {
  workaround_title?: string;
  workaround_instructions: string;
  workaround_prerequisites?: string;
  workaround_risks?: string;
  workaround_validation_evidence?: string;
  save_as_draft?: boolean;
}

export interface ProblemWorkaroundReviewRequest {
  action: "approve" | "publish" | "reject" | "withdraw";
  review_comments?: string;
  rejection_reason?: string;
}

// Hook: get approval history
export function useProblemApprovalHistory(problemId: string | undefined) {
  return useQuery<ProblemApprovalHistoryItem[]>({
    queryKey: ['problem-approval-history', problemId],
    queryFn: async () => {
      const res = await api.get<ProblemApprovalHistoryItem[]>(`/problems/${problemId}/approval-history`);
      return res.data;
    },
    enabled: !!problemId,
  });
}

// Hook: investigation approval queue
export function useInvestigationApprovalQueue(params?: { page?: number; page_size?: number }) {
  return useQuery<ProblemListResponse>({
    queryKey: ['investigation-approval-queue', params],
    queryFn: async () => {
      const p = new URLSearchParams();
      if (params?.page) p.set('page', String(params.page));
      if (params?.page_size) p.set('page_size', String(params.page_size));
      const res = await api.get<ProblemListResponse>(`/problems/queues/investigation-approvals?${p.toString()}`);
      return res.data;
    },
  });
}

// Hook: rca approval queue
export function useRcaApprovalQueue(params?: { page?: number; page_size?: number }) {
  return useQuery<ProblemListResponse>({
    queryKey: ['rca-approval-queue', params],
    queryFn: async () => {
      const p = new URLSearchParams();
      if (params?.page) p.set('page', String(params.page));
      if (params?.page_size) p.set('page_size', String(params.page_size));
      const res = await api.get<ProblemListResponse>(`/problems/queues/rca-approvals?${p.toString()}`);
      return res.data;
    },
  });
}

// Hook: workaround approval queue
export function useWorkaroundApprovalQueue(params?: { page?: number; page_size?: number }) {
  return useQuery<ProblemListResponse>({
    queryKey: ['workaround-approval-queue', params],
    queryFn: async () => {
      const p = new URLSearchParams();
      if (params?.page) p.set('page', String(params.page));
      if (params?.page_size) p.set('page_size', String(params.page_size));
      const res = await api.get<ProblemListResponse>(`/problems/queues/workaround-approvals?${p.toString()}`);
      return res.data;
    },
  });
}

// Hook: submit investigation
export function useSubmitProblemInvestigation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ problemId, data }: { problemId: string; data: ProblemInvestigationSubmitRequest }) => {
      const res = await api.post<Problem>(`/problems/${problemId}/investigation/submit`, data);
      return res.data;
    },
    onSuccess: (data, variables) => {
      queryClient.setQueryData(['problem', variables.problemId], data);
      queryClient.invalidateQueries({ queryKey: ['problems'] });
      queryClient.invalidateQueries({ queryKey: ['problem-approval-history', variables.problemId] });
      queryClient.invalidateQueries({ queryKey: ['investigation-approval-queue'] });
      queryClient.invalidateQueries({ queryKey: ['problem-agent-metrics'] });
    },
  });
}

// Hook: review investigation
export function useReviewProblemInvestigation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ problemId, data }: { problemId: string; data: ProblemInvestigationReviewRequest }) => {
      const res = await api.post<Problem>(`/problems/${problemId}/investigation/review`, data);
      return res.data;
    },
    onSuccess: (data, variables) => {
      queryClient.setQueryData(['problem', variables.problemId], data);
      queryClient.invalidateQueries({ queryKey: ['problems'] });
      queryClient.invalidateQueries({ queryKey: ['problem-approval-history', variables.problemId] });
      queryClient.invalidateQueries({ queryKey: ['investigation-approval-queue'] });
      queryClient.invalidateQueries({ queryKey: ['problem-agent-metrics'] });
    },
  });
}

// Hook: submit RCA
export function useSubmitProblemRCA() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ problemId, data }: { problemId: string; data: ProblemRCASubmitRequest }) => {
      const res = await api.post<Problem>(`/problems/${problemId}/rca/submit`, data);
      return res.data;
    },
    onSuccess: (data, variables) => {
      queryClient.setQueryData(['problem', variables.problemId], data);
      queryClient.invalidateQueries({ queryKey: ['problems'] });
      queryClient.invalidateQueries({ queryKey: ['problem-approval-history', variables.problemId] });
      queryClient.invalidateQueries({ queryKey: ['rca-approval-queue'] });
      queryClient.invalidateQueries({ queryKey: ['problem-agent-metrics'] });
    },
  });
}

// Hook: review RCA
export function useReviewProblemRCA() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ problemId, data }: { problemId: string; data: ProblemRCAReviewRequest }) => {
      const res = await api.post<Problem>(`/problems/${problemId}/rca/stage-review`, data);
      return res.data;
    },
    onSuccess: (data, variables) => {
      queryClient.setQueryData(['problem', variables.problemId], data);
      queryClient.invalidateQueries({ queryKey: ['problems'] });
      queryClient.invalidateQueries({ queryKey: ['problem-approval-history', variables.problemId] });
      queryClient.invalidateQueries({ queryKey: ['rca-approval-queue'] });
      queryClient.invalidateQueries({ queryKey: ['problem-agent-metrics'] });
    },
  });
}

// Hook: submit workaround
export function useSubmitProblemWorkaround() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ problemId, data }: { problemId: string; data: ProblemWorkaroundSubmitRequest }) => {
      const res = await api.post<Problem>(`/problems/${problemId}/workaround/submit`, data);
      return res.data;
    },
    onSuccess: (data, variables) => {
      queryClient.setQueryData(['problem', variables.problemId], data);
      queryClient.invalidateQueries({ queryKey: ['problems'] });
      queryClient.invalidateQueries({ queryKey: ['problem-approval-history', variables.problemId] });
      queryClient.invalidateQueries({ queryKey: ['workaround-approval-queue'] });
    },
  });
}

// Hook: review workaround
export function useReviewProblemWorkaround() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ problemId, data }: { problemId: string; data: ProblemWorkaroundReviewRequest }) => {
      const res = await api.post<Problem>(`/problems/${problemId}/workaround/review`, data);
      return res.data;
    },
    onSuccess: (data, variables) => {
      queryClient.setQueryData(['problem', variables.problemId], data);
      queryClient.invalidateQueries({ queryKey: ['problems'] });
      queryClient.invalidateQueries({ queryKey: ['problem-approval-history', variables.problemId] });
      queryClient.invalidateQueries({ queryKey: ['workaround-approval-queue'] });
    },
  });
}

// ─── Dedicated Workaround Record Types & Hooks ──────────────────────────────

export interface ProblemWorkaround {
  id: string;
  workaround_number: string;
  problem_id: string;
  problem_number?: string;
  problem_title?: string;
  customer_id?: string;
  customer_name?: string;
  msp_id?: string;
  category?: string;
  priority?: string;
  title: string;
  summary?: string;
  instructions: string;
  prerequisites?: string;
  impact?: string;
  rollback_steps?: string;
  verification_steps?: string;
  status: "Draft" | "Pending Review" | "Changes Requested" | "Rejected" | "Approved" | "Published" | "Retired";
  submitted_by_id?: string;
  submitted_by_name?: string;
  submitted_at?: string;
  reviewed_by_id?: string;
  reviewed_by_name?: string;
  reviewed_at?: string;
  review_comments?: string;
  rejection_reason?: string;
  changes_requested_comments?: string;
  approved_by_id?: string;
  approved_by_name?: string;
  approved_at?: string;
  published_by_id?: string;
  published_by_name?: string;
  published_at?: string;
  retired_by_id?: string;
  retired_by_name?: string;
  retired_at?: string;
  retirement_reason?: string;
  kedb_id?: string;
  kedb_number?: string;
  usage_count: number;
  created_at?: string;
  updated_at?: string;
  audit_trail?: Array<{
    action: string;
    actor_id?: string;
    actor_name?: string;
    actor_role?: string;
    timestamp: string;
    status?: string;
    comments?: string;
    rejection_reason?: string;
    changes_requested?: string;
  }>;
}

export interface ProblemWorkaroundListResponse {
  items: ProblemWorkaround[];
  total: number;
  page: number;
  size: number;
  counts: {
    all: number;
    pending: number;
    published: number;
    draft: number;
    changes_requested: number;
    rejected: number;
    retired: number;
  };
}

export interface ProblemWorkaroundCreateRequest {
  problem_id: string;
  title: string;
  summary?: string;
  instructions: string;
  prerequisites?: string;
  impact?: string;
  rollback_steps?: string;
  verification_steps?: string;
  save_as_draft?: boolean;
}

export interface ProblemWorkaroundUpdateRequest {
  title?: string;
  summary?: string;
  instructions?: string;
  prerequisites?: string;
  impact?: string;
  rollback_steps?: string;
  verification_steps?: string;
  submit_for_review?: boolean;
}

export interface ProblemWorkaroundReviewActionRequest {
  action: "approve" | "publish" | "request_changes" | "reject";
  review_comments?: string;
  rejection_reason?: string;
  changes_requested_comments?: string;
  publish_to_kedb?: boolean;
}

export interface ProblemWorkaroundRetireActionRequest {
  retirement_reason: string;
}

// Hook: list workarounds
export function useWorkarounds(params?: {
  status?: string;
  tab?: string;
  search?: string;
  problem_id?: string;
  page?: number;
  size?: number;
}) {
  return useQuery<ProblemWorkaroundListResponse>({
    queryKey: ["workarounds", params],
    queryFn: async () => {
      const res = await api.get<ProblemWorkaroundListResponse>("/problems/workarounds", { params });
      return res.data;
    },
    staleTime: 1000 * 15,
  });
}

// Hook: list published workarounds (for incident agents)
export function usePublishedWorkarounds(params?: {
  search?: string;
  problem_id?: string;
  page?: number;
  size?: number;
}) {
  return useQuery<ProblemWorkaroundListResponse>({
    queryKey: ["published-workarounds", params],
    queryFn: async () => {
      const res = await api.get<ProblemWorkaroundListResponse>("/problems/workarounds/published", { params });
      return res.data;
    },
    staleTime: 1000 * 30,
  });
}

// Hook: get single workaround
export function useWorkaround(workaroundId?: string) {
  return useQuery<ProblemWorkaround>({
    queryKey: ["workaround", workaroundId],
    queryFn: async () => {
      const res = await api.get<ProblemWorkaround>(`/problems/workarounds/${workaroundId}`);
      return res.data;
    },
    enabled: !!workaroundId,
  });
}

// Hook: create workaround
export function useCreateWorkaround() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (data: ProblemWorkaroundCreateRequest) => {
      const res = await api.post<ProblemWorkaround>("/problems/workarounds", data);
      return res.data;
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["workarounds"] });
      queryClient.invalidateQueries({ queryKey: ["problems"] });
      queryClient.invalidateQueries({ queryKey: ["problem", data.problem_id] });
    },
  });
}

// Hook: update workaround
export function useUpdateWorkaround() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ workaroundId, data }: { workaroundId: string; data: ProblemWorkaroundUpdateRequest }) => {
      const res = await api.put<ProblemWorkaround>(`/problems/workarounds/${workaroundId}`, data);
      return res.data;
    },
    onSuccess: (data) => {
      queryClient.setQueryData(["workaround", data.id], data);
      queryClient.invalidateQueries({ queryKey: ["workarounds"] });
      queryClient.invalidateQueries({ queryKey: ["problems"] });
      queryClient.invalidateQueries({ queryKey: ["problem", data.problem_id] });
    },
  });
}

// Hook: review workaround (Problem Manager)
export function useReviewWorkaroundAction() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ workaroundId, data }: { workaroundId: string; data: ProblemWorkaroundReviewActionRequest }) => {
      const res = await api.post<ProblemWorkaround>(`/problems/workarounds/${workaroundId}/review`, data);
      return res.data;
    },
    onSuccess: (data) => {
      queryClient.setQueryData(["workaround", data.id], data);
      queryClient.invalidateQueries({ queryKey: ["workarounds"] });
      queryClient.invalidateQueries({ queryKey: ["published-workarounds"] });
      queryClient.invalidateQueries({ queryKey: ["problems"] });
      queryClient.invalidateQueries({ queryKey: ["problem", data.problem_id] });
      queryClient.invalidateQueries({ queryKey: ["known-errors"] });
    },
  });
}

// Hook: retire workaround
export function useRetireWorkaroundAction() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ workaroundId, data }: { workaroundId: string; data: ProblemWorkaroundRetireActionRequest }) => {
      const res = await api.post<ProblemWorkaround>(`/problems/workarounds/${workaroundId}/retire`, data);
      return res.data;
    },
    onSuccess: (data) => {
      queryClient.setQueryData(["workaround", data.id], data);
      queryClient.invalidateQueries({ queryKey: ["workarounds"] });
      queryClient.invalidateQueries({ queryKey: ["published-workarounds"] });
      queryClient.invalidateQueries({ queryKey: ["problems"] });
      queryClient.invalidateQueries({ queryKey: ["problem", data.problem_id] });
    },
  });
}

// Hook: get workaround executions
export function useWorkaroundExecutions(workaroundId?: string) {
  return useQuery<IncidentWorkaroundExecution[]>({
    queryKey: ["workaround-executions", workaroundId],
    queryFn: async () => {
      const res = await api.get<IncidentWorkaroundExecution[]>(`/problems/workarounds/${workaroundId}/executions`);
      return res.data;
    },
    enabled: !!workaroundId,
  });
}

// Hook: apply workaround to incident
export function useApplyWorkaroundRecordToIncident() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      workaroundId,
      data,
    }: {
      workaroundId: string;
      data: { incident_id: string; execution_notes?: string; outcome?: string };
    }) => {
      const res = await api.post<IncidentWorkaroundExecution>(
        `/problems/workarounds/${workaroundId}/apply-to-incident`,
        data
      );
      return res.data;
    },
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ["workarounds"] });
      queryClient.invalidateQueries({ queryKey: ["workaround", variables.workaroundId] });
      queryClient.invalidateQueries({ queryKey: ["workaround-executions", variables.workaroundId] });
      queryClient.invalidateQueries({ queryKey: ["incident", variables.data.incident_id] });
      queryClient.invalidateQueries({ queryKey: ["incident-workarounds", variables.data.incident_id] });
      invalidateAllIncidentQueries(queryClient, variables.data.incident_id);
    },
  });
}
