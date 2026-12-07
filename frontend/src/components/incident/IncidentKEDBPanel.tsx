import React, { useState, useEffect } from "react";
import { Link } from "react-router-dom";
import {
  BookOpen, Search, Copy, Check, Wrench, CheckCircle2,
  AlertCircle, ExternalLink, Loader2, Link2, Filter, AlertTriangle
} from "lucide-react";
import {
  useSearchKEDBForIncident, useApplyKEDBWorkaroundToIncident,
  type KEDBSearchResult
} from "../../hooks/useProblems";
import { api } from "../../lib/api";
import { formatISTShort } from "../../utils/dateUtils";

interface IncidentKEDBPanelProps {
  incidentId: string;
  incidentNumber: string;
  category?: string;
  affectedService?: string;
  configurationItem?: string;
  title?: string;
  description?: string;
  isClosed?: boolean;
}

interface WorkaroundExecutionHistory {
  id: string;
  incident_id: string;
  kedb_id?: string;
  kedb_number?: string;
  problem_id: string;
  executed_at: string;
  workaround_summary: string;
  execution_notes?: string;
  outcome: string;
  executed_by_name?: string;
}

export function IncidentKEDBPanel({
  incidentId,
  incidentNumber,
  category,
  affectedService,
  configurationItem,
  title,
  description,
  isClosed,
}: IncidentKEDBPanelProps) {
  const [searchQuery, setSearchQuery] = useState(title || "");
  const [selectedCategory, setSelectedCategory] = useState(category || "");
  const [selectedService, setSelectedService] = useState(affectedService || "");
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Apply Workaround state
  const [applyingKe, setApplyingKe] = useState<KEDBSearchResult | null>(null);
  const [outcome, setOutcome] = useState<"Successful" | "Partially Successful" | "Failed">("Successful");
  const [executionNotes, setExecutionNotes] = useState("");
  const [linkToProblem, setLinkToProblem] = useState(true);
  const [applySuccess, setApplySuccess] = useState<string | null>(null);
  const [applyError, setApplyError] = useState<string | null>(null);

  // Workaround executions history for this incident
  const [executions, setExecutions] = useState<WorkaroundExecutionHistory[]>([]);
  const [loadingExecutions, setLoadingExecutions] = useState(false);

  const applyWorkaroundMutation = useApplyKEDBWorkaroundToIncident();

  // Search KEDB query (only returns Active + Approved/Published)
  const { data: searchResults = [], isLoading: isSearching, refetch } = useSearchKEDBForIncident({
    q: searchQuery.trim() || undefined,
    category: selectedCategory.trim() || undefined,
    affected_service: selectedService.trim() || undefined,
    configuration_item: configurationItem?.trim() || undefined,
  });

  // Fetch incident workaround executions
  const fetchExecutions = async () => {
    try {
      setLoadingExecutions(true);
      const res = await api.get(`/problems/incidents/${incidentId}/workarounds`);
      setExecutions(res.data || []);
    } catch {
      // Fallback: endpoint might not exist yet; ignore silently
    } finally {
      setLoadingExecutions(false);
    }
  };

  useEffect(() => {
    fetchExecutions();
  }, [incidentId]);

  const handleCopy = (ke: KEDBSearchResult) => {
    const text = ke.workaround_instructions || ke.root_cause;
    if (!text) return;
    navigator.clipboard.writeText(text);
    setCopiedId(ke.id);
    setTimeout(() => setCopiedId(null), 2500);
  };

  const handleApplySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!applyingKe) return;
    setApplyError(null);

    try {
      await applyWorkaroundMutation.mutateAsync({
        incidentId,
        data: {
          kedb_id: applyingKe.id,
          incident_id: incidentId,
          workaround_summary: applyingKe.workaround_instructions || "Approved workaround instructions executed",
          execution_notes: executionNotes.trim() || undefined,
          outcome,
          link_incident_to_problem: linkToProblem,
        },
      });

      setApplySuccess(`Workaround from ${applyingKe.kedb_number} recorded as ${outcome}. Incident remains in progress.`);
      setApplyingKe(null);
      setExecutionNotes("");
      fetchExecutions();
      setTimeout(() => setApplySuccess(null), 5000);
    } catch (err: any) {
      setApplyError(err?.response?.data?.detail || "Failed to apply workaround.");
    }
  };

  return (
    <div className="space-y-4">
      {/* Header Banner */}
      <div className="bg-white p-4 rounded-lg border border-[#E2E8F0] shadow-2xs space-y-3">
        <div className="flex items-center gap-2.5">
          <div className="p-2 bg-[#EBF2FF] text-[#0B3D91] rounded-lg">
            <BookOpen className="h-5 w-5" />
          </div>
          <div>
            <h3 className="text-sm font-black text-[#111827]">Known Error Database (KEDB) Search</h3>
            <p className="text-xs text-[#64748B]">
              Search diagnosed root causes and approved service recovery workarounds. Applying a workaround records execution without resolving the incident.
            </p>
          </div>
        </div>

        {/* Search controls */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 pt-2">
          <div className="relative md:col-span-2">
            <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-[#64748B]" />
            <input
              type="text"
              placeholder="Search symptoms, error codes, root causes..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-3 py-1.5 text-xs rounded-lg border border-[#E2E8F0] bg-white text-[#111827] focus:outline-none focus:ring-2 focus:ring-[#1F6FEB]"
            />
          </div>
          <button
            type="button"
            onClick={() => refetch()}
            className="px-4 py-1.5 text-xs font-bold text-white bg-[#0B3D91] hover:bg-[#1F6FEB] rounded-lg shadow-2xs cursor-pointer flex items-center justify-center gap-1.5"
          >
            <Search className="h-3.5 w-3.5" />
            Search KEDB
          </button>
        </div>
      </div>

      {applySuccess && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs font-medium text-emerald-800 flex items-center gap-2">
          <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
          <span>{applySuccess}</span>
        </div>
      )}

      {applyError && (
        <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs font-medium text-red-800 flex items-center gap-2">
          <AlertCircle className="h-4 w-4 text-red-600 shrink-0" />
          <span>{applyError}</span>
        </div>
      )}

      {/* Apply Modal */}
      {applyingKe && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white rounded-lg shadow-2xl border border-[#E2E8F0] w-full max-w-lg p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-[#E2E8F0] pb-2.5">
              <div className="flex items-center gap-2">
                <Wrench className="h-4 w-4 text-[#0B3D91]" />
                <h3 className="text-sm font-black text-[#111827]">Apply Workaround to Incident {incidentNumber}</h3>
              </div>
              <button
                type="button"
                onClick={() => setApplyingKe(null)}
                className="text-slate-400 hover:text-slate-600 text-xs"
              >
                ✕
              </button>
            </div>

            <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg text-xs space-y-1.5">
              <div className="flex items-center gap-2">
                <span className="font-mono font-bold text-[#0B3D91]">{applyingKe.kedb_number}</span>
                <span className="text-[#64748B]">·</span>
                <span className="font-bold text-[#111827]">{applyingKe.title}</span>
              </div>
              <p className="text-[#64748B] text-[11px] font-mono whitespace-pre-wrap bg-white p-2 rounded border border-slate-200">
                {applyingKe.workaround_instructions}
              </p>
            </div>

            <form onSubmit={handleApplySubmit} className="space-y-3 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Execution Outcome *</label>
                <select
                  value={outcome}
                  onChange={(e) => setOutcome(e.target.value as any)}
                  className="w-full p-2 rounded-lg border border-[#E2E8F0] font-medium"
                >
                  <option value="Successful">Successful — Workaround recovered service</option>
                  <option value="Partially Successful">Partially Successful — Partial relief, still degraded</option>
                  <option value="Failed">Failed — Workaround did not resolve symptom</option>
                </select>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Execution Notes & Evidence</label>
                <textarea
                  rows={3}
                  value={executionNotes}
                  onChange={(e) => setExecutionNotes(e.target.value)}
                  placeholder="Describe execution steps, observed results, error logs or screenshots..."
                  className="w-full p-2 rounded-lg border border-[#E2E8F0] font-sans"
                />
              </div>

              <label className="flex items-center gap-2 cursor-pointer font-medium text-slate-700 pt-1">
                <input
                  type="checkbox"
                  checked={linkToProblem}
                  onChange={(e) => setLinkToProblem(e.target.checked)}
                  className="rounded text-[#0B3D91]"
                />
                <span>Link this incident to source Problem record ({applyingKe.problem_number || "Problem"})</span>
              </label>

              <div className="p-2.5 bg-[#EBF2FF] border border-[#BFDBFE] rounded-lg text-[11px] text-[#0B3D91]">
                <AlertTriangle className="h-3.5 w-3.5 inline mr-1" />
                Applying a workaround will <strong>NOT</strong> resolve this incident. The incident status, SLA clock and investigation remain active.
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#E2E8F0]">
                <button
                  type="button"
                  onClick={() => setApplyingKe(null)}
                  className="px-3 py-1.5 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={applyWorkaroundMutation.isPending}
                  className="px-4 py-1.5 text-xs font-bold text-white bg-[#0B3D91] hover:bg-[#1F6FEB] rounded-lg shadow-2xs disabled:opacity-50 cursor-pointer"
                >
                  {applyWorkaroundMutation.isPending ? "Recording..." : "Record Workaround Execution"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Search Results */}
      <div className="bg-white rounded-lg border border-[#E2E8F0] shadow-2xs overflow-hidden">
        <div className="px-4 py-3 border-b border-[#E2E8F0] bg-[#F8FAFC] flex items-center justify-between">
          <span className="text-xs font-bold text-[#111827]">
            Matching Approved Known Errors ({searchResults.length})
          </span>
          <span className="text-[11px] text-[#64748B]">Only approved/published workarounds shown</span>
        </div>

        {isSearching ? (
          <div className="p-8 text-center text-xs text-[#64748B]">
            <Loader2 className="h-5 w-5 animate-spin mx-auto text-[#1F6FEB] mb-2" />
            Searching Known Error Database...
          </div>
        ) : searchResults.length === 0 ? (
          <div className="p-8 text-center text-xs text-[#64748B]">
            <BookOpen className="h-6 w-6 mx-auto text-slate-300 mb-2" />
            <p className="font-bold text-slate-700">No matching Known Errors found</p>
            <p className="text-[11px] text-slate-400 mt-0.5">Try searching with other symptoms or error message keywords.</p>
          </div>
        ) : (
          <div className="divide-y divide-[#E2E8F0]">
            {searchResults.map((ke) => (
              <div key={ke.id} className="p-4 space-y-3 hover:bg-slate-50/60 transition">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2">
                      <span className="px-1.5 py-0.5 rounded text-[10px] font-black bg-[#EBF2FF] text-[#0B3D91] border border-[#BFDBFE]">
                        KEDB
                      </span>
                      <span className="font-mono font-bold text-[#0B3D91] text-xs">{ke.kedb_number}</span>
                      {ke.problem_number && (
                        <>
                          <span className="text-slate-300">/</span>
                          <span className="font-mono text-[11px] text-[#1F6FEB]">{ke.problem_number}</span>
                        </>
                      )}
                      <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                        {ke.workaround_status}
                      </span>
                    </div>
                    <h4 className="text-xs font-bold text-[#111827]">{ke.title}</h4>
                    {ke.category && (
                      <p className="text-[11px] text-[#64748B]">{ke.category}{ke.affected_service ? ` · ${ke.affected_service}` : ""}</p>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleCopy(ke)}
                      className="px-2.5 py-1 text-xs font-bold text-[#0B3D91] bg-white border border-[#BFDBFE] hover:bg-[#EBF2FF] rounded-lg transition flex items-center gap-1 cursor-pointer"
                    >
                      {copiedId === ke.id ? <><Check className="h-3 w-3" /> Copied</> : <><Copy className="h-3 w-3" /> Copy Instructions</>}
                    </button>
                    {!isClosed && (
                      <button
                        type="button"
                        onClick={() => setApplyingKe(ke)}
                        className="px-3 py-1 text-xs font-bold text-white bg-[#0B3D91] hover:bg-[#1F6FEB] rounded-lg shadow-2xs transition flex items-center gap-1 cursor-pointer"
                      >
                        <Wrench className="h-3 w-3" />
                        Apply Workaround
                      </button>
                    )}
                    <Link
                      to={`/problems/known-errors/${ke.id}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="p-1 text-[#64748B] hover:text-[#0B3D91] cursor-pointer"
                      title="Open full KEDB record"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                    </Link>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                  <div>
                    <span className="text-[10.5px] font-bold uppercase tracking-wider text-[#64748B] block mb-0.5">
                      Confirmed Root Cause
                    </span>
                    <p className="p-2 bg-slate-50 rounded border border-slate-200 text-slate-800 line-clamp-2">
                      {ke.root_cause}
                    </p>
                  </div>
                  <div>
                    <span className="text-[10.5px] font-bold uppercase tracking-wider text-emerald-800 block mb-0.5">
                      Approved Workaround Instructions
                    </span>
                    <p className="p-2 bg-emerald-50 rounded border border-emerald-200 text-emerald-950 font-mono text-[11px] line-clamp-2">
                      {ke.workaround_instructions || "Standard recovery steps applied."}
                    </p>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Past Executions on This Incident */}
      {executions.length > 0 && (
        <div className="bg-white rounded-lg border border-[#E2E8F0] shadow-2xs p-4 space-y-3">
          <h4 className="text-xs font-bold text-[#111827]">
            Workaround Executions on this Incident ({executions.length})
          </h4>
          <div className="divide-y divide-[#E2E8F0] text-xs">
            {executions.map((ex) => (
              <div key={ex.id} className="py-2.5 flex items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-bold text-[#0B3D91]">{ex.kedb_number || "Workaround"}</span>
                    <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                      ex.outcome === "Successful" ? "bg-emerald-50 text-emerald-700" :
                      ex.outcome === "Partially Successful" ? "bg-amber-50 text-amber-700" :
                      "bg-red-50 text-red-700"
                    }`}>
                      {ex.outcome}
                    </span>
                    <span className="text-[#64748B] text-[11px]">
                      {ex.executed_by_name ? `by ${ex.executed_by_name}` : ""} on {formatISTShort(ex.executed_at)}
                    </span>
                  </div>
                  {ex.execution_notes && (
                    <p className="text-slate-700 mt-1 text-[11.5px] whitespace-pre-wrap">{ex.execution_notes}</p>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export default IncidentKEDBPanel;
