import React, { useState, useMemo } from "react";
import { X, Search, AlertCircle, Link2, Loader2, Check } from "lucide-react";
import { useProblems, useLinkChildProblems, type Problem } from "../../hooks/useProblems";

interface LinkChildProblemModalProps {
  isOpen: boolean;
  onClose: () => void;
  parentProblem: Problem;
  onSuccess?: () => void;
}

export function LinkChildProblemModal({
  isOpen,
  onClose,
  parentProblem,
  onSuccess,
}: LinkChildProblemModalProps) {
  const [searchTerm, setSearchTerm] = useState("");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [linkReason, setLinkReason] = useState("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const linkMutation = useLinkChildProblems();

  // Fetch candidate problems scoped to customer if parent is customer-scoped
  const { data, isLoading } = useProblems({
    search: searchTerm.trim() || undefined,
    customer_id: parentProblem.customer_id || undefined,
    status: "active",
    size: 50,
  }, { enabled: isOpen });

  const candidateProblems = useMemo(() => {
    if (!data?.items) return [];
    return data.items.filter((p) => {
      if (p.id === parentProblem.id) return false;
      if (p.parent_id) return false;
      if (p.status === "Closed" || p.status === "Cancelled") return false;
      return true;
    });
  }, [data, parentProblem.id]);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleSelectAll = () => {
    if (selectedIds.length === candidateProblems.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(candidateProblems.map((p) => p.id));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (selectedIds.length === 0) {
      setErrorMsg("Please select at least one problem to link as a child.");
      return;
    }

    try {
      await linkMutation.mutateAsync({
        parentId: parentProblem.id,
        childProblemIds: selectedIds,
        linkReason: linkReason.trim() || undefined,
      });
      setSelectedIds([]);
      setLinkReason("");
      onSuccess?.();
      onClose();
    } catch (err: any) {
      console.error("Link child problems failed:", err);
      const msg = err.response?.data?.detail || err.message || "Failed to link child problems.";
      setErrorMsg(msg);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4 overflow-y-auto">
      <div className="bg-white rounded-xl shadow-2xl border border-slate-200 w-full max-w-2xl overflow-hidden my-8">
        {/* Header */}
        <div className="px-6 py-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-lg bg-[#EEF6FD] text-[#1B45A8] flex items-center justify-center font-bold">
              <Link2 className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">Link Child Problems</h2>
              <p className="text-xs text-slate-500">
                Link existing problems to Parent Problem{" "}
                <span className="font-mono font-bold text-[#1B45A8]">
                  {parentProblem.problem_number}
                </span>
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

          {/* Search box */}
          <div className="relative">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search problems by ID, title, or service..."
              className="w-full h-9 pl-9 pr-3 text-xs rounded-lg border border-slate-300 focus:outline-hidden focus:ring-2 focus:ring-[#1B45A8] font-medium"
            />
          </div>

          {/* Candidates List */}
          <div className="border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-3 py-2 bg-slate-100 border-b border-slate-200 flex items-center justify-between text-xs font-bold text-slate-700">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={
                    candidateProblems.length > 0 &&
                    selectedIds.length === candidateProblems.length
                  }
                  onChange={handleSelectAll}
                  className="rounded text-[#1B45A8] focus:ring-[#1B45A8]"
                />
                <span>Select All Available ({candidateProblems.length})</span>
              </label>
              <span>{selectedIds.length} Selected</span>
            </div>

            <div className="max-h-56 overflow-y-auto divide-y divide-slate-100">
              {isLoading ? (
                <div className="p-6 text-center text-slate-400 text-xs">
                  <Loader2 className="h-5 w-5 animate-spin mx-auto mb-1 text-[#1B45A8]" />
                  Loading candidate problems...
                </div>
              ) : candidateProblems.length === 0 ? (
                <div className="p-6 text-center text-slate-400 text-xs">
                  No candidate problems available to link.
                </div>
              ) : (
                candidateProblems.map((prob) => {
                  const isChecked = selectedIds.includes(prob.id);
                  return (
                    <div
                      key={prob.id}
                      onClick={() => toggleSelect(prob.id)}
                      className={`p-2.5 flex items-center justify-between text-xs cursor-pointer transition ${
                        isChecked ? "bg-blue-50/70" : "hover:bg-slate-50"
                      }`}
                    >
                      <div className="flex items-center gap-2.5 flex-1 min-w-0 pr-3">
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onClick={(e) => e.stopPropagation()}
                          onChange={() => toggleSelect(prob.id)}
                          className="rounded text-[#1B45A8] focus:ring-[#1B45A8] cursor-pointer"
                        />
                        <span className="font-mono font-bold text-[#1B45A8] shrink-0">
                          {prob.problem_number}
                        </span>
                        <span className="font-medium text-slate-800 truncate" title={prob.title}>
                          {prob.title}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-slate-100 text-slate-600">
                          {prob.customer_name || "MSP Internal"}
                        </span>
                        <span className="px-2 py-0.5 rounded-lg text-[10px] font-bold bg-slate-100 text-slate-700">
                          {prob.status}
                        </span>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Optional Link Reason */}
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              Link Reason (Optional)
            </label>
            <input
              type="text"
              value={linkReason}
              onChange={(e) => setLinkReason(e.target.value)}
              placeholder="e.g. Root cause traced to same infrastructure component"
              className="w-full h-9 px-3 text-xs rounded-lg border border-slate-300 focus:outline-hidden focus:ring-2 focus:ring-[#1B45A8] font-medium"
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
              disabled={linkMutation.isPending || selectedIds.length === 0}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-[#1B45A8] hover:bg-[#163888] rounded-lg transition disabled:opacity-50 disabled:cursor-not-allowed shadow-xs"
            >
              {linkMutation.isPending ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" /> Linking...
                </>
              ) : (
                <>
                  <Link2 className="h-3.5 w-3.5" /> Link Selected ({selectedIds.length})
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

