import { useState, useEffect } from "react";
import { Dialog, Transition } from "@headlessui/react";
import { Fragment } from "react";
import { 
  X, Check, AlertCircle, Play, Sparkles, Layers, Sliders, Database, ArrowRight, ArrowLeft,
  FileCode, CheckCircle2, Copy, RefreshCw, Eye, ShieldCheck, Box, HelpCircle
} from "lucide-react";
import { 
  type Integration, type IntegrationTemplate, type MappingConfig, type DedupeConfig,
  useCreateIntegration, useUpdateIntegration, useSimulateMapping, useIntegrationTemplates
} from "../../hooks/useIntegrations";

interface IntegrationWizardModalProps {
  isOpen: boolean;
  onClose: () => void;
  integrationToEdit?: Integration | null;
  onSuccess?: (integration: Integration) => void;
}

const DEFAULT_MAPPING: MappingConfig = {
  title: "{{event.summary}}",
  description: "{{event.details}}",
  priority: {
    path: "event.severity",
    default: "P3 - Moderate",
    value_map: {
      "CRITICAL": "P1 - Critical",
      "HIGH": "P2 - High",
      "MEDIUM": "P3 - Moderate",
      "LOW": "P4 - Low"
    }
  },
  category: "General Support",
  ticket_type: "incident",
  external_reference_id: "{{event.id}}"
};

const DEFAULT_DEDUPE: DedupeConfig = {
  enabled: true,
  key_path: "event.id",
  action: "comment_or_ignore",
  window_minutes: 1440
};

const SAMPLE_FALLBACK_JSON = {
  event: {
    id: "EVT-100294",
    summary: "Production Service Degradation in US-East",
    details: "High memory utilization (>95%) detected on cluster node-4",
    severity: "HIGH",
    host: "worker-04.us-east.prod",
    service: "payment-gateway"
  }
};

export function IntegrationWizardModal({
  isOpen,
  onClose,
  integrationToEdit,
  onSuccess
}: IntegrationWizardModalProps) {
  const { data: templates = [] } = useIntegrationTemplates();
  const createMutation = useCreateIntegration();
  const updateMutation = useUpdateIntegration();
  const simulateMutation = useSimulateMapping();

  const [step, setStep] = useState<1 | 2 | 3 | 4>(integrationToEdit ? 2 : 1);
  const [selectedTemplate, setSelectedTemplate] = useState<IntegrationTemplate | null>(null);

  // Form Fields
  const [name, setName] = useState("");
  const [type, setType] = useState("generic");
  const [description, setDescription] = useState("");
  const [status, setStatus] = useState<"active" | "inactive" | "draft">("active");
  const [sourceName, setSourceName] = useState("");
  const [defaultTicketType, setDefaultTicketType] = useState<"incident" | "service_request">("incident");

  // Mapping & Dedupe State
  const [mappingJsonStr, setMappingJsonStr] = useState(JSON.stringify(DEFAULT_MAPPING, null, 2));
  const [samplePayloadStr, setSamplePayloadStr] = useState(JSON.stringify(SAMPLE_FALLBACK_JSON, null, 2));
  const [dedupeConfig, setDedupeConfig] = useState<DedupeConfig>(DEFAULT_DEDUPE);

  // Simulation Feedback
  const [simulationResult, setSimulationResult] = useState<any>(null);
  const [simulationError, setSimulationError] = useState<string | null>(null);
  const [isSimulating, setIsSimulating] = useState(false);
  const [jsonSyntaxError, setJsonSyntaxError] = useState<string | null>(null);

  // Sync state if editing existing integration
  useEffect(() => {
    if (integrationToEdit) {
      setName(integrationToEdit.name || "");
      setType(integrationToEdit.integration_type || integrationToEdit.type || "custom");
      setDescription(integrationToEdit.description || "");
      setStatus(integrationToEdit.status || "active");
      setSourceName(integrationToEdit.source_name || "");
      setDefaultTicketType(integrationToEdit.default_ticket_type || "incident");
      setMappingJsonStr(JSON.stringify(integrationToEdit.mapping_config || DEFAULT_MAPPING, null, 2));
      setDedupeConfig(integrationToEdit.dedupe_config || DEFAULT_DEDUPE);
      setStep(2);
    } else {
      resetForm();
    }
  }, [integrationToEdit, isOpen]);

  const resetForm = () => {
    setStep(1);
    setSelectedTemplate(null);
    setName("");
    setType("generic");
    setDescription("");
    setStatus("active");
    setSourceName("");
    setDefaultTicketType("incident");
    setMappingJsonStr(JSON.stringify(DEFAULT_MAPPING, null, 2));
    setSamplePayloadStr(JSON.stringify(SAMPLE_FALLBACK_JSON, null, 2));
    setDedupeConfig(DEFAULT_DEDUPE);
    setSimulationResult(null);
    setSimulationError(null);
    setJsonSyntaxError(null);
  };

  const handleSelectTemplate = (template: IntegrationTemplate | null) => {
    setSelectedTemplate(template);
    if (template) {
      setName(template.name || "");
      setType(template.integration_type || template.type || "custom");
      setDescription(template.description || "");
      setSourceName(template.source_name || template.name || "");
      setDefaultTicketType(template.default_ticket_type || "incident");
      const mapping = template.default_mapping_config || template.mapping_config || DEFAULT_MAPPING;
      setMappingJsonStr(JSON.stringify(mapping, null, 2));
      setSamplePayloadStr(JSON.stringify(template.sample_payload || SAMPLE_FALLBACK_JSON, null, 2));
      const dedupe = template.default_dedupe_config || template.dedupe_config || DEFAULT_DEDUPE;
      setDedupeConfig(dedupe);
    } else {
      // Blank custom template
      setName("");
      setType("custom");
      setSourceName("Custom API System");
      setMappingJsonStr(JSON.stringify(DEFAULT_MAPPING, null, 2));
      setSamplePayloadStr(JSON.stringify(SAMPLE_FALLBACK_JSON, null, 2));
      setDedupeConfig(DEFAULT_DEDUPE);
    }
    setStep(2);
  };

  const runSimulation = async () => {
    setJsonSyntaxError(null);
    setSimulationError(null);

    let parsedPayload: any;
    let parsedMapping: any;

    try {
      parsedPayload = JSON.parse(samplePayloadStr);
    } catch (e: any) {
      setJsonSyntaxError(`Sample Source JSON Syntax Error: ${e.message}`);
      return;
    }

    try {
      parsedMapping = JSON.parse(mappingJsonStr);
    } catch (e: any) {
      setJsonSyntaxError(`Mapping Config JSON Syntax Error: ${e.message}`);
      return;
    }

    setIsSimulating(true);
    simulateMutation.mutate(
      {
        source_payload: parsedPayload,
        mapping_config: parsedMapping,
        default_ticket_type: defaultTicketType,
        source_name: sourceName || name,
      },
      {
        onSuccess: (data) => {
          setIsSimulating(false);
          setSimulationResult(data);
        },
        onError: (err: any) => {
          setIsSimulating(false);
          setSimulationError(err?.response?.data?.detail || err?.message || "Simulation failed.");
        },
      }
    );
  };

  const handleSave = () => {
    let parsedMapping: any;
    try {
      parsedMapping = JSON.parse(mappingJsonStr);
    } catch (e: any) {
      setJsonSyntaxError(`Mapping Config JSON is invalid: ${e.message}`);
      return;
    }

    const payload = {
      name: name.trim(),
      type: type.trim(),
      integration_type: type.trim(),
      description: description.trim() || undefined,
      status,
      source_name: sourceName.trim() || name.trim(),
      default_ticket_type: defaultTicketType,
      scopes: ["incidents:create", "incidents:read", "incidents:update"],
      mapping_config: parsedMapping,
      dedupe_config: dedupeConfig,
    };

    if (integrationToEdit) {
      updateMutation.mutate(
        { id: integrationToEdit.id, updates: payload },
        {
          onSuccess: (updated) => {
            if (onSuccess) onSuccess(updated);
            onClose();
          },
        }
      );
    } else {
      createMutation.mutate(payload, {
        onSuccess: (created) => {
          if (onSuccess) onSuccess(created);
          onClose();
        },
      });
    }
  };

  const isSaving = createMutation.isPending || updateMutation.isPending;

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
              <Dialog.Panel className="w-full max-w-5xl transform overflow-hidden rounded-2xl bg-white text-left align-middle shadow-2xl transition-all border border-slate-200">
                {/* Header */}
                <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4 bg-slate-50">
                  <div className="flex items-center gap-3">
                    <div className="p-2 bg-brand-50 text-brand-600 rounded-lg">
                      <Sparkles className="h-5 w-5" />
                    </div>
                    <div>
                      <Dialog.Title as="h3" className="text-lg font-bold text-slate-900">
                        {integrationToEdit ? "Edit Integration Platform Connector" : "Create Dynamic Integration Connector"}
                      </Dialog.Title>
                      <p className="text-xs text-slate-500">
                        Zero-code external ingestion, sandboxed dynamic field mapping, deduplication & real-time simulation.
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

                {/* Progress Stepper */}
                <div className="flex items-center justify-between px-8 py-3 bg-white border-b border-slate-200">
                  <div className="flex items-center gap-2">
                    <span className={`flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold ${
                      step === 1 ? "bg-brand-600 text-white" : step > 1 ? "bg-emerald-500 text-white" : "bg-slate-200 text-slate-600"
                    }`}>
                      {step > 1 ? <Check className="h-4 w-4" /> : "1"}
                    </span>
                    <span className={`text-xs font-semibold ${step === 1 ? "text-brand-600" : "text-slate-600"}`}>
                      Select Template
                    </span>
                  </div>
                  <div className="h-0.5 w-12 bg-slate-200" />
                  <div className="flex items-center gap-2">
                    <span className={`flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold ${
                      step === 2 ? "bg-brand-600 text-white" : step > 2 ? "bg-emerald-500 text-white" : "bg-slate-200 text-slate-600"
                    }`}>
                      {step > 2 ? <Check className="h-4 w-4" /> : "2"}
                    </span>
                    <span className={`text-xs font-semibold ${step === 2 ? "text-brand-600" : "text-slate-600"}`}>
                      Connector Details
                    </span>
                  </div>
                  <div className="h-0.5 w-12 bg-slate-200" />
                  <div className="flex items-center gap-2">
                    <span className={`flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold ${
                      step === 3 ? "bg-brand-600 text-white" : step > 3 ? "bg-emerald-500 text-white" : "bg-slate-200 text-slate-600"
                    }`}>
                      {step > 3 ? <Check className="h-4 w-4" /> : "3"}
                    </span>
                    <span className={`text-xs font-semibold ${step === 3 ? "text-brand-600" : "text-slate-600"}`}>
                      Visual Mapping & Preview
                    </span>
                  </div>
                  <div className="h-0.5 w-12 bg-slate-200" />
                  <div className="flex items-center gap-2">
                    <span className={`flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold ${
                      step === 4 ? "bg-brand-600 text-white" : "bg-slate-200 text-slate-600"
                    }`}>
                      4
                    </span>
                    <span className={`text-xs font-semibold ${step === 4 ? "text-brand-600" : "text-slate-600"}`}>
                      Deduplication & Review
                    </span>
                  </div>
                </div>

                {/* Body Content */}
                <div className="p-6 max-h-[70vh] overflow-y-auto">
                  {/* STEP 1: TEMPLATE BLUEPRINT PICKER */}
                  {step === 1 && (
                    <div className="space-y-4">
                      <div>
                        <h4 className="text-sm font-bold text-slate-900">Choose a Pre-Configured Blueprint or Start Blank</h4>
                        <p className="text-xs text-slate-500">
                          Pre-built blueprints come with ready-made JSONPath mappings, value transformations, and sample payloads.
                        </p>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 pt-2">
                        {templates.map((tpl) => (
                          <div
                            key={tpl.id}
                            onClick={() => handleSelectTemplate(tpl)}
                            className="group p-4 border border-slate-200 rounded-xl hover:border-brand-500 hover:shadow-md cursor-pointer transition bg-white flex flex-col justify-between"
                          >
                            <div>
                              <div className="flex items-center justify-between mb-2">
                                <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-semibold bg-brand-50 text-brand-700">
                                  {(tpl.integration_type || tpl.type || "custom").toUpperCase()}
                                </span>
                                <span className="text-[10px] text-slate-400">Blueprint</span>
                              </div>
                              <h5 className="font-bold text-sm text-slate-900 group-hover:text-brand-600 transition">
                                {tpl.name}
                              </h5>
                              <p className="text-xs text-slate-500 mt-1 line-clamp-2">
                                {tpl.description}
                              </p>
                            </div>
                            <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
                              <span>Default: {tpl.default_category || "General"}</span>
                              <span className="text-brand-600 font-semibold group-hover:translate-x-1 transition flex items-center gap-1">
                                Select <ArrowRight className="h-3 w-3" />
                              </span>
                            </div>
                          </div>
                        ))}

                        {/* Blank custom option */}
                        <div
                          onClick={() => handleSelectTemplate(null)}
                          className="group p-4 border border-dashed border-slate-300 rounded-xl hover:border-brand-500 hover:bg-brand-50/20 cursor-pointer transition bg-slate-50 flex flex-col justify-between"
                        >
                          <div>
                            <div className="flex items-center justify-between mb-2">
                              <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-semibold bg-slate-200 text-slate-700">
                                CUSTOM
                              </span>
                            </div>
                            <h5 className="font-bold text-sm text-slate-900 group-hover:text-brand-600 transition">
                              Blank Integration
                            </h5>
                            <p className="text-xs text-slate-500 mt-1">
                              Start from scratch with clean configuration for any custom proprietary internal system or webhook.
                            </p>
                          </div>
                          <div className="mt-4 pt-3 border-t border-slate-200/50 flex items-center justify-between text-xs text-brand-600 font-semibold">
                            <span>Configure Blank</span>
                            <ArrowRight className="h-3 w-3 group-hover:translate-x-1 transition" />
                          </div>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* STEP 2: CONNECTOR DETAILS */}
                  {step === 2 && (
                    <div className="space-y-4">
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div>
                          <label className="block text-xs font-bold text-slate-700 mb-1">
                            Integration Connector Name <span className="text-rose-500">*</span>
                          </label>
                          <input
                            type="text"
                            value={name}
                            onChange={(e) => setName(e.target.value)}
                            placeholder="e.g. Workday HRMS Onboarding, Datadog Prod Alerts"
                            className="w-full text-xs px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500"
                            required
                          />
                        </div>

                        <div>
                          <label className="block text-xs font-bold text-slate-700 mb-1">
                            Connector Type Key <span className="text-rose-500">*</span>
                          </label>
                          <input
                            type="text"
                            value={type}
                            onChange={(e) => setType(e.target.value)}
                            placeholder="e.g. hrms, monitoring, cicd, custom"
                            className="w-full text-xs px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500"
                            required
                          />
                        </div>

                        <div>
                          <label className="block text-xs font-bold text-slate-700 mb-1">
                            External Source Display Name <span className="text-rose-500">*</span>
                          </label>
                          <input
                            type="text"
                            value={sourceName}
                            onChange={(e) => setSourceName(e.target.value)}
                            placeholder="e.g. Workday HRMS, Datadog APM"
                            className="w-full text-xs px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500"
                            required
                          />
                          <p className="text-[10px] text-slate-400 mt-1">
                            This value is stored as the ticket's "source" attribute.
                          </p>
                        </div>

                        <div>
                          <label className="block text-xs font-bold text-slate-700 mb-1">
                            Connector Operational Status
                          </label>
                          <select
                            value={status}
                            onChange={(e: any) => setStatus(e.target.value)}
                            className="w-full text-xs px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500"
                          >
                            <option value="active">Active (Ingesting Events)</option>
                            <option value="inactive">Inactive (Rejecting Ingest)</option>
                            <option value="draft">Draft (Testing Only)</option>
                          </select>
                        </div>

                        <div className="md:col-span-2">
                          <label className="block text-xs font-bold text-slate-700 mb-1">
                            Default Ticket Type
                          </label>
                          <select
                            value={defaultTicketType}
                            onChange={(e: any) => setDefaultTicketType(e.target.value)}
                            className="w-full text-xs px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500"
                          >
                            <option value="incident">Incident Ticket (INC)</option>
                            <option value="service_request">Service Request Ticket (SR)</option>
                          </select>
                        </div>

                        <div className="md:col-span-2">
                          <label className="block text-xs font-bold text-slate-700 mb-1">
                            Connector Description
                          </label>
                          <textarea
                            value={description}
                            onChange={(e) => setDescription(e.target.value)}
                            rows={2}
                            placeholder="Briefly describe what external service or webhook this integration manages..."
                            className="w-full text-xs px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500"
                          />
                        </div>
                      </div>
                    </div>
                  )}

                  {/* STEP 3: VISUAL MAPPING EDITOR & LIVE SIMULATION PREVIEW */}
                  {step === 3 && (
                    <div className="space-y-4">
                      <div className="flex items-center justify-between">
                        <div>
                          <h4 className="text-sm font-bold text-slate-900">
                            Dynamic Mapping Rules & Real-Time Simulation
                          </h4>
                          <p className="text-xs text-slate-500">
                            Configure JSONPath extractors, string templates (<code className="text-brand-600">{"{{path}}"}</code>), and translation maps. Run simulation on the fly.
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={runSimulation}
                          disabled={isSimulating}
                          className="flex items-center gap-1.5 px-3 py-1.5 bg-brand-600 hover:bg-brand-700 text-white font-bold text-xs rounded-lg shadow-xs transition"
                        >
                          <Play className={`h-3.5 w-3.5 ${isSimulating ? "animate-spin" : ""}`} />
                          {isSimulating ? "Simulating..." : "Run Live Simulation"}
                        </button>
                      </div>

                      {jsonSyntaxError && (
                        <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-700 flex items-center gap-2">
                          <AlertCircle className="h-4 w-4 shrink-0 text-rose-500" />
                          <span>{jsonSyntaxError}</span>
                        </div>
                      )}

                      {simulationError && (
                        <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-700 flex items-center gap-2">
                          <AlertCircle className="h-4 w-4 shrink-0 text-amber-500" />
                          <span>Simulation Error: {simulationError}</span>
                        </div>
                      )}

                      {/* Split Editor Panes */}
                      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                        {/* Left: Sample Source JSON */}
                        <div className="border border-slate-200 rounded-xl overflow-hidden bg-slate-900 text-slate-100 flex flex-col h-[380px]">
                          <div className="px-3 py-2 bg-slate-800 border-b border-slate-700 flex items-center justify-between text-xs font-mono text-slate-300">
                            <span className="flex items-center gap-1.5">
                              <FileCode className="h-3.5 w-3.5 text-brand-400" />
                              Sample Inbound JSON Payload
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                try {
                                  setSamplePayloadStr(JSON.stringify(JSON.parse(samplePayloadStr), null, 2));
                                } catch {}
                              }}
                              className="text-[10px] text-slate-400 hover:text-white"
                            >
                              Format JSON
                            </button>
                          </div>
                          <textarea
                            value={samplePayloadStr}
                            onChange={(e) => setSamplePayloadStr(e.target.value)}
                            className="flex-1 w-full bg-slate-900 text-emerald-400 font-mono text-xs p-3 focus:outline-none resize-none leading-relaxed"
                            spellCheck={false}
                          />
                        </div>

                        {/* Right: Mapping Config JSON */}
                        <div className="border border-slate-200 rounded-xl overflow-hidden bg-slate-900 text-slate-100 flex flex-col h-[380px]">
                          <div className="px-3 py-2 bg-slate-800 border-b border-slate-700 flex items-center justify-between text-xs font-mono text-slate-300">
                            <span className="flex items-center gap-1.5">
                              <Sliders className="h-3.5 w-3.5 text-indigo-400" />
                              Mapping Rules Configuration (JSON)
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                try {
                                  setMappingJsonStr(JSON.stringify(JSON.parse(mappingJsonStr), null, 2));
                                } catch {}
                              }}
                              className="text-[10px] text-slate-400 hover:text-white"
                            >
                              Format JSON
                            </button>
                          </div>
                          <textarea
                            value={mappingJsonStr}
                            onChange={(e) => setMappingJsonStr(e.target.value)}
                            className="flex-1 w-full bg-slate-900 text-cyan-300 font-mono text-xs p-3 focus:outline-none resize-none leading-relaxed"
                            spellCheck={false}
                          />
                        </div>
                      </div>

                      {/* Live Simulation Result Preview Card */}
                      <div className="border border-slate-200 rounded-xl bg-slate-50 p-4">
                        <div className="flex items-center justify-between mb-3">
                          <div className="flex items-center gap-2">
                            <Eye className="h-4 w-4 text-brand-600" />
                            <h5 className="text-xs font-bold text-slate-900">
                              Live Mapped Incident Preview
                            </h5>
                            {simulationResult && (
                              <span className={`inline-flex items-center px-2 py-0.5 rounded-lg text-[10px] font-bold ${
                                simulationResult.valid ? "bg-emerald-100 text-emerald-800" : "bg-rose-100 text-rose-800"
                              }`}>
                                {simulationResult.valid ? "✓ Valid Mapping" : "✕ Validation Failed"}
                              </span>
                            )}
                          </div>
                          {simulationResult && (
                            <span className="text-[11px] text-slate-400 font-mono">
                              Transformed in {simulationResult.duration_ms}ms
                            </span>
                          )}
                        </div>

                        {simulationResult?.mapped_incident ? (
                          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 bg-white p-3 rounded-lg border border-slate-200 text-xs">
                            <div className="md:col-span-3">
                              <span className="text-[10px] text-slate-400 uppercase font-semibold">Title:</span>
                              <p className="font-bold text-slate-900 text-sm mt-0.5">
                                {simulationResult.mapped_incident.title || "—"}
                              </p>
                            </div>

                            <div>
                              <span className="text-[10px] text-slate-400 uppercase font-semibold">Priority:</span>
                              <p className="font-semibold text-slate-800 mt-0.5">
                                {simulationResult.mapped_incident.priority || "—"}
                              </p>
                            </div>

                            <div>
                              <span className="text-[10px] text-slate-400 uppercase font-semibold">Category / Subcategory:</span>
                              <p className="font-semibold text-slate-800 mt-0.5">
                                {simulationResult.mapped_incident.category || "—"} {simulationResult.mapped_incident.subcategory ? `› ${simulationResult.mapped_incident.subcategory}` : ""}
                              </p>
                            </div>

                            <div>
                              <span className="text-[10px] text-slate-400 uppercase font-semibold">Ticket Type:</span>
                              <p className="font-semibold text-slate-800 mt-0.5 uppercase">
                                {simulationResult.mapped_incident.ticket_type || "incident"}
                              </p>
                            </div>

                            <div className="md:col-span-3">
                              <span className="text-[10px] text-slate-400 uppercase font-semibold">Description:</span>
                              <p className="text-slate-700 whitespace-pre-wrap mt-0.5 text-xs bg-slate-50 p-2 rounded border border-slate-100 font-mono">
                                {simulationResult.mapped_incident.description || "—"}
                              </p>
                            </div>

                            {simulationResult.mapped_incident.external_reference_id && (
                              <div>
                                <span className="text-[10px] text-slate-400 uppercase font-semibold">External Reference:</span>
                                <p className="font-mono text-slate-800 mt-0.5">
                                  {simulationResult.mapped_incident.external_reference_id}
                                </p>
                              </div>
                            )}

                            {simulationResult.mapped_incident.custom_fields && Object.keys(simulationResult.mapped_incident.custom_fields).length > 0 && (
                              <div className="md:col-span-2">
                                <span className="text-[10px] text-slate-400 uppercase font-semibold">Mapped Custom Fields:</span>
                                <pre className="text-[11px] text-slate-700 font-mono bg-slate-50 p-2 rounded border border-slate-100 mt-0.5">
                                  {JSON.stringify(simulationResult.mapped_incident.custom_fields, null, 2)}
                                </pre>
                              </div>
                            )}
                          </div>
                        ) : (
                          <div className="py-8 text-center text-xs text-slate-400">
                            Click <strong>"Run Live Simulation"</strong> above to test your dynamic mappings against the sample payload.
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {/* STEP 4: DEDUPLICATION & REVIEW */}
                  {step === 4 && (
                    <div className="space-y-4">
                      <div>
                        <h4 className="text-sm font-bold text-slate-900">
                          Idempotency & Deduplication Engine
                        </h4>
                        <p className="text-xs text-slate-500">
                          Prevent ticket flood when external monitors, retries, or webhooks send duplicate alerts.
                        </p>
                      </div>

                      <div className="p-4 border border-slate-200 rounded-xl bg-slate-50 space-y-3">
                        <div className="flex items-center justify-between">
                          <label className="flex items-center gap-2 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={dedupeConfig.enabled}
                              onChange={(e) => setDedupeConfig({ ...dedupeConfig, enabled: e.target.checked })}
                              className="rounded border-slate-300 text-brand-600 focus:ring-brand-500 h-4 w-4"
                            />
                            <span className="text-xs font-bold text-slate-800">
                              Enable Automated Inbound Deduplication
                            </span>
                          </label>
                          <span className="text-[11px] text-slate-400 font-mono">
                            Idempotency Key
                          </span>
                        </div>

                        {dedupeConfig.enabled && (
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
                            <div>
                              <label className="block text-xs font-bold text-slate-700 mb-1">
                                Dedupe Key JSONPath / Header
                              </label>
                              <input
                                type="text"
                                value={dedupeConfig.key_path}
                                onChange={(e) => setDedupeConfig({ ...dedupeConfig, key_path: e.target.value })}
                                placeholder="e.g. event.id, alert.fingerprint, headers.X-Idempotency-Key"
                                className="w-full text-xs px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500"
                              />
                            </div>

                            <div>
                              <label className="block text-xs font-bold text-slate-700 mb-1">
                                Action on Duplicate Event
                              </label>
                              <select
                                value={dedupeConfig.action}
                                onChange={(e: any) => setDedupeConfig({ ...dedupeConfig, action: e.target.value })}
                                className="w-full text-xs px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500"
                              >
                                <option value="comment_or_ignore">
                                  Append Work Note to Existing Ticket (Recommended)
                                </option>
                                <option value="ignore">
                                  Ignore Completely (Return Existing Ticket Unchanged)
                                </option>
                                <option value="update">
                                  Update Existing Ticket Fields (Priority, Description)
                                </option>
                              </select>
                            </div>

                            <div>
                              <label className="block text-xs font-bold text-slate-700 mb-1">
                                Dedupe Time Window (Minutes)
                              </label>
                              <input
                                type="number"
                                min={5}
                                max={10080}
                                value={dedupeConfig.window_minutes || 1440}
                                onChange={(e) => setDedupeConfig({ ...dedupeConfig, window_minutes: Number(e.target.value) })}
                                className="w-full text-xs px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500"
                              />
                              <p className="text-[10px] text-slate-400 mt-1">
                                1440 mins = 24 hours. Events with same key within this window will not duplicate.
                              </p>
                            </div>
                          </div>
                        )}
                      </div>

                      {/* Summary Review Card */}
                      <div className="border border-slate-200 rounded-xl p-4 bg-white space-y-3">
                        <h5 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                          Configuration Review
                        </h5>
                        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
                          <div>
                            <span className="text-[10px] text-slate-400 uppercase font-semibold">Name:</span>
                            <p className="font-semibold text-slate-800">{name || "Untitled"}</p>
                          </div>
                          <div>
                            <span className="text-[10px] text-slate-400 uppercase font-semibold">Type:</span>
                            <p className="font-semibold text-slate-800">{type}</p>
                          </div>
                          <div>
                            <span className="text-[10px] text-slate-400 uppercase font-semibold">Source Label:</span>
                            <p className="font-semibold text-slate-800">{sourceName || name}</p>
                          </div>
                          <div>
                            <span className="text-[10px] text-slate-400 uppercase font-semibold">Status:</span>
                            <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-100 text-emerald-800">
                              {(status || "active").toUpperCase()}
                            </span>
                          </div>
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                {/* Footer Controls */}
                <div className="flex items-center justify-between border-t border-slate-200 px-6 py-4 bg-slate-50">
                  <div>
                    {step > 1 && (
                      <button
                        type="button"
                        onClick={() => setStep((s) => (s - 1) as any)}
                        className="flex items-center gap-1.5 px-4 py-2 border border-slate-300 rounded-lg text-xs font-bold text-slate-700 hover:bg-slate-100 transition"
                      >
                        <ArrowLeft className="h-3.5 w-3.5" /> Back
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={onClose}
                      className="px-4 py-2 border border-slate-300 rounded-lg text-xs font-bold text-slate-700 hover:bg-slate-100 transition"
                    >
                      Cancel
                    </button>

                    {step < 4 ? (
                      <button
                        type="button"
                        onClick={() => {
                          if (step === 2 && !name.trim()) {
                            alert("Please provide an Integration Connector Name.");
                            return;
                          }
                          setStep((s) => (s + 1) as any);
                        }}
                        className="flex items-center gap-1.5 px-4 py-2 bg-brand-600 hover:bg-brand-700 text-white rounded-lg text-xs font-bold shadow-xs transition"
                      >
                        Continue <ArrowRight className="h-3.5 w-3.5" />
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={handleSave}
                        disabled={isSaving}
                        className="flex items-center gap-1.5 px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold shadow-xs transition disabled:opacity-50"
                      >
                        <CheckCircle2 className="h-4 w-4" />
                        {isSaving ? "Saving Connector..." : integrationToEdit ? "Update Connector" : "Create & Activate Connector"}
                      </button>
                    )}
                  </div>
                </div>
              </Dialog.Panel>
            </Transition.Child>
          </div>
        </div>
      </Dialog>
    </Transition>
  );
}
