import React, { useState } from "react";
import { X, Search, Link2, AlertCircle, Loader2, Check } from "lucide-react";
import { useProblems, useBatchLinkIncidentsToProblem } from "../../hooks/useProblems";

interface LinkToExistingProblemModalProps {
  isOpen: boolean;
  onClose: () => void;
  selectedIncidents?: Array<{
    id: string;
    ticket_number: string;
    title: string;
    customer_id?: string;
  }>;
  incidentIds?: string[];
  incidentNumbers?: string[];
  onSuccess?: (problemId: string) => void;
  onLinked?: () => void;
}

export function LinkToExistingProblemModal({
  isOpen,
  onClose,
  selectedIncidents = [],
  incidentIds: propIncidentIds,
  incidentNumbers: propIncidentNumbers,
  onSuccess,
  onLinked,
}: LinkToExistingProblemModalProps) {
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const incidentsList = Array.isArray(selectedIncidents) ? selectedIncidents : [];

  // Derive customer ID if all selected incidents belong to the same customer
  const firstCustomer = incidentsList[0]?.customer_id;
  const isUniformCustomer = incidentsList.length > 0 && incidentsList.every((inc) => inc?.customer_id === firstCustomer);
  const effectiveCustomerId = isUniformCustomer ? firstCustomer : undefined;

  const { data: problemsData, isLoading } = useProblems({
    search: search || undefined,
    status: statusFilter === "all" ? undefined : statusFilter,
    customer_id: effectiveCustomerId,
    size: 50,
  }, { enabled: isOpen });

  const batchLinkMutation = useBatchLinkIncidentsToProblem();

  if (!isOpen) return null;

  const problems = problemsData?.items || [];
  const incidentIds = incidentsList.length > 0
    ? incidentsList.map((i) => i.id)
    : (propIncidentIds || []);

  const handleLinkToProblem = async (problemId: string) => {
    setErrorMsg(null);
    try {
      await batchLinkMutation.mutateAsync({
        problemId,
        incidentIds,
        linkReason: `Linked from Incident Management multi-select (${incidentIds.length} incidents)`,
      });
      if (onSuccess) {
        onSuccess(problemId);
      }
      if (onLinked) {
        onLinked();
      }
      onClose();
    } catch (err: any) {
      const msg =
        err.response?.data?.detail || err.message || "Failed to link incidents to problem.";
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
              <Link2 className="h-4 w-4 text-[#1B45A8]" /> Link Incidents to Existing Problem
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Correlate {incidentsList.length} selected incident{incidentsList.length > 1 ? "s" : ""}
              {incidentsList.length > 0 && (
                <>
                  {" "}(
                  {incidentsList.slice(0, 3).map((i) => i?.ticket_number || "—").join(", ")}
                  {incidentsList.length > 3 ? ` +${incidentsList.length - 3} more` : ""}
                  )
                </>
              )} under an active problem record.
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

        {/* Search & Filter */}
        <div className="p-4 border-b border-slate-100 bg-white flex items-center gap-3">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search problems by number (PRB...), title, or owner..."
              className="w-full pl-9 pr-4 py-2 text-xs font-medium border border-slate-300 rounded-lg focus:outline-hidden focus:border-[#1B45A8] focus:ring-1 focus:ring-[#1B45A8]"
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="text-xs font-bold border border-slate-300 rounded-lg px-3 py-2 bg-slate-50 text-slate-700 cursor-pointer focus:outline-hidden focus:border-[#1B45A8]"
            title="Filter problems by lifecycle status"
          >
            <option value="all">All Problems</option>
            <option value="active">Active Problems</option>
            <option value="Resolved">Resolved (for RCA)</option>
            <option value="Closed">Closed</option>
          </select>
        </div>

        {errorMsg && (
          <div className="mx-6 mt-3 p-3 rounded-lg bg-red-50 border border-red-200 text-red-800 text-xs flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Problems Table */}
        <div className="flex-1 overflow-y-auto min-h-0">
          {isLoading ? (
            <div className="p-12 text-center text-slate-500">
              <Loader2 className="h-6 w-6 animate-spin mx-auto text-[#1B45A8] mb-2" />
              <p className="text-xs font-bold">Loading active problems...</p>
            </div>
          ) : problems.length === 0 ? (
            <div className="p-12 text-center text-slate-500">
              <p className="text-xs font-bold">No active problem records found.</p>
              <p className="text-[11px] text-slate-400 mt-1">
                You can create a new problem record for these incidents instead.
              </p>
            </div>
          ) : (
            <table className="w-full text-left border-collapse text-xs">
              <thead className="bg-slate-50 sticky top-0 border-b border-slate-200 text-slate-600 font-extrabold uppercase text-[11px]">
                <tr>
                  <th className="py-2.5 pl-6 pr-3 whitespace-nowrap">Problem ID</th>
                  <th className="px-3 py-2.5 whitespace-nowrap min-w-[200px]">Title</th>
                  <th className="px-3 py-2.5 whitespace-nowrap">Priority</th>
                  <th className="px-3 py-2.5 whitespace-nowrap">Status</th>
                  <th className="px-3 py-2.5 whitespace-nowrap">Linked</th>
                  <th className="py-2.5 pl-3 pr-6 text-right whitespace-nowrap">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {problems.map((prob) => (
                  <tr key={prob.id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-2.5 pl-6 pr-3 font-mono font-bold text-[#1B45A8] whitespace-nowrap">
                      {prob.problem_number}
                    </td>
                    <td className="px-3 py-2.5 max-w-[280px] whitespace-nowrap" title={prob.title}>
                      <div className="truncate font-bold text-slate-900">{prob.title}</div>
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap font-bold text-slate-700">
                      {prob.priority}
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap">
                      <span className="px-2 py-0.5 rounded-lg text-[10px] font-bold bg-blue-50 text-blue-700 border border-blue-200">
                        {prob.status}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap text-slate-600">
                      <span className="inline-flex items-center px-1.5 py-0.5 rounded-lg text-[10px] font-bold bg-slate-100 text-slate-700">
                        {prob.linked_incidents_count || 0} incidents
                      </span>
                    </td>
                    <td className="py-2.5 pl-3 pr-6 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => handleLinkToProblem(prob.id)}
                        disabled={batchLinkMutation.isPending}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-bold bg-[#1B45A8] text-white hover:bg-[#153784] transition shadow-2xs cursor-pointer disabled:opacity-50"
                      >
                        <Link2 className="h-3 w-3" /> Link Incidents
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-3 border-t border-slate-200 bg-slate-50/80 flex items-center justify-between">
          <span className="text-xs text-slate-500 font-semibold">
            {selectedIncidents.length} incident(s) ready to be linked
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg text-xs font-bold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 transition cursor-pointer"
          >
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}

