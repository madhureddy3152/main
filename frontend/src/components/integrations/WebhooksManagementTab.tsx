import { useState } from "react";
import { 
  Send, Plus, Trash2, Edit2, Play, RefreshCw, CheckCircle2, AlertTriangle, AlertCircle,
  ExternalLink, Key, Clock, ShieldCheck, Check, Copy, X, Eye, RotateCw, Filter, Layers
} from "lucide-react";
import { Dialog, Transition } from "@headlessui/react";
import { Fragment } from "react";
import { 
  type WebhookSubscription, type WebhookDeliveryLog,
  useWebhookSubscriptions, useCreateWebhookSubscription, useUpdateWebhookSubscription,
  useDeleteWebhookSubscription, useTestWebhookSubscription, useWebhookDeliveries, useRedeliverWebhook,
  useIntegrations
} from "../../hooks/useIntegrations";

const AVAILABLE_WEBHOOK_EVENTS = [
  { id: "incident.created", label: "Incident Created" },
  { id: "incident.updated", label: "Incident Updated" },
  { id: "incident.resolved", label: "Incident Resolved" },
  { id: "incident.closed", label: "Incident Closed" },
  { id: "incident.comment_added", label: "Comment / Note Added" },
  { id: "*", label: "All Lifecycle Events (*)" },
];

export function WebhooksManagementTab() {
  const { data, isLoading, refetch } = useWebhookSubscriptions();
  const { data: integrationsData } = useIntegrations();
  const integrationsList = integrationsData?.items || [];

  const createSubMutation = useCreateWebhookSubscription();
  const updateSubMutation = useUpdateWebhookSubscription();
  const deleteSubMutation = useDeleteWebhookSubscription();
  const testSubMutation = useTestWebhookSubscription();
  const redeliverMutation = useRedeliverWebhook();

  const subscriptions = data?.items || [];

  // Create / Edit Modal State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingSub, setEditingSub] = useState<WebhookSubscription | null>(null);
  const [name, setName] = useState("");
  const [targetUrl, setTargetUrl] = useState("");
  const [selectedEvents, setSelectedEvents] = useState<string[]>(["incident.created", "incident.resolved"]);
  const [secret, setSecret] = useState("");
  const [customHeaders, setCustomHeaders] = useState<Array<{ key: string; value: string }>>([]);
  const [isActive, setIsActive] = useState(true);
  const [selectedIntegrationId, setSelectedIntegrationId] = useState<string>("");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Deliveries Drawer / Modal State
  const [inspectingSub, setInspectingSub] = useState<WebhookSubscription | null>(null);
  const [testingSubId, setTestingSubId] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<{ id: string; success: boolean; message: string } | null>(null);

  // Payload Inspection Modal State
  const [inspectingDelivery, setInspectingDelivery] = useState<WebhookDeliveryLog | null>(null);
  const [copiedPayload, setCopiedPayload] = useState(false);

  // Deliveries query for currently inspected subscription
  const { data: deliveriesData, isLoading: isDeliveriesLoading, refetch: refetchDeliveries } = useWebhookDeliveries(
    inspectingSub?.id
  );
  const deliveries = deliveriesData?.items || [];

  const handleOpenCreate = () => {
    setEditingSub(null);
    setName("");
    setTargetUrl("");
    setSelectedEvents(["incident.created", "incident.resolved"]);
    setSecret(generateRandomSecret());
    setCustomHeaders([]);
    setIsActive(true);
    setSelectedIntegrationId("");
    setErrorMessage(null);
    setIsModalOpen(true);
  };

  const handleOpenEdit = (sub: WebhookSubscription) => {
    setEditingSub(sub);
    setName(sub.name);
    setTargetUrl(sub.target_url || (sub as any).url || "");
    setSelectedEvents(sub.events || []);
    setSecret(sub.secret || "");
    const existingHeaders = sub.headers && typeof sub.headers === "object"
      ? Object.entries(sub.headers).map(([key, value]) => ({ key, value: String(value ?? "") }))
      : [];
    setCustomHeaders(existingHeaders);
    setIsActive(sub.is_active);
    setSelectedIntegrationId(sub.integration_id || "");
    setErrorMessage(null);
    setIsModalOpen(true);
  };

  const generateRandomSecret = () => {
    const chars = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
    return Array.from({ length: 32 }, () => chars[Math.floor(Math.random() * chars.length)]).join("");
  };

  const extractErrorDetail = (err: any): string => {
    const detail = err?.response?.data?.detail;
    if (Array.isArray(detail)) {
      return detail
        .map((d: any) => {
          const field = Array.isArray(d.loc) && d.loc.length > 1 ? `[${d.loc[d.loc.length - 1]}] ` : "";
          return `${field}${d.msg || d.message || JSON.stringify(d)}`;
        })
        .join("; ");
    }
    if (typeof detail === "string") {
      return detail;
    }
    if (err?.response?.data?.message) {
      return err.response.data.message;
    }
    if (err?.message) {
      return err.message;
    }
    return "Failed to save webhook subscription. Please verify your inputs.";
  };

  const handleSave = () => {
    setErrorMessage(null);
    const trimmedName = name.trim();
    const trimmedUrl = targetUrl.trim();

    if (!trimmedName) {
      setErrorMessage("Please provide a descriptive subscription name.");
      return;
    }
    if (!trimmedUrl) {
      setErrorMessage("Please enter a target destination URL.");
      return;
    }
    if (!trimmedUrl.startsWith("http://") && !trimmedUrl.startsWith("https://")) {
      setErrorMessage("Target destination URL must start with http:// or https:// (e.g. https://api.your-system.com/webhook/callback)");
      return;
    }
    if (selectedEvents.length === 0) {
      setErrorMessage("Please select at least one subscribed event trigger.");
      return;
    }

    const headersMap: Record<string, string> = {};
    for (const row of customHeaders) {
      const k = row.key.trim();
      const v = row.value.trim();
      if (k) {
        headersMap[k] = v;
      }
    }

    const payload = {
      name: trimmedName,
      url: trimmedUrl,
      target_url: trimmedUrl,
      events: selectedEvents,
      secret: secret.trim() || undefined,
      headers: headersMap,
      is_active: isActive,
      integration_id: selectedIntegrationId || undefined,
    };

    if (editingSub) {
      updateSubMutation.mutate(
        { id: editingSub.id, updates: payload },
        {
          onSuccess: () => {
            setIsModalOpen(false);
            setErrorMessage(null);
          },
          onError: (err: any) => {
            setErrorMessage(extractErrorDetail(err));
          },
        }
      );
    } else {
      createSubMutation.mutate(payload, {
        onSuccess: () => {
          setIsModalOpen(false);
          setErrorMessage(null);
        },
        onError: (err: any) => {
          setErrorMessage(extractErrorDetail(err));
        },
      });
    }
  };

  const handleDelete = (sub: WebhookSubscription) => {
    if (confirm(`Are you sure you want to delete webhook subscription "${sub.name}"?`)) {
      deleteSubMutation.mutate(sub.id);
    }
  };

  const handleSendTest = (sub: WebhookSubscription) => {
    setTestingSubId(sub.id);
    setTestResult(null);
    testSubMutation.mutate(sub.id, {
      onSuccess: (res) => {
        setTestingSubId(null);
        const statusCode = res.response_status_code ?? res.response_status ?? res.response_code;
        const statusText = statusCode ? `HTTP ${statusCode}` : (res.error_message || "No HTTP response");
        setTestResult({
          id: sub.id,
          success: res.status === "success",
          message: `Test ping ${res.status === "success" ? "succeeded" : "failed"}: ${statusText} in ${res.duration_ms ? res.duration_ms.toFixed(1) : 0}ms`,
        });
      },
      onError: (err: any) => {
        setTestingSubId(null);
        setTestResult({
          id: sub.id,
          success: false,
          message: err?.response?.data?.detail || err?.message || "Delivery test failed.",
        });
      },
    });
  };

  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedPayload(true);
    setTimeout(() => setCopiedPayload(false), 2000);
  };

  return (
    <div className="space-y-6">
      {/* Top Action Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h3 className="text-base font-bold text-slate-900">
            Outbound Webhooks & Correlation Dispatcher
          </h3>
          <p className="text-xs text-slate-500">
            Dispatches HMAC-SHA256 signed lifecycle notifications strictly to the correlated originating external application.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => refetch()}
            className="p-2 text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded-lg transition"
            title="Refresh subscriptions"
          >
            <RefreshCw className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={handleOpenCreate}
            className="flex items-center gap-1.5 px-4 py-2 bg-brand-600 hover:bg-brand-700 text-white rounded-lg text-xs font-bold shadow-xs transition"
          >
            <Plus className="h-4 w-4" /> New Webhook Subscription
          </button>
        </div>
      </div>

      {/* Subscriptions Table */}
      <div className="border border-slate-200 rounded-2xl bg-white overflow-hidden shadow-xs">
        <table className="w-full text-left border-collapse text-xs">
          <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
            <tr>
              <th className="py-3 px-4">Subscription Name / Target URL</th>
              <th className="py-3 px-4">Correlated Connector</th>
              <th className="py-3 px-4">Subscribed Events</th>
              <th className="py-3 px-4">Security & Secret</th>
              <th className="py-3 px-4">Status</th>
              <th className="py-3 px-4 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {subscriptions.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-12 text-center text-slate-400">
                  {isLoading ? "Loading webhook subscriptions..." : "No outbound webhooks configured yet. Click 'New Webhook Subscription' above."}
                </td>
              </tr>
            ) : (
              subscriptions.map((sub) => {
                const isTesting = testingSubId === sub.id;
                const matchedConnector = integrationsList.find((i) => i.id === sub.integration_id);
                return (
                  <tr key={sub.id} className="hover:bg-slate-50">
                    <td className="py-3.5 px-4">
                      <div className="font-bold text-slate-900 text-sm">{sub.name}</div>
                      <div className="font-mono text-slate-500 text-[11px] truncate max-w-sm mt-0.5">
                        {sub.target_url}
                      </div>
                    </td>
                    <td className="py-3.5 px-4">
                      {matchedConnector ? (
                        <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200">
                          <Layers className="h-3 w-3" />
                          <span>{matchedConnector.name}</span>
                        </div>
                      ) : sub.integration_id ? (
                        <span className="font-mono text-[11px] text-slate-500">
                          {sub.integration_id.slice(0, 8)}...
                        </span>
                      ) : (
                        <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold bg-slate-100 text-slate-600">
                          Global (All Correlated)
                        </span>
                      )}
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="flex flex-wrap gap-1 max-w-xs">
                        {(sub.events || []).map((evt) => (
                          <span
                            key={evt}
                            className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-purple-50 text-purple-700 border border-purple-200"
                          >
                            {evt}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="flex flex-col gap-1">
                        {sub.secret ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700">
                            <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
                            HMAC-SHA256 Enabled
                          </span>
                        ) : (
                          <span className="text-slate-400 text-[11px]">No HMAC signature</span>
                        )}
                        {sub.headers && Object.keys(sub.headers).length > 0 && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-mono font-semibold text-indigo-700">
                            <Key className="h-3 w-3 text-indigo-600" />
                            {Object.keys(sub.headers).length} custom header{Object.keys(sub.headers).length > 1 ? "s" : ""}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-3.5 px-4">
                      <span className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold ${
                        sub.is_active ? "bg-emerald-100 text-emerald-800" : "bg-slate-100 text-slate-500"
                      }`}>
                        {sub.is_active ? "Active" : "Disabled"}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-right">
                      <div className="flex items-center justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => handleSendTest(sub)}
                          disabled={isTesting}
                          className="px-2.5 py-1 text-slate-600 hover:text-slate-900 border border-slate-200 hover:bg-slate-50 rounded text-xs font-semibold flex items-center gap-1 transition"
                          title="Send test ping"
                        >
                          <Play className={`h-3 w-3 ${isTesting ? "animate-spin" : ""}`} />
                          Test
                        </button>
                        <button
                          type="button"
                          onClick={() => setInspectingSub(sub)}
                          className="px-2.5 py-1 text-brand-600 hover:text-brand-700 border border-brand-200 hover:bg-brand-50 rounded text-xs font-semibold flex items-center gap-1 transition"
                          title="View delivery history"
                        >
                          <Clock className="h-3 w-3" />
                          History
                        </button>
                        <button
                          type="button"
                          onClick={() => handleOpenEdit(sub)}
                          className="p-1.5 text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded transition"
                          title="Edit subscription"
                        >
                          <Edit2 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(sub)}
                          className="p-1.5 text-rose-500 hover:text-rose-700 hover:bg-rose-50 rounded transition"
                          title="Delete subscription"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Test Ping Notification Banner */}
      {testResult && (
        <div className={`p-4 rounded-xl border flex items-center justify-between text-xs ${
          testResult.success ? "bg-emerald-50 border-emerald-300 text-emerald-800" : "bg-rose-50 border-rose-300 text-rose-800"
        }`}>
          <div className="flex items-center gap-2">
            {testResult.success ? <CheckCircle2 className="h-4 w-4 text-emerald-600" /> : <AlertCircle className="h-4 w-4 text-rose-600" />}
            <span className="font-semibold">{testResult.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setTestResult(null)}
            className="text-xs hover:underline font-bold"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* CREATE / EDIT SUBSCRIPTION MODAL */}
      <Transition appear show={isModalOpen} as={Fragment}>
        <Dialog as="div" className="relative z-50" onClose={() => setIsModalOpen(false)}>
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
                <Dialog.Panel className="w-full max-w-xl transform overflow-hidden rounded-2xl bg-white text-left align-middle shadow-2xl transition-all border border-slate-200">
                  <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4 bg-slate-50">
                    <Dialog.Title as="h3" className="text-base font-bold text-slate-900">
                      {editingSub ? "Edit Webhook Subscription" : "Create New Webhook Subscription"}
                    </Dialog.Title>
                    <button
                      onClick={() => setIsModalOpen(false)}
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-200 hover:text-slate-700"
                    >
                      <X className="h-5 w-5" />
                    </button>
                  </div>

                  <div className="p-6 space-y-4 text-xs">
                    {errorMessage && (
                      <div className="p-3.5 bg-rose-50 border border-rose-200 rounded-xl flex items-start gap-2.5 text-rose-800 text-xs shadow-xs animate-in fade-in duration-200">
                        <AlertCircle className="h-4 w-4 shrink-0 text-rose-600 mt-0.5" />
                        <div className="space-y-0.5">
                          <strong className="block font-bold text-rose-950 uppercase tracking-wide text-[11px]">
                            Unable to Save Subscription
                          </strong>
                          <p className="text-rose-800 leading-relaxed font-medium">{errorMessage}</p>
                        </div>
                      </div>
                    )}

                    <div>
                      <label className="block font-bold text-slate-700 mb-1">
                        Subscription Name <span className="text-rose-500">*</span>
                      </label>
                      <input
                        type="text"
                        value={name}
                        onChange={(e) => {
                          setName(e.target.value);
                          if (errorMessage) setErrorMessage(null);
                        }}
                        placeholder="e.g. Hire ATS Incident Status Callback, Security SIEM Event Feed"
                        className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500"
                        required
                      />
                    </div>

                    <div>
                      <label className="block font-bold text-slate-700 mb-1">
                        Target Destination URL (HTTPS) <span className="text-rose-500">*</span>
                      </label>
                      <input
                        type="text"
                        value={targetUrl}
                        onChange={(e) => {
                          setTargetUrl(e.target.value);
                          if (errorMessage) setErrorMessage(null);
                        }}
                        placeholder="https://api.external-app.com/webhooks/itsm"
                        className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono focus:outline-none focus:ring-2 focus:ring-brand-500"
                      />
                      <p className="text-[10px] text-slate-400 mt-1">
                        Must be a valid callback URL starting with <code className="text-slate-600 font-mono">https://</code> or <code className="text-slate-600 font-mono">http://</code>
                      </p>
                    </div>

                    <div>
                      <label className="block font-bold text-slate-700 mb-1">
                        Correlate to Specific Integration Connector (Optional)
                      </label>
                      <select
                        value={selectedIntegrationId}
                        onChange={(e) => setSelectedIntegrationId(e.target.value)}
                        className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-brand-500 text-xs"
                      >
                        <option value="">Global (Dispatches for all correlated connector incidents)</option>
                        {integrationsList.map((intg) => (
                          <option key={intg.id} value={intg.id}>
                            {intg.name} ({intg.source_name || "Custom"})
                          </option>
                        ))}
                      </select>
                      <p className="text-[10px] text-slate-400 mt-1">
                        When bound, this subscriber receives callbacks exclusively when tickets originating from this connector change state.
                      </p>
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="font-bold text-slate-700">
                          HMAC-SHA256 Signing Secret
                        </label>
                        <button
                          type="button"
                          onClick={() => setSecret(generateRandomSecret())}
                          className="text-[11px] text-brand-600 hover:underline font-semibold"
                        >
                          Generate New Secret
                        </button>
                      </div>
                      <input
                        type="text"
                        value={secret}
                        onChange={(e) => setSecret(e.target.value)}
                        placeholder="Secret token used to calculate X-ITSM-Signature header"
                        className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono focus:outline-none focus:ring-2 focus:ring-brand-500"
                      />
                      <p className="text-[10px] text-slate-400 mt-1">
                        Dispatched payloads include header <code className="text-slate-600 font-mono">X-ITSM-Signature: sha256=...</code>
                      </p>
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="font-bold text-slate-700">
                          Custom Auth / Request Headers (Optional)
                        </label>
                        <button
                          type="button"
                          onClick={() => setCustomHeaders([...customHeaders, { key: "", value: "" }])}
                          className="text-[11px] text-brand-600 hover:underline font-semibold"
                        >
                          + Add Header
                        </button>
                      </div>
                      {customHeaders.length === 0 ? (
                        <p className="text-[10px] text-slate-400">
                          Optional static headers sent on every callback (e.g. <code className="text-slate-600 font-mono">Authorization: Bearer &lt;token&gt;</code>).
                        </p>
                      ) : (
                        <div className="space-y-2">
                          {customHeaders.map((hdr, idx) => (
                            <div key={idx} className="flex items-center gap-2">
                              <input
                                type="text"
                                value={hdr.key}
                                onChange={(e) => {
                                  const next = [...customHeaders];
                                  next[idx] = { ...next[idx], key: e.target.value };
                                  setCustomHeaders(next);
                                }}
                                placeholder="Header name (e.g. Authorization)"
                                className="w-2/5 px-2.5 py-1.5 border border-slate-300 rounded-lg font-mono focus:outline-none focus:ring-2 focus:ring-brand-500"
                              />
                              <input
                                type="text"
                                value={hdr.value}
                                onChange={(e) => {
                                  const next = [...customHeaders];
                                  next[idx] = { ...next[idx], value: e.target.value };
                                  setCustomHeaders(next);
                                }}
                                placeholder="Value (e.g. Bearer <token>)"
                                className="flex-1 px-2.5 py-1.5 border border-slate-300 rounded-lg font-mono focus:outline-none focus:ring-2 focus:ring-brand-500"
                              />
                              <button
                                type="button"
                                onClick={() => setCustomHeaders(customHeaders.filter((_, i) => i !== idx))}
                                className="p-1.5 text-rose-500 hover:text-rose-700 hover:bg-rose-50 rounded"
                                title="Remove header"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <div>
                      <label className="block font-bold text-slate-700 mb-2">
                        Subscribed Event Triggers
                      </label>
                      <div className="grid grid-cols-2 gap-2">
                        {AVAILABLE_WEBHOOK_EVENTS.map((evt) => {
                          const isChecked = selectedEvents.includes(evt.id);
                          return (
                            <label
                              key={evt.id}
                              className={`flex items-center gap-2 p-2 rounded-lg border cursor-pointer transition ${
                                isChecked ? "bg-brand-50 border-brand-500 font-bold text-brand-900" : "bg-white border-slate-200 text-slate-700"
                              }`}
                            >
                              <input
                                type="checkbox"
                                checked={isChecked}
                                onChange={(e) => {
                                  if (e.target.checked) {
                                    setSelectedEvents([...selectedEvents, evt.id]);
                                  } else {
                                    setSelectedEvents(selectedEvents.filter((s) => s !== evt.id));
                                  }
                                }}
                                className="rounded border-slate-300 text-brand-600 focus:ring-brand-500 h-4 w-4"
                              />
                              <span>{evt.label}</span>
                            </label>
                          );
                        })}
                      </div>
                    </div>

                    <div>
                      <label className="flex items-center gap-2 cursor-pointer pt-2">
                        <input
                          type="checkbox"
                          checked={isActive}
                          onChange={(e) => setIsActive(e.target.checked)}
                          className="rounded border-slate-300 text-brand-600 focus:ring-brand-500 h-4 w-4"
                        />
                        <span className="font-bold text-slate-800">
                          Active (Immediately dispatch matching events)
                        </span>
                      </label>
                    </div>
                  </div>

                  <div className="flex justify-end gap-2 border-t border-slate-200 px-6 py-3 bg-slate-50">
                    <button
                      type="button"
                      onClick={() => setIsModalOpen(false)}
                      className="px-4 py-2 border border-slate-300 rounded-lg text-xs font-bold text-slate-700 hover:bg-slate-100"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={handleSave}
                      disabled={createSubMutation.isPending || updateSubMutation.isPending}
                      className="px-4 py-2 bg-brand-600 hover:bg-brand-700 disabled:opacity-50 text-white rounded-lg text-xs font-bold shadow-xs transition flex items-center gap-1.5"
                    >
                      {(createSubMutation.isPending || updateSubMutation.isPending) && (
                        <RotateCw className="h-3.5 w-3.5 animate-spin" />
                      )}
                      {(createSubMutation.isPending || updateSubMutation.isPending)
                        ? "Saving..."
                        : editingSub
                        ? "Update Subscription"
                        : "Create Subscription"}
                    </button>
                  </div>
                </Dialog.Panel>
              </Transition.Child>
            </div>
          </div>
        </Dialog>
      </Transition>

      {/* DELIVERIES AUDIT MODAL */}
      <Transition appear show={!!inspectingSub} as={Fragment}>
        <Dialog as="div" className="relative z-50" onClose={() => setInspectingSub(null)}>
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
                <Dialog.Panel className="w-full max-w-5xl transform overflow-hidden rounded-2xl bg-white text-left align-middle shadow-2xl transition-all border border-slate-200">
                  <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4 bg-slate-50">
                    <div>
                      <Dialog.Title as="h3" className="text-base font-bold text-slate-900">
                        Delivery History & Outbound Logs: {inspectingSub?.name}
                      </Dialog.Title>
                      <p className="text-xs text-slate-500 font-mono mt-0.5">
                        Destination: {inspectingSub?.target_url}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => refetchDeliveries()}
                        className="p-1.5 text-slate-500 hover:text-slate-800 rounded transition"
                        title="Refresh delivery logs"
                      >
                        <RefreshCw className="h-4 w-4" />
                      </button>
                      <button
                        onClick={() => setInspectingSub(null)}
                        className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-200 hover:text-slate-700"
                      >
                        <X className="h-5 w-5" />
                      </button>
                    </div>
                  </div>

                  <div className="p-6 max-h-[60vh] overflow-y-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold sticky top-0 shadow-xs z-10">
                        <tr>
                          <th className="py-2.5 px-3">Dispatched At</th>
                          <th className="py-2.5 px-3">Ticket #</th>
                          <th className="py-2.5 px-3">Ext Event ID</th>
                          <th className="py-2.5 px-3">Correlation ID</th>
                          <th className="py-2.5 px-3">Event Type</th>
                          <th className="py-2.5 px-3">HTTP Status</th>
                          <th className="py-2.5 px-3">Attempt</th>
                          <th className="py-2.5 px-3">Delivery State</th>
                          <th className="py-2.5 px-3 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {deliveries.length === 0 ? (
                          <tr>
                            <td colSpan={9} className="py-12 text-center text-slate-400">
                              {isDeliveriesLoading ? "Loading delivery logs..." : "No events have been dispatched to this webhook yet."}
                            </td>
                          </tr>
                        ) : (
                          deliveries.map((deliv) => {
                            const httpCode = deliv.response_status_code ?? deliv.response_status ?? deliv.response_code;
                            return (
                              <tr key={deliv.id} className="hover:bg-slate-50">
                                <td className="py-2.5 px-3 font-mono text-[11px] text-slate-700 whitespace-nowrap">
                                  {new Date(deliv.created_at).toLocaleString()}
                                </td>
                                <td className="py-2.5 px-3 font-mono font-bold text-brand-600">
                                  {deliv.ticket_number || (deliv.incident_id ? deliv.incident_id.slice(0, 8) : "—")}
                                </td>
                                <td className="py-2.5 px-3 font-mono text-slate-800">
                                  {deliv.external_event_id || "—"}
                                </td>
                                <td className="py-2.5 px-3 font-mono text-indigo-700 text-[11px]">
                                  {deliv.correlation_id || "—"}
                                </td>
                                <td className="py-2.5 px-3 font-mono font-semibold text-slate-900">
                                  {deliv.event_type}
                                </td>
                                <td className="py-2.5 px-3">
                                  {httpCode ? (
                                    <span className={`font-mono font-bold ${
                                      httpCode >= 200 && httpCode < 300
                                        ? "text-emerald-600"
                                        : "text-rose-600"
                                    }`}>
                                      {httpCode}
                                    </span>
                                  ) : (
                                    <span className="text-slate-400">—</span>
                                  )}
                                </td>
                                <td className="py-2.5 px-3 font-mono text-slate-600">
                                  {deliv.attempt} / {deliv.max_attempts}
                                </td>
                                <td className="py-2.5 px-3">
                                  <span className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold ${
                                    deliv.status === "success"
                                      ? "bg-emerald-100 text-emerald-800"
                                      : deliv.status === "retrying" || deliv.status === "retry_pending"
                                      ? "bg-amber-100 text-amber-800"
                                      : "bg-rose-100 text-rose-800"
                                  }`}>
                                    {(deliv.status || "unknown").toUpperCase()}
                                  </span>
                                </td>
                                <td className="py-2.5 px-3 text-right">
                                  <div className="flex items-center justify-end gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => setInspectingDelivery(deliv)}
                                      className="p-1 text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded transition"
                                      title="Inspect dispatched payload"
                                    >
                                      <Eye className="h-3.5 w-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => redeliverMutation.mutate(deliv.id)}
                                      disabled={redeliverMutation.isPending}
                                      className="text-brand-600 hover:text-brand-800 font-bold text-[11px] hover:underline"
                                    >
                                      Redeliver
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>

                  <div className="flex justify-end border-t border-slate-200 px-6 py-3 bg-slate-50">
                    <button
                      type="button"
                      onClick={() => setInspectingSub(null)}
                      className="px-4 py-2 border border-slate-300 rounded-lg text-xs font-bold text-slate-700 hover:bg-slate-100"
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

      {/* DELIVERED PAYLOAD INSPECTOR MODAL */}
      <Transition appear show={!!inspectingDelivery} as={Fragment}>
        <Dialog as="div" className="relative z-50" onClose={() => setInspectingDelivery(null)}>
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
                <Dialog.Panel className="w-full max-w-3xl transform overflow-hidden rounded-2xl bg-white text-left align-middle shadow-2xl transition-all border border-slate-200">
                  <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4 bg-slate-50">
                    <Dialog.Title as="h3" className="text-base font-bold text-slate-900">
                      Dispatched Payload & Response Body
                    </Dialog.Title>
                    <button
                      onClick={() => setInspectingDelivery(null)}
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-200 hover:text-slate-700"
                    >
                      <X className="h-5 w-5" />
                    </button>
                  </div>

                  <div className="p-6 space-y-4 text-xs max-h-[70vh] overflow-y-auto">
                    {inspectingDelivery && (
                      <>
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 p-3 bg-slate-50 rounded-xl border border-slate-200 font-mono">
                          <div>
                            <span className="text-[10px] text-slate-400 block font-sans uppercase">Event Type</span>
                            <span className="font-bold text-slate-800">{inspectingDelivery.event_type}</span>
                          </div>
                          <div>
                            <span className="text-[10px] text-slate-400 block font-sans uppercase">Correlation ID</span>
                            <span className="font-bold text-indigo-700">{inspectingDelivery.correlation_id || "—"}</span>
                          </div>
                          <div>
                            <span className="text-[10px] text-slate-400 block font-sans uppercase">External Event</span>
                            <span className="font-bold text-slate-800">{inspectingDelivery.external_event_id || "—"}</span>
                          </div>
                          <div>
                            <span className="text-[10px] text-slate-400 block font-sans uppercase">Status</span>
                            <span className="font-bold text-emerald-700">{inspectingDelivery.status}</span>
                          </div>
                        </div>

                        {/* Outgoing Payload */}
                        <div className="border border-slate-200 rounded-xl bg-slate-900 text-slate-100 overflow-hidden shadow-xs">
                          <div className="px-3 py-2 bg-slate-800 border-b border-slate-700 flex items-center justify-between text-xs">
                            <span className="font-bold text-slate-300">Outgoing Webhook Payload (JSON)</span>
                            <button
                              type="button"
                              onClick={() => copyToClipboard(JSON.stringify(inspectingDelivery.payload, null, 2))}
                              className="text-slate-400 hover:text-white flex items-center gap-1"
                            >
                              {copiedPayload ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                              {copiedPayload ? "Copied" : "Copy Payload"}
                            </button>
                          </div>
                          <pre className="p-3 text-[11px] font-mono text-emerald-400 overflow-x-auto max-h-56">
                            {JSON.stringify(inspectingDelivery.payload, null, 2)}
                          </pre>
                        </div>

                        {/* Request Headers & Error Details */}
                        {inspectingDelivery.request_headers && Object.keys(inspectingDelivery.request_headers).length > 0 && (
                          <div className="border border-slate-200 rounded-xl bg-slate-50 p-3 space-y-1">
                            <span className="font-bold text-slate-700 block">Dispatched Callback Headers (Sensitive Values Redacted):</span>
                            <pre className="font-mono text-[11px] text-slate-700 whitespace-pre-wrap break-all">
                              {JSON.stringify(inspectingDelivery.request_headers, null, 2)}
                            </pre>
                          </div>
                        )}

                        {inspectingDelivery.error_message && (
                          <div className="border border-rose-200 rounded-xl bg-rose-50 p-3 space-y-1">
                            <span className="font-bold text-rose-800 block">Delivery Error:</span>
                            <pre className="font-mono text-[11px] text-rose-700 whitespace-pre-wrap break-all">
                              {inspectingDelivery.error_message}
                            </pre>
                          </div>
                        )}

                        {/* Target Response Body */}
                        {inspectingDelivery.response_body && (
                          <div className="border border-slate-200 rounded-xl bg-slate-50 p-3 space-y-1">
                            <span className="font-bold text-slate-700 block">Destination Callback Response:</span>
                            <pre className="font-mono text-[11px] text-slate-600 whitespace-pre-wrap break-all">
                              {inspectingDelivery.response_body}
                            </pre>
                          </div>
                        )}
                      </>
                    )}
                  </div>

                  <div className="flex justify-end border-t border-slate-200 px-6 py-3 bg-slate-50">
                    <button
                      type="button"
                      onClick={() => setInspectingDelivery(null)}
                      className="px-4 py-2 border border-slate-300 rounded-lg text-xs font-bold text-slate-700 hover:bg-slate-100"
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
    </div>
  );
}
