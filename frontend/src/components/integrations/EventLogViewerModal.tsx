import { useState } from "react";
import { Dialog, Transition } from "@headlessui/react";
import { Fragment } from "react";
import { 
  X, Activity, CheckCircle2, AlertTriangle, AlertCircle, RefreshCw, Copy, Check,
  ExternalLink, Filter, Search, RotateCw, ShieldAlert, Layers
} from "lucide-react";
import { 
  type Integration, type IntegrationEventLog, useIntegrationLogs, useRetryEventLog 
} from "../../hooks/useIntegrations";

interface EventLogViewerModalProps {
  isOpen: boolean;
  onClose: () => void;
  integration?: Integration | null;
}

export function EventLogViewerModal({
  isOpen,
  onClose,
  integration
}: EventLogViewerModalProps) {
  const [selectedStatus, setSelectedStatus] = useState<string>("");
  const [searchTerm, setSearchTerm] = useState<string>("");
  const [page, setPage] = useState<number>(1);
  const [selectedLog, setSelectedLog] = useState<IntegrationEventLog | null>(null);
  const [copiedPayload, setCopiedPayload] = useState(false);
  const [copiedMapped, setCopiedMapped] = useState(false);
  const [copiedField, setCopiedField] = useState<string | null>(null);

  const { data, isLoading, refetch } = useIntegrationLogs({
    integration_id: integration?.id,
    status: selectedStatus || undefined,
    page,
    page_size: 50,
    enabled: isOpen,
  });

  const retryEventMutation = useRetryEventLog();

  const logs = data?.items || [];
  const total = data?.total || 0;

  const filteredLogs = logs.filter((log) => {
    if (!searchTerm.trim()) return true;
    const term = searchTerm.toLowerCase();
    const corr = (log.correlation_id || "").toLowerCase();
    const ext = (log.external_event_id || "").toLowerCase();
    const tkt = (log.ticket_number || log.incident_number || log.incident_id || "").toLowerCase();
    const app = (log.application_name || "").toLowerCase();
    return corr.includes(term) || ext.includes(term) || tkt.includes(term) || app.includes(term);
  });

  const copyJson = (obj: any, isMapped: boolean = false) => {
    navigator.clipboard.writeText(JSON.stringify(obj, null, 2));
    if (isMapped) {
      setCopiedMapped(true);
      setTimeout(() => setCopiedMapped(false), 2000);
    } else {
      setCopiedPayload(true);
      setTimeout(() => setCopiedPayload(false), 2000);
    }
  };

  const copyString = (val: string, id: string) => {
    navigator.clipboard.writeText(val);
    setCopiedField(id);
    setTimeout(() => setCopiedField(null), 2000);
  };

  const handleRetry = (eventId: string) => {
    retryEventMutation.mutate(eventId, {
      onSuccess: () => {
        refetch();
      }
    });
  };

  const getStatusBadge = (status: string) => {
    switch (status) {
      case "success":
        return <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-100 text-emerald-800">Success</span>;
      case "duplicate_ignored":
        return <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold bg-blue-100 text-blue-800">Deduplicated (Ignored)</span>;
      case "updated_existing":
        return <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold bg-indigo-100 text-indigo-800">Updated Ticket</span>;
      case "validation_failed":
        return <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-800">Validation Error</span>;
      case "error":
      default:
        return <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold bg-rose-100 text-rose-800">Error</span>;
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
              <Dialog.Panel className="w-full max-w-6xl transform overflow-hidden rounded-2xl bg-white text-left align-middle shadow-2xl transition-all border border-slate-200 flex flex-col max-h-[90vh]">
                {/* Header */}
                <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4 bg-slate-50 shrink-0">
                  <div className="flex items-center gap-3">
                    <div className="p-2 bg-purple-50 text-purple-600 rounded-lg">
                      <Activity className="h-5 w-5" />
                    </div>
                    <div>
                      <Dialog.Title as="h3" className="text-lg font-bold text-slate-900">
                        {integration ? `Ingestion Audit Stream: ${integration.name}` : "System-Wide Ingestion Audit Stream"}
                      </Dialog.Title>
                      <p className="text-xs text-slate-500">
                        Correlated transaction tracking, external event IDs, deduplication, and transformed payloads.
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

                {/* Filter and Search Bar */}
                <div className="px-6 py-3 bg-slate-50 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 text-xs shrink-0">
                  <div className="flex flex-wrap items-center gap-3 flex-1">
                    {/* Search Input */}
                    <div className="relative min-w-[240px]">
                      <Search className="h-3.5 w-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                      <input
                        type="text"
                        value={searchTerm}
                        onChange={(e) => setSearchTerm(e.target.value)}
                        placeholder="Search Correlation ID, Event ID, Ticket..."
                        className="w-full pl-8 pr-3 py-1.5 border border-slate-300 rounded-lg bg-white text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-brand-500"
                      />
                    </div>

                    {/* Status Dropdown */}
                    <div className="flex items-center gap-1.5 font-semibold text-slate-600">
                      <Filter className="h-3.5 w-3.5 text-slate-500" />
                      <select
                        value={selectedStatus}
                        onChange={(e) => {
                          setSelectedStatus(e.target.value);
                          setPage(1);
                        }}
                        className="px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-brand-500"
                      >
                        <option value="">All Statuses ({total})</option>
                        <option value="success">Success</option>
                        <option value="duplicate_ignored">Deduplicated (Ignored)</option>
                        <option value="updated_existing">Updated Existing Ticket</option>
                        <option value="validation_failed">Validation Failed</option>
                        <option value="error">Server Error</option>
                      </select>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => refetch()}
                    className="flex items-center gap-1 text-xs font-semibold text-brand-600 hover:text-brand-700 self-end sm:self-auto"
                  >
                    <RefreshCw className="h-3.5 w-3.5" /> Refresh Audit Stream
                  </button>
                </div>

                {/* Main Content Split: Logs Table & Inspector */}
                <div className="flex-1 overflow-hidden grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
                  {/* Left: Logs Table */}
                  <div className="lg:col-span-7 overflow-y-auto max-h-[580px]">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 sticky top-0 shadow-xs z-10">
                        <tr>
                          <th className="py-2.5 px-3">Timestamp</th>
                          <th className="py-2.5 px-3">External Event ID</th>
                          <th className="py-2.5 px-3">Correlation ID</th>
                          <th className="py-2.5 px-3">Status</th>
                          <th className="py-2.5 px-3">Latency</th>
                          <th className="py-2.5 px-3">Ticket</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {filteredLogs.length === 0 ? (
                          <tr>
                            <td colSpan={6} className="py-12 text-center text-slate-400">
                              {isLoading ? "Loading audit stream..." : "No matching integration events found."}
                            </td>
                          </tr>
                        ) : (
                          filteredLogs.map((log) => {
                            const isSelected = selectedLog?.id === log.id;
                            const tktNumber = log.ticket_number || log.incident_number;
                            return (
                              <tr
                                key={log.id}
                                onClick={() => setSelectedLog(log)}
                                className={`cursor-pointer transition ${
                                  isSelected ? "bg-brand-50/80 font-medium" : "hover:bg-slate-50"
                                }`}
                              >
                                <td className="py-2.5 px-3 font-mono text-[11px] text-slate-700 whitespace-nowrap">
                                  {new Date(log.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                                </td>
                                <td className="py-2.5 px-3 font-mono text-xs font-semibold text-slate-900">
                                  {log.external_event_id || "—"}
                                </td>
                                <td className="py-2.5 px-3 font-mono text-[11px] text-indigo-700">
                                  {log.correlation_id || "—"}
                                </td>
                                <td className="py-2.5 px-3">
                                  {getStatusBadge(log.status)}
                                </td>
                                <td className="py-2.5 px-3 font-mono text-slate-500 text-[11px]">
                                  {log.execution_time_ms ? `${log.execution_time_ms.toFixed(1)}ms` : log.duration_ms ? `${log.duration_ms.toFixed(1)}ms` : "—"}
                                </td>
                                <td className="py-2.5 px-3">
                                  {tktNumber ? (
                                    <span className="font-mono text-brand-600 font-bold hover:underline">
                                      {tktNumber}
                                    </span>
                                  ) : log.incident_id ? (
                                    <span className="font-mono text-slate-500 text-[11px]">
                                      {log.incident_id.slice(0, 8)}...
                                    </span>
                                  ) : (
                                    <span className="text-slate-400">—</span>
                                  )}
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>

                  {/* Right: Selected Log Inspector */}
                  <div className="lg:col-span-5 p-5 overflow-y-auto max-h-[580px] bg-slate-50 space-y-4">
                    {selectedLog ? (
                      <div className="space-y-4 text-xs">
                        {/* Event Overview Card */}
                        <div className="p-3 bg-white border border-slate-200 rounded-xl space-y-2 shadow-xs">
                          <div className="flex items-center justify-between">
                            <span className="font-mono text-[11px] text-slate-400">
                              Event: {selectedLog.id.slice(0, 13)}...
                            </span>
                            {getStatusBadge(selectedLog.status)}
                          </div>

                          <div className="grid grid-cols-2 gap-2 pt-1 font-mono text-xs">
                            <div>
                              <span className="text-[10px] font-sans text-slate-400 block uppercase">External Event ID</span>
                              <span className="font-bold text-slate-800">{selectedLog.external_event_id || "—"}</span>
                            </div>
                            <div>
                              <span className="text-[10px] font-sans text-slate-400 block uppercase">Correlation ID</span>
                              <span className="font-bold text-indigo-700">{selectedLog.correlation_id || "—"}</span>
                            </div>
                            <div>
                              <span className="text-[10px] font-sans text-slate-400 block uppercase">ITSM Incident</span>
                              <span className="font-bold text-brand-600">
                                {selectedLog.ticket_number || selectedLog.incident_number || selectedLog.incident_id || "None"}
                              </span>
                            </div>
                            <div>
                              <span className="text-[10px] font-sans text-slate-400 block uppercase">Duration</span>
                              <span className="font-bold text-slate-700">
                                {selectedLog.execution_time_ms ? `${selectedLog.execution_time_ms.toFixed(1)}ms` : selectedLog.duration_ms ? `${selectedLog.duration_ms.toFixed(1)}ms` : "—"}
                              </span>
                            </div>
                          </div>
                        </div>

                        {/* Error Notice & Idempotent Retry */}
                        {selectedLog.error_message && (
                          <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl space-y-2 text-rose-800">
                            <div className="flex items-center justify-between">
                              <span className="font-bold text-xs flex items-center gap-1.5 text-rose-900">
                                <AlertTriangle className="h-4 w-4 text-rose-600" />
                                Processing Failure
                              </span>
                              <button
                                type="button"
                                onClick={() => handleRetry(selectedLog.id)}
                                disabled={retryEventMutation.isPending}
                                className="flex items-center gap-1 px-2.5 py-1 bg-rose-600 hover:bg-rose-700 text-white font-bold text-[11px] rounded shadow-xs transition"
                              >
                                <RotateCw className={`h-3 w-3 ${retryEventMutation.isPending ? "animate-spin" : ""}`} />
                                Retry Ingestion
                              </button>
                            </div>
                            <p className="font-mono text-[11px] break-words">
                              {selectedLog.error_message}
                            </p>
                          </div>
                        )}

                        {/* Request Headers */}
                        <div className="border border-slate-200 rounded-xl bg-white overflow-hidden shadow-xs">
                          <div className="px-3 py-1.5 bg-slate-100 border-b border-slate-200 font-semibold text-slate-700 flex justify-between items-center text-[11px]">
                            <span>Sanitized Inbound Headers</span>
                          </div>
                          <pre className="p-2.5 text-[11px] font-mono text-slate-700 overflow-x-auto max-h-24">
                            {JSON.stringify(selectedLog.request_headers, null, 2)}
                          </pre>
                        </div>

                        {/* Raw Inbound Payload */}
                        <div className="border border-slate-200 rounded-xl bg-slate-900 text-slate-100 overflow-hidden shadow-xs">
                          <div className="px-3 py-1.5 bg-slate-800 border-b border-slate-700 font-semibold text-slate-300 flex justify-between items-center text-[11px]">
                            <span>Raw Inbound Source JSON</span>
                            <button
                              type="button"
                              onClick={() => copyJson(selectedLog.raw_payload, false)}
                              className="text-slate-400 hover:text-white flex items-center gap-1 text-[11px]"
                            >
                              {copiedPayload ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                              {copiedPayload ? "Copied" : "Copy"}
                            </button>
                          </div>
                          <pre className="p-3 text-[11px] font-mono text-emerald-400 overflow-x-auto max-h-48">
                            {JSON.stringify(selectedLog.raw_payload, null, 2)}
                          </pre>
                        </div>

                        {/* Transformed Result */}
                        {selectedLog.mapped_result && (
                          <div className="border border-slate-200 rounded-xl bg-slate-900 text-slate-100 overflow-hidden shadow-xs">
                            <div className="px-3 py-1.5 bg-slate-800 border-b border-slate-700 font-semibold text-slate-300 flex justify-between items-center text-[11px]">
                              <span>Transformed ITSM Ticket Payload</span>
                              <button
                                type="button"
                                onClick={() => copyJson(selectedLog.mapped_result, true)}
                                className="text-slate-400 hover:text-white flex items-center gap-1 text-[11px]"
                              >
                                {copiedMapped ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                                {copiedMapped ? "Copied" : "Copy"}
                              </button>
                            </div>
                            <pre className="p-3 text-[11px] font-mono text-cyan-300 overflow-x-auto max-h-48">
                              {JSON.stringify(selectedLog.mapped_result, null, 2)}
                            </pre>
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="py-24 text-center text-slate-400 text-xs">
                        Select an event from the audit stream to inspect its correlation tracking, raw payload, and transformation pipeline.
                      </div>
                    )}
                  </div>
                </div>

                {/* Footer */}
                <div className="flex justify-between items-center border-t border-slate-200 px-6 py-3 bg-slate-50 shrink-0">
                  <span className="text-xs text-slate-500">
                    Showing {filteredLogs.length} of {total} event records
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
