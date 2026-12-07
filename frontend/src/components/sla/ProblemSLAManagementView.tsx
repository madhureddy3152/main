import React, { useState, useMemo } from "react";
import {
  Clock,
  Plus,
  Edit2,
  Trash2,
  CheckCircle2,
  AlertTriangle,
  Building2,
  Layers,
  Globe,
  Calendar,
  X,
  Search,
  Check,
  PauseCircle,
  ShieldCheck,
  AlertCircle
} from "lucide-react";
import {
  useProblemSLAPolicies,
  useCreateProblemSLAPolicy,
  useUpdateProblemSLAPolicy,
  useToggleProblemSLAPolicyActive,
  useDeleteProblemSLAPolicy,
  type ProblemSLAPolicy,
  type ProblemSLAPolicyCreate,
} from "../../hooks/useProblemSLA";
import { useCustomers } from "../../hooks/useCustomers";
import { useAuthStore } from "../../store/authStore";

const ALL_DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

const TIMEZONE_OPTIONS = [
  "IST (+5:30)",
  "UTC (+0:00)",
  "EST (-5:00)",
  "EDT (-4:00)",
  "CST (-6:00)",
  "PST (-8:00)",
  "PDT (-7:00)",
  "GMT (+0:00)",
  "BST (+1:00)",
  "SGT (+8:00)",
  "AEST (+10:00)"
];

const DEFAULT_PAUSE_REASONS = [
  "Awaiting Vendor / Third-Party RCA",
  "Awaiting Customer Maintenance Window",
  "Awaiting Hardware Replacement / Dispatch",
  "Awaiting Software Vendor Patch",
  "Under Extended Post-Fix Monitoring",
  "Dependency on Scheduled Change Request"
];

function formatMinutesDisplay(mins: number): string {
  if (!mins || mins <= 0) return "—";
  if (mins < 60) return `${mins}m`;
  const hours = mins / 60;
  if (hours < 24) {
    return Number.isInteger(hours) ? `${hours}h` : `${hours.toFixed(1)}h`;
  }
  const days = hours / 24;
  return Number.isInteger(days) ? `${days}d` : `${days.toFixed(1)}d (${hours}h)`;
}

export function ProblemSLAManagementView() {
  const user = useAuthStore((s) => s.user);
  const isCustomerScope = !!user?.customer_id;

  const { data: customers } = useCustomers();
  const [selectedScope, setSelectedScope] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState("");

  const effectiveCustomerId = isCustomerScope
    ? user?.customer_id
    : selectedScope !== "all" && selectedScope !== "msp_internal"
    ? selectedScope
    : selectedScope === "msp_internal"
    ? "msp_internal"
    : undefined;

  const { data: policies = [], isLoading } = useProblemSLAPolicies(effectiveCustomerId);

  const createPolicyMutation = useCreateProblemSLAPolicy();
  const updatePolicyMutation = useUpdateProblemSLAPolicy();
  const toggleActiveMutation = useToggleProblemSLAPolicyActive();
  const deletePolicyMutation = useDeleteProblemSLAPolicy();

  // Modal State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingPolicy, setEditingPolicy] = useState<ProblemSLAPolicy | null>(null);
  const [modalTab, setModalTab] = useState<"basics" | "targets" | "schedule" | "governance">("basics");

  // Form State
  const [formName, setFormName] = useState("");
  const [formDesc, setFormDesc] = useState("");
  const [formScopeType, setFormScopeType] = useState<"internal" | "customer">("internal");
  const [formCustomerId, setFormCustomerId] = useState<string>("");
  const [formIsDefault, setFormIsDefault] = useState(false);

  // Targets (in hours or days for user convenience)
  // P1
  const [p1AssessHours, setP1AssessHours] = useState<number | "">(2);
  const [p1RcaHours, setP1RcaHours] = useState<number | "">(8);
  const [p1ResHours, setP1ResHours] = useState<number | "">(24);
  // P2
  const [p2AssessHours, setP2AssessHours] = useState<number | "">(4);
  const [p2RcaHours, setP2RcaHours] = useState<number | "">(24);
  const [p2ResHours, setP2ResHours] = useState<number | "">(72);
  // P3
  const [p3AssessHours, setP3AssessHours] = useState<number | "">(8);
  const [p3RcaHours, setP3RcaHours] = useState<number | "">(72);
  const [p3ResHours, setP3ResHours] = useState<number | "">(168);
  // P4
  const [p4AssessHours, setP4AssessHours] = useState<number | "">(24);
  const [p4RcaHours, setP4RcaHours] = useState<number | "">(168);
  const [p4ResHours, setP4ResHours] = useState<number | "">(336);

  // Schedule
  const [formBhMode, setFormBhMode] = useState<"24x7" | "8x5" | "custom">("24x7");
  const [formTimezone, setFormTimezone] = useState("IST (+5:30)");
  const [formWorkDays, setFormWorkDays] = useState<string[]>(["Mon", "Tue", "Wed", "Thu", "Fri"]);
  const [formStartTime, setFormStartTime] = useState("09:00");
  const [formEndTime, setFormEndTime] = useState("18:00");
  const [formScheduleText, setFormScheduleText] = useState("24x7 Continuous Calendar Hours (365 Days / 24 Hours)");

  // Governance
  const [formAllowPause, setFormAllowPause] = useState(true);
  const [formMaxPauseDays, setFormMaxPauseDays] = useState<number | "">(7);
  const [formPauseReasons, setFormPauseReasons] = useState<string[]>(DEFAULT_PAUSE_REASONS);
  const [formNewReason, setFormNewReason] = useState("");

  const [formError, setFormError] = useState<string | null>(null);

  // Filtered Policies
  const filteredPolicies = useMemo(() => {
    return policies.filter((p) => {
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchesName = p.name.toLowerCase().includes(q);
        const matchesDesc = (p.description || "").toLowerCase().includes(q);
        const matchesCust = (p.customer_name || "").toLowerCase().includes(q);
        if (!matchesName && !matchesDesc && !matchesCust) return false;
      }
      if (selectedScope === "msp_internal") {
        return !p.customer_id;
      }
      if (selectedScope !== "all") {
        return p.customer_id === selectedScope;
      }
      return true;
    });
  }, [policies, searchQuery, selectedScope]);

  // Open Create Modal
  const handleOpenCreateModal = () => {
    setEditingPolicy(null);
    setFormName("");
    setFormDesc("");
    setFormScopeType(selectedScope && selectedScope !== "all" && selectedScope !== "msp_internal" ? "customer" : "internal");
    setFormCustomerId(selectedScope && selectedScope !== "all" && selectedScope !== "msp_internal" ? selectedScope : (customers?.[0]?.id || ""));
    setFormIsDefault(false);

    setP1AssessHours(2);
    setP1RcaHours(8);
    setP1ResHours(24);

    setP2AssessHours(4);
    setP2RcaHours(24);
    setP2ResHours(72);

    setP3AssessHours(8);
    setP3RcaHours(72);
    setP3ResHours(168);

    setP4AssessHours(24);
    setP4RcaHours(168);
    setP4ResHours(336);

    setFormBhMode("24x7");
    setFormTimezone("IST (+5:30)");
    setFormWorkDays(["Mon", "Tue", "Wed", "Thu", "Fri"]);
    setFormStartTime("09:00");
    setFormEndTime("18:00");
    setFormScheduleText("24x7 Continuous Calendar Hours (365 Days / 24 Hours)");

    setFormAllowPause(true);
    setFormMaxPauseDays(7);
    setFormPauseReasons(DEFAULT_PAUSE_REASONS);
    setFormNewReason("");
    setFormError(null);
    setModalTab("basics");
    setIsModalOpen(true);
  };

  // Open Edit Modal
  const handleOpenEditModal = (p: ProblemSLAPolicy) => {
    setEditingPolicy(p);
    setFormName(p.name);
    setFormDesc(p.description || "");
    setFormScopeType(p.customer_id ? "customer" : "internal");
    setFormCustomerId(p.customer_id || (customers?.[0]?.id || ""));
    setFormIsDefault(p.is_default);

    setP1AssessHours(p.p1_assessment_minutes ? Math.round(p.p1_assessment_minutes / 60) : 2);
    setP1RcaHours(p.p1_rca_minutes ? Math.round(p.p1_rca_minutes / 60) : 8);
    setP1ResHours(p.p1_resolution_minutes ? Math.round(p.p1_resolution_minutes / 60) : 24);

    setP2AssessHours(p.p2_assessment_minutes ? Math.round(p.p2_assessment_minutes / 60) : 4);
    setP2RcaHours(p.p2_rca_minutes ? Math.round(p.p2_rca_minutes / 60) : 24);
    setP2ResHours(p.p2_resolution_minutes ? Math.round(p.p2_resolution_minutes / 60) : 72);

    setP3AssessHours(p.p3_assessment_minutes ? Math.round(p.p3_assessment_minutes / 60) : 8);
    setP3RcaHours(p.p3_rca_minutes ? Math.round(p.p3_rca_minutes / 60) : 72);
    setP3ResHours(p.p3_resolution_minutes ? Math.round(p.p3_resolution_minutes / 60) : 168);

    setP4AssessHours(p.p4_assessment_minutes ? Math.round(p.p4_assessment_minutes / 60) : 24);
    setP4RcaHours(p.p4_rca_minutes ? Math.round(p.p4_rca_minutes / 60) : 168);
    setP4ResHours(p.p4_resolution_minutes ? Math.round(p.p4_resolution_minutes / 60) : 336);

    setFormBhMode((p.business_hours_mode as any) || "24x7");
    setFormTimezone(p.timezone || "IST (+5:30)");
    setFormWorkDays(p.business_days || ["Mon", "Tue", "Wed", "Thu", "Fri"]);
    setFormStartTime(p.business_hours_start || "09:00");
    setFormEndTime(p.business_hours_end || "18:00");
    setFormScheduleText(p.business_hours_text || "24x7 Continuous Calendar Hours (365 Days / 24 Hours)");

    setFormAllowPause(p.allow_pause ?? true);
    setFormMaxPauseDays(p.max_pause_days ?? 7);
    setFormPauseReasons(p.pause_reasons && p.pause_reasons.length > 0 ? p.pause_reasons : DEFAULT_PAUSE_REASONS);
    setFormNewReason("");
    setFormError(null);
    setModalTab("basics");
    setIsModalOpen(true);
  };

  const handleToggleWorkDay = (day: string) => {
    setFormWorkDays((prev) =>
      prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day]
    );
  };

  const handleAddPauseReason = () => {
    if (formNewReason.trim() && !formPauseReasons.includes(formNewReason.trim())) {
      setFormPauseReasons([...formPauseReasons, formNewReason.trim()]);
      setFormNewReason("");
    }
  };

  const handleRemovePauseReason = (reason: string) => {
    setFormPauseReasons(formPauseReasons.filter((r) => r !== reason));
  };

  // Submit Modal
  const handleSubmitPolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!formName.trim()) {
      setFormError("Policy Name is required.");
      setModalTab("basics");
      return;
    }

    if (
      p1AssessHours === "" || p1RcaHours === "" || p1ResHours === "" ||
      p2AssessHours === "" || p2RcaHours === "" || p2ResHours === "" ||
      p3AssessHours === "" || p3RcaHours === "" || p3ResHours === "" ||
      p4AssessHours === "" || p4RcaHours === "" || p4ResHours === ""
    ) {
      setFormError("All priority stage targets (Assessment, RCA, Resolution) must be specified.");
      setModalTab("targets");
      return;
    }

    const targetCustomerId = formScopeType === "customer" ? formCustomerId : null;

    const payload: ProblemSLAPolicyCreate = {
      name: formName.trim(),
      description: formDesc.trim() || undefined,
      customer_id: targetCustomerId,
      is_active: true,
      is_default: formIsDefault,
      business_hours_mode: formBhMode,
      business_hours_text: formScheduleText.trim() || (formBhMode === "24x7" ? "24x7 Continuous Calendar Hours" : "Standard Business Hours"),
      business_days: formWorkDays,
      business_hours_start: formStartTime,
      business_hours_end: formEndTime,
      timezone: formTimezone,

      p1_assessment_minutes: Math.max(1, Number(p1AssessHours) * 60),
      p1_rca_minutes: Math.max(1, Number(p1RcaHours) * 60),
      p1_resolution_minutes: Math.max(1, Number(p1ResHours) * 60),

      p2_assessment_minutes: Math.max(1, Number(p2AssessHours) * 60),
      p2_rca_minutes: Math.max(1, Number(p2RcaHours) * 60),
      p2_resolution_minutes: Math.max(1, Number(p2ResHours) * 60),

      p3_assessment_minutes: Math.max(1, Number(p3AssessHours) * 60),
      p3_rca_minutes: Math.max(1, Number(p3RcaHours) * 60),
      p3_resolution_minutes: Math.max(1, Number(p3ResHours) * 60),

      p4_assessment_minutes: Math.max(1, Number(p4AssessHours) * 60),
      p4_rca_minutes: Math.max(1, Number(p4RcaHours) * 60),
      p4_resolution_minutes: Math.max(1, Number(p4ResHours) * 60),

      allow_pause: formAllowPause,
      max_pause_days: formMaxPauseDays === "" ? 7 : Number(formMaxPauseDays),
      pause_reasons: formPauseReasons,
    };

    try {
      if (editingPolicy) {
        await updatePolicyMutation.mutateAsync({
          id: editingPolicy.id,
          updates: payload,
        });
      } else {
        await createPolicyMutation.mutateAsync(payload);
      }
      setIsModalOpen(false);
    } catch (err: any) {
      const msg = err.response?.data?.detail || err.message || "Failed to save Problem SLA policy.";
      setFormError(typeof msg === "string" ? msg : JSON.stringify(msg));
    }
  };

  const handleToggleActive = async (p: ProblemSLAPolicy) => {
    try {
      await toggleActiveMutation.mutateAsync(p.id);
    } catch (err: any) {
      alert("Failed to toggle policy status.");
    }
  };

  const handleDeletePolicy = async (p: ProblemSLAPolicy) => {
    if (confirm(`Are you sure you want to delete the Problem SLA policy "${p.name}"?`)) {
      try {
        await deletePolicyMutation.mutateAsync(p.id);
      } catch (err: any) {
        alert("Failed to delete policy.");
      }
    }
  };

  return (
    <div className="space-y-6">
      {/* 1. Header Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 bg-white p-5 rounded-lg border border-slate-200 shadow-2xs">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-lg font-bold text-slate-900 tracking-tight">
              Problem SLA Governance & Stage Targets
            </h2>
            <span className="px-2.5 py-0.5 text-xs font-bold bg-[#EEF6FD] text-[#1B45A8] rounded-lg border border-[#CFE3F6]">
              {policies.length} Policies
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-0.5">
            Independent SLA engine for Problem Management: configure Assessment, RCA, and Permanent Resolution targets, business hours, and pause rules.
          </p>
        </div>

        {!isCustomerScope && (
          <button
            type="button"
            onClick={handleOpenCreateModal}
            className="inline-flex items-center gap-2 px-4 py-2 bg-[#1B45A8] hover:bg-[#153785] text-white text-xs font-bold rounded-lg shadow-xs transition"
          >
            <Plus className="h-4 w-4" />
            Add Problem SLA Policy
          </button>
        )}
      </div>

      {/* 2. Filters & Metrics Bar */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white p-4 rounded-lg border border-slate-200 shadow-2xs">
          <p className="text-xs font-medium text-slate-500">Total Configured Policies</p>
          <p className="text-2xl font-black text-slate-900 mt-1">{policies.length}</p>
          <p className="text-[11px] text-slate-400 mt-0.5">Independent from Incident SLA</p>
        </div>
        <div className="bg-white p-4 rounded-lg border border-slate-200 shadow-2xs">
          <p className="text-xs font-medium text-slate-500">MSP Internal Policies</p>
          <p className="text-2xl font-black text-[#1B45A8] mt-1">
            {policies.filter((p) => !p.customer_id).length}
          </p>
          <p className="text-[11px] text-slate-400 mt-0.5">Global / NOC infrastructure scope</p>
        </div>
        <div className="bg-white p-4 rounded-lg border border-slate-200 shadow-2xs">
          <p className="text-xs font-medium text-slate-500">Customer-Specific Policies</p>
          <p className="text-2xl font-black text-indigo-700 mt-1">
            {policies.filter((p) => p.customer_id).length}
          </p>
          <p className="text-[11px] text-slate-400 mt-0.5">Dedicated tenant SLA contracts</p>
        </div>
        <div className="bg-white p-4 rounded-lg border border-slate-200 shadow-2xs">
          <p className="text-xs font-medium text-slate-500">Active Policies</p>
          <p className="text-2xl font-black text-emerald-600 mt-1">
            {policies.filter((p) => p.is_active).length}
          </p>
          <p className="text-[11px] text-slate-400 mt-0.5">In real-time evaluation</p>
        </div>
      </div>

      {/* Filter Row */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white p-3.5 rounded-lg border border-slate-200 shadow-2xs">
        <div className="flex items-center gap-2 flex-1 max-w-md">
          <div className="relative w-full">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <input
              type="text"
              placeholder="Search problem SLA policies..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-3 py-1.5 text-xs border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-[#1B45A8]"
            />
          </div>
        </div>

        {!isCustomerScope && (
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold text-slate-600">Scope:</span>
            <select
              value={selectedScope}
              onChange={(e) => setSelectedScope(e.target.value)}
              className="text-xs font-medium border border-slate-200 rounded-md py-1.5 px-2.5 bg-white text-slate-700 focus:outline-none focus:ring-2 focus:ring-[#1B45A8]"
            >
              <option value="all">All Tenant Scopes</option>
              <option value="msp_internal">MSP Internal (All Customers)</option>
              {customers?.map((c) => (
                <option key={c.id} value={c.id}>
                  Customer: {c.name}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* 3. Policies List / Cards */}
      {isLoading ? (
        <div className="py-12 text-center text-slate-400 text-xs">
          Loading Problem SLA Policies...
        </div>
      ) : filteredPolicies.length === 0 ? (
        <div className="bg-white p-12 text-center rounded-lg border border-dashed border-slate-300">
          <Clock className="h-10 w-10 text-slate-300 mx-auto mb-3" />
          <p className="text-sm font-bold text-slate-700">No Problem SLA Policies Found</p>
          <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
            {searchQuery
              ? "No policies matched your search criteria."
              : "Create your first Problem SLA policy to establish Assessment, RCA, and Permanent Resolution targets."}
          </p>
          {!isCustomerScope && (
            <button
              type="button"
              onClick={handleOpenCreateModal}
              className="mt-4 inline-flex items-center gap-2 px-4 py-2 bg-[#1B45A8] text-white text-xs font-bold rounded-lg shadow-xs hover:bg-[#153785] transition"
            >
              <Plus className="h-4 w-4" />
              Add Problem SLA Policy
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5">
          {filteredPolicies.map((policy) => (
            <div
              key={policy.id}
              className="bg-white rounded-lg border border-slate-200 shadow-2xs overflow-hidden transition hover:shadow-xs"
            >
              {/* Card Header */}
              <div className="p-4 sm:p-5 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 bg-slate-50/50">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-bold text-slate-900">{policy.name}</h3>
                    {policy.is_default && (
                      <span className="px-2 py-0.5 text-[10px] font-extrabold bg-blue-100 text-blue-800 rounded-lg border border-blue-200">
                        Default
                      </span>
                    )}
                    <span
                      className={`px-2 py-0.5 text-[10px] font-bold rounded-lg border ${
                        policy.is_active
                          ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                          : "bg-slate-100 text-slate-500 border-slate-200"
                      }`}
                    >
                      {policy.is_active ? "Active" : "Deactivated"}
                    </span>
                  </div>
                  {policy.description && (
                    <p className="text-xs text-slate-500">{policy.description}</p>
                  )}
                </div>

                {/* Right badges & actions */}
                <div className="flex flex-wrap items-center gap-2">
                  {/* Scope Badge */}
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-bold rounded-md bg-white border border-slate-200 text-slate-700 shadow-2xs">
                    {policy.customer_id ? (
                      <>
                        <Building2 className="h-3.5 w-3.5 text-indigo-600" />
                        <span>Customer: {policy.customer_name || "Customer"}</span>
                      </>
                    ) : (
                      <>
                        <Layers className="h-3.5 w-3.5 text-[#1B45A8]" />
                        <span>MSP Internal (All Customers)</span>
                      </>
                    )}
                  </span>

                  {/* Business Hours Badge */}
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium rounded-md bg-white border border-slate-200 text-slate-600 shadow-2xs">
                    <Globe className="h-3.5 w-3.5 text-slate-500" />
                    <span>
                      {policy.business_hours_mode === "24x7"
                        ? `24x7 (${policy.timezone || "IST"})`
                        : `${policy.business_hours_mode} (${policy.business_hours_start}-${policy.business_hours_end})`}
                    </span>
                  </span>

                  {!isCustomerScope && (
                    <div className="flex items-center gap-1 ml-2">
                      <button
                        type="button"
                        onClick={() => handleOpenEditModal(policy)}
                        className="p-1.5 text-slate-500 hover:text-[#1B45A8] hover:bg-slate-100 rounded-md transition"
                        title="Edit Policy"
                      >
                        <Edit2 className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleToggleActive(policy)}
                        className={`px-2 py-1 text-[11px] font-bold rounded-md border transition ${
                          policy.is_active
                            ? "text-amber-700 bg-amber-50 border-amber-200 hover:bg-amber-100"
                            : "text-emerald-700 bg-emerald-50 border-emerald-200 hover:bg-emerald-100"
                        }`}
                        title={policy.is_active ? "Deactivate Policy" : "Activate Policy"}
                      >
                        {policy.is_active ? "Deactivate" : "Activate"}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeletePolicy(policy)}
                        className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-md transition"
                        title="Delete Policy"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {/* Card Body: 3-Stage Target Matrix */}
              <div className="p-4 sm:p-5">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 text-[11px] font-extrabold uppercase text-slate-500 tracking-wider">
                        <th className="py-2 px-3 w-40">Priority</th>
                        <th className="py-2 px-3 text-center">
                          Stage 1: Assessment Target
                        </th>
                        <th className="py-2 px-3 text-center">
                          Stage 2: Root Cause Analysis (RCA)
                        </th>
                        <th className="py-2 px-3 text-center">
                          Stage 3: Permanent Resolution Target
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-medium">
                      {/* P1 */}
                      <tr className="hover:bg-slate-50/50">
                        <td className="py-2.5 px-3">
                          <span className="inline-flex items-center px-2 py-0.5 rounded font-bold text-[10.5px] bg-rose-50 text-rose-700 border border-rose-200">
                            P1 - Critical
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-center font-bold text-slate-800">
                          {formatMinutesDisplay(policy.p1_assessment_minutes)}
                        </td>
                        <td className="py-2.5 px-3 text-center font-bold text-slate-800">
                          {formatMinutesDisplay(policy.p1_rca_minutes)}
                        </td>
                        <td className="py-2.5 px-3 text-center font-bold text-slate-800">
                          {formatMinutesDisplay(policy.p1_resolution_minutes)}
                        </td>
                      </tr>

                      {/* P2 */}
                      <tr className="hover:bg-slate-50/50">
                        <td className="py-2.5 px-3">
                          <span className="inline-flex items-center px-2 py-0.5 rounded font-bold text-[10.5px] bg-orange-50 text-orange-700 border border-orange-200">
                            P2 - High
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-center font-bold text-slate-800">
                          {formatMinutesDisplay(policy.p2_assessment_minutes)}
                        </td>
                        <td className="py-2.5 px-3 text-center font-bold text-slate-800">
                          {formatMinutesDisplay(policy.p2_rca_minutes)}
                        </td>
                        <td className="py-2.5 px-3 text-center font-bold text-slate-800">
                          {formatMinutesDisplay(policy.p2_resolution_minutes)}
                        </td>
                      </tr>

                      {/* P3 */}
                      <tr className="hover:bg-slate-50/50">
                        <td className="py-2.5 px-3">
                          <span className="inline-flex items-center px-2 py-0.5 rounded font-bold text-[10.5px] bg-amber-50 text-amber-700 border border-amber-200">
                            P3 - Moderate
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-center font-bold text-slate-800">
                          {formatMinutesDisplay(policy.p3_assessment_minutes)}
                        </td>
                        <td className="py-2.5 px-3 text-center font-bold text-slate-800">
                          {formatMinutesDisplay(policy.p3_rca_minutes)}
                        </td>
                        <td className="py-2.5 px-3 text-center font-bold text-slate-800">
                          {formatMinutesDisplay(policy.p3_resolution_minutes)}
                        </td>
                      </tr>

                      {/* P4 */}
                      <tr className="hover:bg-slate-50/50">
                        <td className="py-2.5 px-3">
                          <span className="inline-flex items-center px-2 py-0.5 rounded font-bold text-[10.5px] bg-slate-50 text-slate-700 border border-slate-200">
                            P4 - Low
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-center font-bold text-slate-800">
                          {formatMinutesDisplay(policy.p4_assessment_minutes)}
                        </td>
                        <td className="py-2.5 px-3 text-center font-bold text-slate-800">
                          {formatMinutesDisplay(policy.p4_rca_minutes)}
                        </td>
                        <td className="py-2.5 px-3 text-center font-bold text-slate-800">
                          {formatMinutesDisplay(policy.p4_resolution_minutes)}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>

                {/* Governance & Pause Footer */}
                <div className="mt-4 pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between text-xs text-slate-500 gap-2">
                  <div className="flex items-center gap-3">
                    <span className="inline-flex items-center gap-1">
                      <PauseCircle className="h-3.5 w-3.5 text-amber-600" />
                      Pause SLA: <strong>{policy.allow_pause ? `Allowed (Max ${policy.max_pause_days || 7} days)` : "Disabled"}</strong>
                    </span>
                    <span>•</span>
                    <span>
                      Operating Schedule: <strong className="text-slate-700">{policy.business_hours_text || "24x7 Continuous"}</strong>
                    </span>
                  </div>
                  {policy.pause_reasons && policy.pause_reasons.length > 0 && (
                    <span className="text-[11px] text-slate-400">
                      {policy.pause_reasons.length} Authorized Pause Reasons Configured
                    </span>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* 4. Add / Edit Policy Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-2xs animate-fade-in">
          <div className="bg-white rounded-xl shadow-2xl border border-slate-200 w-full max-w-3xl overflow-hidden flex flex-col max-h-[92vh]">
            {/* Modal Header */}
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  {editingPolicy ? "Edit Problem SLA Policy" : "Configure New Problem SLA Policy"}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Set assessment, RCA, and permanent resolution stage countdown targets.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-600 rounded-lg hover:bg-slate-200/60 transition"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Modal Subtabs */}
            <div className="flex border-b border-slate-200 bg-white px-6">
              {[
                { id: "basics", label: "1. Policy & Scope" },
                { id: "targets", label: "2. Stage Targets (P1–P4)" },
                { id: "schedule", label: "3. Business Hours & Calendar" },
                { id: "governance", label: "4. Pause & Governance" },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setModalTab(t.id as any)}
                  className={`py-3 px-4 text-xs font-bold border-b-2 transition -mb-px ${
                    modalTab === t.id
                      ? "border-[#1B45A8] text-[#1B45A8]"
                      : "border-transparent text-slate-500 hover:text-slate-800"
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {/* Modal Form Body */}
            <form onSubmit={handleSubmitPolicy} className="flex-1 overflow-y-auto p-6 space-y-5">
              {formError && (
                <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg flex items-center gap-2 text-xs font-semibold text-rose-700">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>{formError}</span>
                </div>
              )}

              {/* TAB 1: BASICS & SCOPE */}
              {modalTab === "basics" && (
                <div className="space-y-4">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Policy Name <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="e.g. Standard Problem SLA Policy or Mission Critical SLA"
                      value={formName}
                      onChange={(e) => setFormName(e.target.value)}
                      className="w-full text-xs border border-slate-300 rounded-md py-2 px-3 focus:outline-none focus:ring-2 focus:ring-[#1B45A8]"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Description
                    </label>
                    <textarea
                      rows={2}
                      placeholder="Detailed policy scope and governance notes..."
                      value={formDesc}
                      onChange={(e) => setFormDesc(e.target.value)}
                      className="w-full text-xs border border-slate-300 rounded-md py-2 px-3 focus:outline-none focus:ring-2 focus:ring-[#1B45A8]"
                    />
                  </div>

                  <div className="border border-slate-200 rounded-lg p-4 bg-slate-50/50 space-y-3">
                    <label className="block text-xs font-bold text-slate-800">
                      Multi-Tenant Scope:
                    </label>
                    <div className="grid grid-cols-2 gap-3">
                      <label
                        className={`p-3 rounded-lg border cursor-pointer flex items-center gap-2.5 transition ${
                          formScopeType === "internal"
                            ? "bg-[#EEF6FD] border-[#1B45A8] text-[#1B45A8]"
                            : "bg-white border-slate-200 text-slate-700 hover:bg-slate-50"
                        }`}
                      >
                        <input
                          type="radio"
                          name="scope_type"
                          value="internal"
                          checked={formScopeType === "internal"}
                          onChange={() => setFormScopeType("internal")}
                          className="text-[#1B45A8]"
                        />
                        <div>
                          <p className="text-xs font-bold">MSP Internal Scope</p>
                          <p className="text-[10.5px] text-slate-500">
                            Applies to internal infrastructure & fallback for all customers
                          </p>
                        </div>
                      </label>

                      <label
                        className={`p-3 rounded-lg border cursor-pointer flex items-center gap-2.5 transition ${
                          formScopeType === "customer"
                            ? "bg-[#EEF6FD] border-[#1B45A8] text-[#1B45A8]"
                            : "bg-white border-slate-200 text-slate-700 hover:bg-slate-50"
                        }`}
                      >
                        <input
                          type="radio"
                          name="scope_type"
                          value="customer"
                          checked={formScopeType === "customer"}
                          onChange={() => setFormScopeType("customer")}
                          className="text-[#1B45A8]"
                        />
                        <div>
                          <p className="text-xs font-bold">Customer-Specific Scope</p>
                          <p className="text-[10.5px] text-slate-500">
                            Binds exclusively to a single dedicated customer organization
                          </p>
                        </div>
                      </label>
                    </div>

                    {formScopeType === "customer" && (
                      <div className="pt-2">
                        <label className="block text-xs font-bold text-slate-700 mb-1">
                          Select Customer Organization:
                        </label>
                        <select
                          value={formCustomerId}
                          onChange={(e) => setFormCustomerId(e.target.value)}
                          className="w-full text-xs border border-slate-300 rounded-md py-2 px-3 bg-white focus:outline-none focus:ring-2 focus:ring-[#1B45A8]"
                        >
                          {customers?.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name} ({c.code || "CUST"})
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-2 pt-1">
                    <input
                      type="checkbox"
                      id="isDefaultPolicy"
                      checked={formIsDefault}
                      onChange={(e) => setFormIsDefault(e.target.checked)}
                      className="rounded border-slate-300 text-[#1B45A8] focus:ring-[#1B45A8]"
                    />
                    <label htmlFor="isDefaultPolicy" className="text-xs font-semibold text-slate-700 cursor-pointer">
                      Make this the Primary Default Policy for this scope
                    </label>
                  </div>
                </div>
              )}

              {/* TAB 2: STAGE TARGETS */}
              {modalTab === "targets" && (
                <div className="space-y-4">
                  <p className="text-xs text-slate-500">
                    Configure target countdown limits (in hours) for each problem priority stage. Targets automatically convert to minutes for backend execution.
                  </p>

                  <div className="space-y-3">
                    {/* P1 */}
                    <div className="p-3.5 bg-rose-50/50 border border-rose-200 rounded-lg space-y-2">
                      <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-bold bg-rose-100 text-rose-800">
                        P1 - Critical Targets
                      </span>
                      <div className="grid grid-cols-3 gap-3">
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                            Assessment (Hours)
                          </label>
                          <input
                            type="number"
                            min="0.5"
                            step="0.5"
                            value={p1AssessHours}
                            onChange={(e) => setP1AssessHours(e.target.value === "" ? "" : Number(e.target.value))}
                            className="w-full text-xs border border-slate-300 rounded py-1.5 px-2 bg-white"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                            RCA Target (Hours)
                          </label>
                          <input
                            type="number"
                            min="1"
                            step="0.5"
                            value={p1RcaHours}
                            onChange={(e) => setP1RcaHours(e.target.value === "" ? "" : Number(e.target.value))}
                            className="w-full text-xs border border-slate-300 rounded py-1.5 px-2 bg-white"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                            Resolution (Hours)
                          </label>
                          <input
                            type="number"
                            min="1"
                            step="1"
                            value={p1ResHours}
                            onChange={(e) => setP1ResHours(e.target.value === "" ? "" : Number(e.target.value))}
                            className="w-full text-xs border border-slate-300 rounded py-1.5 px-2 bg-white"
                          />
                        </div>
                      </div>
                    </div>

                    {/* P2 */}
                    <div className="p-3.5 bg-orange-50/50 border border-orange-200 rounded-lg space-y-2">
                      <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-bold bg-orange-100 text-orange-800">
                        P2 - High Targets
                      </span>
                      <div className="grid grid-cols-3 gap-3">
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                            Assessment (Hours)
                          </label>
                          <input
                            type="number"
                            min="1"
                            step="0.5"
                            value={p2AssessHours}
                            onChange={(e) => setP2AssessHours(e.target.value === "" ? "" : Number(e.target.value))}
                            className="w-full text-xs border border-slate-300 rounded py-1.5 px-2 bg-white"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                            RCA Target (Hours)
                          </label>
                          <input
                            type="number"
                            min="1"
                            step="1"
                            value={p2RcaHours}
                            onChange={(e) => setP2RcaHours(e.target.value === "" ? "" : Number(e.target.value))}
                            className="w-full text-xs border border-slate-300 rounded py-1.5 px-2 bg-white"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                            Resolution (Hours)
                          </label>
                          <input
                            type="number"
                            min="1"
                            step="1"
                            value={p2ResHours}
                            onChange={(e) => setP2ResHours(e.target.value === "" ? "" : Number(e.target.value))}
                            className="w-full text-xs border border-slate-300 rounded py-1.5 px-2 bg-white"
                          />
                        </div>
                      </div>
                    </div>

                    {/* P3 */}
                    <div className="p-3.5 bg-amber-50/50 border border-amber-200 rounded-lg space-y-2">
                      <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-bold bg-amber-100 text-amber-800">
                        P3 - Moderate Targets
                      </span>
                      <div className="grid grid-cols-3 gap-3">
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                            Assessment (Hours)
                          </label>
                          <input
                            type="number"
                            min="1"
                            step="1"
                            value={p3AssessHours}
                            onChange={(e) => setP3AssessHours(e.target.value === "" ? "" : Number(e.target.value))}
                            className="w-full text-xs border border-slate-300 rounded py-1.5 px-2 bg-white"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                            RCA Target (Hours)
                          </label>
                          <input
                            type="number"
                            min="1"
                            step="1"
                            value={p3RcaHours}
                            onChange={(e) => setP3RcaHours(e.target.value === "" ? "" : Number(e.target.value))}
                            className="w-full text-xs border border-slate-300 rounded py-1.5 px-2 bg-white"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                            Resolution (Hours)
                          </label>
                          <input
                            type="number"
                            min="1"
                            step="1"
                            value={p3ResHours}
                            onChange={(e) => setP3ResHours(e.target.value === "" ? "" : Number(e.target.value))}
                            className="w-full text-xs border border-slate-300 rounded py-1.5 px-2 bg-white"
                          />
                        </div>
                      </div>
                    </div>

                    {/* P4 */}
                    <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg space-y-2">
                      <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-bold bg-slate-200 text-slate-800">
                        P4 - Low Targets
                      </span>
                      <div className="grid grid-cols-3 gap-3">
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                            Assessment (Hours)
                          </label>
                          <input
                            type="number"
                            min="1"
                            step="1"
                            value={p4AssessHours}
                            onChange={(e) => setP4AssessHours(e.target.value === "" ? "" : Number(e.target.value))}
                            className="w-full text-xs border border-slate-300 rounded py-1.5 px-2 bg-white"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                            RCA Target (Hours)
                          </label>
                          <input
                            type="number"
                            min="1"
                            step="1"
                            value={p4RcaHours}
                            onChange={(e) => setP4RcaHours(e.target.value === "" ? "" : Number(e.target.value))}
                            className="w-full text-xs border border-slate-300 rounded py-1.5 px-2 bg-white"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                            Resolution (Hours)
                          </label>
                          <input
                            type="number"
                            min="1"
                            step="1"
                            value={p4ResHours}
                            onChange={(e) => setP4ResHours(e.target.value === "" ? "" : Number(e.target.value))}
                            className="w-full text-xs border border-slate-300 rounded py-1.5 px-2 bg-white"
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 3: SCHEDULE & BUSINESS HOURS */}
              {modalTab === "schedule" && (
                <div className="space-y-4">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Coverage Mode
                    </label>
                    <select
                      value={formBhMode}
                      onChange={(e) => {
                        const m = e.target.value as any;
                        setFormBhMode(m);
                        if (m === "24x7") {
                          setFormScheduleText(`24x7 Continuous Calendar Hours (365 Days / 24 Hours - ${formTimezone})`);
                        } else {
                          setFormScheduleText(`Mon-Fri Standard Business Hours (09:00 - 18:00 - ${formTimezone})`);
                        }
                      }}
                      className="w-full text-xs border border-slate-300 rounded-md py-2 px-3 bg-white"
                    >
                      <option value="24x7">24x7 Continuous Calendar Hours (365 Days / 24 Hours)</option>
                      <option value="8x5">8x5 Standard Business Hours (Mon–Fri 09:00–18:00)</option>
                      <option value="custom">Custom Working Days & Hours</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Operating Timezone
                    </label>
                    <select
                      value={formTimezone}
                      onChange={(e) => setFormTimezone(e.target.value)}
                      className="w-full text-xs border border-slate-300 rounded-md py-2 px-3 bg-white"
                    >
                      {TIMEZONE_OPTIONS.map((tz) => (
                        <option key={tz} value={tz}>
                          {tz}
                        </option>
                      ))}
                    </select>
                  </div>

                  {formBhMode !== "24x7" && (
                    <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg space-y-3">
                      <div>
                        <label className="block text-[11px] font-bold text-slate-700 mb-1.5">
                          Working Days
                        </label>
                        <div className="flex flex-wrap gap-2">
                          {ALL_DAYS.map((day) => {
                            const isSelected = formWorkDays.includes(day);
                            return (
                              <button
                                key={day}
                                type="button"
                                onClick={() => handleToggleWorkDay(day)}
                                className={`px-2.5 py-1 text-xs font-bold rounded-md border transition ${
                                  isSelected
                                    ? "bg-[#1B45A8] text-white border-[#1B45A8]"
                                    : "bg-white text-slate-600 border-slate-200 hover:bg-slate-100"
                                }`}
                              >
                                {day}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-3 pt-2">
                        <div>
                          <label className="block text-[11px] font-bold text-slate-700 mb-1">
                            Start Time
                          </label>
                          <input
                            type="time"
                            value={formStartTime}
                            onChange={(e) => setFormStartTime(e.target.value)}
                            className="w-full text-xs border border-slate-300 rounded py-1.5 px-2 bg-white"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-bold text-slate-700 mb-1">
                            End Time
                          </label>
                          <input
                            type="time"
                            value={formEndTime}
                            onChange={(e) => setFormEndTime(e.target.value)}
                            className="w-full text-xs border border-slate-300 rounded py-1.5 px-2 bg-white"
                          />
                        </div>
                      </div>
                    </div>
                  )}

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Display Schedule Summary Text
                    </label>
                    <input
                      type="text"
                      value={formScheduleText}
                      onChange={(e) => setFormScheduleText(e.target.value)}
                      className="w-full text-xs border border-slate-300 rounded-md py-2 px-3"
                    />
                  </div>
                </div>
              )}

              {/* TAB 4: PAUSE & GOVERNANCE */}
              {modalTab === "governance" && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between p-3.5 bg-slate-50 border border-slate-200 rounded-lg">
                    <div>
                      <p className="text-xs font-bold text-slate-800">
                        Allow Problem SLA Countdown Pause
                      </p>
                      <p className="text-[11px] text-slate-500">
                        Authorized agents can temporarily pause the resolution countdown during external waiting states.
                      </p>
                    </div>
                    <input
                      type="checkbox"
                      checked={formAllowPause}
                      onChange={(e) => setFormAllowPause(e.target.checked)}
                      className="h-4 w-4 rounded border-slate-300 text-[#1B45A8] focus:ring-[#1B45A8]"
                    />
                  </div>

                  {formAllowPause && (
                    <div className="space-y-4 p-4 border border-slate-200 rounded-lg bg-slate-50/50">
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">
                          Maximum Allowed Pause Duration (Days)
                        </label>
                        <input
                          type="number"
                          min="1"
                          max="90"
                          value={formMaxPauseDays}
                          onChange={(e) => setFormMaxPauseDays(e.target.value === "" ? "" : Number(e.target.value))}
                          className="w-40 text-xs border border-slate-300 rounded py-1.5 px-3 bg-white"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1.5">
                          Authorized Pause Reasons
                        </label>
                        <div className="space-y-1.5 max-h-48 overflow-y-auto">
                          {formPauseReasons.map((reason) => (
                            <div
                              key={reason}
                              className="flex items-center justify-between p-2 bg-white border border-slate-200 rounded text-xs"
                            >
                              <span className="text-slate-800">{reason}</span>
                              <button
                                type="button"
                                onClick={() => handleRemovePauseReason(reason)}
                                className="text-slate-400 hover:text-rose-600 p-0.5"
                              >
                                <X className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          ))}
                        </div>

                        <div className="flex items-center gap-2 mt-2.5">
                          <input
                            type="text"
                            placeholder="Add new authorized pause reason..."
                            value={formNewReason}
                            onChange={(e) => setFormNewReason(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                e.preventDefault();
                                handleAddPauseReason();
                              }
                            }}
                            className="flex-1 text-xs border border-slate-300 rounded py-1.5 px-3"
                          />
                          <button
                            type="button"
                            onClick={handleAddPauseReason}
                            className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded border border-slate-300"
                          >
                            Add Reason
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Modal Footer */}
              <div className="pt-4 border-t border-slate-200 flex items-center justify-between bg-white">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 border border-slate-200 text-slate-700 text-xs font-bold rounded-lg hover:bg-slate-50 transition"
                >
                  Cancel
                </button>
                <div className="flex items-center gap-2">
                  {modalTab !== "basics" && (
                    <button
                      type="button"
                      onClick={() => {
                        const tabs = ["basics", "targets", "schedule", "governance"];
                        const idx = tabs.indexOf(modalTab);
                        if (idx > 0) setModalTab(tabs[idx - 1] as any);
                      }}
                      className="px-3.5 py-2 border border-slate-200 text-slate-600 text-xs font-bold rounded-lg hover:bg-slate-50 transition"
                    >
                      Back
                    </button>
                  )}
                  {modalTab !== "governance" ? (
                    <button
                      type="button"
                      onClick={() => {
                        const tabs = ["basics", "targets", "schedule", "governance"];
                        const idx = tabs.indexOf(modalTab);
                        if (idx < tabs.length - 1) setModalTab(tabs[idx + 1] as any);
                      }}
                      className="px-4 py-2 bg-slate-800 hover:bg-slate-900 text-white text-xs font-bold rounded-lg transition"
                    >
                      Next Step
                    </button>
                  ) : (
                    <button
                      type="submit"
                      disabled={createPolicyMutation.isPending || updatePolicyMutation.isPending}
                      className="px-5 py-2 bg-[#1B45A8] hover:bg-[#153785] text-white text-xs font-bold rounded-lg shadow-xs transition"
                    >
                      {editingPolicy ? "Save Changes" : "Create Policy"}
                    </button>
                  )}
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

