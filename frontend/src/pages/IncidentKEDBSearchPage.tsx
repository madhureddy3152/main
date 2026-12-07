import React, { useState, useMemo, useCallback } from "react";
import { Link, Navigate } from "react-router-dom";
import {
  BookOpen, Search, Copy, Check, Filter, X,
  CheckCircle2, AlertTriangle, Wrench, Shield,
  Layers, ExternalLink, RefreshCw, BarChart3,
  TrendingUp, AlertCircle, Info, Activity
} from "lucide-react";
import {
  useSearchKEDBForIncident,
  useKEDBOperationalMetrics,
  type KEDBSearchResult,
} from "../hooks/useProblems";
import { useAuthStore } from "../store/authStore";
import { getUserTierInfo } from "../utils/roleUtils";
import { formatISTShort } from "../utils/dateUtils";

export function IncidentKEDBSearchPage() {
  const user = useAuthStore((s) => s.user);
  const tierInfo = getUserTierInfo(user);
  if (tierInfo.isEndUser) {
    return <Navigate to="/incidents" replace />;
  }
  const isManagerOrAdmin =
    tierInfo.isManager ||
    tierInfo.isAdmin ||
    tierInfo.isProblemManager ||
    user?.role === "manager" ||
    user?.role === "admin" ||
    user?.role === "msp_admin";

  const [activeTab, setActiveTab] = useState<"search" | "metrics">("search");
  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [subcategoryFilter, setSubcategoryFilter] = useState("");
  const [serviceFilter, setServiceFilter] = useState("");
  const [ciFilter, setCiFilter] = useState("");

  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [viewDetailModal, setViewDetailModal] = useState<KEDBSearchResult | null>(null);

  // Debounce search query
  const handleQueryChange = useCallback((val: string) => {
    setSearchQuery(val);
    const handler = setTimeout(() => {
      setDebouncedQuery(val);
    }, 350);
    return () => clearTimeout(handler);
  }, []);

  // Fetch KEDB search results (backend filters to Active + Approved/Published only)
  const {
    data: searchResults = [],
    isLoading: isSearching,
    refetch,
    isRefetching,
  } = useSearchKEDBForIncident({
    q: debouncedQuery.trim() || undefined,
    category: categoryFilter.trim() || undefined,
    subcategory: subcategoryFilter.trim() || undefined,
    affected_service: serviceFilter.trim() || undefined,
    configuration_item: ciFilter.trim() || undefined,
    enabled: true,
  });

  // Fetch operational metrics for Incident / Problem Managers
  const { data: metricsData, isLoading: isLoadingMetrics } = useKEDBOperationalMetrics();

  const handleCopyWorkaround = (ke: KEDBSearchResult) => {
    const text = ke.workaround_instructions || ke.root_cause;
    if (!text) return;
    navigator.clipboard.writeText(text);
    setCopiedId(ke.id);
    setTimeout(() => setCopiedId(null), 2500);
  };

  const handleClearFilters = () => {
    setSearchQuery("");
    setDebouncedQuery("");
    setCategoryFilter("");
    setSubcategoryFilter("");
    setServiceFilter("");
    setCiFilter("");
  };

  const hasActiveFilters = Boolean(
    searchQuery.trim() || categoryFilter || subcategoryFilter || serviceFilter || ciFilter
  );

  return (
    <div className="flex-1 overflow-y-auto bg-[#F5F7FA] min-h-screen">
      {/* Header */}
      <div className="bg-white border-b border-[#E2E8F0] px-6 py-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-[#EEF2F6] text-[#0B3D91] rounded-xl border border-[#D0D7DE]">
              <BookOpen className="h-6 w-6 text-[#0B3D91]" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-xl font-black text-[#111827] tracking-tight">
                  Known Errors / KEDB Search
                </h1>
                <span className="px-2 py-0.5 text-[11px] font-bold bg-[#EBF2FF] text-[#0B3D91] border border-[#BFDBFE] rounded-lg">
                  Central ITIL Repository
                </span>
              </div>
              <p className="text-xs text-[#64748B] mt-0.5">
                Search verified workarounds and diagnosed root causes to expedite incident mitigation.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => refetch()}
              disabled={isRefetching}
              className="px-3 py-1.5 text-xs font-bold text-[#0B3D91] bg-white border border-[#D0D7DE] hover:bg-[#EEF2F6] rounded-lg transition flex items-center gap-1.5 cursor-pointer shadow-2xs"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isRefetching ? "animate-spin" : ""}`} />
              <span>Refresh</span>
            </button>
          </div>
        </div>

        {/* Navigation Tabs (Available if Manager/Admin) */}
        {isManagerOrAdmin && (
          <div className="flex items-center gap-4 mt-5 border-t border-[#E2E8F0] pt-3">
            <button
              onClick={() => setActiveTab("search")}
              className={`pb-2 px-1 text-xs font-bold border-b-2 transition flex items-center gap-1.5 cursor-pointer ${
                activeTab === "search"
                  ? "border-[#0B3D91] text-[#0B3D91]"
                  : "border-transparent text-[#64748B] hover:text-[#111827]"
              }`}
            >
              <Search className="h-3.5 w-3.5" />
              <span>KEDB Workaround Search</span>
              <span className="ml-1 px-1.5 py-0.2 rounded-lg text-[10px] bg-slate-100 text-slate-700">
                {searchResults.length}
              </span>
            </button>
            <button
              onClick={() => setActiveTab("metrics")}
              className={`pb-2 px-1 text-xs font-bold border-b-2 transition flex items-center gap-1.5 cursor-pointer ${
                activeTab === "metrics"
                  ? "border-[#0B3D91] text-[#0B3D91]"
                  : "border-transparent text-[#64748B] hover:text-[#111827]"
              }`}
            >
              <BarChart3 className="h-3.5 w-3.5" />
              <span>Operational Usage & Failure Rates</span>
              {metricsData && (metricsData.high_failure_known_errors || []).length > 0 && (
                <span className="ml-1 px-1.5 py-0.2 rounded-lg text-[10px] bg-red-100 text-red-700 font-bold">
                  {metricsData.high_failure_known_errors.length} High Failure
                </span>
              )}
            </button>
          </div>
        )}
      </div>

      <div className="p-6 max-w-7xl mx-auto space-y-6">
        {activeTab === "search" ? (
          <>
            {/* Search and Filters Card */}
            <div className="bg-white rounded-xl border border-[#E2E8F0] p-4 shadow-2xs space-y-3">
              <div className="flex flex-col lg:flex-row gap-3">
                {/* Free Text Search */}
                <div className="relative flex-1">
                  <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[#64748B]" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => handleQueryChange(e.target.value)}
                    placeholder="Search by KEDB ID, Problem ID, error messages, symptoms, or root cause keywords..."
                    className="w-full pl-10 pr-9 py-2 text-xs bg-[#F8FAFC] border border-[#CBD5E1] rounded-lg focus:outline-none focus:ring-1 focus:ring-[#0B3D91] focus:bg-white text-[#111827] placeholder-[#64748B]"
                  />
                  {searchQuery && (
                    <button
                      onClick={() => handleQueryChange("")}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-[#64748B] hover:text-[#111827]"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>

                {/* Filters Row */}
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={categoryFilter}
                    onChange={(e) => setCategoryFilter(e.target.value)}
                    placeholder="Category"
                    className="w-28 sm:w-32 py-2 px-2.5 text-xs bg-[#F8FAFC] border border-[#CBD5E1] rounded-lg focus:outline-none focus:ring-1 focus:ring-[#0B3D91] text-[#111827]"
                  />
                  <input
                    type="text"
                    value={subcategoryFilter}
                    onChange={(e) => setSubcategoryFilter(e.target.value)}
                    placeholder="Subcategory"
                    className="w-28 sm:w-32 py-2 px-2.5 text-xs bg-[#F8FAFC] border border-[#CBD5E1] rounded-lg focus:outline-none focus:ring-1 focus:ring-[#0B3D91] text-[#111827]"
                  />
                  <input
                    type="text"
                    value={serviceFilter}
                    onChange={(e) => setServiceFilter(e.target.value)}
                    placeholder="Affected Service"
                    className="w-32 sm:w-36 py-2 px-2.5 text-xs bg-[#F8FAFC] border border-[#CBD5E1] rounded-lg focus:outline-none focus:ring-1 focus:ring-[#0B3D91] text-[#111827]"
                  />
                  <input
                    type="text"
                    value={ciFilter}
                    onChange={(e) => setCiFilter(e.target.value)}
                    placeholder="Configuration Item"
                    className="w-32 sm:w-36 py-2 px-2.5 text-xs bg-[#F8FAFC] border border-[#CBD5E1] rounded-lg focus:outline-none focus:ring-1 focus:ring-[#0B3D91] text-[#111827]"
                  />

                  {hasActiveFilters && (
                    <button
                      onClick={handleClearFilters}
                      className="px-2.5 py-2 text-xs font-bold text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-lg transition flex items-center gap-1 cursor-pointer"
                      title="Clear all filters"
                    >
                      <X className="h-3 w-3" />
                      <span>Clear</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Informational Guidance */}
              <div className="flex items-center gap-2 pt-1 text-[11px] text-[#64748B]">
                <Info className="h-3.5 w-3.5 text-[#0B3D91] shrink-0" />
                <span>
                  Showing published Known Errors with approved workarounds. Applying a workaround records execution telemetry without prematurely resolving the ticket.
                </span>
              </div>
            </div>

            {/* Results Grid / List */}
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div className="text-xs font-bold text-[#111827] flex items-center gap-2">
                  <span>Search Results</span>
                  <span className="px-2 py-0.5 rounded-lg bg-[#EBF2FF] text-[#0B3D91] border border-[#BFDBFE] text-[11px]">
                    {searchResults.length} {searchResults.length === 1 ? "Record" : "Records"}
                  </span>
                </div>
              </div>

              {isSearching ? (
                <div className="bg-white rounded-xl border border-[#E2E8F0] p-12 text-center shadow-2xs">
                  <RefreshCw className="h-6 w-6 animate-spin text-[#0B3D91] mx-auto mb-2" />
                  <p className="text-xs text-[#64748B]">Searching central Known Error Database...</p>
                </div>
              ) : searchResults.length === 0 ? (
                <div className="bg-white rounded-xl border border-[#E2E8F0] p-12 text-center shadow-2xs">
                  <BookOpen className="h-10 w-10 text-slate-300 mx-auto mb-3" />
                  <h3 className="text-sm font-bold text-[#111827]">No Published Known Errors Found</h3>
                  <p className="text-xs text-[#64748B] max-w-md mx-auto mt-1">
                    No active Known Errors match your search criteria. Try modifying your keywords, checking the spelling, or clearing filters.
                  </p>
                  {hasActiveFilters && (
                    <button
                      onClick={handleClearFilters}
                      className="mt-4 px-3 py-1.5 text-xs font-bold text-[#0B3D91] bg-[#EEF2F6] hover:bg-[#D0D7DE] rounded-lg transition cursor-pointer"
                    >
                      Clear Filters
                    </button>
                  )}
                </div>
              ) : (
                <div className="space-y-4">
                  {searchResults.map((ke) => (
                    <div
                      key={ke.id}
                      className="bg-white rounded-xl border border-[#E2E8F0] p-5 shadow-2xs hover:border-[#BFDBFE] transition space-y-4"
                    >
                      {/* Top Header Row */}
                      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="px-2.5 py-0.5 rounded font-mono font-bold text-xs bg-[#EBF2FF] text-[#0B3D91] border border-[#BFDBFE]">
                              {ke.kedb_number}
                            </span>
                            {ke.problem_number && (
                              <span className="px-2 py-0.5 rounded font-mono text-[11px] bg-slate-100 text-slate-700 border border-slate-200">
                                Problem: {ke.problem_number}
                              </span>
                            )}
                            <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                              Workaround: {ke.workaround_status}
                            </span>
                            <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-blue-50 text-blue-700 border border-blue-200">
                              Fix: {ke.fix_status}
                            </span>
                            {ke.published_at && (
                              <span className="text-[10.5px] text-[#64748B]">
                                Published {formatISTShort(ke.published_at)}
                              </span>
                            )}
                          </div>
                          <h2 className="text-sm font-bold text-[#111827] mt-1">{ke.title}</h2>
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#64748B]">
                            {ke.category && <span>Category: <strong className="text-slate-800">{ke.category}</strong></span>}
                            {ke.subcategory && <span>Subcategory: <strong className="text-slate-800">{ke.subcategory}</strong></span>}
                            {ke.affected_service && <span>Service: <strong className="text-slate-800">{ke.affected_service}</strong></span>}
                            {ke.configuration_item && <span>CI: <strong className="text-slate-800">{ke.configuration_item}</strong></span>}
                          </div>
                        </div>

                        {/* Top Action Buttons */}
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleCopyWorkaround(ke)}
                            className="px-3 py-1.5 text-xs font-bold text-[#0B3D91] bg-white border border-[#BFDBFE] hover:bg-[#EBF2FF] rounded-lg transition flex items-center gap-1.5 cursor-pointer shadow-2xs"
                          >
                            {copiedId === ke.id ? (
                              <>
                                <Check className="h-3.5 w-3.5 text-emerald-600" />
                                <span className="text-emerald-700">Copied!</span>
                              </>
                            ) : (
                              <>
                                <Copy className="h-3.5 w-3.5" />
                                <span>Copy Workaround</span>
                              </>
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => setViewDetailModal(ke)}
                            className="px-3 py-1.5 text-xs font-bold text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg transition flex items-center gap-1 cursor-pointer"
                          >
                            <span>View Details</span>
                          </button>
                        </div>
                      </div>

                      {/* Content Panels: Root Cause & Workaround Instructions */}
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        {/* Confirmed Root Cause */}
                        <div className="bg-[#F8FAFC] p-3.5 rounded-lg border border-[#E2E8F0] space-y-1.5">
                          <span className="text-[10.5px] font-bold uppercase tracking-wider text-[#64748B] block">
                            Confirmed Root Cause
                          </span>
                          <p className="text-xs text-slate-800 leading-relaxed">
                            {ke.root_cause}
                          </p>
                          {ke.symptoms && (
                            <div className="pt-2 border-t border-slate-200 text-[11px] text-[#64748B]">
                              <strong className="text-slate-700">Symptoms:</strong> {ke.symptoms}
                            </div>
                          )}
                        </div>

                        {/* Approved Workaround Instructions */}
                        <div className="bg-[#F0FDF4] p-3.5 rounded-lg border border-[#BBF7D0] space-y-1.5">
                          <span className="text-[10.5px] font-bold uppercase tracking-wider text-emerald-800 block">
                            Approved Workaround Instructions
                          </span>
                          <div className="text-xs font-mono text-emerald-950 whitespace-pre-wrap leading-relaxed max-h-48 overflow-y-auto">
                            {ke.workaround_instructions || "Standard recovery steps approved by Problem Manager."}
                          </div>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </>
        ) : (
          /* Operational Metrics Tab for Incident & Problem Managers */
          <div className="space-y-6">
            {isLoadingMetrics ? (
              <div className="bg-white rounded-xl border border-[#E2E8F0] p-12 text-center shadow-2xs">
                <RefreshCw className="h-6 w-6 animate-spin text-[#0B3D91] mx-auto mb-2" />
                <p className="text-xs text-[#64748B]">Computing KEDB operational telemetry...</p>
              </div>
            ) : !metricsData ? (
              <div className="bg-white rounded-xl border border-[#E2E8F0] p-12 text-center shadow-2xs">
                <AlertCircle className="h-8 w-8 text-slate-300 mx-auto mb-2" />
                <p className="text-xs text-[#64748B]">Telemetry metrics unavailable at this time.</p>
              </div>
            ) : (
              <>
                {/* 4 KPI Metric Cards */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  <div className="bg-white p-4 rounded-xl border border-[#E2E8F0] shadow-2xs">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-[#64748B]">
                      Total Workaround Applications
                    </span>
                    <div className="text-2xl font-black text-[#111827] mt-1">
                      {metricsData.total_applications}
                    </div>
                    <span className="text-[10.5px] text-[#64748B] mt-0.5 block">
                      Across {metricsData.total_incidents_with_workaround} distinct incidents
                    </span>
                  </div>

                  <div className="bg-white p-4 rounded-xl border border-[#E2E8F0] shadow-2xs">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-700">
                      Successful Applications
                    </span>
                    <div className="text-2xl font-black text-emerald-700 mt-1">
                      {metricsData.successful_applications}
                    </div>
                    <span className="text-[10.5px] text-[#64748B] mt-0.5 block">
                      {metricsData.partially_successful_applications} partially successful
                    </span>
                  </div>

                  <div className="bg-white p-4 rounded-xl border border-[#E2E8F0] shadow-2xs">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-red-700">
                      Failed Applications
                    </span>
                    <div className="text-2xl font-black text-red-700 mt-1">
                      {metricsData.failed_applications}
                    </div>
                    <span className="text-[10.5px] text-[#64748B] mt-0.5 block">
                      {metricsData.total_applications > 0
                        ? `${Math.round((metricsData.failed_applications / metricsData.total_applications) * 100)}% failure rate`
                        : "0% failure rate"}
                    </span>
                  </div>

                  <div className="bg-white p-4 rounded-xl border border-[#E2E8F0] shadow-2xs">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-[#0B3D91]">
                      Incidents Resolved via Workaround
                    </span>
                    <div className="text-2xl font-black text-[#0B3D91] mt-1">
                      {metricsData.incidents_resolved_with_workaround}
                    </div>
                    <span className="text-[10.5px] text-[#64748B] mt-0.5 block">
                      Verified resolved/closed incidents
                    </span>
                  </div>
                </div>

                {/* Two Analytics Tables */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                  {/* Top Used Known Errors */}
                  <div className="bg-white rounded-xl border border-[#E2E8F0] p-5 shadow-2xs space-y-3">
                    <div className="flex items-center gap-2">
                      <TrendingUp className="h-4 w-4 text-[#0B3D91]" />
                      <h3 className="text-sm font-bold text-[#111827]">
                        Most Frequently Used Known Errors
                      </h3>
                    </div>

                    {(metricsData.top_used_known_errors || []).length === 0 ? (
                      <p className="text-xs text-[#64748B] py-6 text-center">
                        No workaround executions logged yet.
                      </p>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs">
                          <thead>
                            <tr className="border-b border-[#E2E8F0] text-[10.5px] font-bold text-[#64748B] uppercase tracking-wider">
                              <th className="pb-2">KEDB #</th>
                              <th className="pb-2">Title</th>
                              <th className="pb-2 text-center">Executions</th>
                              <th className="pb-2 text-right">Success Rate</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#E2E8F0]">
                            {metricsData.top_used_known_errors.map((item) => (
                              <tr key={item.kedb_id} className="hover:bg-slate-50">
                                <td className="py-2.5 font-mono font-bold text-[#0B3D91]">
                                  {item.kedb_number}
                                </td>
                                <td className="py-2.5 max-w-[180px] truncate text-slate-800" title={item.title}>
                                  {item.title}
                                </td>
                                <td className="py-2.5 text-center font-bold">
                                  {item.total_executions}
                                </td>
                                <td className="py-2.5 text-right">
                                  <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                    item.success_rate >= 80 ? "bg-emerald-50 text-emerald-700" :
                                    item.success_rate >= 50 ? "bg-amber-50 text-amber-700" :
                                    "bg-red-50 text-red-700"
                                  }`}>
                                    {item.success_rate}%
                                  </span>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>

                  {/* Workarounds with High Failure Rate */}
                  <div className="bg-white rounded-xl border border-[#E2E8F0] p-5 shadow-2xs space-y-3">
                    <div className="flex items-center gap-2">
                      <AlertTriangle className="h-4 w-4 text-amber-600" />
                      <h3 className="text-sm font-bold text-[#111827]">
                        Workarounds with High Failure Rate (&ge; 25%)
                      </h3>
                    </div>

                    {(metricsData.high_failure_known_errors || []).length === 0 ? (
                      <div className="py-6 text-center">
                        <CheckCircle2 className="h-8 w-8 text-emerald-500 mx-auto mb-2" />
                        <p className="text-xs text-emerald-700 font-bold">
                          All published workarounds are performing effectively (&lt; 25% failures).
                        </p>
                      </div>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs">
                          <thead>
                            <tr className="border-b border-[#E2E8F0] text-[10.5px] font-bold text-[#64748B] uppercase tracking-wider">
                              <th className="pb-2">KEDB #</th>
                              <th className="pb-2">Title</th>
                              <th className="pb-2 text-center">Failed / Total</th>
                              <th className="pb-2 text-right">Failure Rate</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#E2E8F0]">
                            {metricsData.high_failure_known_errors.map((item) => (
                              <tr key={item.kedb_id} className="hover:bg-slate-50">
                                <td className="py-2.5 font-mono font-bold text-[#0B3D91]">
                                  {item.kedb_number}
                                </td>
                                <td className="py-2.5 max-w-[180px] truncate text-slate-800" title={item.title}>
                                  {item.title}
                                </td>
                                <td className="py-2.5 text-center text-red-700 font-medium">
                                  {item.failed_count} / {item.total_executions}
                                </td>
                                <td className="py-2.5 text-right">
                                  <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-red-100 text-red-800">
                                    {item.failure_rate}%
                                  </span>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                </div>
              </>
            )}
          </div>
        )}
      </div>

      {/* Read-Only Details Modal for Incident Staff */}
      {viewDetailModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="bg-white rounded-xl max-w-2xl w-full p-6 space-y-4 shadow-xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-[#E2E8F0] pb-3">
              <div className="flex items-center gap-2">
                <span className="font-mono font-bold text-sm text-[#0B3D91] bg-[#EBF2FF] px-2.5 py-0.5 rounded border border-[#BFDBFE]">
                  {viewDetailModal.kedb_number}
                </span>
                <h3 className="text-sm font-bold text-[#111827]">{viewDetailModal.title}</h3>
              </div>
              <button
                onClick={() => setViewDetailModal(null)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3 bg-slate-50 p-3 rounded-lg border border-slate-200">
                <div>
                  <span className="text-[#64748B] block text-[10.5px]">Problem Reference</span>
                  <span className="font-mono font-medium text-slate-900">{viewDetailModal.problem_number || "Linked Problem"}</span>
                </div>
                <div>
                  <span className="text-[#64748B] block text-[10.5px]">Permanent Fix Status</span>
                  <span className="font-medium text-slate-900">{viewDetailModal.fix_status}</span>
                </div>
                <div>
                  <span className="text-[#64748B] block text-[10.5px]">Category / Subcategory</span>
                  <span className="font-medium text-slate-900">{viewDetailModal.category || "General"} {viewDetailModal.subcategory ? `· ${viewDetailModal.subcategory}` : ""}</span>
                </div>
                <div>
                  <span className="text-[#64748B] block text-[10.5px]">Affected Service / CI</span>
                  <span className="font-medium text-slate-900">{viewDetailModal.affected_service || "N/A"} {viewDetailModal.configuration_item ? `· ${viewDetailModal.configuration_item}` : ""}</span>
                </div>
              </div>

              <div>
                <span className="text-[10.5px] font-bold uppercase tracking-wider text-[#64748B] block mb-1">
                  Confirmed Root Cause
                </span>
                <div className="p-3 bg-slate-50 rounded-lg border border-slate-200 text-slate-800">
                  {viewDetailModal.root_cause}
                </div>
              </div>

              <div>
                <span className="text-[10.5px] font-bold uppercase tracking-wider text-emerald-800 block mb-1">
                  Approved Workaround Instructions
                </span>
                <div className="p-3 bg-emerald-50 rounded-lg border border-emerald-200 text-emerald-950 font-mono text-[11px] whitespace-pre-wrap">
                  {viewDetailModal.workaround_instructions || "No workaround instructions provided."}
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#E2E8F0]">
              <button
                type="button"
                onClick={() => handleCopyWorkaround(viewDetailModal)}
                className="px-4 py-2 text-xs font-bold text-[#0B3D91] bg-white border border-[#BFDBFE] hover:bg-[#EBF2FF] rounded-lg transition flex items-center gap-1.5 cursor-pointer shadow-2xs"
              >
                {copiedId === viewDetailModal.id ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-600" />
                    <span className="text-emerald-700">Copied Workaround</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    <span>Copy Instructions</span>
                  </>
                )}
              </button>
              <button
                onClick={() => setViewDetailModal(null)}
                className="px-4 py-2 text-xs font-bold text-white bg-[#0B3D91] hover:bg-[#1F6FEB] rounded-lg cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default IncidentKEDBSearchPage;

