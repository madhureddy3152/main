import React, { useState, useMemo, useCallback } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  BookOpen,
  Search,
  Copy,
  Check,
  ChevronLeft,
  ChevronRight,
  Loader2,
  ArrowRight,
  X,
  PlusCircle,
} from "lucide-react";
import { useKnownErrors, type KnownError } from "../../hooks/useProblems";
import { useCustomers } from "../../hooks/useCustomers";
import { formatISTShort } from "../../utils/dateUtils";
import { useAuthStore } from "../../store/authStore";
import { getUserTierInfo } from "../../utils/roleUtils";
import { CreateKnownErrorModal } from "../../components/problem/CreateKnownErrorModal";

const KEDB_TABS = [
  { id: "all", label: "All Known Errors" },
  { id: "active", label: "Active" },
  { id: "workaround", label: "Workaround Available" },
  { id: "fix_pending", label: "Permanent Fix Pending" },
  { id: "retired", label: "Retired" },
];

const WORKAROUND_STATUS_COLORS: Record<string, string> = {
  Draft: "bg-slate-100 text-slate-700 border-slate-200",
  "Pending Approval": "bg-amber-50 text-amber-700 border-amber-200",
  Approved: "bg-emerald-50 text-emerald-700 border-emerald-200",
  Published: "bg-green-50 text-green-700 border-green-200",
  Rejected: "bg-red-50 text-red-700 border-red-200",
  Withdrawn: "bg-gray-100 text-gray-600 border-gray-200",
};

const FIX_STATUS_COLORS: Record<string, string> = {
  "Not Started": "bg-slate-100 text-slate-600 border-slate-200",
  Planned: "bg-blue-50 text-blue-700 border-blue-200",
  "In Progress": "bg-amber-50 text-amber-700 border-amber-200",
  "Pending Verification": "bg-orange-50 text-orange-700 border-orange-200",
  Verified: "bg-emerald-50 text-emerald-700 border-emerald-200",
  Failed: "bg-red-50 text-red-700 border-red-200",
  Cancelled: "bg-gray-100 text-gray-600 border-gray-200",
};

export function KnownErrorDbPage() {
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [customerFilter, setCustomerFilter] = useState("");
  const [workaroundStatusFilter, setWorkaroundStatusFilter] = useState("");
  const [fixStatusFilter, setFixStatusFilter] = useState("");
  const [priorityFilter, setPriorityFilter] = useState("");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [selectedKedb, setSelectedKedb] = useState<KnownError | null>(null);
  const [page, setPage] = useState(1);
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);

  const user = useAuthStore((s) => s.user);
  const tierInfo = getUserTierInfo(user);
  const isProblemManager =
    tierInfo.isProblemManager ||
    tierInfo.isAdmin ||
    user?.role === "problem_manager" ||
    user?.role === "admin" ||
    user?.role === "msp_admin";

  // Debounce search input
  const handleSearchChange = useCallback((v: string) => {
    setSearchQuery(v);
    clearTimeout((window as any).__kedbSearchTimer);
    (window as any).__kedbSearchTimer = setTimeout(() => {
      setDebouncedSearch(v);
      setPage(1);
    }, 350);
  }, []);

  const { data: customers = [] } = useCustomers();

  // Build server-side filter params based on active tab
  const queryParams = useMemo(() => {
    const params: Record<string, any> = { page, size: 25 };
    if (debouncedSearch) params.search = debouncedSearch;
    if (customerFilter) params.customer_id = customerFilter;
    if (fixStatusFilter) params.fix_status = fixStatusFilter;
    if (priorityFilter) params.priority = priorityFilter;

    // Tab-driven overrides
    if (activeTab === "active") {
      params.status = "Active";
      if (workaroundStatusFilter) params.workaround_status = workaroundStatusFilter;
    } else if (activeTab === "retired") {
      params.status = "Retired";
      if (workaroundStatusFilter) params.workaround_status = workaroundStatusFilter;
    } else if (activeTab === "workaround") {
      // Show Approved OR Published workarounds; workaround filter narrows further
      params.workaround_status = workaroundStatusFilter || "Approved";
    } else if (activeTab === "fix_pending") {
      params.status = "Active";
      params.fix_status = fixStatusFilter || "In Progress";
    } else {
      if (workaroundStatusFilter) params.workaround_status = workaroundStatusFilter;
    }

    return params;
  }, [page, debouncedSearch, customerFilter, workaroundStatusFilter, fixStatusFilter, priorityFilter, activeTab]);

  const { data, isLoading } = useKnownErrors(queryParams);
  const items = data?.items ?? [];
  const metrics = data?.metrics;
  const totalPages = data?.total_pages ?? 1;

  const handleCopy = (ke: KnownError) => {
    const text = ke.workaround_instructions ?? ke.root_cause;
    if (!text) return;
    navigator.clipboard.writeText(text);
    setCopiedId(ke.id);
    setTimeout(() => setCopiedId(null), 2500);
  };

  return (
    <div className="space-y-4 max-w-[1600px] mx-auto w-full">
      {/* ── Header ───────────────────────────────────────────────────────── */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 bg-white p-4 rounded-lg border border-[#E2E8F0] shadow-sm">
        <div className="flex items-center gap-2">
          <div className="p-2 bg-[#EBF2FF] text-[#0B3D91] rounded-lg">
            <BookOpen className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-xl font-black text-[#111827] tracking-tight">
              Known Error Database (KEDB)
            </h1>
            <p className="text-xs text-[#64748B] mt-0.5">
              Central repository of diagnosed problems, confirmed root causes, and approved workarounds.
            </p>
          </div>
        </div>

        {isProblemManager && (
          <button
            type="button"
            onClick={() => setIsCreateModalOpen(true)}
            className="px-4 py-2 text-xs font-bold text-white bg-[#0B3D91] hover:bg-[#1F6FEB] rounded-lg shadow-sm transition flex items-center gap-1.5 cursor-pointer shrink-0"
          >
            <PlusCircle className="h-4 w-4" />
            <span>Create Known Error</span>
          </button>
        )}
      </div>

      {/* ── KPI Tiles ────────────────────────────────────────────────────── */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
        {/* Total */}
        <div className="bg-white p-3.5 rounded-lg border border-[#E2E8F0] shadow-sm">
          <p className="text-[11px] font-bold uppercase tracking-wider text-[#64748B]">Total Known Errors</p>
          <p className="text-2xl font-black text-[#111827] mt-1">{metrics?.total_count ?? 0}</p>
          <p className="text-[11px] text-slate-400 mt-0.5">All records</p>
        </div>
        {/* Active */}
        <div
          className="bg-white p-3.5 rounded-lg border border-[#E2E8F0] shadow-sm cursor-pointer hover:border-[#1F6FEB] transition"
          onClick={() => { setActiveTab("active"); setPage(1); }}
        >
          <p className="text-[11px] font-bold uppercase tracking-wider text-[#0B3D91]">Active</p>
          <p className="text-2xl font-black text-[#0B3D91] mt-1">{metrics?.active_count ?? 0}</p>
          <p className="text-[11px] text-[#1F6FEB]/70 mt-0.5">Diagnosed root causes</p>
        </div>
        {/* Approved Workarounds */}
        <div
          className="bg-white p-3.5 rounded-lg border border-[#E2E8F0] shadow-sm cursor-pointer hover:border-emerald-300 transition"
          onClick={() => { setActiveTab("workaround"); setPage(1); }}
        >
          <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-700">Approved Workarounds</p>
          <p className="text-2xl font-black text-emerald-600 mt-1">{metrics?.with_approved_workaround_count ?? 0}</p>
          <p className="text-[11px] text-emerald-600/80 mt-0.5">Actionable recovery</p>
        </div>
        {/* Fix Pending */}
        <div
          className="bg-white p-3.5 rounded-lg border border-[#E2E8F0] shadow-sm cursor-pointer hover:border-amber-300 transition"
          onClick={() => { setActiveTab("fix_pending"); setPage(1); }}
        >
          <p className="text-[11px] font-bold uppercase tracking-wider text-amber-700">Fix Pending</p>
          <p className="text-2xl font-black text-amber-600 mt-1">{metrics?.fix_pending_count ?? 0}</p>
          <p className="text-[11px] text-amber-600/80 mt-0.5">Engineering remediation</p>
        </div>
        {/* Fix Verified */}
        <div className="bg-white p-3.5 rounded-lg border border-[#E2E8F0] shadow-sm">
          <p className="text-[11px] font-bold uppercase tracking-wider text-[#0B3D91]">Fix Verified</p>
          <p className="text-2xl font-black text-[#0B3D91] mt-1">{metrics?.fix_verified_count ?? 0}</p>
          <p className="text-[11px] text-[#1F6FEB]/70 mt-0.5">Permanent fix confirmed</p>
        </div>
        {/* Retired */}
        <div
          className="bg-white p-3.5 rounded-lg border border-[#E2E8F0] shadow-sm cursor-pointer hover:border-slate-300 transition"
          onClick={() => { setActiveTab("retired"); setPage(1); }}
        >
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-600">Retired</p>
          <p className="text-2xl font-black text-slate-500 mt-1">{metrics?.retired_count ?? 0}</p>
          <p className="text-[11px] text-slate-400 mt-0.5">Decommissioned</p>
        </div>
      </div>

      {/* ── Tabs ─────────────────────────────────────────────────────────── */}
      <div className="flex items-center gap-1.5 border-b border-[#E2E8F0] bg-white px-3 py-1.5 rounded-lg shadow-sm overflow-x-auto">
        {KEDB_TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => { setActiveTab(tab.id); setPage(1); }}
            className={`px-3 py-1.5 text-xs font-bold rounded-md whitespace-nowrap transition cursor-pointer ${
              activeTab === tab.id
                ? "bg-[#0B3D91] text-white shadow-sm"
                : "text-[#64748B] hover:text-[#111827] hover:bg-slate-100"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* ── Filter Bar ───────────────────────────────────────────────────── */}
      <div className="bg-white p-3.5 rounded-lg border border-[#E2E8F0] shadow-sm">
        <div className="flex flex-wrap items-center gap-2.5">
          {/* Search */}
          <div className="relative flex-1 min-w-[220px] max-w-sm">
            <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-[#64748B]" />
            <input
              type="text"
              placeholder="Search KEDB #, title, symptoms, root cause..."
              value={searchQuery}
              onChange={(e) => handleSearchChange(e.target.value)}
              className="w-full pl-9 pr-3 py-1.5 text-xs rounded-lg border border-[#E2E8F0] bg-white text-[#111827] focus:outline-none focus:ring-2 focus:ring-[#1F6FEB]"
            />
          </div>

          {/* Customer */}
          <select
            value={customerFilter}
            onChange={(e) => { setCustomerFilter(e.target.value); setPage(1); }}
            className="py-1.5 px-2.5 text-xs rounded-lg border border-[#E2E8F0] bg-white text-[#111827] font-medium focus:outline-none focus:ring-2 focus:ring-[#1F6FEB]"
          >
            <option value="">All Customers</option>
            {customers.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>

          {/* Workaround Status */}
          <select
            value={workaroundStatusFilter}
            onChange={(e) => { setWorkaroundStatusFilter(e.target.value); setPage(1); }}
            className="py-1.5 px-2.5 text-xs rounded-lg border border-[#E2E8F0] bg-white text-[#111827] font-medium focus:outline-none focus:ring-2 focus:ring-[#1F6FEB]"
          >
            <option value="">All Workaround Statuses</option>
            <option value="Draft">Draft</option>
            <option value="Pending Approval">Pending Approval</option>
            <option value="Approved">Approved</option>
            <option value="Published">Published</option>
            <option value="Rejected">Rejected</option>
            <option value="Withdrawn">Withdrawn</option>
          </select>

          {/* Fix Status */}
          <select
            value={fixStatusFilter}
            onChange={(e) => { setFixStatusFilter(e.target.value); setPage(1); }}
            className="py-1.5 px-2.5 text-xs rounded-lg border border-[#E2E8F0] bg-white text-[#111827] font-medium focus:outline-none focus:ring-2 focus:ring-[#1F6FEB]"
          >
            <option value="">All Fix Statuses</option>
            <option value="Not Started">Not Started</option>
            <option value="Planned">Planned</option>
            <option value="In Progress">In Progress</option>
            <option value="Pending Verification">Pending Verification</option>
            <option value="Verified">Verified</option>
            <option value="Failed">Failed</option>
            <option value="Cancelled">Cancelled</option>
          </select>

          {/* Priority */}
          <select
            value={priorityFilter}
            onChange={(e) => { setPriorityFilter(e.target.value); setPage(1); }}
            className="py-1.5 px-2.5 text-xs rounded-lg border border-[#E2E8F0] bg-white text-[#111827] font-medium focus:outline-none focus:ring-2 focus:ring-[#1F6FEB]"
          >
            <option value="">All Priorities</option>
            <option value="P1 - Critical">P1 - Critical</option>
            <option value="P2 - High">P2 - High</option>
            <option value="P3 - Moderate">P3 - Moderate</option>
            <option value="P4 - Low">P4 - Low</option>
          </select>
        </div>
      </div>

      {/* ── KEDB Table ───────────────────────────────────────────────────── */}
      <div className="bg-white rounded-lg border border-[#E2E8F0] shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-[#64748B] font-bold uppercase tracking-wider text-[10.5px]">
                <th className="py-2.5 px-3 whitespace-nowrap">KEDB # / Problem #</th>
                <th className="py-2.5 px-3 min-w-[220px]">Title &amp; Category</th>
                <th className="py-2.5 px-3 min-w-[200px]">Confirmed Root Cause</th>
                <th className="py-2.5 px-3 min-w-[180px]">Workaround</th>
                <th className="py-2.5 px-3 text-center whitespace-nowrap">Fix Status</th>
                <th className="py-2.5 px-3 text-center whitespace-nowrap">Status</th>
                <th className="py-2.5 px-3 text-center whitespace-nowrap">Published</th>
                <th className="py-2.5 px-3 text-center whitespace-nowrap">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0]">
              {isLoading ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-[#64748B]">
                    <Loader2 className="h-6 w-6 animate-spin mx-auto text-[#1F6FEB] mb-2" />
                    <span className="block text-sm">Loading Known Error Database…</span>
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-[#64748B]">
                    <BookOpen className="h-8 w-8 mx-auto text-slate-300 mb-2" />
                    <p className="font-bold text-slate-700">No known error records found</p>
                    <p className="text-[11px] text-slate-400 mt-0.5">
                      Problems published as Known Errors will appear here.
                    </p>
                  </td>
                </tr>
              ) : (
                items.map((ke) => {
                  const hasApprovedWorkaround =
                    ke.workaround_status === "Approved" || ke.workaround_status === "Published";
                  return (
                    <tr key={ke.id} className="hover:bg-slate-50/80 transition">
                      {/* KEDB # / Problem # */}
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <div className="space-y-1">
                          <div className="flex items-center gap-1.5">
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-black bg-[#EBF2FF] text-[#0B3D91] border border-[#BFDBFE]">
                              KEDB
                            </span>
                            <span className="font-mono font-bold text-[#111827] text-[11px]">
                              {ke.kedb_number}
                            </span>
                          </div>
                          {ke.problem_number && (
                            <Link
                              to={`/problems/${ke.problem_id}`}
                              className="font-mono text-[10.5px] text-[#1F6FEB] hover:underline"
                            >
                              {ke.problem_number}
                            </Link>
                          )}
                        </div>
                      </td>

                      {/* Title & Category */}
                      <td className="py-2.5 px-3">
                        <p className="font-bold text-[#111827] line-clamp-1">{ke.title}</p>
                        <p className="text-[11px] text-[#64748B] mt-0.5">
                          {ke.category ?? "—"}
                          {ke.subcategory ? ` › ${ke.subcategory}` : ""}
                        </p>
                      </td>

                      {/* Root Cause */}
                      <td className="py-2.5 px-3 max-w-xs">
                        <p
                          className="text-slate-700 line-clamp-2 text-[11.5px] font-medium"
                          title={ke.root_cause}
                        >
                          {ke.root_cause}
                        </p>
                      </td>

                      {/* Workaround */}
                      <td className="py-2.5 px-3 max-w-xs">
                        {ke.workaround_instructions && hasApprovedWorkaround ? (
                          <div className="p-2 bg-emerald-50/70 border border-emerald-200/80 rounded-md">
                            <p
                              className="text-emerald-950 font-mono text-[11px] line-clamp-2"
                              title={ke.workaround_instructions}
                            >
                              {ke.workaround_instructions}
                            </p>
                            <div className="flex items-center justify-between mt-1 pt-1 border-t border-emerald-200/50">
                              <span
                                className={`text-[10px] font-bold px-1.5 py-0.5 rounded border ${WORKAROUND_STATUS_COLORS[ke.workaround_status] ?? "bg-slate-100 text-slate-600"}`}
                              >
                                {ke.workaround_status}
                              </span>
                              <button
                                type="button"
                                onClick={() => handleCopy(ke)}
                                className="text-[10px] font-bold text-emerald-700 hover:text-emerald-900 flex items-center gap-1 cursor-pointer"
                              >
                                {copiedId === ke.id ? (
                                  <><Check className="h-3 w-3 text-emerald-600" /> Copied!</>
                                ) : (
                                  <><Copy className="h-3 w-3" /> Copy</>
                                )}
                              </button>
                            </div>
                          </div>
                        ) : (
                          <span
                            className={`text-[10.5px] font-bold px-2 py-1 rounded border inline-block ${WORKAROUND_STATUS_COLORS[ke.workaround_status] ?? "bg-slate-100 text-slate-500"}`}
                          >
                            {ke.workaround_status ?? "Draft"}
                          </span>
                        )}
                      </td>

                      {/* Fix Status */}
                      <td className="py-2.5 px-3 text-center whitespace-nowrap">
                        <span
                          className={`px-2 py-0.5 rounded text-[10.5px] font-bold border ${FIX_STATUS_COLORS[ke.fix_status] ?? "bg-slate-100 text-slate-600"}`}
                        >
                          {ke.fix_status}
                        </span>
                      </td>

                      {/* Status */}
                      <td className="py-2.5 px-3 text-center whitespace-nowrap">
                        <span
                          className={`px-2 py-0.5 rounded text-[10.5px] font-bold border ${
                            ke.status === "Active"
                              ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                              : "bg-slate-100 text-slate-600 border-slate-200"
                          }`}
                        >
                          {ke.status}
                        </span>
                      </td>

                      {/* Published */}
                      <td className="py-2.5 px-3 text-center text-[#64748B] whitespace-nowrap text-[11px]">
                        {ke.published_at
                          ? formatISTShort(ke.published_at)
                          : ke.created_at
                          ? formatISTShort(ke.created_at)
                          : "—"}
                      </td>

                      {/* Actions */}
                      <td className="py-2.5 px-3 text-center whitespace-nowrap">
                        <div className="flex items-center justify-center gap-1.5">
                          <Link
                            to={`/problems/known-errors/${ke.id}`}
                            className="px-2.5 py-1 text-xs font-bold text-[#1F6FEB] hover:bg-blue-50 rounded transition"
                          >
                            View
                          </Link>
                          <button
                            type="button"
                            onClick={() => setSelectedKedb(ke)}
                            className="px-2 py-1 text-xs font-bold text-slate-700 hover:bg-slate-100 rounded transition cursor-pointer"
                          >
                            Details
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        {totalPages > 1 && (
          <div className="flex items-center justify-between px-4 py-3 border-t border-[#E2E8F0] bg-[#F8FAFC]">
            <span className="text-xs text-[#64748B]">
              Page {page} of {totalPages} ({data?.total ?? 0} total)
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="px-2.5 py-1 text-xs font-bold border border-[#E2E8F0] rounded hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="px-2.5 py-1 text-xs font-bold border border-[#E2E8F0] rounded hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* ── Quick Details Modal ───────────────────────────────────────────── */}
      {selectedKedb && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
          <div className="bg-white rounded-lg shadow-2xl border border-[#E2E8F0] w-full max-w-xl p-5 space-y-4 max-h-[90vh] overflow-y-auto">
            {/* Modal Header */}
            <div className="flex items-start justify-between border-b border-[#E2E8F0] pb-3">
              <div>
                <div className="flex items-center gap-2 mb-0.5">
                  <span className="px-1.5 py-0.5 rounded text-[10px] font-black bg-[#EBF2FF] text-[#0B3D91] border border-[#BFDBFE]">
                    KEDB
                  </span>
                  <span className="font-mono font-bold text-[#111827]">{selectedKedb.kedb_number}</span>
                  {selectedKedb.problem_number && (
                    <span className="font-mono text-[11px] text-[#1F6FEB]">
                      / {selectedKedb.problem_number}
                    </span>
                  )}
                </div>
                <h3 className="text-sm font-black text-[#111827]">{selectedKedb.title}</h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedKedb(null)}
                className="text-slate-400 hover:text-slate-600 cursor-pointer ml-3 flex-shrink-0"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="space-y-3 text-xs">
              {selectedKedb.symptoms && (
                <div>
                  <span className="font-bold text-slate-700 block mb-1">Symptoms</span>
                  <div className="p-2.5 bg-slate-50 rounded-lg border border-slate-200 text-slate-700 whitespace-pre-wrap">
                    {selectedKedb.symptoms}
                  </div>
                </div>
              )}
              <div>
                <span className="font-bold text-slate-700 block mb-1">Confirmed Root Cause</span>
                <div className="p-2.5 bg-slate-50 rounded-lg border border-slate-200 text-slate-800 font-medium whitespace-pre-wrap">
                  {selectedKedb.root_cause}
                </div>
              </div>
              {selectedKedb.technical_diagnosis && (
                <div>
                  <span className="font-bold text-slate-700 block mb-1">Technical Diagnosis</span>
                  <div className="p-2.5 bg-slate-50 rounded-lg border border-slate-200 text-slate-700 whitespace-pre-wrap">
                    {selectedKedb.technical_diagnosis}
                  </div>
                </div>
              )}
              {selectedKedb.workaround_instructions &&
                (selectedKedb.workaround_status === "Approved" ||
                  selectedKedb.workaround_status === "Published") && (
                  <div>
                    <span className="font-bold text-slate-700 block mb-1">Approved Workaround</span>
                    <div className="p-2.5 bg-emerald-50 rounded-lg border border-emerald-200 text-emerald-950 font-mono text-[11px] whitespace-pre-wrap">
                      {selectedKedb.workaround_instructions}
                    </div>
                  </div>
                )}
              {selectedKedb.permanent_fix_description && (
                <div>
                  <span className="font-bold text-slate-700 block mb-1">Permanent Fix</span>
                  <div className="p-2.5 bg-blue-50 rounded-lg border border-blue-200 text-blue-900">
                    {selectedKedb.permanent_fix_description}
                  </div>
                </div>
              )}
            </div>

            {/* Modal Footer */}
            <div className="flex items-center justify-between pt-3 border-t border-[#E2E8F0]">
              {(selectedKedb.workaround_status === "Approved" ||
                selectedKedb.workaround_status === "Published") &&
                selectedKedb.workaround_instructions && (
                  <button
                    type="button"
                    onClick={() => handleCopy(selectedKedb)}
                    className="px-3.5 py-1.5 text-xs font-bold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg transition flex items-center gap-1.5 cursor-pointer"
                  >
                    {copiedId === selectedKedb.id ? (
                      <><Check className="h-3.5 w-3.5" /> Copied!</>
                    ) : (
                      <><Copy className="h-3.5 w-3.5" /> Copy Workaround</>
                    )}
                  </button>
                )}
              <div className="flex items-center gap-2 ml-auto">
                <button
                  type="button"
                  onClick={() => setSelectedKedb(null)}
                  className="px-3.5 py-1.5 text-xs font-bold text-[#64748B] hover:bg-slate-100 rounded-lg cursor-pointer"
                >
                  Close
                </button>
                <Link
                  to={`/problems/known-errors/${selectedKedb.id}`}
                  className="px-4 py-1.5 text-xs font-bold text-white bg-[#0B3D91] hover:bg-[#1F6FEB] rounded-lg shadow-sm flex items-center gap-1.5"
                >
                  Open Full Record <ArrowRight className="h-3 w-3" />
                </Link>
              </div>
            </div>
          </div>
        </div>
      )}
      {/* Global Create Known Error Modal */}
      {isCreateModalOpen && (
        <CreateKnownErrorModal
          isOpen={isCreateModalOpen}
          onClose={() => setIsCreateModalOpen(false)}
        />
      )}
    </div>
  );
}

export default KnownErrorDbPage;
