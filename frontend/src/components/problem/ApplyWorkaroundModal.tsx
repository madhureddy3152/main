import React, { useState, useEffect, useMemo } from "react";
import {
  X,
  AlertCircle,
  Wrench,
  CheckCircle2,
  Loader2,
  BookOpen,
  Search,
  Copy,
  Check,
  ShieldAlert,
  RotateCcw,
  CheckSquare,
  ExternalLink,
} from "lucide-react";
import {
  usePublishedWorkarounds,
  useApplyWorkaroundRecordToIncident,
  type ProblemWorkaround,
} from "../../hooks/useProblems";

interface ApplyWorkaroundModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess?: () => void;
  incidentId: string;
  incidentNumber: string;
  linkedProblems?: Array<{
    problem_id: string;
    problem_number: string;
    problem_title?: string;
  }>;
}

export function ApplyWorkaroundModal({
  isOpen,
  onClose,
  onSuccess,
  incidentId,
  incidentNumber,
  linkedProblems = [],
}: ApplyWorkaroundModalProps) {
  const [searchTerm, setSearchTerm] = useState("");
  const [selectedWorkaroundId, setSelectedWorkaroundId] = useState<string>("");
  const [executionNotes, setExecutionNotes] = useState("");
  const [outcome, setOutcome] = useState<"Successful" | "Partially Successful" | "Failed">("Successful");
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  // Fetch approved & published workarounds
  const { data: publishedData, isLoading: isLoadingPublished } = usePublishedWorkarounds({
    search: searchTerm.trim() || undefined,
  });

  const applyMutation = useApplyWorkaroundRecordToIncident();

  const workarounds = useMemo(() => {
    if (Array.isArray(publishedData)) return publishedData;
    if (Array.isArray(publishedData?.items)) return publishedData.items;
    return [];
  }, [publishedData]);

  // Set default selection when workarounds load or linked problems change
  useEffect(() => {
    if (Array.isArray(workarounds) && workarounds.length > 0 && !selectedWorkaroundId) {
      // First check if any published workaround belongs to one of the incident's linked problems
      const safeLinked = Array.isArray(linkedProblems) ? linkedProblems : [];
      const linkedProblemIds = new Set(safeLinked.map((p) => p.problem_id));
      const matchingLinked = workarounds.find((w) => linkedProblemIds.has(w.problem_id));

      if (matchingLinked) {
        setSelectedWorkaroundId(matchingLinked.id);
      } else {
        setSelectedWorkaroundId(workarounds[0].id);
      }
    }
  }, [workarounds, linkedProblems, selectedWorkaroundId]);

  const selectedWorkaround = useMemo(() => {
    return workarounds.find((w) => w.id === selectedWorkaroundId) || null;
  }, [workarounds, selectedWorkaroundId]);

  if (!isOpen) return null;

  const handleCopyInstructions = () => {
    if (!selectedWorkaround?.instructions) return;
    navigator.clipboard.writeText(selectedWorkaround.instructions);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!selectedWorkaroundId || !selectedWorkaround) {
      setError("Please select an approved and published workaround to apply.");
      return;
    }

    try {
      await applyMutation.mutateAsync({
        workaroundId: selectedWorkaround.id,
        data: {
          incident_id: incidentId,
          execution_notes: executionNotes.trim() || undefined,
          outcome,
        },
      });

      setSuccess(`Workaround ${selectedWorkaround.workaround_number} successfully applied and documented in incident timeline!`);
      if (onSuccess) {
        try {
          onSuccess();
        } catch {
          // ignore
        }
      }
      setTimeout(() => {
        setSuccess(null);
        onClose();
      }, 1600);
    } catch (err: any) {
      const msg = err.response?.data?.detail || "Failed to apply workaround to incident.";
      setError(typeof msg === "string" ? msg : JSON.stringify(msg));
    }
  };

  const linkedProblemIds = new Set(linkedProblems.map((p) => p.problem_id));

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="relative w-full max-w-3xl bg-white rounded-xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 bg-slate-50/70">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-emerald-100 text-emerald-800 flex items-center justify-center shrink-0">
              <Wrench className="w-5 h-5 text-emerald-700" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-base font-extrabold text-slate-900">
                  Apply Published Workaround
                </h3>
                <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-300">
                  Approved & Published Only
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                Execute approved problem recovery procedure for Incident <span className="font-mono font-bold text-[#0B3D91]">{incidentNumber}</span>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-600 p-1.5 rounded-lg hover:bg-slate-100 transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-4 text-xs">
          {error && (
            <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg font-medium text-rose-700 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
              <span>{error}</span>
            </div>
          )}

          {success && (
            <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg font-semibold text-emerald-800 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
              <span>{success}</span>
            </div>
          )}

          {/* Search & Workaround Selector */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="block font-bold text-slate-800">
                Select Approved Workaround (WRK Record) <span className="text-rose-600">*</span>
              </label>
              <span className="text-[11px] text-slate-500">
                {workarounds.length} published workaround{workarounds.length === 1 ? "" : "s"} available
              </span>
            </div>

            {/* Quick Filter Search */}
            <div className="relative">
              <Search className="w-4 h-4 absolute left-3 top-2.5 text-slate-400 pointer-events-none" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search by WRK ID (e.g. WRK000001), PRB ID (PRB000014), title, or keywords..."
                className="w-full pl-9 pr-3 py-2 border border-slate-300 rounded-lg text-xs font-medium text-slate-900 bg-white focus:ring-2 focus:ring-[#0B3D91] focus:border-transparent"
              />
            </div>

            {isLoadingPublished ? (
              <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg flex items-center justify-center gap-2 text-slate-500">
                <Loader2 className="w-4 h-4 animate-spin text-[#0B3D91]" />
                <span>Loading published workarounds...</span>
              </div>
            ) : workarounds.length === 0 ? (
              <div className="p-4 bg-amber-50 border border-amber-200 rounded-lg text-amber-800 text-center">
                <p className="font-bold">No published workarounds found.</p>
                <p className="text-[11px] text-amber-700 mt-1">
                  Only workarounds reviewed and published by Problem Managers can be applied to incidents.
                </p>
              </div>
            ) : (
              <select
                value={selectedWorkaroundId}
                onChange={(e) => setSelectedWorkaroundId(e.target.value)}
                className="w-full text-xs px-3 py-2.5 border border-slate-300 rounded-lg bg-white font-medium text-slate-900 focus:ring-2 focus:ring-[#0B3D91] cursor-pointer"
              >
                {workarounds.map((wrk) => {
                  const isLinked = linkedProblemIds.has(wrk.problem_id);
                  return (
                    <option key={wrk.id} value={wrk.id}>
                      {isLinked ? "⭐ [Linked Problem] " : ""}
                      {wrk.workaround_number} - {wrk.title} (Problem: {wrk.problem_number || "PRB"})
                    </option>
                  );
                })}
              </select>
            )}
          </div>

          {/* Selected Workaround Full Preview */}
          {selectedWorkaround && (
            <div className="p-4 bg-slate-50/80 border border-slate-200 rounded-xl space-y-3">
              {/* Top metadata strip */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2.5">
                <div className="flex items-center gap-2">
                  <span className="font-mono font-bold text-xs px-2 py-0.5 rounded bg-blue-100 text-[#0B3D91] border border-blue-200">
                    {selectedWorkaround.workaround_number}
                  </span>
                  <span className="font-mono text-xs px-2 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-300">
                    Linked Problem: {selectedWorkaround.problem_number || "PRB"}
                  </span>
                  {linkedProblemIds.has(selectedWorkaround.problem_id) && (
                    <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-800 border border-amber-300">
                      Linked to this Incident
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-300">
                    {selectedWorkaround.status}
                  </span>
                  {selectedWorkaround.usage_count > 0 && (
                    <span className="text-[11px] text-slate-500 font-medium">
                      Applied {selectedWorkaround.usage_count} times
                    </span>
                  )}
                </div>
              </div>

              {/* Title & Summary */}
              <div>
                <h4 className="font-extrabold text-sm text-slate-900">
                  {selectedWorkaround.title}
                </h4>
                {selectedWorkaround.summary && (
                  <p className="text-slate-600 text-xs mt-0.5">{selectedWorkaround.summary}</p>
                )}
              </div>

              {/* Operational Instructions */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <span className="font-bold text-slate-800 flex items-center gap-1.5 text-xs">
                    <BookOpen className="w-3.5 h-3.5 text-[#0B3D91]" /> Step-by-Step Instructions
                  </span>
                  <button
                    type="button"
                    onClick={handleCopyInstructions}
                    className="inline-flex items-center gap-1 text-[11px] font-bold text-[#0B3D91] hover:text-[#082a66] cursor-pointer"
                  >
                    {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copied ? "Copied" : "Copy Steps"}</span>
                  </button>
                </div>
                <div className="bg-white p-3 rounded-lg border border-slate-300 font-mono text-[11px] text-slate-800 whitespace-pre-wrap leading-relaxed max-h-48 overflow-y-auto">
                  {selectedWorkaround.instructions}
                </div>
              </div>

              {/* Prerequisites & Rollback side by side */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
                {selectedWorkaround.prerequisites && (
                  <div className="p-2.5 bg-amber-50/70 border border-amber-200 rounded-lg">
                    <div className="flex items-center gap-1.5 font-bold text-amber-900 text-[11px] mb-1">
                      <ShieldAlert className="w-3.5 h-3.5 text-amber-700" />
                      <span>Prerequisites & Requirements</span>
                    </div>
                    <p className="text-[11px] text-slate-700 whitespace-pre-wrap">
                      {selectedWorkaround.prerequisites}
                    </p>
                  </div>
                )}

                {selectedWorkaround.rollback_steps && (
                  <div className="p-2.5 bg-rose-50/70 border border-rose-200 rounded-lg">
                    <div className="flex items-center gap-1.5 font-bold text-rose-900 text-[11px] mb-1">
                      <RotateCcw className="w-3.5 h-3.5 text-rose-700" />
                      <span>Rollback Procedure</span>
                    </div>
                    <p className="text-[11px] text-slate-700 whitespace-pre-wrap">
                      {selectedWorkaround.rollback_steps}
                    </p>
                  </div>
                )}
              </div>

              {/* Verification Steps if present */}
              {selectedWorkaround.verification_steps && (
                <div className="p-2.5 bg-blue-50/70 border border-blue-200 rounded-lg">
                  <div className="flex items-center gap-1.5 font-bold text-blue-900 text-[11px] mb-1">
                    <CheckSquare className="w-3.5 h-3.5 text-[#0B3D91]" />
                    <span>Post-Execution Verification</span>
                  </div>
                  <p className="text-[11px] text-slate-700 whitespace-pre-wrap">
                    {selectedWorkaround.verification_steps}
                  </p>
                </div>
              )}
            </div>
          )}

          {/* Execution Outcome */}
          <div>
            <label className="block font-bold text-slate-800 mb-1">
              Execution Outcome <span className="text-rose-600">*</span>
            </label>
            <div className="grid grid-cols-3 gap-2">
              {(["Successful", "Partially Successful", "Failed"] as const).map((opt) => (
                <button
                  key={opt}
                  type="button"
                  onClick={() => setOutcome(opt)}
                  className={`px-3 py-2 text-xs font-bold rounded-lg border transition text-center cursor-pointer ${
                    outcome === opt
                      ? opt === "Successful"
                        ? "bg-emerald-600 text-white border-emerald-600 shadow-2xs"
                        : opt === "Partially Successful"
                        ? "bg-amber-500 text-white border-amber-500 shadow-2xs"
                        : "bg-rose-600 text-white border-rose-600 shadow-2xs"
                      : "bg-white text-slate-700 border-slate-300 hover:bg-slate-50"
                  }`}
                >
                  {opt}
                </button>
              ))}
            </div>
          </div>

          {/* Execution Notes */}
          <div>
            <label className="block font-bold text-slate-800 mb-1">
              Agent Execution Findings & Notes
            </label>
            <textarea
              rows={3}
              value={executionNotes}
              onChange={(e) => setExecutionNotes(e.target.value)}
              className="w-full text-xs px-3 py-2 border border-slate-300 rounded-lg bg-white text-slate-900 focus:ring-2 focus:ring-[#0B3D91]"
              placeholder="Record diagnostic observations, command outputs, or any notes during workaround execution..."
            />
          </div>

          {/* Footer Actions */}
          <div className="flex items-center justify-between pt-4 border-t border-slate-200">
            <div className="text-[11px] text-slate-500">
              Applying this workaround increments its usage metric and logs a permanent entry in this incident's audit timeline.
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100 rounded-lg transition cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={applyMutation.isPending}
                className="px-4 py-2 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition shadow-xs cursor-pointer flex items-center gap-1.5 disabled:opacity-50"
              >
                {applyMutation.isPending ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Applying...</span>
                  </>
                ) : (
                  <>
                    <Wrench className="w-3.5 h-3.5" />
                    <span>Log Workaround Execution</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
