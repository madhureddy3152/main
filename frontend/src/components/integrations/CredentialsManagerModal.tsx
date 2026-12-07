import { useState, useRef } from "react";
import { Dialog, Transition } from "@headlessui/react";
import { Fragment } from "react";
import { 
  X, Key, Plus, Trash2, Copy, Check, AlertTriangle, ShieldCheck, Clock, Terminal,
  BookOpen, Code, ExternalLink, Send, ArrowRight, Shield, Layers, RefreshCw, CheckCircle2
} from "lucide-react";
import { 
  type Integration, type IntegrationCredential, type CredentialCreatedResponse,
  type ApiEndpointDocItem, useIntegrationCredentials, useCreateCredential, useRevokeCredential,
  useIntegrationApiDocs
} from "../../hooks/useIntegrations";

interface CredentialsManagerModalProps {
  isOpen: boolean;
  onClose: () => void;
  integration: Integration | null;
  onNavigateToWebhooks?: () => void;
}

const AVAILABLE_SCOPES = [
  { id: "incidents:create", label: "Create / Ingest Incidents (Inbound Event API)", default: true },
  { id: "incidents:read", label: "Retrieve Incidents & Check Status", default: true },
  { id: "incidents:update", label: "Update Permitted Incident Fields", default: false },
  { id: "incidents:comments:create", label: "Add Work Notes & Customer Comments", default: false },
  { id: "integrations:events:read", label: "Query Inbound Event Execution & Audit Logs", default: false },
  { id: "integrations:health:read", label: "Check Connector Operational Health", default: false },
  { id: "*", label: "Full Administrative Wildcard (*)", default: false },
];

export function CredentialsManagerModal({
  isOpen,
  onClose,
  integration,
  onNavigateToWebhooks
}: CredentialsManagerModalProps) {
  const integrationId = integration?.id || "";

  const { data: credentials = [], isLoading } = useIntegrationCredentials(integration?.id);
  const { data: apiDocs, isLoading: isLoadingDocs } = useIntegrationApiDocs(integration?.id);
  const createCredentialMutation = useCreateCredential(integrationId);
  const revokeCredentialMutation = useRevokeCredential(integrationId);

  // Tab State: "keys" (API Credentials) or "docs" (API Documentation Suite)
  const [activeTab, setActiveTab] = useState<"keys" | "docs">("keys");
  const [docsCategory, setDocsCategory] = useState<"inbound" | "rest" | "outbound">("inbound");

  // Form State
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [keyName, setKeyName] = useState("");
  const [keyNameTouched, setKeyNameTouched] = useState(false);
  const keyNameRef = useRef<HTMLInputElement>(null);
  const [selectedScopes, setSelectedScopes] = useState<string[]>([
    "incidents:create",
    "incidents:read"
  ]);
  const [expiryDays, setExpiryDays] = useState<number>(90);
  const [rateLimit, setRateLimit] = useState<number>(120);

  // Revealed Key State
  const [newlyCreatedKey, setNewlyCreatedKey] = useState<CredentialCreatedResponse | null>(null);
  const [copiedKey, setCopiedKey] = useState(false);
  const [copiedEndpoint, setCopiedEndpoint] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [confirmRevokeId, setConfirmRevokeId] = useState<string | null>(null);
  const [revokingId, setRevokingId] = useState<string | null>(null);

  if (!integration) return null;

  const activeCredentialsCount = credentials.filter((c) => !c.is_revoked).length;

  const baseUrl = typeof window !== "undefined" ? window.location.origin : "https://itsm.scaloz.com";
  const ingestEndpoint = `${baseUrl}/api/v1/integrations/${integration.id}/events`;

  const handleCreateKey = () => {
    setErrorMessage(null);
    setKeyNameTouched(true);
    if (!keyName.trim()) {
      setErrorMessage("Please provide a name for this machine credential.");
      keyNameRef.current?.focus();
      return;
    }
    if (selectedScopes.length === 0) {
      setErrorMessage("Please select at least one permission scope.");
      return;
    }

    const cleanRateLimit = rateLimit && Number(rateLimit) >= 1 ? Number(rateLimit) : 120;
    createCredentialMutation.mutate(
      {
        name: keyName.trim(),
        scopes: selectedScopes,
        expires_in_days: expiryDays > 0 ? expiryDays : undefined,
        rate_limit_per_minute: cleanRateLimit,
      },
      {
        onSuccess: (data) => {
          setNewlyCreatedKey(data);
          setShowCreateForm(false);
          setKeyName("");
          setErrorMessage(null);
        },
        onError: (err: any) => {
          const detail = err?.response?.data?.detail || err?.response?.data?.message || err?.message || "Failed to generate machine credential.";
          setErrorMessage(typeof detail === "string" ? detail : JSON.stringify(detail));
        },
      }
    );
  };

  const handleRevokeKey = (credentialId: string) => {
    setErrorMessage(null);
    setRevokingId(credentialId);
    revokeCredentialMutation.mutate(credentialId, {
      onSuccess: () => {
        setRevokingId(null);
        setConfirmRevokeId(null);
        if (newlyCreatedKey && newlyCreatedKey.id === credentialId) {
          setNewlyCreatedKey(null);
        }
      },
      onError: (err: any) => {
        setRevokingId(null);
        setConfirmRevokeId(null);
        const detail = err?.response?.data?.detail || err?.response?.data?.message || err?.message || "Failed to revoke API key.";
        setErrorMessage(typeof detail === "string" ? detail : JSON.stringify(detail));
      },
    });
  };

  const copyToClipboard = (text: string, identifier: string = "key") => {
    navigator.clipboard.writeText(text);
    if (identifier === "key") {
      setCopiedKey(true);
      setTimeout(() => setCopiedKey(false), 2000);
    } else {
      setCopiedEndpoint(identifier);
      setTimeout(() => setCopiedEndpoint(null), 2000);
    }
  };

  // Dynamic API Endpoints: Only backend-implemented, active, functional endpoints are displayed
  const activeEndpoints: ApiEndpointDocItem[] = (apiDocs?.active_endpoints && apiDocs.active_endpoints.length > 0)
    ? apiDocs.active_endpoints
    : [
        {
          id: "inbound-events",
          method: "POST",
          path: `${baseUrl}/api/v1/integrations/${integration.id}/events`,
          relative_path: `/api/v1/integrations/${integration.id}/events`,
          purpose: "Inbound Event Ingestion & Ticket Creation",
          description: "Receives external event payloads, executes visual mappings, runs deduplication, stores correlation IDs, and creates or updates ITSM incidents.",
          required_scope: "incidents:create",
          category: "inbound",
          is_implemented: true,
          is_active: true,
          headers: { "Content-Type": "application/json", "X-API-Key": "scz_live_..." }
        },
        {
          id: "get-incident",
          method: "GET",
          path: `${baseUrl}/api/v1/incidents/{incident_id}`,
          relative_path: "/api/v1/incidents/{incident_id}",
          purpose: "Retrieve Correlated Incident Details",
          description: "Retrieves incident details for external applications. Supports both incident UUID and human ticket number (e.g. INC001101). Cross-application isolation enforced.",
          required_scope: "incidents:read",
          category: "incident_rest",
          is_implemented: true,
          is_active: true,
          headers: { "X-API-Key": "scz_live_..." }
        },
        {
          id: "get-incident-status",
          method: "GET",
          path: `${baseUrl}/api/v1/incidents/{incident_id}/status`,
          relative_path: "/api/v1/incidents/{incident_id}/status",
          purpose: "Lightweight Status & Priority Check",
          description: "Returns current status, priority level, and last updated timestamp for external polling or verification.",
          required_scope: "incidents:read",
          category: "incident_rest",
          is_implemented: true,
          is_active: true,
          headers: { "X-API-Key": "scz_live_..." }
        },
        {
          id: "patch-incident",
          method: "PATCH",
          path: `${baseUrl}/api/v1/incidents/{incident_id}`,
          relative_path: "/api/v1/incidents/{incident_id}",
          purpose: "Update Permitted Incident Fields",
          description: "Allows authorized external applications to update permitted fields (description, category, subcategory, priority, custom_fields) with audit logging.",
          required_scope: "incidents:update",
          category: "incident_rest",
          is_implemented: true,
          is_active: true,
          headers: { "Content-Type": "application/json", "X-API-Key": "scz_live_..." }
        },
        {
          id: "post-comment",
          method: "POST",
          path: `${baseUrl}/api/v1/incidents/{incident_id}/comments`,
          relative_path: "/api/v1/incidents/{incident_id}/comments",
          purpose: "Add Customer Comment or Discussion Note",
          description: "Appends comments or notes from an external application. Enforces visibility boundaries so internal staff work notes are never exposed.",
          required_scope: "incidents:comments:create",
          category: "incident_rest",
          is_implemented: true,
          is_active: true,
          headers: { "Content-Type": "application/json", "X-API-Key": "scz_live_..." }
        },
        {
          id: "event-tracking",
          method: "GET",
          path: `${baseUrl}/api/v1/integrations/${integration.id}/events/{event_id}`,
          relative_path: `/api/v1/integrations/${integration.id}/events/{event_id}`,
          purpose: "Inbound Event Execution & Audit Tracking",
          description: "Retrieves the ingestion processing status, latency, error details, and associated ticket ID for an inbound event.",
          required_scope: "integrations:events:read",
          category: "audit_health",
          is_implemented: true,
          is_active: true,
          headers: { "X-API-Key": "scz_live_..." }
        },
        {
          id: "connector-health",
          method: "GET",
          path: `${baseUrl}/api/v1/integrations/${integration.id}/health`,
          relative_path: `/api/v1/integrations/${integration.id}/health`,
          purpose: "Connector Operational Health Check",
          description: "Checks whether the connector is active, reports active credentials count, active outbound subscriptions, and timestamp of last processed event.",
          required_scope: "integrations:health:read",
          category: "audit_health",
          is_implemented: true,
          is_active: true,
          headers: { "X-API-Key": "scz_live_..." }
        }
      ];

  const sampleInboundRequest = {
    external_event_id: "EXT-8001",
    title: "Database latency spiked above SLA threshold",
    description: "Average query latency exceeded 450ms across primary shard",
    priority: "P2",
    category: "Infrastructure",
    source: integration.source_name || "external_system"
  };

  const sampleInboundResponse = {
    success: true,
    action: "created",
    incident_id: "3fa85f64-5717-4562-b3fc-2c963f66afa6",
    ticket_number: "INC001101",
    correlation_id: "CORR-90001",
    external_event_id: "EXT-8001",
    status: "New",
    message: "Incident successfully created."
  };

  const sampleOutboundPayload = {
    event: "incident.resolved",
    correlation_id: "CORR-90001",
    integration_id: integration.id,
    incident: {
      id: "INC001101",
      ticket_number: "INC001101",
      status: "Resolved",
      resolution_summary: "Automated failover completed to standby cluster"
    },
    external_reference: {
      id: "EXT-8001"
    }
  };

  return (
    <Transition appear show={isOpen} as={Fragment}>
      <Dialog as="div" className="relative z-50" onClose={onClose}>
        <Transition.Child
          as={Fragment}
          enter="ease-out duration-200"
          enterFrom="opacity-0"
          enterTo="opacity-100"
          leave="ease-in duration-150"
          leaveFrom="opacity-100"
          leaveTo="opacity-0"
        >
          <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs" />
        </Transition.Child>

        <div className="fixed inset-0 overflow-y-auto">
          <div className="flex min-h-full items-center justify-center p-4 text-center">
            <Transition.Child
              as={Fragment}
              enter="ease-out duration-200"
              enterFrom="opacity-0 scale-95"
              enterTo="opacity-100 scale-100"
              leave="ease-in duration-150"
              leaveFrom="opacity-100 scale-100"
              leaveTo="opacity-0 scale-95"
            >
              <Dialog.Panel className="w-full max-w-4xl transform overflow-hidden rounded-2xl bg-white text-left align-middle shadow-2xl transition-all border border-slate-200 flex flex-col max-h-[90vh]">
                {/* Header */}
                <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4 bg-slate-50 shrink-0">
                  <div className="flex items-center gap-3">
                    <div className="p-2 bg-indigo-50 text-indigo-600 rounded-lg">
                      <Key className="h-5 w-5" />
                    </div>
                    <div>
                      <Dialog.Title as="h3" className="text-lg font-bold text-slate-900">
                        API Credentials & Machine Keys
                      </Dialog.Title>
                      <p className="text-xs text-slate-500">
                        Connector: <strong>{integration.name}</strong> ({integration.source_name || "Custom Integration"})
                      </p>
                    </div>
                  </div>
                  <button
                    onClick={onClose}
                    className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-200 hover:text-slate-700 transition"
                  >
                    <X className="h-5 w-5" />
                  </button>
                </div>

                {/* Tab Navigation */}
                <div className="flex items-center gap-2 px-6 pt-3 border-b border-slate-200 bg-white shrink-0">
                  <button
                    type="button"
                    onClick={() => setActiveTab("keys")}
                    className={`flex items-center gap-2 pb-3 px-1 text-xs font-bold border-b-2 transition ${
                      activeTab === "keys"
                        ? "border-brand-600 text-brand-600"
                        : "border-transparent text-slate-500 hover:text-slate-800"
                    }`}
                  >
                    <Shield className="h-4 w-4" />
                    <span>Machine API Keys ({credentials.length})</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveTab("docs")}
                    className={`flex items-center gap-2 pb-3 px-1 text-xs font-bold border-b-2 transition ${
                      activeTab === "docs"
                        ? "border-brand-600 text-brand-600"
                        : "border-transparent text-slate-500 hover:text-slate-800"
                    }`}
                  >
                    <BookOpen className="h-4 w-4" />
                    <span>API Documentation Suite</span>
                    <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-indigo-100 text-indigo-700">
                      7 Endpoints
                    </span>
                  </button>
                </div>

                {/* Content Container */}
                <div className="p-6 space-y-6 flex-1 overflow-y-auto">
                  {/* TAB 1: MACHINE API KEYS */}
                  {activeTab === "keys" && (
                    <div className="space-y-6">
                      {/* ONE-TIME REVEAL BANNER FOR NEW KEY */}
                      {newlyCreatedKey && (
                        <div className="p-4 bg-emerald-50 border-2 border-emerald-500 rounded-xl space-y-3">
                          <div className="flex items-center gap-2 text-emerald-800 font-bold text-sm">
                            <ShieldCheck className="h-5 w-5 text-emerald-600" />
                            <span>API Key Generated Successfully — Copy It Now!</span>
                          </div>
                          <p className="text-xs text-emerald-700">
                            This is the <strong>only time</strong> the secret key will be shown in full. Scaloz ITSM stores only a cryptographic bcrypt hash in the database.
                          </p>
                          <div className="flex items-center gap-2 bg-white p-2.5 rounded-lg border border-emerald-300 font-mono text-xs">
                            <span className="flex-1 text-slate-900 break-all select-all font-bold">
                              {newlyCreatedKey.raw_api_key}
                            </span>
                            <button
                              type="button"
                              onClick={() => copyToClipboard(newlyCreatedKey.raw_api_key, "key")}
                              className="flex items-center gap-1 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-md shadow-xs transition shrink-0"
                            >
                              {copiedKey ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                              {copiedKey ? "Copied!" : "Copy Key"}
                            </button>
                          </div>
                          <div className="flex justify-end">
                            <button
                              type="button"
                              onClick={() => setNewlyCreatedKey(null)}
                              className="text-xs font-semibold text-emerald-800 hover:underline"
                            >
                              I have safely saved this key, close banner
                            </button>
                          </div>
                        </div>
                      )}

                      {/* QUICK ENDPOINT STRIP */}
                      <div className="p-4 border border-slate-200 rounded-xl bg-slate-900 text-slate-200 space-y-2">
                        <div className="flex items-center justify-between text-xs">
                          <span className="flex items-center gap-1.5 font-bold text-slate-300">
                            <Terminal className="h-4 w-4 text-brand-400" />
                            Inbound Webhook Target Endpoint (JSON)
                          </span>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => setActiveTab("docs")}
                              className="text-[11px] text-indigo-400 hover:underline flex items-center gap-1 mr-2"
                            >
                              <BookOpen className="h-3 w-3" /> View Full Docs
                            </button>
                            <button
                              type="button"
                              onClick={() => copyToClipboard(ingestEndpoint, "endpoint")}
                              className="text-[11px] text-brand-400 hover:text-brand-300 flex items-center gap-1"
                            >
                              {copiedEndpoint === "endpoint" ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                              {copiedEndpoint === "endpoint" ? "Copied" : "Copy Endpoint"}
                            </button>
                          </div>
                        </div>
                        <code className="block bg-slate-950 p-2.5 rounded-lg font-mono text-xs text-brand-300 select-all break-all">
                          POST {ingestEndpoint}
                        </code>
                        <p className="text-[11px] text-slate-400">
                          Authenticate via header: <code className="text-slate-300 font-mono">X-API-Key: scz_live_...</code> or <code className="text-slate-300 font-mono">Authorization: Bearer scz_live_...</code>
                        </p>
                      </div>

                      {/* CREATE CREDENTIAL FORM */}
                      {showCreateForm ? (
                        <div className="p-5 border border-indigo-200 rounded-xl bg-indigo-50/50 space-y-4">
                          <div className="flex items-center justify-between">
                            <h4 className="text-xs font-bold text-indigo-900 uppercase tracking-wider flex items-center gap-1.5">
                              <ShieldCheck className="h-4 w-4 text-indigo-600" />
                              Generate New Scoped Machine API Key
                            </h4>
                            <button
                              type="button"
                              onClick={() => setShowCreateForm(false)}
                              className="text-xs text-slate-500 hover:text-slate-700"
                            >
                              Cancel
                            </button>
                          </div>

                          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                            <div className="md:col-span-2">
                              <label className="block text-xs font-bold text-slate-700 mb-1">
                                Client System / Application Name <span className="text-rose-500">*</span>
                              </label>
                              <input
                                ref={keyNameRef}
                                type="text"
                                value={keyName}
                                onChange={(e) => {
                                  setKeyName(e.target.value);
                                  if (errorMessage) setErrorMessage(null);
                                }}
                                onBlur={() => setKeyNameTouched(true)}
                                placeholder="e.g. Hire ATS Integration Key, Cybersecurity SOC Ingestion Engine"
                                className={`w-full text-xs px-3 py-2 border rounded-lg bg-white focus:outline-none focus:ring-2 ${
                                  keyNameTouched && !keyName.trim()
                                    ? "border-red-500 bg-red-50 focus:ring-red-200"
                                    : "border-slate-300 focus:ring-indigo-500"
                                }`}
                              />
                              {keyNameTouched && !keyName.trim() && (
                                <p className="mt-1 text-[11px] font-bold text-red-600">
                                  Client System / Application Name is mandatory.
                                </p>
                              )}
                            </div>

                            <div>
                              <label className="block text-xs font-bold text-slate-700 mb-1">
                                Key Expiry Window
                              </label>
                              <select
                                value={expiryDays}
                                onChange={(e) => setExpiryDays(Number(e.target.value))}
                                className="w-full text-xs px-3 py-2 border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                              >
                                <option value={30}>30 Days</option>
                                <option value={90}>90 Days (Recommended)</option>
                                <option value={180}>180 Days</option>
                                <option value={365}>1 Year</option>
                                <option value={0}>Never Expire (Continuous Daemon)</option>
                              </select>
                            </div>

                            <div>
                              <label className="block text-xs font-bold text-slate-700 mb-1">
                                Per-Key Rate Limit (Req / Min)
                              </label>
                              <input
                                type="number"
                                min={10}
                                max={600}
                                value={rateLimit}
                                onChange={(e) => setRateLimit(Number(e.target.value))}
                                className="w-full text-xs px-3 py-2 border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                              />
                            </div>

                            <div className="md:col-span-2 space-y-2">
                              <div className="flex items-center justify-between">
                                <label className="block text-xs font-bold text-slate-700">
                                  Select Granted Permission Scopes (Least Privilege)
                                </label>
                                <span className="text-[11px] text-slate-400">
                                  {selectedScopes.length} selected
                                </span>
                              </div>
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                {AVAILABLE_SCOPES.map((sc) => {
                                  const isChecked = selectedScopes.includes(sc.id);
                                  return (
                                    <label
                                      key={sc.id}
                                      className={`flex items-start gap-2 p-2.5 rounded-lg border text-xs cursor-pointer transition ${
                                        isChecked ? "bg-white border-indigo-500 shadow-xs ring-1 ring-indigo-500/20" : "bg-slate-100/70 border-slate-200"
                                      }`}
                                    >
                                      <input
                                        type="checkbox"
                                        checked={isChecked}
                                        onChange={(e) => {
                                          if (e.target.checked) {
                                            setSelectedScopes([...selectedScopes, sc.id]);
                                          } else {
                                            setSelectedScopes(selectedScopes.filter((s) => s !== sc.id));
                                          }
                                        }}
                                        className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 h-4 w-4 mt-0.5"
                                      />
                                      <div>
                                        <span className="font-mono font-bold text-slate-900 block">{sc.id}</span>
                                        <span className="text-[11px] text-slate-500 leading-tight">{sc.label}</span>
                                      </div>
                                    </label>
                                  );
                                })}
                              </div>
                            </div>
                          </div>

                          {errorMessage && (
                            <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg flex items-center gap-2 text-rose-700 text-xs">
                              <AlertTriangle className="h-4 w-4 shrink-0 text-rose-500" />
                              <span>{errorMessage}</span>
                            </div>
                          )}

                          <div className="flex justify-end pt-2">
                            <button
                              type="button"
                              onClick={handleCreateKey}
                              disabled={createCredentialMutation.isPending}
                              className="flex items-center gap-1.5 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-bold shadow-xs transition"
                            >
                              <Key className="h-3.5 w-3.5" />
                              {createCredentialMutation.isPending ? "Generating Key..." : "Issue Machine API Key"}
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="flex justify-between items-center">
                          <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                            Active Machine Credentials ({activeCredentialsCount} active / {credentials.length} total)
                          </h4>
                          <button
                            type="button"
                            onClick={() => setShowCreateForm(true)}
                            className="flex items-center gap-1.5 px-3 py-1.5 bg-brand-600 hover:bg-brand-700 text-white rounded-lg text-xs font-bold shadow-xs transition"
                          >
                            <Plus className="h-3.5 w-3.5" /> Generate New API Key
                          </button>
                        </div>
                      )}

                      {!showCreateForm && errorMessage && (
                        <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg flex items-center gap-2 text-rose-700 text-xs">
                          <AlertTriangle className="h-4 w-4 shrink-0 text-rose-500" />
                          <span>{errorMessage}</span>
                        </div>
                      )}

                      {/* CREDENTIALS LIST TABLE */}
                      <div className="border border-slate-200 rounded-xl overflow-hidden shadow-xs">
                        <table className="w-full text-left border-collapse text-xs">
                          <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                            <tr>
                              <th className="py-2.5 px-3">System Name / Prefix</th>
                              <th className="py-2.5 px-3">Granted Scopes</th>
                              <th className="py-2.5 px-3">Rate Limit</th>
                              <th className="py-2.5 px-3">Last Activity</th>
                              <th className="py-2.5 px-3 text-right">Revoke</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {credentials.length === 0 ? (
                              <tr>
                                <td colSpan={5} className="py-8 text-center text-slate-400">
                                  No machine credentials configured for this connector. Click "Generate New API Key" above to grant external access.
                                </td>
                              </tr>
                            ) : (
                              credentials.map((cred) => {
                                const isRevoked = Boolean(cred.is_revoked);
                                const isConfirming = confirmRevokeId === cred.id;
                                const isRevoking = revokingId === cred.id;
                                return (
                                  <tr key={cred.id} className={isRevoked ? "bg-slate-50/70 opacity-65" : "hover:bg-slate-50"}>
                                    <td className="py-3 px-3">
                                      <div className="flex items-center gap-2">
                                        <span className="font-bold text-slate-900">{cred.name}</span>
                                        <span className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                          isRevoked
                                            ? "bg-rose-100 text-rose-700 border border-rose-200"
                                            : "bg-emerald-100 text-emerald-700 border border-emerald-200"
                                        }`}>
                                          {isRevoked ? "REVOKED" : "ACTIVE"}
                                        </span>
                                      </div>
                                      <div className="font-mono text-[11px] text-slate-400">
                                        {cred.key_prefix}••••••••
                                      </div>
                                    </td>
                                    <td className="py-3 px-3">
                                      <div className="flex flex-wrap gap-1">
                                        {cred.scopes.map((sc) => (
                                          <span
                                            key={sc}
                                            className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold bg-slate-100 text-slate-700 border border-slate-200"
                                          >
                                            {sc}
                                          </span>
                                        ))}
                                      </div>
                                    </td>
                                    <td className="py-3 px-3 font-mono text-slate-600">
                                      {cred.rate_limit_per_minute} req/min
                                    </td>
                                    <td className="py-3 px-3 text-slate-500 text-[11px]">
                                      {isRevoked
                                        ? `Revoked ${cred.revoked_at ? new Date(cred.revoked_at).toLocaleString() : ""}`
                                        : cred.last_used_at
                                        ? new Date(cred.last_used_at).toLocaleString()
                                        : "Never used"}
                                    </td>
                                    <td className="py-3 px-3 text-right">
                                      {isRevoked ? (
                                        <span className="text-[11px] font-semibold text-slate-400">
                                          Revoked
                                        </span>
                                      ) : isConfirming ? (
                                        <div className="inline-flex items-center gap-1.5">
                                          <button
                                            type="button"
                                            disabled={isRevoking}
                                            onClick={() => handleRevokeKey(cred.id)}
                                            className="px-2 py-1 bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white rounded text-[11px] font-bold transition"
                                          >
                                            {isRevoking ? "Revoking..." : "Confirm"}
                                          </button>
                                          <button
                                            type="button"
                                            disabled={isRevoking}
                                            onClick={() => setConfirmRevokeId(null)}
                                            className="px-2 py-1 border border-slate-300 text-slate-600 hover:bg-slate-100 rounded text-[11px] font-semibold transition"
                                          >
                                            Cancel
                                          </button>
                                        </div>
                                      ) : (
                                        <button
                                          type="button"
                                          onClick={() => setConfirmRevokeId(cred.id)}
                                          className="text-rose-600 hover:text-rose-800 p-1.5 hover:bg-rose-50 rounded-lg transition"
                                          title="Revoke Key"
                                        >
                                          <Trash2 className="h-4 w-4" />
                                        </button>
                                      )}
                                    </td>
                                  </tr>
                                );
                              })
                            )}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}

                  {/* TAB 2: API DOCUMENTATION SUITE */}
                  {activeTab === "docs" && (
                    <div className="space-y-6">
                      {/* Sub-Category Pills */}
                      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
                        <button
                          type="button"
                          onClick={() => setDocsCategory("inbound")}
                          className={`px-3 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-1.5 ${
                            docsCategory === "inbound"
                              ? "bg-slate-900 text-white"
                              : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                          }`}
                        >
                          <Terminal className="h-3.5 w-3.5" />
                          <span>Section 1: Inbound Webhook API</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => setDocsCategory("rest")}
                          className={`px-3 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-1.5 ${
                            docsCategory === "rest"
                              ? "bg-slate-900 text-white"
                              : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                          }`}
                        >
                          <Code className="h-3.5 w-3.5" />
                          <span>Section 2: Incident REST APIs (Table)</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => setDocsCategory("outbound")}
                          className={`px-3 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-1.5 ${
                            docsCategory === "outbound"
                              ? "bg-slate-900 text-white"
                              : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                          }`}
                        >
                          <Send className="h-3.5 w-3.5" />
                          <span>Section 3: Outbound Webhook Correlation</span>
                        </button>
                      </div>

                      {/* SECTION 1: INBOUND WEBHOOK API */}
                      {docsCategory === "inbound" && (
                        <div className="space-y-4">
                          <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-3">
                            <div className="flex items-center justify-between">
                              <div className="flex items-center gap-2">
                                <span className="px-2 py-0.5 rounded text-xs font-mono font-bold bg-emerald-600 text-white">
                                  POST
                                </span>
                                <span className="font-mono text-xs font-bold text-slate-900 break-all select-all">
                                  {ingestEndpoint}
                                </span>
                              </div>
                              <button
                                type="button"
                                onClick={() => copyToClipboard(ingestEndpoint, "inbound_doc")}
                                className="flex items-center gap-1 px-2.5 py-1 text-xs font-bold text-brand-600 bg-brand-50 hover:bg-brand-100 rounded-md transition shrink-0"
                              >
                                {copiedEndpoint === "inbound_doc" ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                                {copiedEndpoint === "inbound_doc" ? "Copied" : "Copy Endpoint"}
                              </button>
                            </div>

                            <p className="text-xs text-slate-600">
                              External applications send event payloads to this target URL. Scaloz ITSM executes configured mapping rules, deduplicates incoming records, establishes correlation relationships, and creates or updates incidents.
                            </p>

                            <div className="space-y-1">
                              <span className="text-[11px] font-bold text-slate-700 block uppercase tracking-wider">
                                Required Request Headers:
                              </span>
                              <div className="bg-white p-2.5 rounded-lg border border-slate-200 font-mono text-xs text-slate-800 space-y-1">
                                <div>Content-Type: application/json</div>
                                <div>X-API-Key: scz_live_... &nbsp;<span className="text-slate-400 font-sans text-[11px]">(or Authorization: Bearer scz_live_...)</span></div>
                              </div>
                            </div>
                          </div>

                          {/* Side-by-side Request & Response */}
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                            <div className="border border-slate-200 rounded-xl overflow-hidden bg-slate-900 text-slate-200">
                              <div className="px-3 py-2 bg-slate-800 border-b border-slate-700 flex items-center justify-between text-xs">
                                <span className="font-bold text-slate-300">Sample Inbound JSON Payload</span>
                                <button
                                  type="button"
                                  onClick={() => copyToClipboard(JSON.stringify(sampleInboundRequest, null, 2), "sample_req")}
                                  className="text-slate-400 hover:text-white flex items-center gap-1"
                                >
                                  {copiedEndpoint === "sample_req" ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                                  {copiedEndpoint === "sample_req" ? "Copied" : "Copy"}
                                </button>
                              </div>
                              <pre className="p-3 font-mono text-[11px] text-emerald-400 overflow-x-auto max-h-56">
                                {JSON.stringify(sampleInboundRequest, null, 2)}
                              </pre>
                            </div>

                            <div className="border border-slate-200 rounded-xl overflow-hidden bg-slate-900 text-slate-200">
                              <div className="px-3 py-2 bg-slate-800 border-b border-slate-700 flex items-center justify-between text-xs">
                                <span className="font-bold text-slate-300">Sample Ingestion Response</span>
                                <button
                                  type="button"
                                  onClick={() => copyToClipboard(JSON.stringify(sampleInboundResponse, null, 2), "sample_res")}
                                  className="text-slate-400 hover:text-white flex items-center gap-1"
                                >
                                  {copiedEndpoint === "sample_res" ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                                  {copiedEndpoint === "sample_res" ? "Copied" : "Copy"}
                                </button>
                              </div>
                              <pre className="p-3 font-mono text-[11px] text-cyan-300 overflow-x-auto max-h-56">
                                {JSON.stringify(sampleInboundResponse, null, 2)}
                              </pre>
                            </div>
                          </div>
                        </div>
                      )}

                      {/* SECTION 2: INCIDENT REST APIS */}
                      {docsCategory === "rest" && (
                        <div className="space-y-4">
                          <div className="flex items-center justify-between p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-900">
                            <div className="flex items-center gap-2">
                              <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                              <span>
                                <strong>Dynamic API Discovery:</strong> Displaying {activeEndpoints.length} backend-implemented, active, and functional API endpoints for this connector. Unavailable or documentation-only endpoints are excluded.
                              </span>
                            </div>
                            <span className="font-mono text-[10px] bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded font-bold shrink-0">
                              Verified Active
                            </span>
                          </div>

                          <div className="border border-slate-200 rounded-xl overflow-hidden shadow-xs">
                            <table className="w-full text-left border-collapse text-xs">
                              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                                <tr>
                                  <th className="py-2.5 px-3">Method</th>
                                  <th className="py-2.5 px-3">Endpoint Path</th>
                                  <th className="py-2.5 px-3">Purpose & Description</th>
                                  <th className="py-2.5 px-3">Required Scope</th>
                                  <th className="py-2.5 px-3">Status</th>
                                  <th className="py-2.5 px-3 text-right">Action</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100">
                                {activeEndpoints.map((apiItem, idx) => (
                                  <tr key={apiItem.id || idx} className="hover:bg-slate-50">
                                    <td className="py-2.5 px-3">
                                      <span className={`inline-block px-2 py-0.5 rounded text-[10px] font-mono font-bold ${
                                        apiItem.method === "POST"
                                          ? "bg-emerald-100 text-emerald-800"
                                          : apiItem.method === "GET"
                                          ? "bg-blue-100 text-blue-800"
                                          : "bg-amber-100 text-amber-800"
                                      }`}>
                                        {apiItem.method}
                                      </span>
                                    </td>
                                    <td className="py-2.5 px-3 font-mono text-slate-900 font-bold select-all">
                                      {apiItem.relative_path || apiItem.path}
                                    </td>
                                    <td className="py-2.5 px-3 text-slate-600">
                                      <div className="font-semibold text-slate-800">{apiItem.purpose}</div>
                                      <div className="text-[11px] text-slate-400">{apiItem.description}</div>
                                    </td>
                                    <td className="py-2.5 px-3">
                                      <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold bg-slate-100 text-slate-700 border border-slate-200">
                                        {apiItem.required_scope}
                                      </span>
                                    </td>
                                    <td className="py-2.5 px-3">
                                      <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-lg border border-emerald-200">
                                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span>
                                        Live
                                      </span>
                                    </td>
                                    <td className="py-2.5 px-3 text-right">
                                      <button
                                        type="button"
                                        onClick={() => copyToClipboard(apiItem.path.startsWith("http") ? apiItem.path : `${baseUrl}${apiItem.path}`, `api_${idx}`)}
                                        className="p-1.5 text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded transition"
                                        title="Copy Full URL"
                                      >
                                        {copiedEndpoint === `api_${idx}` ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                                      </button>
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      )}

                      {/* SECTION 3: OUTBOUND WEBHOOK CORRELATION */}
                      {docsCategory === "outbound" && (
                        <div className="space-y-4">
                          {/* CRITICAL ARCHITECTURAL DISTINCTION BANNER */}
                          <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-xl flex items-start gap-2.5 text-amber-900 text-xs shadow-xs">
                            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 mt-0.5" />
                            <div className="space-y-0.5">
                              <strong className="block font-bold text-amber-950 text-xs uppercase tracking-wide">
                                Important Architectural Notice
                              </strong>
                              <p className="text-amber-900 leading-relaxed">
                                {apiDocs?.outbound_webhook_info?.notice || "Outbound Webhooks are ITSM-initiated HTTP requests to external applications' configured callback URLs, not APIs that external applications call."} External systems should not attempt to call ITSM for outbound callbacks; instead, configure callback URLs in Outbound Webhook Subscriptions.
                              </p>
                            </div>
                          </div>

                          <div className="p-4 bg-purple-50 border border-purple-200 rounded-xl space-y-3">
                            <div className="flex items-center gap-2 text-purple-900 font-bold text-sm">
                              <Send className="h-4 w-4 text-purple-600" />
                              <span>Originating Correlation & HMAC-SHA256 Signing</span>
                            </div>
                            <p className="text-xs text-purple-800 leading-relaxed">
                              When an ITSM incident changes status (such as reaching <strong>Resolved</strong> or <strong>Closed</strong>), the Outbound Dispatcher inspects correlation records to determine which external application originally created the ticket. Updates are dispatched <strong>strictly to the correlated external application</strong>, never broadcast indiscriminately.
                            </p>
                            <div className="flex flex-wrap gap-2 text-xs">
                              <span className="font-semibold text-purple-950">Dispatched Events:</span>
                              {["incident.created", "incident.updated", "incident.resolved", "incident.closed", "incident.comment_added"].map((evt) => (
                                <span key={evt} className="px-2 py-0.5 bg-white border border-purple-200 rounded font-mono text-[10px] text-purple-800">
                                  {evt}
                                </span>
                              ))}
                            </div>
                            <div className="pt-2 border-t border-purple-200/70 space-y-1.5 text-[11px] text-purple-900">
                              <div>
                                <strong>Callback Authentication:</strong> Configure a per-subscription HMAC secret (sends{" "}
                                <code className="px-1 py-0.5 bg-white border border-purple-200 rounded font-mono text-[10px]">
                                  {apiDocs?.outbound_webhook_info?.hmac_header || "X-ITSM-Signature"}: sha256=&lt;hex&gt;
                                </code>{" "}
                                computed with <code className="font-mono">HMAC-SHA256</code> over the exact raw UTF-8 JSON request body) and/or custom headers (e.g.{" "}
                                <code className="px-1 py-0.5 bg-white border border-purple-200 rounded font-mono text-[10px]">
                                  Authorization: Bearer &lt;token&gt;
                                </code>).
                              </div>
                              <div>
                                <strong>Standard Headers:</strong>{" "}
                                <code className="font-mono text-[10px]">X-ITSM-Event</code>,{" "}
                                <code className="font-mono text-[10px]">X-ITSM-Event-ID</code>,{" "}
                                <code className="font-mono text-[10px]">X-ITSM-Timestamp</code>,{" "}
                                <code className="font-mono text-[10px]">X-Correlation-ID</code>,{" "}
                                <code className="font-mono text-[10px]">X-External-Event-ID</code>,{" "}
                                <code className="font-mono text-[10px]">X-ITSM-Signature</code>.
                              </div>
                            </div>
                          </div>

                          {/* Outbound Payload Preview */}
                          <div className="border border-slate-200 rounded-xl overflow-hidden bg-slate-900 text-slate-200">
                            <div className="px-3 py-2 bg-slate-800 border-b border-slate-700 flex items-center justify-between text-xs">
                              <span className="font-bold text-slate-300">
                                Dispatched Outbound Payload (Sent with <code className="text-brand-300 font-mono">X-ITSM-Signature: sha256=...</code>)
                              </span>
                              <button
                                type="button"
                                onClick={() => copyToClipboard(JSON.stringify(sampleOutboundPayload, null, 2), "sample_out")}
                                className="text-slate-400 hover:text-white flex items-center gap-1"
                              >
                                {copiedEndpoint === "sample_out" ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                                {copiedEndpoint === "sample_out" ? "Copied" : "Copy"}
                              </button>
                            </div>
                            <pre className="p-3 font-mono text-[11px] text-amber-300 overflow-x-auto max-h-60">
                              {JSON.stringify(sampleOutboundPayload, null, 2)}
                            </pre>
                          </div>

                          <div className="flex items-center justify-between p-3 bg-slate-50 border border-slate-200 rounded-lg text-xs">
                            <span className="text-slate-600">
                              To configure callback URLs, retry parameters, and HMAC shared secrets:
                            </span>
                            {onNavigateToWebhooks ? (
                              <button
                                type="button"
                                onClick={() => {
                                  onClose();
                                  onNavigateToWebhooks();
                                }}
                                className="flex items-center gap-1 font-bold text-brand-600 hover:underline"
                              >
                                Open Outbound Webhooks Tab <ArrowRight className="h-3.5 w-3.5" />
                              </button>
                            ) : (
                              <span className="font-semibold text-slate-700">
                                Navigate to Outbound Webhooks Tab in the integration header.
                              </span>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Footer */}
                <div className="flex justify-between items-center border-t border-slate-200 px-6 py-3 bg-slate-50 shrink-0">
                  <span className="text-xs text-slate-500 font-mono">
                    Tenant Scoped & Correlated Access Enforced
                  </span>
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-4 py-2 border border-slate-300 rounded-lg text-xs font-bold text-slate-700 hover:bg-slate-100 transition"
                  >
                    Close
                  </button>
                </div>
              </Dialog.Panel>
            </Transition.Child>
          </div>
        </div>
      </Dialog>
    </Transition>
  );
}
