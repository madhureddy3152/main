import React, { useState, useEffect, useMemo } from "react";
import { X, AlertCircle, ShieldAlert, Layers, Loader2, Info } from "lucide-react";
import { useCreateParentProblem, type Problem } from "../../hooks/useProblems";
import { useAssignmentGroups } from "../../hooks/useAssignmentGroups";
import { useAuthStore } from "../../store/authStore";

interface CreateParentProblemModalProps {
  isOpen: boolean;
  onClose: () => void;
  selectedProblems: Problem[];
  onSuccess?: (newParentId: string) => void;
}

export function CreateParentProblemModal({
  isOpen,
  onClose,
  selectedProblems,
  onSuccess,
}: CreateParentProblemModalProps) {
  const { user } = useAuthStore();
  const createParentMutation = useCreateParentProblem();

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState("General IT");
  const [problemType, setProblemType] = useState<"Reactive" | "Proactive">("Reactive");
  const [source, setSource] = useState("Proactive Investigation");
  const [assignmentGroupId, setAssignmentGroupId] = useState("");
  const [assignedToId, setAssignedToId] = useState("");
  const [autoResolveChildren, setAutoResolveChildren] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const { data: groups = [] } = useAssignmentGroups();
  const selectedGroup = groups.find((g) => g.id === assignmentGroupId);
  const groupMembers = selectedGroup?.members || [];

  // Determine customer scopes
  const customerIds = useMemo(() => {
    return Array.from(new Set(selectedProblems.map((p) => p.customer_id).filter(Boolean)));
  }, [selectedProblems]);

  const customerNames = useMemo(() => {
    return Array.from(
      new Set(selectedProblems.map((p) => p.customer_name || "MSP Internal"))
    );
  }, [selectedProblems]);

  const isCrossCustomer = customerIds.length > 1 || (customerIds.length === 1 && selectedProblems.some((p) => !p.customer_id));

  // Role authorization check for cross-customer
  const isCustomerUser = !!user?.customer_id;
  const userRole = (user?.role || "").toLowerCase();
  const allowedMspRoles = ["admin", "msp_admin", "manager", "l3_engineer", "l2_engineer"];
  const isAuthorizedForCrossCustomer = !isCustomerUser && allowedMspRoles.includes(userRole);

  const isBlockedByCrossCustomer = isCrossCustomer && !isAuthorizedForCrossCustomer;

  // Derive dynamic ITSM priority preview
  const derivedPriority = useMemo(() => {
    let hasP1 = false;
    let hasP2 = false;

    selectedProblems.forEach((p) => {
      const pr = (p.priority || "").toLowerCase();
      if (pr.includes("1") || pr.includes("critical")) hasP1 = true;
      else if (pr.includes("2") || pr.includes("high")) hasP2 = true;
    });

    if (hasP1) return "P1 - Critical";
    if (hasP2 || isCrossCustomer) return "P2 - High";
    return "P3 - Moderate";
  }, [selectedProblems, isCrossCustomer]);

  useEffect(() => {
    if (isOpen && selectedProblems.length > 0) {
      const commonServices = Array.from(
        new Set(selectedProblems.map((p) => p.affected_service).filter(Boolean))
      );
      const defaultTitle = commonServices.length > 0
        ? `Common Issue: ${commonServices.join(", ")} underlying correlation`
        : `Common Technical Issue: ${selectedProblems.map((p) => p.problem_number).join(", ")}`;
      setTitle(defaultTitle);

      const summaryLines = selectedProblems.map(
        (p) => `- ${p.problem_number}: ${p.title} (${p.customer_name || "MSP Internal"}, ${p.priority})`
      );
      setDescription(
        `Correlating common underlying root cause across ${selectedProblems.length} child problems:\n` +
          summaryLines.join("\n") +
          "\n\nInvestigation details and shared technical remediation to be recorded here."
      );

      setCategory(selectedProblems[0]?.category || "General IT");
      setAssignmentGroupId(selectedProblems[0]?.assignment_group_id || "");
      setAssignedToId(selectedProblems[0]?.assigned_to_id || "");
      setAutoResolveChildren(false);
      setErrorMsg(null);
    }
  }, [isOpen, selectedProblems]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (isBlockedByCrossCustomer) {
      setErrorMsg("Cross-customer parent problem creation requires MSP-level engineering authority.");
      return;
    }

    if (!title.trim() || !description.trim()) {
      setErrorMsg("Title and description are required.");
      return;
    }

    try {
      const res = await createParentParentAsync();
      if (res && res.id) {
        onSuccess?.(res.id);
        onClose();
      }
    } catch (err: any) {
      console.error("Failed to create parent problem:", err);
      const msg = err.response?.data?.detail || err.message || "Failed to create parent problem.";
      setErrorMsg(msg);
    }
  };

  const createParentParentAsync = () => {
    return createParentMutation.mutateAsync({
      title: title.trim(),
      description: description.trim(),
      child_problem_ids: selectedProblems.map((p) => p.id),
      category,
      problem_type: problemType,
      source,
      assignment_group_id: assignmentGroupId || undefined,
      assigned_to_id: assignedToId || undefined,
      auto_resolve_children: autoResolveChildren,
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4 overflow-y-auto">
      <div className="bg-white rounded-xl shadow-2xl border border-slate-200 w-full max-w-3xl overflow-hidden my-8">
        {/* Header */}
        <div className="px-6 py-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-lg bg-[#EEF6FD] text-[#1B45A8] flex items-center justify-center font-bold">
              <Layers className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">Create Parent Problem</h2>
              <p className="text-xs text-slate-500">
                Correlate {selectedProblems.length} existing problems under a master technical root cause
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-600 p-1 rounded-lg hover:bg-slate-100 transition"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4 max-h-[calc(85vh-140px)] overflow-y-auto">
          {errorMsg && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-lg flex items-start gap-2.5 text-xs text-red-700">
              <AlertCircle className="h-4 w-4 text-red-600 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Cross Customer Notice */}
          {isCrossCustomer && (
            <div
              className={`p-3.5 rounded-lg border text-xs flex items-start gap-2.5 ${
                isBlockedByCrossCustomer
                  ? "bg-rose-50 border-rose-200 text-rose-800"
                  : "bg-blue-50 border-blue-200 text-blue-900"
              }`}
            >
              {isBlockedByCrossCustomer ? (
                <ShieldAlert className="h-4 w-4 text-rose-600 shrink-0 mt-0.5" />
              ) : (
                <Info className="h-4 w-4 text-[#1B45A8] shrink-0 mt-0.5" />
              )}
              <div className="space-y-1">
                <p className="font-bold">
                  {isBlockedByCrossCustomer
                    ? "Cross-Customer Scope Restricted"
                    : "MSP Cross-Customer Correlation"}
                </p>
                <p className="text-[11px] leading-relaxed">
                  {isBlockedByCrossCustomer
                    ? "Selected problems belong to different customer environments (" +
                      customerNames.join(", ") +
                      "). Only authorized MSP administrators and L2/L3 engineers can correlate across customers."
                    : "Selected problems belong to multiple customer environments (" +
                      customerNames.join(", ") +
                      "). A master MSP-level parent problem will be created while maintaining strict customer data isolation."}
                </p>
              </div>
            </div>
          )}

          {/* Selected Child Problems Table */}
          <div className="border border-slate-200 rounded-lg p-3 bg-slate-50/50">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-bold text-slate-700 uppercase tracking-wide">
                Linked Child Problems ({selectedProblems.length})
              </span>
              <span className="text-[11px] font-semibold text-slate-500">
                Derived Priority:{" "}
                <span className="px-2 py-0.5 rounded-lg text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
                  {derivedPriority}
                </span>
              </span>
            </div>
            <div className="max-h-36 overflow-y-auto divide-y divide-slate-200 bg-white border border-slate-200 rounded-md">
              {selectedProblems.map((prob) => (
                <div key={prob.id} className="p-2.5 flex items-center justify-between text-xs hover:bg-slate-50">
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-bold text-[#1B45A8]">{prob.problem_number}</span>
                    <span className="text-slate-800 font-medium truncate max-w-[280px]" title={prob.title}>
                      {prob.title}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-slate-100 text-slate-600">
                      {prob.customer_name || "MSP Internal"}
                    </span>
                    <span className="px-2 py-0.5 rounded-lg text-[10px] font-bold bg-slate-50 text-slate-700 border border-slate-200">
                      {prob.priority.replace(" - ", " ")}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Title */}
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              Parent Problem Title <span className="text-red-500">*</span>
            </label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Core DNS resolution timeout across multiple services"
              className="w-full h-9 px-3 text-xs rounded-lg border border-slate-300 focus:outline-hidden focus:ring-2 focus:ring-[#1B45A8] font-medium"
            />
          </div>

          {/* Description */}
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              Parent Problem Description <span className="text-red-500">*</span>
            </label>
            <textarea
              required
              rows={4}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Detail the overarching technical issue, common symptoms, and scope..."
              className="w-full p-3 text-xs rounded-lg border border-slate-300 focus:outline-hidden focus:ring-2 focus:ring-[#1B45A8] font-medium leading-relaxed"
            />
          </div>

          {/* Category, Type, Source */}
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Category</label>
              <input
                type="text"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full h-9 px-3 text-xs rounded-lg border border-slate-300 focus:outline-hidden focus:ring-2 focus:ring-[#1B45A8] font-medium"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Problem Type</label>
              <select
                value={problemType}
                onChange={(e) => setProblemType(e.target.value as any)}
                className="w-full h-9 px-3 text-xs rounded-lg border border-slate-300 focus:outline-hidden focus:ring-2 focus:ring-[#1B45A8] font-medium bg-white"
              >
                <option value="Reactive">Reactive</option>
                <option value="Proactive">Proactive</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Source</label>
              <select
                value={source}
                onChange={(e) => setSource(e.target.value)}
                className="w-full h-9 px-3 text-xs rounded-lg border border-slate-300 focus:outline-hidden focus:ring-2 focus:ring-[#1B45A8] font-medium bg-white"
              >
                <option value="Proactive Investigation">Proactive Investigation</option>
                <option value="Related Incidents">Related Incidents</option>
                <option value="Major Incident">Major Incident</option>
                <option value="Monitoring / Integration">Monitoring / Integration</option>
              </select>
            </div>
          </div>

          {/* Assignment Group & Owner */}
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Assignment Group</label>
              <select
                value={assignmentGroupId}
                onChange={(e) => {
                  setAssignmentGroupId(e.target.value);
                  setAssignedToId("");
                }}
                className="w-full h-9 px-3 text-xs rounded-lg border border-slate-300 focus:outline-hidden focus:ring-2 focus:ring-[#1B45A8] font-medium bg-white"
              >
                <option value="">Select Assignment Group...</option>
                {groups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Assigned Owner</label>
              <select
                value={assignedToId}
                onChange={(e) => setAssignedToId(e.target.value)}
                disabled={!assignmentGroupId}
                className="w-full h-9 px-3 text-xs rounded-lg border border-slate-300 focus:outline-hidden focus:ring-2 focus:ring-[#1B45A8] font-medium bg-white disabled:bg-slate-50 disabled:text-slate-400"
              >
                <option value="">Unassigned</option>
                {groupMembers.map((m: any) => (
                  <option key={m.user_id || m.id} value={m.user_id || m.id}>
                    {m.user?.full_name || m.user?.email || m.name || m.email}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Workflow Automation Option */}
          <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
            <label className="flex items-start gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={autoResolveChildren}
                onChange={(e) => setAutoResolveChildren(e.target.checked)}
                className="mt-0.5 rounded text-[#1B45A8] focus:ring-[#1B45A8]"
              />
              <div className="text-xs">
                <span className="font-bold text-slate-800">
                  Automatically resolve eligible child problems on parent resolution
                </span>
                <p className="text-slate-500 text-[11px] mt-0.5">
                  When resolved, child problems that do not require customer-specific verification will be closed automatically.
                  Child problems requiring verification will transition to the assessment state for individual verification.
                </p>
              </div>
            </label>
          </div>

          {/* Footer Actions */}
          <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-bold text-slate-700 hover:text-slate-900 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={createParentMutation.isPending || isBlockedByCrossCustomer}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-[#1B45A8] hover:bg-[#163888] rounded-lg transition disabled:opacity-50 disabled:cursor-not-allowed shadow-xs"
            >
              {createParentMutation.isPending ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" /> Creating Parent...
                </>
              ) : (
                <>
                  <Layers className="h-3.5 w-3.5" /> Create Parent Problem
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

