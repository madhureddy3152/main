import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../lib/api";

// ============================================================================
// TYPES
// ============================================================================

export interface DedupeConfig {
  enabled: boolean;
  key_path: string;
  action: "ignore" | "comment_or_ignore" | "update";
  window_minutes?: number;
}

export interface MappingFieldRule {
  template?: string;
  path?: string;
  default?: any;
  value_map?: Record<string, any>;
}

export interface ConditionalRule {
  condition: {
    path: string;
    operator: "equals" | "not_equals" | "contains" | "in" | "exists";
    value?: any;
  };
  set: Record<string, any>;
}

export interface MappingConfig {
  title?: string | MappingFieldRule;
  description?: string | MappingFieldRule;
  category?: string | MappingFieldRule;
  subcategory?: string | MappingFieldRule;
  priority?: string | MappingFieldRule;
  ticket_type?: string | MappingFieldRule;
  external_reference_id?: string | MappingFieldRule;
  caller_email?: string | MappingFieldRule;
  custom_fields?: Record<string, any>;
  conditional_rules?: ConditionalRule[];
  [key: string]: any;
}

export interface Integration {
  id: string;
  name: string;
  type?: string;
  integration_type?: string;
  description?: string;
  status: "active" | "inactive" | "draft";
  source_name: string;
  default_category?: string;
  default_subcategory?: string;
  default_priority?: string;
  default_ticket_type: "incident" | "service_request";
  default_assignment_group?: string;
  scopes: string[];
  mapping_config: MappingConfig;
  dedupe_config: DedupeConfig;
  credentials_count: number;
  created_at: string;
  updated_at: string;
}

export interface IntegrationCreatePayload {
  name: string;
  type?: string;
  integration_type?: string;
  description?: string;
  status?: "active" | "inactive" | "draft";
  source_name: string;
  default_category?: string;
  default_subcategory?: string;
  default_priority?: string;
  default_ticket_type?: "incident" | "service_request";
  default_assignment_group?: string;
  scopes?: string[];
  mapping_config: MappingConfig;
  dedupe_config?: DedupeConfig;
}

export interface IntegrationUpdatePayload {
  name?: string;
  type?: string;
  integration_type?: string;
  description?: string;
  status?: "active" | "inactive" | "draft";
  source_name?: string;
  default_category?: string;
  default_subcategory?: string;
  default_priority?: string;
  default_ticket_type?: "incident" | "service_request";
  default_assignment_group?: string;
  scopes?: string[];
  mapping_config?: MappingConfig;
  dedupe_config?: DedupeConfig;
}

export interface IntegrationCredential {
  id: string;
  integration_id: string;
  name: string;
  key_prefix: string;
  scopes: string[];
  rate_limit_per_minute: number;
  expires_at?: string;
  last_used_at?: string;
  is_active?: boolean;
  is_revoked?: boolean;
  revoked_at?: string;
  created_at: string;
}

export interface CredentialCreatedResponse extends IntegrationCredential {
  raw_api_key: string;
}

export interface CredentialCreatePayload {
  name: string;
  scopes: string[];
  expires_in_days?: number;
  rate_limit_per_minute?: number;
}

export interface IntegrationEventLog {
  id: string;
  integration_id: string;
  endpoint: string;
  source_ip?: string;
  request_headers: Record<string, any>;
  raw_payload: Record<string, any>;
  mapped_result?: Record<string, any>;
  status: "success" | "duplicate_ignored" | "updated_existing" | "validation_failed" | "error";
  incident_id?: string;
  incident_number?: string;
  ticket_number?: string;
  external_event_id?: string;
  correlation_id?: string;
  application_name?: string;
  error_message?: string;
  execution_time_ms: number;
  duration_ms?: number;
  created_at: string;
  processed_at?: string;
}

export interface IntegrationTemplate {
  id: string;
  name: string;
  type?: string;
  integration_type?: string;
  description?: string;
  icon?: string;
  default_category?: string;
  default_subcategory?: string;
  default_priority?: string;
  default_ticket_type: "incident" | "service_request";
  default_assignment_group?: string;
  source_name?: string;
  sample_payload: Record<string, any>;
  mapping_config?: MappingConfig;
  default_mapping_config?: MappingConfig;
  dedupe_config?: DedupeConfig;
  default_dedupe_config?: DedupeConfig;
  is_system: boolean;
  created_at: string;
}

export interface WebhookSubscription {
  id: string;
  name: string;
  target_url: string;
  events: string[];
  filters?: Record<string, any>;
  headers?: Record<string, any>;
  is_active: boolean;
  secret?: string;
  integration_id?: string;
  created_at: string;
  updated_at: string;
}

export interface WebhookSubscriptionCreatePayload {
  name: string;
  target_url: string;
  events: string[];
  filters?: Record<string, any>;
  headers?: Record<string, any>;
  is_active?: boolean;
  secret?: string;
  integration_id?: string;
}

export interface WebhookDeliveryLog {
  id: string;
  subscription_id: string;
  subscription_name?: string;
  integration_id?: string;
  incident_id?: string;
  ticket_number?: string;
  correlation_id?: string;
  external_event_id?: string;
  application_name?: string;
  event_type: string;
  target_url: string;
  request_headers?: Record<string, any>;
  payload: Record<string, any>;
  response_status_code?: number;
  response_status?: number;
  response_code?: number;
  response_body?: string;
  attempt: number;
  retry_count?: number;
  max_attempts: number;
  status: "success" | "retrying" | "retry_pending" | "failed" | "dead_letter";
  duration_ms?: number;
  error_message?: string;
  next_retry_at?: string;
  delivered_at?: string;
  created_at: string;
  updated_at: string;
}

export interface SimulateMappingRequest {
  source_payload: Record<string, any>;
  mapping_config: MappingConfig;
  default_category?: string;
  default_subcategory?: string;
  default_priority?: string;
  default_ticket_type?: string;
  source_name?: string;
}

export interface SimulateMappingResponse {
  valid: boolean;
  mapped_incident?: Record<string, any>;
  errors?: string[];
  duration_ms: number;
}

export interface ApiEndpointDocItem {
  id: string;
  method: "POST" | "GET" | "PATCH" | "PUT" | "DELETE";
  path: string;
  relative_path: string;
  purpose: string;
  description: string;
  required_scope: string;
  category: "inbound" | "incident_rest" | "audit_health";
  is_implemented: boolean;
  is_active: boolean;
  headers: Record<string, string>;
  parameters?: Array<{ name: string; in: string; description: string; required: boolean }>;
  sample_request?: Record<string, any>;
  sample_response?: Record<string, any>;
}

export interface OutboundWebhookDocItem {
  notice: string;
  architecture_description: string;
  supported_events: Array<{ id: string; label: string; description: string }>;
  hmac_header: string;
  hmac_algorithm?: string;
  hmac_signed_input?: string;
  callback_headers?: Record<string, string>;
  custom_headers_supported?: boolean;
  sample_payload: Record<string, any>;
}

export interface DynamicApiDocsResponse {
  integration_id: string;
  integration_name: string;
  source_name?: string;
  base_url: string;
  active_endpoints: ApiEndpointDocItem[];
  outbound_webhook_info: OutboundWebhookDocItem;
  generated_at: string;
}

// ============================================================================
// HOOKS: INTEGRATIONS
// ============================================================================

export function useIntegrations(params?: { status?: string; type?: string; page?: number; page_size?: number }) {
  return useQuery({
    queryKey: ["integrations", params],
    queryFn: async () => {
      const res = await api.get<{ items: Integration[]; total: number; page: number; page_size: number }>("/integrations", {
        params,
      });
      return res.data;
    },
  });
}

export function useIntegration(id?: string) {
  return useQuery({
    queryKey: ["integration", id],
    queryFn: async () => {
      if (!id) return null;
      const res = await api.get<Integration>(`/integrations/${id}`);
      return res.data;
    },
    enabled: !!id,
  });
}

export function useCreateIntegration() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: IntegrationCreatePayload) => {
      const res = await api.post<Integration>("/integrations", payload);
      return res.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["integrations"] });
    },
  });
}

export function useUpdateIntegration() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, updates }: { id: string; updates: IntegrationUpdatePayload }) => {
      const res = await api.put<Integration>(`/integrations/${id}`, updates);
      return res.data;
    },
    onSuccess: (_, vars) => {
      queryClient.invalidateQueries({ queryKey: ["integrations"] });
      queryClient.invalidateQueries({ queryKey: ["integration", vars.id] });
    },
  });
}

export function useDeleteIntegration() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const res = await api.delete(`/integrations/${id}`);
      return res.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["integrations"] });
    },
  });
}

export function useCloneIntegration() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, new_name }: { id: string; new_name?: string }) => {
      const res = await api.post<Integration>(`/integrations/${id}/clone`, { new_name });
      return res.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["integrations"] });
    },
  });
}

export function useTestIntegrationConnection() {
  return useMutation({
    mutationFn: async (id: string) => {
      const res = await api.post<{ status: string; message: string; timestamp: string }>(
        `/integrations/${id}/test-connection`
      );
      return res.data;
    },
  });
}

// ============================================================================
// HOOKS: CREDENTIALS
// ============================================================================

export function useIntegrationCredentials(integrationId?: string) {
  return useQuery({
    queryKey: ["integration-credentials", integrationId],
    queryFn: async () => {
      if (!integrationId) return [];
      const res = await api.get<IntegrationCredential[]>(`/integrations/${integrationId}/credentials`);
      return res.data;
    },
    enabled: !!integrationId,
  });
}

export function useCreateCredential(integrationId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: CredentialCreatePayload) => {
      const res = await api.post<CredentialCreatedResponse>(
        `/integrations/${integrationId}/credentials`,
        payload
      );
      return res.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["integration-credentials", integrationId] });
      queryClient.invalidateQueries({ queryKey: ["integrations"] });
    },
  });
}

export function useRevokeCredential(integrationId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (credentialId: string) => {
      const res = await api.delete(`/integrations/${integrationId}/credentials/${credentialId}`);
      return res.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["integration-credentials", integrationId] });
      queryClient.invalidateQueries({ queryKey: ["integrations"] });
    },
  });
}

// ============================================================================
// HOOKS: AUDIT EVENT LOGS
// ============================================================================

export function useIntegrationLogs(params: {
  integration_id?: string;
  status?: string;
  page?: number;
  page_size?: number;
  enabled?: boolean;
}) {
  return useQuery({
    queryKey: ["integration-logs", params],
    queryFn: async () => {
      const url = params.integration_id
        ? `/integrations/${params.integration_id}/logs`
        : "/integrations/logs";
      const res = await api.get<{
        items: IntegrationEventLog[];
        total: number;
        page: number;
        page_size: number;
      }>(url, {
        params: {
          status: params.status,
          page: params.page || 1,
          page_size: params.page_size || 20,
        },
      });
      return res.data;
    },
    enabled: params.enabled !== undefined ? params.enabled : true,
  });
}

// ============================================================================
// HOOKS: TEMPLATES CATALOG
// ============================================================================

export function useIntegrationTemplates() {
  return useQuery({
    queryKey: ["integration-templates"],
    queryFn: async () => {
      const res = await api.get<IntegrationTemplate[]>("/integrations/templates");
      return res.data;
    },
  });
}

// ============================================================================
// HOOKS: SIMULATE MAPPING
// ============================================================================

export function useSimulateMapping() {
  return useMutation({
    mutationFn: async (payload: SimulateMappingRequest) => {
      const res = await api.post<SimulateMappingResponse>("/integrations/simulate-mapping", payload);
      return res.data;
    },
  });
}

// ============================================================================
// HOOKS: OUTBOUND WEBHOOKS
// ============================================================================

export function useWebhookSubscriptions(params?: {
  page?: number;
  page_size?: number;
  integration_id?: string;
}) {
  return useQuery({
    queryKey: ["webhook-subscriptions", params],
    queryFn: async () => {
      const res = await api.get<{
        items: WebhookSubscription[];
        total: number;
        page: number;
        page_size: number;
      }>("/integrations/webhooks", { params });
      return res.data;
    },
  });
}

export function useCreateWebhookSubscription() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: WebhookSubscriptionCreatePayload) => {
      const res = await api.post<WebhookSubscription>("/integrations/webhooks", payload);
      return res.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["webhook-subscriptions"] });
    },
  });
}

export function useUpdateWebhookSubscription() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      id,
      updates,
    }: {
      id: string;
      updates: Partial<WebhookSubscriptionCreatePayload>;
    }) => {
      const res = await api.put<WebhookSubscription>(`/integrations/webhooks/${id}`, updates);
      return res.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["webhook-subscriptions"] });
    },
  });
}

export function useDeleteWebhookSubscription() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const res = await api.delete(`/integrations/webhooks/${id}`);
      return res.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["webhook-subscriptions"] });
    },
  });
}

export function useTestWebhookSubscription() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const res = await api.post<WebhookDeliveryLog>(`/integrations/webhooks/${id}/test`);
      return res.data;
    },
    onSuccess: (_, id) => {
      queryClient.invalidateQueries({ queryKey: ["webhook-deliveries", id] });
    },
  });
}

export function useWebhookDeliveries(subscriptionId?: string, params?: { status?: string; page?: number; page_size?: number }) {
  return useQuery({
    queryKey: ["webhook-deliveries", subscriptionId, params],
    queryFn: async () => {
      if (!subscriptionId) return { items: [], total: 0, page: 1, page_size: 20 };
      const res = await api.get<{
        items: WebhookDeliveryLog[];
        total: number;
        page: number;
        page_size: number;
      }>(`/integrations/webhooks/${subscriptionId}/deliveries`, { params });
      return res.data;
    },
    enabled: !!subscriptionId,
  });
}

export function useRedeliverWebhook() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (deliveryLogId: string) => {
      const res = await api.post<WebhookDeliveryLog>(
        `/integrations/webhooks/deliveries/${deliveryLogId}/redeliver`
      );
      return res.data;
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["webhook-deliveries", data.subscription_id] });
    },
  });
}

export function useRetryEventLog() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (eventId: string) => {
      const res = await api.post(`/integrations/logs/${eventId}/retry`);
      return res.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["integration-logs"] });
      queryClient.invalidateQueries({ queryKey: ["incidents"] });
    },
  });
}

export function useConnectorHealth(integrationId?: string) {
  return useQuery({
    queryKey: ["integration-health", integrationId],
    queryFn: async () => {
      if (!integrationId) return null;
      const res = await api.get<{
        status: string;
        integration_id: string;
        name: string;
        is_active: boolean;
        credentials_count: number;
        active_subscriptions_count: number;
        last_event_at?: string;
        timestamp: string;
      }>(`/integrations/${integrationId}/health`);
      return res.data;
    },
    enabled: !!integrationId,
  });
}

export function useIntegrationApiDocs(integrationId?: string) {
  return useQuery({
    queryKey: ["integration-api-docs", integrationId],
    queryFn: async () => {
      if (!integrationId) return null;
      const res = await api.get<DynamicApiDocsResponse>(`/integrations/${integrationId}/api-docs`);
      return res.data;
    },
    enabled: !!integrationId,
  });
}
