import React, { useState, useMemo } from "react";
import { X, AlertCircle, ShieldAlert, GitMerge, Loader2, CheckCircle2, Info } from "lucide-react";
import { useMergeDuplicateProblems, type Problem } from "../../hooks/useProblems";

interface MergeDuplicatesModalProps {
  isOpen: boolean;
  onClose: () => void;
  selectedProblems: Problem[];
  onSuccess?: (survivingProblemId: string) => void;
}

export function MergeDuplicatesModal({
  isOpen,
  onClose,
  selectedProblems,
  onSuccess,
}: MergeDuplicatesModalProps) {
  const mergeMutation = useMergeDuplicateProblems();

  const [survivorId, setSurvivorId] = useState<string>(
    selectedProblems[0]?.id || ""
  );
  const [mergeReason, setMergeReason] = useState("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Check customer isolation
  const customerIds = useMemo(() => {
    return Array.from(new Set(selectedProblems.map((p) => p.customer_id || "msp_internal")));
  }, [selectedProblems]);

  const customerNames = useMemo(() => {
    return Array.from(
      new Set(selectedProblems.map((p) => p.customer_name || "MSP Internal"))
    );
  }, [selectedProblems]);

  const isCrossCustomerViolation = customerIds.length > 1;

  // Set default survivor when modal opens
  React.useEffect(() => {
    if (isOpen && selectedProblems.length > 0) {
      if (!selectedProblems.some((p) => p.id === survivorId)) {
        setSurvivorId(selectedProblems[0].id);
      }
      setMergeReason("");
      setErrorMsg(null);
    }
  }, [isOpen, selectedProblems]);

  if (!isOpen) return null;

  const survivor = selectedProblems.find((p) => p.id === survivorId);
  const duplicates = selectedProblems.filter((p) => p.id !== survivorId);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (isCrossCustomerViolation) {
      setErrorMsg(
        "Customer Isolation Violation: Cannot merge problems belonging to different customer environments (" +
          customerNames.join(", ") +
          "). Each customer's problems must remain strictly isolated."
      );
      return;
    }

    if (!survivorId) {
      setErrorMsg("Please select the surviving problem record.");
      return;
    }

    if (duplicates.length === 0) {
      setErrorMsg("At least one problem must be selected to merge into the survivor.");
      return;
    }

    if (!mergeReason.trim() || mergeReason.trim().length < 5) {
      setErrorMsg("Please provide a comprehensive merge reason (minimum 5 characters).");
      return;
    }

    try {
      await mergeMutation.mutateAsync({
        surviving_problem_id: survivorId,
        duplicate_problem_ids: duplicates.map((d) => d.id),
        merge_reason: mergeReason.trim(),
      });
      onSuccess?.(survivorId);
      onClose();
    } catch (err: any) {
      console.error("Merge duplicates failed:", err);
      const msg = err.response?.data?.detail || err.message || "Failed to merge duplicate problems.";
      setErrorMsg(msg);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4 overflow-y-auto">
      <div className="bg-white rounded-xl shadow-2xl border border-slate-200 w-full max-w-2xl overflow-hidden my-8">
        {/* Header */}
        <div className="px-6 py-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-lg bg-amber-50 text-amber-700 flex items-center justify-center font-bold">
              <GitMerge className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">Merge Duplicate Problems</h2>
              <p className="text-xs text-slate-500">
                Consolidate duplicate problem investigations into a single master record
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

          {/* Customer Isolation Alert */}
          {isCrossCustomerViolation ? (
            <div className="p-3.5 bg-rose-50 border border-rose-300 rounded-lg flex items-start gap-2.5 text-xs text-rose-800">
              <ShieldAlert className="h-5 w-5 text-rose-600 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="font-bold">Customer Isolation Violation</p>
                <p className="leading-relaxed">
                  The selected problems belong to different customer scopes:{" "}
                  <span className="font-semibold underline">{customerNames.join(", ")}</span>.
                  Customer environments cannot be merged into each other. If these problems share a common underlying technical issue, use{" "}
                  <strong>Create Parent Problem</strong> instead.
                </p>
              </div>
            </div>
          ) : (
            <div className="p-3 bg-blue-50 border border-blue-200 rounded-lg flex items-start gap-2.5 text-xs text-blue-900">
              <Info className="h-4 w-4 text-[#1B45A8] shrink-0 mt-0.5" />
              <div className="text-[11px] leading-relaxed">
                Customer Scope: <span className="font-bold">{customerNames[0] || "MSP Internal"}</span>.
                All linked incidents from duplicate records will be transferred to the survivor without duplicates.
                Duplicates will be marked closed with closure reason <strong>"Duplicate Problem"</strong>.
              </div>
            </div>
          )}

          {/* Select Surviving Problem */}
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5">
              Select Surviving (Master) Problem <span className="text-red-500">*</span>
            </label>
            <div className="space-y-2 border border-slate-200 rounded-lg p-3 bg-slate-50/50">
              {selectedProblems.map((prob) => {
                const isSelected = prob.id === survivorId;
                return (
                  <label
                    key={prob.id}
                    className={`flex items-start gap-3 p-3 rounded-lg border cursor-pointer transition ${
                      isSelected
                        ? "bg-white border-[#1B45A8] ring-1 ring-[#1B45A8] shadow-xs"
                        : "bg-white border-slate-200 hover:border-slate-300"
                    }`}
                  >
                    <input
                      type="radio"
                      name="survivorSelection"
                      value={prob.id}
                      checked={isSelected}
                      onChange={() => setSurvivorId(prob.id)}
                      className="mt-1 text-[#1B45A8] focus:ring-[#1B45A8]"
                    />
                    <div className="flex-1 text-xs">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-bold text-[#1B45A8]">{prob.problem_number}</span>
                          <span className="font-bold text-slate-900">{prob.title}</span>
                        </div>
                        <span className="px-2 py-0.5 rounded-lg text-[10px] font-bold bg-slate-100 text-slate-700">
                          {prob.status}
                        </span>
                      </div>
                      <div className="mt-1 flex items-center gap-4 text-[11px] text-slate-500">
                        <span>Priority: <strong>{prob.priority}</strong></span>
                        <span>Incidents: <strong>{prob.linked_incidents_count || 0}</strong></span>
                        <span>Group: <strong>{prob.assignment_group_name || prob.assigned_group || "Unassigned"}</strong></span>
                      </div>
                    </div>
                  </label>
                );
              })}
            </div>
          </div>

          {/* Merge Summary Preview */}
          {survivor && duplicates.length > 0 && (
            <div className="p-3 bg-slate-100 rounded-lg border border-slate-200 text-xs space-y-1">
              <p className="font-bold text-slate-800">Merge Action Summary:</p>
              <ul className="list-disc list-inside text-[11px] text-slate-600 space-y-0.5">
                <li>
                  Surviving Master Problem: <strong>{survivor.problem_number}</strong>
                </li>
                <li>
                  Closed as Duplicates:{" "}
                  <strong>{duplicates.map((d) => d.problem_number).join(", ")}</strong>
                </li>
                <li>
                  Total incidents transferred:{" "}
                  <strong>
                    {duplicates.reduce((sum, d) => sum + (d.linked_incidents_count || 0), 0)}
                  </strong>
                </li>
              </ul>
            </div>
          )}

          {/* Merge Reason */}
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              Merge Audit Reason <span className="text-red-500">*</span>
            </label>
            <textarea
              required
              rows={3}
              value={mergeReason}
              onChange={(e) => setMergeReason(e.target.value)}
              placeholder="Explain why these problems represent duplicate root causes and were consolidated..."
              className="w-full p-3 text-xs rounded-lg border border-slate-300 focus:outline-hidden focus:ring-2 focus:ring-[#1B45A8] font-medium leading-relaxed"
            />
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
              disabled={mergeMutation.isPending || isCrossCustomerViolation}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-amber-600 hover:bg-amber-700 rounded-lg transition disabled:opacity-50 disabled:cursor-not-allowed shadow-xs"
            >
              {mergeMutation.isPending ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" /> Merging Duplicates...
                </>
              ) : (
                <>
                  <GitMerge className="h-3.5 w-3.5" /> Confirm & Merge Duplicates
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

