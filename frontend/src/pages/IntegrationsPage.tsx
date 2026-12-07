import { useState } from "react";
import { 
  Webhook, Plus, RefreshCw, Key, Activity, Layers, Play, CheckCircle2, AlertCircle,
  Copy, Check, Edit2, Trash2, ArrowUpRight, ShieldCheck, Filter, Search, Sparkles
} from "lucide-react";
import { 
  type Integration, type IntegrationTemplate,
  useIntegrations, useDeleteIntegration, useCloneIntegration, useTestIntegrationConnection,
  useIntegrationTemplates
} from "../hooks/useIntegrations";
import { IntegrationWizardModal } from "../components/integrations/IntegrationWizardModal";
import { CredentialsManagerModal } from "../components/integrations/CredentialsManagerModal";
import { EventLogViewerModal } from "../components/integrations/EventLogViewerModal";
import { WebhooksManagementTab } from "../components/integrations/WebhooksManagementTab";

export function IntegrationsPage() {
  const [activeTab, setActiveTab] = useState<"connectors" | "webhooks" | "templates" | "logs">("connectors");
  const [searchQuery, setSearchQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState("all");

  const { data: integrationsData, isLoading, refetch } = useIntegrations();
  const { data: templates = [] } = useIntegrationTemplates();
  const deleteMutation = useDeleteIntegration();
  const cloneMutation = useCloneIntegration();
  const testConnectionMutation = useTestIntegrationConnection();

  const integrations = integrationsData?.items || [];

  // Modal States
  const [isWizardOpen, setIsWizardOpen] = useState(false);
  const [editingIntegration, setEditingIntegration] = useState<Integration | null>(null);
  const [managingCredentialsFor, setManagingCredentialsFor] = useState<Integration | null>(null);
  const [viewingLogsFor, setViewingLogsFor] = useState<Integration | null>(null);
  const [isGlobalLogsOpen, setIsGlobalLogsOpen] = useState(false);

  // Ping test result notification
  const [pingStatus, setPingStatus] = useState<{ id: string; success: boolean; message: string } | null>(null);

  const filteredIntegrations = integrations.filter((item) => {
    const itemType = item.integration_type || item.type || "custom";
    const matchesSearch = 
      (item.name || "").toLowerCase().includes(searchQuery.toLowerCase()) ||
      (item.source_name || "").toLowerCase().includes(searchQuery.toLowerCase()) ||
      itemType.toLowerCase().includes(searchQuery.toLowerCase());
    const matchesType = typeFilter === "all" || itemType === typeFilter;
    return matchesSearch && matchesType;
  });

  const handleTestConnection = (integration: Integration) => {
    setPingStatus(null);
    testConnectionMutation.mutate(integration.id, {
      onSuccess: (data) => {
        setPingStatus({
          id: integration.id,
          success: true,
          message: data.message,
        });
      },
      onError: (err: any) => {
        setPingStatus({
          id: integration.id,
          success: false,
          message: err?.response?.data?.detail || err?.message || "Connection check failed.",
        });
      },
    });
  };

  const handleClone = (integration: Integration) => {
    const newName = prompt(`Clone integration "${integration.name}" as:`, `${integration.name} (Copy)`);
    if (newName && newName.trim()) {
      cloneMutation.mutate({ id: integration.id, new_name: newName.trim() });
    }
  };

  const handleDelete = (integration: Integration) => {
    if (confirm(`Are you sure you want to delete integration "${integration.name}"? Active external webhooks using this endpoint will fail.`)) {
      deleteMutation.mutate(integration.id);
    }
  };

  return (
    <div className="space-y-6 w-full pb-16">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <div className="flex items-center gap-2">
            <div className="p-2 bg-brand-50 text-brand-600 rounded-xl">
              <Webhook className="h-6 w-6" />
            </div>
            <div>
              <h1 className="text-[24px] font-semibold text-[#2A262C] tracking-[-0.4px]">
                Integration Platform & Dynamic Webhooks
              </h1>
              <p className="mt-0.5 text-[14px] text-[#69666D]">
                Connect any external application, HRMS, monitoring tool, or CI/CD pipeline purely through data configuration.
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => {
              setEditingIntegration(null);
              setIsWizardOpen(true);
            }}
            className="flex items-center gap-2 px-4 py-2.5 bg-brand-600 hover:bg-brand-700 text-white rounded-xl font-bold text-xs shadow-xs transition"
          >
            <Plus className="h-4 w-4" /> New Inbound Connector
          </button>
        </div>
      </div>

      {/* Navigation Tabs */}
      <div className="flex space-x-2 border-b border-slate-200 overflow-x-auto pb-1">
        <button
          onClick={() => setActiveTab("connectors")}
          className={`flex items-center gap-2 px-4 py-2.5 rounded-lg font-extrabold text-[13px] transition ${
            activeTab === "connectors"
              ? "bg-brand-600 text-white shadow-xs"
              : "bg-white text-slate-600 hover:bg-slate-100 border border-slate-200"
          }`}
        >
          <Layers className="h-4 w-4" /> Inbound Connectors ({integrations.length})
        </button>

        <button
          onClick={() => setActiveTab("webhooks")}
          className={`flex items-center gap-2 px-4 py-2.5 rounded-lg font-extrabold text-[13px] transition ${
            activeTab === "webhooks"
              ? "bg-brand-600 text-white shadow-xs"
              : "bg-white text-slate-600 hover:bg-slate-100 border border-slate-200"
          }`}
        >
          <Webhook className="h-4 w-4" /> Outbound Webhooks
        </button>

        <button
          onClick={() => setActiveTab("templates")}
          className={`flex items-center gap-2 px-4 py-2.5 rounded-lg font-extrabold text-[13px] transition ${
            activeTab === "templates"
              ? "bg-brand-600 text-white shadow-xs"
              : "bg-white text-slate-600 hover:bg-slate-100 border border-slate-200"
          }`}
        >
          <Sparkles className="h-4 w-4" /> Blueprint Catalog ({templates.length})
        </button>

        <button
          onClick={() => setIsGlobalLogsOpen(true)}
          className="flex items-center gap-2 px-4 py-2.5 rounded-lg font-extrabold text-[13px] bg-white text-slate-600 hover:bg-slate-100 border border-slate-200 transition"
        >
          <Activity className="h-4 w-4" /> Ingestion Audit Stream
        </button>
      </div>

      {/* TAB 1: CONNECTORS DIRECTORY */}
      {activeTab === "connectors" && (
        <div className="space-y-4">
          {/* Search & Filter Bar */}
          <div className="flex flex-col sm:flex-row items-center justify-between gap-3 bg-white p-3 rounded-xl border border-slate-200 shadow-xs">
            <div className="relative flex-1 w-full sm:max-w-xs">
              <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search connectors by name or type..."
                className="w-full pl-9 pr-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500 bg-slate-50"
              />
            </div>

            <div className="flex items-center gap-2 w-full sm:w-auto">
              <button
                type="button"
                onClick={() => refetch()}
                className="p-2 border border-slate-200 rounded-lg text-slate-600 hover:bg-slate-50 transition"
                title="Refresh connectors"
              >
                <RefreshCw className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Connectors Table */}
          <div className="border border-slate-200 rounded-xl overflow-hidden bg-white shadow-xs">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                <tr>
                  <th className="py-3 px-4">Connector Name</th>
                  <th className="py-3 px-4">Type</th>
                  <th className="py-3 px-4">Source Label</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">API Keys</th>
                  <th className="py-3 px-4">Defaults</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredIntegrations.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-12 text-center text-slate-400">
                      {isLoading ? "Loading integrations..." : "No inbound connectors found. Click 'New Inbound Connector' to create one."}
                    </td>
                  </tr>
                ) : (
                  filteredIntegrations.map((item) => {
                    const ping = pingStatus?.id === item.id ? pingStatus : null;
                    return (
                      <tr key={item.id} className="hover:bg-slate-50 transition">
                        <td className="py-3.5 px-4">
                          <div className="font-bold text-slate-900 text-sm">{item.name}</div>
                          <div className="text-[11px] text-slate-400 font-mono mt-0.5">
                            ID: {item.id}
                          </div>
                          {ping && (
                            <div className={`text-[10px] font-semibold mt-1 ${ping.success ? "text-emerald-600" : "text-rose-600"}`}>
                              {ping.message}
                            </div>
                          )}
                        </td>
                        <td className="py-3.5 px-4">
                          <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-semibold bg-brand-50 text-brand-700">
                            {(item.integration_type || item.type || "custom").toUpperCase()}
                          </span>
                        </td>
                        <td className="py-3.5 px-4 font-semibold text-slate-800">
                          {item.source_name || item.name}
                        </td>
                        <td className="py-3.5 px-4">
                          <span className={`inline-flex items-center px-2 py-0.5 rounded-lg text-[10px] font-bold ${
                            item.status === "active" ? "bg-emerald-100 text-emerald-800" : "bg-slate-100 text-slate-600"
                          }`}>
                            {(item.status || "active").toUpperCase()}
                          </span>
                        </td>
                        <td className="py-3.5 px-4">
                          <button
                            type="button"
                            onClick={() => setManagingCredentialsFor(item)}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-slate-200 hover:border-brand-500 font-mono text-slate-700 hover:text-brand-600 transition"
                          >
                            <Key className="h-3 w-3 text-indigo-500" />
                            {item.credentials_count} Keys
                          </button>
                        </td>
                        <td className="py-3.5 px-4 text-slate-600">
                          <div><span className="text-[10px] text-slate-400">Ticket:</span> <span className="font-semibold uppercase">{item.default_ticket_type === "service_request" ? "SR" : "INC"}</span></div>
                          {item.default_priority && <div><span className="text-[10px] text-slate-400">Priority:</span> {item.default_priority}</div>}
                        </td>
                        <td className="py-3.5 px-4 text-right">
                          <div className="flex items-center justify-end gap-1">
                            <button
                              type="button"
                              onClick={() => handleTestConnection(item)}
                              className="p-1.5 text-slate-500 hover:text-brand-600 hover:bg-slate-100 rounded-lg transition"
                              title="Test Connector Endpoint Connection"
                            >
                              <Play className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setViewingLogsFor(item)}
                              className="p-1.5 text-slate-500 hover:text-purple-600 hover:bg-slate-100 rounded-lg transition"
                              title="View Ingestion Event Logs"
                            >
                              <Activity className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingIntegration(item);
                                setIsWizardOpen(true);
                              }}
                              className="p-1.5 text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded-lg transition"
                              title="Edit Mapping & Connector Config"
                            >
                              <Edit2 className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleClone(item)}
                              className="p-1.5 text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded-lg transition"
                              title="Clone Connector"
                            >
                              <Copy className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDelete(item)}
                              className="p-1.5 text-rose-500 hover:text-rose-700 hover:bg-rose-50 rounded-lg transition"
                              title="Delete Connector"
                            >
                              <Trash2 className="h-4 w-4" />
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
        </div>
      )}

      {/* TAB 2: OUTBOUND WEBHOOKS */}
      {activeTab === "webhooks" && (
        <WebhooksManagementTab />
      )}

      {/* TAB 3: BLUEPRINT TEMPLATES CATALOG */}
      {activeTab === "templates" && (
        <div className="space-y-4">
          <div>
            <h3 className="text-base font-bold text-slate-900">
              Pre-Configured Integration Blueprints
            </h3>
            <p className="text-xs text-slate-500">
              Instantly deploy zero-code connectors for industry standard systems with pre-built data mappings, sample payloads, and idempotency rules.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {templates.map((tpl) => (
              <div
                key={tpl.id}
                className="p-5 border border-slate-200 rounded-2xl bg-white shadow-xs hover:border-brand-500 hover:shadow-md transition flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-center justify-between mb-3">
                    <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-bold bg-brand-50 text-brand-700">
                      {(tpl.integration_type || tpl.type || "custom").toUpperCase()}
                    </span>
                    <span className="text-[10px] text-slate-400">System Blueprint</span>
                  </div>
                  <h4 className="font-bold text-slate-900 text-sm">{tpl.name}</h4>
                  <p className="text-xs text-slate-500 mt-1 line-clamp-3 leading-relaxed">
                    {tpl.description}
                  </p>
                </div>

                <div className="mt-5 pt-3 border-t border-slate-100 flex items-center justify-between">
                  <span className="text-[11px] text-slate-500">
                    Default: <strong>{tpl.default_category || "General"}</strong>
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingIntegration(null);
                      setIsWizardOpen(true);
                    }}
                    className="flex items-center gap-1 text-xs font-bold text-brand-600 hover:text-brand-700"
                  >
                    Deploy Blueprint <ArrowUpRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* MODALS */}
      <IntegrationWizardModal
        isOpen={isWizardOpen}
        onClose={() => {
          setIsWizardOpen(false);
          setEditingIntegration(null);
        }}
        integrationToEdit={editingIntegration}
      />

      <CredentialsManagerModal
        isOpen={!!managingCredentialsFor}
        onClose={() => setManagingCredentialsFor(null)}
        integration={managingCredentialsFor}
      />

      <EventLogViewerModal
        isOpen={!!viewingLogsFor || isGlobalLogsOpen}
        onClose={() => {
          setViewingLogsFor(null);
          setIsGlobalLogsOpen(false);
        }}
        integration={viewingLogsFor}
      />
    </div>
  );
}
