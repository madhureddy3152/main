import React, { useState, useMemo } from "react";
import { Link } from "react-router-dom";
import {
  Ticket,
  Search,
  Filter,
  CheckCircle2,
  XCircle,
  Clock,
  AlertTriangle,
  Unlink,
  User,
  ExternalLink,
  ShieldAlert,
  Loader2,
  X
} from "lucide-react";
import { useProblems, useUnlinkIncidentFromProblem, type Problem, type ProblemIncidentLink } from "../../hooks/useProblems";
import { useCustomers } from "../../hooks/useCustomers";
import { formatISTShort } from "../../utils/dateUtils";

const INCIDENT_TABS = [
  { id: "all", label: "All Linked Incidents" },
  { id: "active", label: "Active Incidents" },
  { id: "resolved", label: "Resolved / Closed" },
  { id: "high_priority", label: "High & Critical Priority" },
];

interface FlatLinkedIncident {
  linkId: string;
  incidentId: string;
  incidentNumber: string;
  incidentTitle: string;
  incidentStatus: string;
  incidentPriority: string;
  incidentAssignedTo: string;
  incidentCreatedAt: string;
  problemId: string;
  problemNumber: string;
  problemTitle: string;
  problemStatus: string;
  customerName: string;
}

export function RelatedIncidentsPage() {
  const [activeTab, setActiveTab] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [customerFilter, setCustomerFilter] = useState("all");
  const [priorityFilter, setPriorityFilter] = useState("all");

  // Unlink modal
  const [unlinkTarget, setUnlinkTarget] = useState<FlatLinkedIncident | null>(null);
  const [unlinkReason, setUnlinkReason] = useState("");
  const [unlinkError, setUnlinkError] = useState<string | null>(null);

  const { data: customers = [] } = useCustomers();

  // Fetch problems with linked incidents
  const { data, isLoading, refetch } = useProblems({
    page: 1,
    size: 100,
    customer_id: customerFilter !== "all" ? customerFilter : undefined,
  });

  const unlinkMutation = useUnlinkIncidentFromProblem();

  // Flatten linked incidents across all problems
  const allLinkedIncidents = useMemo<FlatLinkedIncident[]>(() => {
    const problems = data?.items || [];
    const list: FlatLinkedIncident[] = [];

    problems.forEach((p) => {
      if (p.linked_incidents && p.linked_incidents.length > 0) {
        p.linked_incidents.forEach((link) => {
          list.push({
            linkId: link.id,
            incidentId: link.incident_id,
            incidentNumber: link.incident_number || link.incident_id.slice(0, 8),
            incidentTitle: link.incident_title || "Linked Incident Ticket",
            incidentStatus: link.incident_status || "Active",
            incidentPriority: link.incident_priority || "P3 - Moderate",
            incidentAssignedTo: link.incident_assigned_to || "Unassigned",
            incidentCreatedAt: link.incident_created_at || link.created_at,
            problemId: p.id,
            problemNumber: p.problem_number,
            problemTitle: p.title,
            problemStatus: p.status,
            customerName: !p.customer_name || p.customer_name.toLowerCase() === "nan" ? "MSP Internal" : p.customer_name,
          });
        });
      }
    });

    return list;
  }, [data]);

  // Filter
  const filteredIncidents = useMemo(() => {
    return allLinkedIncidents.filter((inc) => {
      // Search
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const match =
          inc.incidentNumber.toLowerCase().includes(q) ||
          inc.incidentTitle.toLowerCase().includes(q) ||
          inc.problemNumber.toLowerCase().includes(q) ||
          inc.customerName.toLowerCase().includes(q);
        if (!match) return false;
      }

      // Priority
      if (priorityFilter !== "all" && !inc.incidentPriority.includes(priorityFilter)) {
        return false;
      }

      // Tabs
      const statusLower = inc.incidentStatus.toLowerCase();
      if (activeTab === "active" && (statusLower.includes("resolved") || statusLower.includes("closed"))) return false;
      if (activeTab === "resolved" && !statusLower.includes("resolved") && !statusLower.includes("closed")) return false;
      if (activeTab === "high_priority" && !inc.incidentPriority.includes("1") && !inc.incidentPriority.includes("2") && !inc.incidentPriority.toLowerCase().includes("critical") && !inc.incidentPriority.toLowerCase().includes("high")) return false;

      return true;
    });
  }, [allLinkedIncidents, searchQuery, priorityFilter, activeTab]);

  const stats = useMemo(() => {
    let active = 0;
    let resolved = 0;
    let highCrit = 0;

    allLinkedIncidents.forEach((inc) => {
      const s = inc.incidentStatus.toLowerCase();
      if (s.includes("resolved") || s.includes("closed")) resolved++;
      else active++;

      if (inc.incidentPriority.includes("1") || inc.incidentPriority.includes("2") || inc.incidentPriority.toLowerCase().includes("critical") || inc.incidentPriority.toLowerCase().includes("high")) {
        highCrit++;
      }
    });

    return { total: allLinkedIncidents.length, active, resolved, highCrit };
  }, [allLinkedIncidents]);

  const handleUnlink = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!unlinkTarget) return;
    setUnlinkError(null);

    if (!unlinkReason.trim()) {
      setUnlinkError("A clear reason is required to unlink an incident from its root cause investigation.");
      return;
    }

    try {
      await unlinkMutation.mutateAsync({
        problemId: unlinkTarget.problemId,
        incidentId: unlinkTarget.incidentId,
        reason: unlinkReason.trim(),
      });
      setUnlinkTarget(null);
      refetch();
    } catch (err: any) {
      setUnlinkError(err?.response?.data?.detail || "Failed to unlink incident.");
    }
  };

  const getPriorityBadgeClass = (priority?: string) => {
    if (!priority) return "bg-slate-50 text-slate-600 border-slate-200 font-medium";
    const p = String(priority);
    if (p.includes("Critical") || p.includes("1")) return "bg-rose-50 text-rose-700 border-rose-200 font-bold";
    if (p.includes("High") || p.includes("2")) return "bg-orange-50 text-orange-700 border-orange-200 font-bold";
    if (p.includes("Moderate") || p.includes("3") || p.includes("Medium")) return "bg-amber-50 text-amber-700 border-amber-200 font-semibold";
    return "bg-slate-50 text-slate-600 border-slate-200 font-medium";
  };

  return (
    <div className="space-y-4 max-w-[1600px] mx-auto w-full">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 bg-white p-4 rounded-lg border border-[#E2E8F0] shadow-2xs">
        <div>
          <div className="flex items-center gap-2">
            <div className="p-2 bg-blue-50 text-[#1F6FEB] rounded-lg">
              <Ticket className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-xl font-black text-[#111827] tracking-tight">
                Related Incidents
              </h1>
              <p className="text-xs text-[#64748B] mt-0.5">
                Review all service desk incidents correlated with problem investigations, track recurring symptom tickets, and manage root-cause associations.
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="bg-white p-3.5 rounded-lg border border-[#E2E8F0] shadow-2xs">
          <p className="text-[11px] font-bold uppercase tracking-wider text-[#64748B]">Total Linked Incidents</p>
          <p className="text-2xl font-black text-[#111827] mt-1">{stats.total}</p>
          <p className="text-[11px] text-slate-400 mt-0.5">Under root-cause analysis</p>
        </div>
        <div className="bg-white p-3.5 rounded-lg border border-[#E2E8F0] shadow-2xs">
          <p className="text-[11px] font-bold uppercase tracking-wider text-amber-700">Active Incidents</p>
          <p className="text-2xl font-black text-amber-600 mt-1">{stats.active}</p>
          <p className="text-[11px] text-amber-600/80 mt-0.5">Awaiting fix or workaround</p>
        </div>
        <div className="bg-white p-3.5 rounded-lg border border-[#E2E8F0] shadow-2xs">
          <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-700">Resolved / Closed</p>
          <p className="text-2xl font-black text-emerald-600 mt-1">{stats.resolved}</p>
          <p className="text-[11px] text-emerald-600/80 mt-0.5">Restored or resolved</p>
        </div>
        <div className="bg-white p-3.5 rounded-lg border border-[#E2E8F0] shadow-2xs">
          <p className="text-[11px] font-bold uppercase tracking-wider text-rose-700">P1 / P2 Priority</p>
          <p className="text-2xl font-black text-rose-600 mt-1">{stats.highCrit}</p>
          <p className="text-[11px] text-rose-600/80 mt-0.5">High-impact tickets</p>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-1.5 border-b border-[#E2E8F0] bg-white px-3 py-1.5 rounded-lg shadow-2xs overflow-x-auto scrollbar-thin">
        {INCIDENT_TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`px-3 py-1.5 text-xs font-bold rounded-md whitespace-nowrap transition cursor-pointer ${
              activeTab === tab.id
                ? "bg-[#0B3D91] text-white shadow-2xs"
                : "text-[#64748B] hover:text-[#111827] hover:bg-slate-100"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Filter Bar */}
      <div className="bg-white p-3.5 rounded-lg border border-[#E2E8F0] shadow-2xs space-y-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative flex-1 min-w-[240px] max-w-sm">
            <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-[#64748B]" />
            <input
              type="text"
              placeholder="Search by Incident #, subject, or problem #..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-3 py-1.5 text-xs rounded-lg border border-[#E2E8F0] bg-white text-[#111827] focus:outline-none focus:ring-2 focus:ring-[#1F6FEB]"
            />
          </div>

          <select
            value={customerFilter}
            onChange={(e) => setCustomerFilter(e.target.value)}
            className="py-1.5 px-2.5 text-xs rounded-lg border border-[#E2E8F0] bg-white text-[#111827] font-medium"
          >
            <option value="all">All Scopes</option>
            <option value="msp">MSP Internal</option>
            {customers.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>

          <select
            value={priorityFilter}
            onChange={(e) => setPriorityFilter(e.target.value)}
            className="py-1.5 px-2.5 text-xs rounded-lg border border-[#E2E8F0] bg-white text-[#111827] font-medium"
          >
            <option value="all">All Priorities</option>
            <option value="P1">P1 Critical</option>
            <option value="P2">P2 High</option>
            <option value="P3">P3 Medium</option>
            <option value="P4">P4 Low</option>
          </select>
        </div>
      </div>

      {/* Incidents Table */}
      <div className="bg-white rounded-lg border border-[#E2E8F0] shadow-2xs overflow-hidden">
        <div className="overflow-x-auto scrollbar-thin">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-[#64748B] font-bold uppercase tracking-wider text-[10.5px]">
                <th className="py-2.5 px-3 whitespace-nowrap">Incident #</th>
                <th className="py-2.5 px-3 min-w-[240px]">Incident Subject & Scope</th>
                <th className="py-2.5 px-3 text-center whitespace-nowrap">Priority</th>
                <th className="py-2.5 px-3 text-center whitespace-nowrap">Incident Status</th>
                <th className="py-2.5 px-3 whitespace-nowrap">Assigned Agent</th>
                <th className="py-2.5 px-3 whitespace-nowrap">Correlated Problem</th>
                <th className="py-2.5 px-3 text-center whitespace-nowrap">Created</th>
                <th className="py-2.5 px-3 text-center whitespace-nowrap">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0]">
              {isLoading ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-[#64748B]">
                    <Loader2 className="h-6 w-6 animate-spin mx-auto text-[#1F6FEB] mb-2" />
                    Loading correlated incident tickets...
                  </td>
                </tr>
              ) : filteredIncidents.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-[#64748B]">
                    <Ticket className="h-8 w-8 mx-auto text-slate-300 mb-2" />
                    <p className="font-bold text-slate-700">No linked incidents found</p>
                    <p className="text-[11px] text-slate-400 mt-0.5">Incidents correlated with problems will display in this consolidated view.</p>
                  </td>
                </tr>
              ) : (
                filteredIncidents.map((inc) => (
                  <tr key={`${inc.problemId}-${inc.incidentId}`} className="hover:bg-slate-50/80 transition">
                    <td className="py-2.5 px-3 font-mono font-bold text-[#1F6FEB] whitespace-nowrap">
                      <Link to={`/incidents/${inc.incidentId}`} className="hover:underline">
                        {inc.incidentNumber}
                      </Link>
                    </td>
                    <td className="py-2.5 px-3">
                      <p className="font-bold text-[#111827] line-clamp-1">{inc.incidentTitle}</p>
                      <p className="text-[11px] text-[#64748B] mt-0.5">{inc.customerName}</p>
                    </td>
                    <td className="py-2.5 px-3 text-center whitespace-nowrap">
                      <span className={`px-2 py-0.5 rounded text-[10.5px] border ${getPriorityBadgeClass(inc.incidentPriority)}`}>
                        {inc.incidentPriority}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-center whitespace-nowrap">
                      <span className="px-2 py-0.5 rounded text-[10.5px] font-bold bg-blue-50 text-blue-700 border border-blue-200">
                        {inc.incidentStatus}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap text-[#64748B]">
                      {inc.incidentAssignedTo}
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <div className="flex items-center gap-1.5">
                        <Link
                          to={`/problems/${inc.problemId}`}
                          className="font-mono font-bold text-indigo-600 hover:underline"
                        >
                          {inc.problemNumber}
                        </Link>
                        <span className="text-[10.5px] text-slate-500 font-medium">({inc.problemStatus})</span>
                      </div>
                    </td>
                    <td className="py-2.5 px-3 text-center text-[#64748B] whitespace-nowrap text-[11px]">
                      {formatISTShort(inc.incidentCreatedAt)}
                    </td>
                    <td className="py-2.5 px-3 text-center whitespace-nowrap">
                      <div className="flex items-center justify-center gap-1.5">
                        <Link
                          to={`/incidents/${inc.incidentId}`}
                          className="px-2 py-1 text-xs font-bold text-[#1F6FEB] hover:bg-blue-50 rounded transition"
                        >
                          View Incident
                        </Link>
                        <button
                          type="button"
                          onClick={() => {
                            setUnlinkTarget(inc);
                            setUnlinkReason("");
                            setUnlinkError(null);
                          }}
                          className="px-2 py-1 text-xs font-bold text-rose-600 hover:bg-rose-50 rounded transition cursor-pointer"
                        >
                          Unlink
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Unlink Modal */}
      {unlinkTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white rounded-lg shadow-2xl border border-[#E2E8F0] w-full max-w-md p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-[#E2E8F0] pb-3">
              <h3 className="text-sm font-black text-[#111827]">
                Unlink Incident from Problem
              </h3>
              <button
                type="button"
                onClick={() => setUnlinkTarget(null)}
                className="text-slate-400 hover:text-slate-600"
              >
                ✕
              </button>
            </div>

            <p className="text-xs text-slate-600">
              You are unlinking Incident <span className="font-mono font-bold text-[#1F6FEB]">{unlinkTarget.incidentNumber}</span> from Problem <span className="font-mono font-bold text-indigo-600">{unlinkTarget.problemNumber}</span>.
            </p>

            {unlinkError && (
              <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700">
                {unlinkError}
              </div>
            )}

            <form onSubmit={handleUnlink} className="space-y-3.5 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Reason for Unlinking <span className="text-red-500">*</span>
                </label>
                <textarea
                  required
                  rows={3}
                  value={unlinkReason}
                  onChange={(e) => setUnlinkReason(e.target.value)}
                  placeholder="Detail why this incident was incorrectly correlated or is caused by a different issue..."
                  className="w-full p-2.5 rounded-lg border border-slate-300 font-medium"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#E2E8F0]">
                <button
                  type="button"
                  onClick={() => setUnlinkTarget(null)}
                  className="px-3.5 py-1.5 text-xs font-bold text-[#64748B] hover:bg-slate-100 rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={unlinkMutation.isPending}
                  className="px-4 py-1.5 text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 rounded-lg shadow-2xs cursor-pointer disabled:opacity-50"
                >
                  {unlinkMutation.isPending ? "Unlinking..." : "Confirm Unlink"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

export default RelatedIncidentsPage;

