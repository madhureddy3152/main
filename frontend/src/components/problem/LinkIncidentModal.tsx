import React, { useState } from "react";
import { X, Search, Link2, Check, AlertCircle, Loader2 } from "lucide-react";
import { useIncidents } from "../../hooks/useIncidents";
import { useLinkIncidentToProblem } from "../../hooks/useProblems";

interface LinkIncidentModalProps {
  isOpen: boolean;
  onClose: () => void;
  problemId: string;
  problemNumber?: string;
  alreadyLinkedIncidentIds?: string[];
  alreadyLinkedIds?: string[];
  customerScopeId?: string;
  customerId?: string;
}

export function LinkIncidentModal({
  isOpen,
  onClose,
  problemId,
  problemNumber,
  alreadyLinkedIncidentIds = [],
  alreadyLinkedIds = [],
  customerScopeId,
  customerId,
}: LinkIncidentModalProps) {
  const [search, setSearch] = useState("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const effectiveCustomerId = customerId || customerScopeId;
  const effectiveLinkedIds = alreadyLinkedIds.length > 0 ? alreadyLinkedIds : alreadyLinkedIncidentIds;

  const { data: incidentData, isLoading } = useIncidents({
    search: search || undefined,
    customer_id: effectiveCustomerId || undefined,
    page_size: 50,
  });

  const linkMutation = useLinkIncidentToProblem();

  if (!isOpen) return null;

  const incidents = incidentData?.items || [];

  const handleLink = async (incidentId: string) => {
    setErrorMsg(null);
    try {
      await linkMutation.mutateAsync({ problemId, incidentId });
    } catch (err: any) {
      const msg = err.response?.data?.detail || err.message || "Failed to link incident.";
      setErrorMsg(typeof msg === "string" ? msg : JSON.stringify(msg));
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-150">
      <div className="bg-white rounded-lg shadow-2xl border border-slate-200 w-full max-w-3xl max-h-[85vh] flex flex-col overflow-hidden animate-in zoom-in-95 duration-150">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 bg-slate-50/80">
          <div>
            <h3 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
              <Link2 className="h-4 w-4 text-[#1B45A8]" /> Link Incidents to Problem
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Select recurring incidents to correlate under this problem record for RCA.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Search bar */}
        <div className="p-4 border-b border-slate-100 bg-white">
          <div className="relative">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by incident number (INC...), title, or requester..."
              className="w-full pl-9 pr-4 py-2 text-xs font-medium border border-slate-300 rounded-lg focus:outline-hidden focus:border-[#1B45A8] focus:ring-1 focus:ring-[#1B45A8]"
            />
          </div>
        </div>

        {errorMsg && (
          <div className="mx-6 mt-3 p-3 rounded-lg bg-red-50 border border-red-200 text-red-800 text-xs flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Incidents Table */}
        <div className="flex-1 overflow-y-auto min-h-0">
          {isLoading ? (
            <div className="p-12 text-center text-slate-500">
              <Loader2 className="h-6 w-6 animate-spin mx-auto text-[#1B45A8] mb-2" />
              <p className="text-xs font-bold">Loading available incidents...</p>
            </div>
          ) : incidents.length === 0 ? (
            <div className="p-12 text-center text-slate-500">
              <p className="text-xs font-bold">No matching incidents found.</p>
              <p className="text-[11px] text-slate-400 mt-1">Try refining your search keyword.</p>
            </div>
          ) : (
            <table className="w-full text-left border-collapse text-xs">
              <thead className="bg-slate-50 sticky top-0 border-b border-slate-200 text-slate-600 font-extrabold uppercase text-[11px]">
                <tr>
                  <th className="py-2.5 pl-6 pr-3 whitespace-nowrap">Incident</th>
                  <th className="px-3 py-2.5 whitespace-nowrap min-w-[200px]">Title</th>
                  <th className="px-3 py-2.5 whitespace-nowrap">Priority</th>
                  <th className="px-3 py-2.5 whitespace-nowrap">Status</th>
                  <th className="px-3 py-2.5 whitespace-nowrap">Assignee</th>
                  <th className="py-2.5 pl-3 pr-6 text-right whitespace-nowrap">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {incidents.map((inc) => {
                  const isLinkedToThis = effectiveLinkedIds.includes(inc.id) || (inc.linked_problems && inc.linked_problems.some((p: any) => p.id === problemId));
                  const linkedToOther = !isLinkedToThis && inc.linked_problems && inc.linked_problems.length > 0 ? inc.linked_problems[0] : null;

                  return (
                    <tr key={inc.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-2.5 pl-6 pr-3 font-mono font-bold text-[#1B45A8] whitespace-nowrap">
                        {inc.ticket_number}
                      </td>
                      <td className="px-3 py-2.5 max-w-[260px] whitespace-nowrap" title={inc.title}>
                        <div className="truncate font-medium text-slate-900">{inc.title}</div>
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap font-bold text-slate-700">
                        {inc.priority}
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <span className="px-2 py-0.5 rounded-lg text-[10px] font-bold bg-slate-100 text-slate-700">
                          {inc.status}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap text-slate-600">
                        {inc.assigned_to_name || "Unassigned"}
                      </td>
                      <td className="py-2.5 pl-3 pr-6 text-right whitespace-nowrap">
                        {isLinkedToThis ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 bg-emerald-50 px-2 py-1 rounded-md border border-emerald-200">
                            <Check className="h-3 w-3" /> Linked
                          </span>
                        ) : linkedToOther ? (
                          <span
                            className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-800 bg-amber-50 px-2 py-1 rounded-md border border-amber-200"
                            title={`Already linked to Problem ${linkedToOther.problem_number}. An incident can be linked to only one problem at a time. Unlink it from ${linkedToOther.problem_number} first before linking it here.`}
                          >
                            Linked to {linkedToOther.problem_number}
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleLink(inc.id)}
                            disabled={linkMutation.isPending}
                            className="inline-flex items-center gap-1 px-3 py-1 rounded-lg text-xs font-bold bg-[#1B45A8] text-white hover:bg-[#153784] transition shadow-2xs cursor-pointer disabled:opacity-50"
                          >
                            <Link2 className="h-3 w-3" /> Link
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-3 border-t border-slate-200 bg-slate-50/80 flex items-center justify-between">
          <span className="text-xs text-slate-500 font-semibold">
            {effectiveLinkedIds.length} incident(s) currently linked
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg text-xs font-bold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 transition cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}

