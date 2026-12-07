import React, { useState, useMemo, useRef, useEffect } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import { useAuthStore } from "../store/authStore";
import { getUserTierInfo } from "../utils/roleUtils";
import { useClosedIncidents, useReopenIncident, exportClosedIncidentsCSV } from "../hooks/useClosedIncidents";
import { exportToPdf } from "../utils/exportPdf";
import { useAssignmentGroups } from "../hooks/useAssignmentGroups";
import { useUsers } from "../hooks/useUsers";
import { formatCreatedDate } from "../utils/dateUtils";
import type { Incident } from "../hooks/useIncidents";
import { PaginationControl } from "../components/PaginationControl";
import { InitialResponseSLABadge, ResolutionSLABadge } from "../components/SLABadges";
import { useCustomers } from "../hooks/useCustomers";
import { useCategories } from "../hooks/useCategories";

import {
  Archive,
  Search,
  Filter,
  Download,
  RefreshCw,
  CheckCircle2,
  Clock,
  Award,
  AlertTriangle,
  User,
  Users,
  ShieldCheck,
  Eye,
  X,
  FileText,
  Star,
  Layers,
  HelpCircle,
  ExternalLink,
  Building2,
  RotateCcw
} from "lucide-react";

export function ClosedIncidentsPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const user = useAuthStore((s) => s.user);
  const tierInfo = getUserTierInfo(user);
  const showCustomerColumn = tierInfo.isMspUser && !user?.customer_id;
  const isStaffOrAdmin = !tierInfo.isEndUser && !tierInfo.isEmployee;

  const reopenMutation = useReopenIncident();
  const { data: dbCategories = [] } = useCategories();

  // Search & Filter state
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedGroup, setSelectedGroup] = useState("all");
  const [selectedEngineer, _setSelectedEngineer] = useState("all");
  const [selectedCategory, setSelectedCategory] = useState("all");
  const [selectedPriority, setSelectedPriority] = useState("all");
  const [selectedSlaStatus, setSelectedSlaStatus] = useState("all");
  const [selectedDateRange, setSelectedDateRange] = useState("All");
  const [closedDateFilter, setClosedDateFilter] = useState("");
  const [closedEndDateFilter, setClosedEndDateFilter] = useState("");

  const todayStr = useMemo(() => {
    const d = new Date();
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  }, []);
  const [customerFilter, setCustomerFilter] = useState("");
  const [isFilterOpen, setIsFilterOpen] = useState(false);
  const filterDropdownRef = useRef<HTMLDivElement>(null);

  // Close filter dropdown on outside click
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (filterDropdownRef.current && !filterDropdownRef.current.contains(event.target as Node)) {
        setIsFilterOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const isAnyFilterActive = Boolean(
    searchQuery ||
    selectedDateRange !== "All" ||
    selectedGroup !== "all" ||
    selectedPriority !== "all" ||
    selectedSlaStatus !== "all" ||
    selectedCategory !== "all" ||
    closedDateFilter ||
    closedEndDateFilter ||
    customerFilter
  );

  const resetAllFilters = () => {
    setSearchQuery("");
    setSelectedDateRange("All");
    setSelectedGroup("all");
    setSelectedPriority("all");
    setSelectedSlaStatus("all");
    setSelectedCategory("all");
    setClosedDateFilter("");
    setClosedEndDateFilter("");
    setCustomerFilter("");
    setPage(1);
  };

  const activeFiltersCount = useMemo(() => {
    return [
      Boolean(customerFilter && customerFilter !== "all"),
      selectedPriority !== "all",
      selectedSlaStatus !== "all",
      Boolean(closedDateFilter || closedEndDateFilter),
      selectedCategory !== "all",
      selectedGroup !== "all",
      selectedDateRange !== "All",
    ].filter(Boolean).length;
  }, [
    customerFilter,
    selectedPriority,
    selectedSlaStatus,
    closedDateFilter,
    closedEndDateFilter,
    selectedCategory,
    selectedGroup,
    selectedDateRange
  ]);

  const effectiveClosedDate = useMemo(() => {
    if (closedDateFilter && closedEndDateFilter) {
      return `${closedDateFilter}:${closedEndDateFilter}`;
    }
    if (closedDateFilter) {
      return closedDateFilter;
    }
    if (closedEndDateFilter) {
      return `1970-01-01:${closedEndDateFilter}`;
    }
    return undefined;
  }, [closedDateFilter, closedEndDateFilter]);

  // Selected ticket for inspection drawer
  const [inspectTicket, setInspectTicket] = useState<Incident | null>(null);
  const [reopenReasonInput, setReopenReasonInput] = useState("");
  const [isReopenConfirmOpen, setIsReopenConfirmOpen] = useState(false);

  const { data: groupsData } = useAssignmentGroups();
  const { data: mspCustomers = [] } = useCustomers();

  const selectedCustomerObj = useMemo(() => {
    if (!customerFilter || customerFilter === "all" || customerFilter === "msp_internal") return null;
    return mspCustomers.find(
      (c) => c.id === customerFilter || c.name.toLowerCase() === customerFilter.toLowerCase()
    );
  }, [customerFilter, mspCustomers]);

  const resolvedCustomerId = useMemo(() => {
    if (!customerFilter || customerFilter === "all") {
      return undefined;
    }
    if (customerFilter === "msp_internal") {
      return "msp_internal";
    }
    if (selectedCustomerObj) {
      return selectedCustomerObj.id;
    }
    return customerFilter;
  }, [customerFilter, selectedCustomerObj]);

  const { data: closedData, isLoading, isError } = useClosedIncidents({
    page,
    page_size: pageSize,
    search: searchQuery ? searchQuery.trim() : undefined,
    group_id: selectedGroup,
    engineer_id: "all",
    category: selectedCategory !== "all" ? selectedCategory : "all",
    priority: selectedPriority !== "all" ? selectedPriority : "all",
    sla_status: selectedSlaStatus !== "all" ? selectedSlaStatus : "all",
    date_range: selectedDateRange,
    closed_date: effectiveClosedDate,
    customer_id: resolvedCustomerId
  });

  const uniqueCustomers = useMemo(() => {
    const list = new Set<string>();
    mspCustomers.forEach((c) => {
      if (c.name) list.add(c.name);
    });
    closedData?.items?.forEach((i) => {
      const c = i.customer_name || i.requester?.organization_name || i.created_by_user?.organization_name;
      if (c) list.add(c);
    });
    return Array.from(list).sort();
  }, [mspCustomers, closedData?.items]);

  // Server-side paginated incidents (all filters are applied server-side)
  const closedIncidents = closedData?.items || [];
  const totalCount = closedData?.total_count ?? (closedData?.items?.length || 0);
  const totalPages = closedData?.total_pages ?? (Math.ceil(totalCount / pageSize) || 1);

  // Reset to page 1 whenever any filter changes
  useEffect(() => {
    setPage(1);
  }, [
    searchQuery,
    selectedDateRange,
    selectedGroup,
    selectedPriority,
    selectedSlaStatus,
    selectedCategory,
    closedDateFilter,
    customerFilter
  ]);

  // Calculate Metrics dynamically from page results
  const closedToday = useMemo(() => {
    const todayStr = new Date().toDateString();
    return closedIncidents.filter(i => i.closed_at && new Date(i.closed_at).toDateString() === todayStr).length;
  }, [closedIncidents]);

  const slaMetCount = useMemo(() => {
    return closedIncidents.filter(i => !i.resolution_breached && !i.response_breached).length;
  }, [closedIncidents]);

  const slaSuccessRate = totalCount > 0 ? Math.round((slaMetCount / totalCount) * 100) : 100;

  const [isExporting, setIsExporting] = useState(false);

  const handleExportCSV = async () => {
    setIsExporting(true);
    try {
      await exportClosedIncidentsCSV({
        search: searchQuery ? searchQuery.trim() : undefined,
        group_id: selectedGroup,
        engineer_id: "all",
        category: "all",
        priority: selectedPriority,
        sla_status: "all",
        date_range: selectedDateRange
      });
    } finally {
      setIsExporting(false);
    }
  };

  const handleExportPDF = () => {
    exportToPdf({
      title: "Closed Incidents Archive Report",
      subtitle: "Enterprise audit trail of resolved and closed incidents.",
      stats: [
        { label: "Total Closed", value: totalCount },
        { label: "SLA Met", value: slaMetCount },
        { label: "SLA Breached", value: totalCount - slaMetCount },
        { label: "Compliance Rate", value: `${slaSuccessRate}%` },
      ],
      columns: [
        { header: "Incident ID", accessor: (i: Incident) => i.id },
        { header: "Title", accessor: (i: Incident) => i.title },
        { header: "Category", accessor: (i: Incident) => i.category || "General" },
        { header: "Priority", accessor: (i: Incident) => i.priority },
        { header: "Assigned To", accessor: (i: Incident) => i.assigned_to_name || "Unassigned" },
        { header: "Closed At", accessor: (i: Incident) => i.resolved_at ? formatCreatedDate(i.resolved_at).fullIST : "—" },
        { header: "Status", accessor: () => "Closed" },
      ],
      data: closedIncidents,
    });
  };

  const handleExecuteReopen = () => {
    if (!inspectTicket) return;
    reopenMutation.mutate(
      { ticketId: inspectTicket.id, reason: reopenReasonInput },
      {
        onSuccess: () => {
          setIsReopenConfirmOpen(false);
          setInspectTicket(null);
          setReopenReasonInput("");
        }
      }
    );
  };

  return (
    <div className="flex-1 flex flex-col min-h-0 space-y-4 w-full">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <h1 className="text-[24px] font-semibold text-[#2A262C] tracking-[-0.4px]">
            {tierInfo.isUser
              ? "My Closed Incidents"
              : tierInfo.isManager
                ? "Managed Teams Closed Incidents"
                : tierInfo.isAdmin
                  ? "Closed Incidents Archive"
                  : "Team Closed Incidents Archive"}
          </h1>
          <p className="text-[14px] text-[#69666D] mt-1 font-medium">
            {tierInfo.isUser
              ? "Archive of your completed and resolved IT service requests."
              : tierInfo.isManager
                ? "Audit trail of closed incidents across your managed assignment groups."
                : tierInfo.isAdmin
                  ? "Complete audit trail of all closed incidents across all assignment groups."
                  : "Audit trail of closed incidents for your assignment group."}
          </p>
        </div>

        <div className="flex items-center gap-3 sm:ml-auto">
          {/* Search Box */}
          <div className="relative w-64 sm:w-72">
            <Search className="pointer-events-none absolute inset-y-0 left-0 my-auto ml-3 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setPage(1);
              }}
              placeholder="Search Incident, Title, Customer..."
              className="w-full rounded-lg border border-slate-300 pl-9 pr-3 py-2 text-xs focus:border-[#1B45A8] focus:ring-[#1B45A8] shadow-2xs bg-white text-slate-900 font-medium"
            />
          </div>

          {/* Filter Popover Button */}
          <div className="relative" ref={filterDropdownRef}>
            <button
              type="button"
              onClick={() => setIsFilterOpen(!isFilterOpen)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3.5 py-2 text-xs font-extrabold shadow-2xs transition cursor-pointer active:scale-95 ${
                isAnyFilterActive
                  ? "border-[#1B45A8] bg-[#EEF6FD] text-[#1B45A8]"
                  : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
              }`}
            >
              <Filter className="h-3.5 w-3.5 text-[#1B45A8]" />
              Filter
              {activeFiltersCount > 0 && (
                <span className="ml-1 rounded-lg bg-[#1B45A8] px-1.5 py-0.2 text-[10px] font-bold text-white">
                  {activeFiltersCount}
                </span>
              )}
            </button>

            {isFilterOpen && (
              <div className="absolute left-0 sm:left-auto sm:right-0 top-full mt-2 w-[340px] sm:w-[520px] max-w-[calc(100vw-2rem)] bg-white rounded-lg shadow-xl border border-slate-200 p-4 z-50 animate-in fade-in zoom-in-95 duration-150">
                <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                  <div className="flex items-center gap-2">
                    <Filter className="h-5 w-5 text-[#1B45A8] shrink-0" />
                    <div>
                      <h4 className="text-xs font-black text-slate-900">Filter Closed Incidents</h4>
                      <p className="text-[10px] text-slate-400 font-medium">Refine closed incidents list by attributes</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {isAnyFilterActive && (
                      <button
                        type="button"
                        onClick={resetAllFilters}
                        className="inline-flex items-center gap-1 text-[11px] font-bold text-rose-600 hover:text-rose-700 bg-rose-50 hover:bg-rose-100 px-2 py-1 rounded-lg border border-rose-200 transition cursor-pointer"
                      >
                        <RotateCcw className="h-3 w-3" /> Reset
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setIsFilterOpen(false)}
                      className="text-slate-400 hover:text-slate-600 p-1 rounded-lg hover:bg-slate-100 transition cursor-pointer"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 py-3">
                  {/* Customer Filter */}
                  {showCustomerColumn && (
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-1">
                        Customer
                      </label>
                      <select
                        value={customerFilter}
                        onChange={(e) => {
                          setCustomerFilter(e.target.value);
                          setPage(1);
                        }}
                        className="w-full h-8 rounded-lg border border-slate-200 bg-slate-50/50 px-2.5 py-1 text-xs font-semibold text-slate-800 focus:border-[#1B45A8] focus:bg-white shadow-2xs outline-none cursor-pointer"
                      >
                        <option value="">All Customers</option>
                        <option value="msp_internal">MSP Internal</option>
                        {uniqueCustomers.map((c) => (
                          <option key={c} value={c}>{c}</option>
                        ))}
                      </select>
                    </div>
                  )}

                  {/* Priority Filter */}
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      Priority
                    </label>
                    <select
                      value={selectedPriority}
                      onChange={(e) => {
                        setSelectedPriority(e.target.value);
                        setPage(1);
                      }}
                      className="w-full h-8 rounded-lg border border-slate-200 bg-slate-50/50 px-2.5 py-1 text-xs font-semibold text-slate-800 focus:border-[#1B45A8] focus:bg-white shadow-2xs outline-none cursor-pointer"
                    >
                      <option value="all">All Priorities</option>
                      <option value="P1 - Critical">P1 - Critical</option>
                      <option value="P2 - High">P2 - High</option>
                      <option value="P3 - Moderate">P3 - Moderate</option>
                      <option value="P4 - Low">P4 - Low</option>
                    </select>
                  </div>

                  {/* SLA Status Filter */}
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      SLA Performance
                    </label>
                    <select
                      value={selectedSlaStatus}
                      onChange={(e) => {
                        setSelectedSlaStatus(e.target.value);
                        setPage(1);
                      }}
                      className="w-full h-8 rounded-lg border border-slate-200 bg-slate-50/50 px-2.5 py-1 text-xs font-semibold text-slate-800 focus:border-[#1B45A8] focus:bg-white shadow-2xs outline-none cursor-pointer"
                    >
                      <option value="all">All SLA Performance</option>
                      <option value="met">✓ Met (All SLAs Complied)</option>
                      <option value="breached">⚠️ Breached (Any Breach)</option>
                      <option value="response_breached">Response Breached</option>
                      <option value="resolution_breached">Resolution Breached</option>
                    </select>
                  </div>

                  {/* Closed Date Filter */}
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      Closed Date
                    </label>
                    <div className="relative flex items-center">
                      <input
                        type="date"
                        value={closedDateFilter}
                        max={closedEndDateFilter || todayStr}
                        onChange={(e) => {
                          const val = e.target.value;
                          if (val && val > todayStr) return;
                          setClosedDateFilter(val);
                          setPage(1);
                        }}
                        className="w-full h-8 rounded-lg border border-slate-200 bg-slate-50/50 px-2.5 py-1 text-xs font-semibold text-slate-800 focus:border-[#1B45A8] focus:bg-white shadow-2xs outline-none cursor-pointer"
                      />
                      {closedDateFilter && (
                        <button
                          type="button"
                          onClick={() => {
                            setClosedDateFilter("");
                            setPage(1);
                          }}
                          className="absolute right-2 text-slate-400 hover:text-slate-600 text-xs font-bold cursor-pointer"
                          title="Clear date"
                        >
                          ✕
                        </button>
                      )}
                    </div>
                  </div>

                  {/* End Date Filter */}
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      End Date
                    </label>
                    <div className="relative flex items-center">
                      <input
                        type="date"
                        value={closedEndDateFilter}
                        min={closedDateFilter || undefined}
                        max={todayStr}
                        onChange={(e) => {
                          const val = e.target.value;
                          if (val && val > todayStr) return;
                          setClosedEndDateFilter(val);
                          setPage(1);
                        }}
                        className="w-full h-8 rounded-lg border border-slate-200 bg-slate-50/50 px-2.5 py-1 text-xs font-semibold text-slate-800 focus:border-[#1B45A8] focus:bg-white shadow-2xs outline-none cursor-pointer"
                      />
                      {closedEndDateFilter && (
                        <button
                          type="button"
                          onClick={() => {
                            setClosedEndDateFilter("");
                            setPage(1);
                          }}
                          className="absolute right-2 text-slate-400 hover:text-slate-600 text-xs font-bold cursor-pointer"
                          title="Clear date"
                        >
                          ✕
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Category Filter */}
                  {tierInfo.isUser && (
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-1">
                        Category
                      </label>
                      <select
                        value={selectedCategory}
                        onChange={(e) => {
                          setSelectedCategory(e.target.value);
                          setPage(1);
                        }}
                        className="w-full h-8 rounded-lg border border-slate-200 bg-slate-50/50 px-2.5 py-1 text-xs font-semibold text-slate-800 focus:border-[#1B45A8] focus:bg-white shadow-2xs outline-none cursor-pointer"
                      >
                        <option value="all">All Categories</option>
                        {dbCategories.map((c) => (
                          <option key={c.id} value={c.name}>{c.name}</option>
                        ))}
                      </select>
                    </div>
                  )}

                  {/* Assignment Group Filter (for staff / managers / admins) */}
                  {!tierInfo.isUser && groupsData && groupsData.length > 0 && (
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-1">
                        Assignment Group
                      </label>
                      <select
                        value={selectedGroup}
                        onChange={(e) => {
                          setSelectedGroup(e.target.value);
                          setPage(1);
                        }}
                        className="w-full h-8 rounded-lg border border-slate-200 bg-slate-50/50 px-2.5 py-1 text-xs font-semibold text-slate-800 focus:border-[#1B45A8] focus:bg-white shadow-2xs outline-none cursor-pointer"
                      >
                        <option value="all">All Groups</option>
                        {groupsData.map((g: any) => (
                          <option key={g.id} value={g.id}>{g.name}</option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-between pt-3 border-t border-slate-100">
                  <span className="text-[11px] font-semibold text-slate-500">
                    Showing <span className="font-bold text-slate-900">{totalCount}</span> matching incidents
                  </span>
                  <button
                    type="button"
                    onClick={() => setIsFilterOpen(false)}
                    className="px-4 py-1.5 rounded-lg bg-[#1B45A8] text-white text-xs font-bold hover:bg-[#153784] shadow-xs transition cursor-pointer"
                  >
                    Done
                  </button>
                </div>
              </div>
            )}
          </div>

          {isAnyFilterActive && (
            <button
              onClick={resetAllFilters}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-700 shadow-2xs hover:bg-slate-50 transition cursor-pointer active:scale-95 whitespace-nowrap"
            >
              <RotateCcw className="h-3.5 w-3.5 text-slate-500" /> Reset Filters
            </button>
          )}
        </div>
      </div>

      {/* Closed Incidents Data Table */}
      <div className="bg-white rounded-lg border border-slate-200 shadow-xs flex-1 flex flex-col min-h-0 overflow-hidden">
        <div className="flex-1 min-h-0 overflow-x-auto overflow-y-auto">
          <table className="w-full min-w-[1150px] divide-y divide-slate-200 text-sm text-left border-collapse">
            <thead className="bg-slate-50 text-[13px] font-bold uppercase text-slate-500 sticky top-0 z-10 shadow-2xs">
              <tr className="border-b border-slate-200">
                <th className="px-6 py-3.5 text-left whitespace-nowrap align-middle min-w-[110px]">Incident</th>
                <th className="px-6 py-3.5 text-left whitespace-nowrap align-middle min-w-[200px] max-w-[340px]">Title</th>
                <th className="px-6 py-3.5 text-center whitespace-nowrap align-middle min-w-[95px]">Status</th>
                {tierInfo.isUser ? (
                  <>
                    <th className="px-6 py-3.5 text-left whitespace-nowrap align-middle">Category</th>
                    <th className="px-6 py-3.5 text-left whitespace-nowrap align-middle">Closed By</th>
                    <th className="px-6 py-3.5 text-left whitespace-nowrap align-middle">Closed Date</th>
                    <th className="px-6 py-3.5 text-left whitespace-nowrap align-middle">Resolution Summary</th>
                  </>
                ) : (
                  <>
                    <th className="px-6 py-3.5 text-center whitespace-nowrap align-middle min-w-[110px]">Priority</th>
                    <th className="px-6 py-3.5 text-center whitespace-nowrap align-middle min-w-[130px]">Response SLA</th>
                    <th className="px-6 py-3.5 text-center whitespace-nowrap align-middle min-w-[130px]">Resolution SLA</th>
                    {showCustomerColumn && <th className="px-6 py-3.5 text-left whitespace-nowrap align-middle min-w-[130px] max-w-[180px]">Customer</th>}
                    <th className="px-6 py-3.5 text-left whitespace-nowrap align-middle min-w-[120px]">Closed Date</th>
                  </>
                )}
              </tr>

            </thead>
            <tbody className="divide-y divide-slate-200">
              {isLoading ? (
                <tr><td colSpan={showCustomerColumn ? 8 : 7} className="p-8 text-center text-slate-500">Loading closed incidents archive...</td></tr>
              ) : isError ? (
                <tr><td colSpan={showCustomerColumn ? 8 : 7} className="p-8 text-center text-red-500 font-bold">Failed to load closed incidents.</td></tr>
              ) : closedIncidents.length === 0 ? (
                <tr>
                  <td colSpan={showCustomerColumn ? 8 : 7} className="p-12 text-center text-slate-500">
                    <Archive className="h-10 w-10 text-slate-300 mx-auto mb-2" />
                    <p className="font-bold text-slate-700">No closed incidents found.</p>
                    <p className="text-xs text-slate-500 mt-1">Adjust filters or search parameters to inspect past archived incidents.</p>
                  </td>
                </tr>
              ) : (
                closedIncidents.map((t) => (
                  <tr
                    key={t.id}
                    onClick={() => navigate(`/incidents/${t.id}`, { state: { from: location.pathname + location.search } })}
                    className="hover:bg-slate-50/80 transition cursor-pointer"
                  >
                    <td className="px-6 py-4 font-mono font-bold text-xs text-[#1B45A8] whitespace-nowrap align-middle min-w-[110px]">
                      {t.ticket_number}
                    </td>
                    <td className="px-6 py-4 font-bold text-slate-900 min-w-[200px] max-w-[340px] whitespace-nowrap align-middle" title={t.title}>
                      <div className="truncate font-bold text-slate-900 max-w-[320px]" title={t.title}>
                        {t.title}
                      </div>
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap align-middle text-center min-w-[95px]">
                      <span className="text-xs font-bold text-slate-900">
                        {t.status || "Closed"}
                      </span>
                    </td>
                    {tierInfo.isUser ? (
                      <>
                        <td className="px-6 py-4 text-xs font-semibold text-slate-600 whitespace-nowrap align-middle">
                          {t.category || "General IT"}
                        </td>
                        <td className="px-6 py-4 text-xs font-bold text-slate-700 whitespace-nowrap align-middle">
                          {t.closed_by_name || "IT Support"}
                        </td>
                        <td className="px-6 py-4 text-xs font-semibold text-slate-500 font-mono whitespace-nowrap align-middle">
                          {t.closed_at ? formatCreatedDate(t.closed_at).fullIST : "N/A"}
                        </td>
                        <td className="px-6 py-4 text-xs font-medium text-slate-600 max-w-xs truncate align-middle">
                          {t.resolution_summary || "Resolved and verified."}
                        </td>
                      </>
                    ) : (
                      <>
                        <td className="px-6 py-4 whitespace-nowrap text-center align-middle min-w-[110px]">
                          <span className="text-xs font-bold text-slate-900">
                            {t.priority}
                          </span>
                        </td>
                        <td className="px-6 py-4 text-center whitespace-nowrap align-middle min-w-[130px]">
                          <InitialResponseSLABadge incident={t} />
                        </td>
                        <td className="px-6 py-4 text-center whitespace-nowrap align-middle min-w-[130px]">
                          <ResolutionSLABadge incident={t} />
                        </td>
                        {showCustomerColumn && (
                          <td className="px-6 py-4 text-xs font-bold text-slate-900 whitespace-nowrap align-middle min-w-[130px] max-w-[180px]">
                            {(() => { const c = t.customer_name || t.requester?.organization_name || t.created_by_user?.organization_name; return c ? <span className="font-bold text-slate-900 truncate block max-w-[180px]" title={c}>{c}</span> : <span className="text-slate-400 text-[11px]">—</span>; })()}
                          </td>
                        )}
                        <td className="px-6 py-4 text-xs font-semibold text-slate-500 font-mono whitespace-nowrap align-middle min-w-[120px]">
                          {t.closed_at ? formatCreatedDate(t.closed_at).fullIST : "N/A"}
                        </td>
                      </>
                    )}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* ServiceNow Pagination Footer */}
        <PaginationControl
          currentPage={page}
          totalPages={totalPages}
          totalCount={totalCount}
          pageSize={pageSize}
          onPageChange={(p) => setPage(p)}
          onPageSizeChange={(sz) => { setPageSize(sz); setPage(1); }}
        />
      </div>

      {/* Inspection Drawer / Modal */}
      {inspectTicket && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/60 backdrop-blur-xs flex justify-end">
          <div className="w-full max-w-2xl bg-white h-full shadow-2xl overflow-y-auto p-6 space-y-6 flex flex-col justify-between">
            <div>
              {/* Header */}
              <div className="flex items-center justify-between border-b border-slate-200 pb-4">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="px-2.5 py-0.5 rounded-md text-xs font-extrabold bg-slate-900 text-white font-mono">
                      {inspectTicket.ticket_number}
                    </span>
                    <span className="px-2.5 py-0.5 rounded-md text-xs font-extrabold bg-slate-100 text-slate-800">
                      CLOSED
                    </span>
                  </div>
                  <h2 className="text-xl font-black text-slate-900 mt-2 break-words [overflow-wrap:anywhere]">{inspectTicket.title}</h2>
                </div>
                <button
                  onClick={() => setInspectTicket(null)}
                  className="rounded-full p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-600 transition"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              {/* Metadata Grid */}
              <div className="grid grid-cols-2 gap-4 my-6 bg-slate-50 p-4 rounded-lg text-xs">
                <div>
                  <span className="font-bold text-slate-500 block">Category</span>
                  <span className="font-extrabold text-slate-900">{inspectTicket.category || "General IT"}</span>
                </div>
                <div>
                  <span className="font-bold text-slate-500 block">Priority</span>
                  <span className="font-extrabold text-slate-900">{inspectTicket.priority}</span>
                </div>
                <div>
                  <span className="font-bold text-slate-500 block">Assignment Group</span>
                  <span className="font-extrabold text-slate-900">{inspectTicket.assigned_group || "Unassigned"}</span>
                </div>
                <div>
                  <span className="font-bold text-slate-500 block">Assigned Engineer</span>
                  <span className="font-extrabold text-slate-900">{inspectTicket.assigned_to_name || "Unassigned"}</span>
                </div>
                <div>
                  <span className="font-bold text-slate-500 block">Closed Date</span>
                  <span className="font-extrabold text-slate-900">
                    {inspectTicket.closed_at ? formatCreatedDate(inspectTicket.closed_at).fullIST : "N/A"}
                  </span>
                </div>
                <div>
                  <span className="font-bold text-slate-500 block">Closed By</span>
                  <span className="font-extrabold text-slate-900">{inspectTicket.closed_by_name || "IT Support"}</span>
                </div>
              </div>

              {/* Resolution Summary */}
              <div className="border border-emerald-200 bg-emerald-50/60 rounded-lg p-4 space-y-2">
                <h4 className="text-xs font-black text-emerald-900 uppercase tracking-wider flex items-center gap-1.5">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                  Resolution Summary & Closure Note
                </h4>
                <p className="text-xs text-emerald-950 font-medium">
                  {inspectTicket.resolution_summary || "Incident officially resolved and verified by support staff."}
                </p>
              </div>
            </div>

            {/* Footer Action Controls */}
            <div className="border-t border-slate-200 pt-4 flex items-center justify-between">
              <button
                type="button"
                onClick={() => navigate(`/incidents/${inspectTicket.id}`)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#1B45A8] bg-[#EEF6FD] px-3.5 py-2 text-xs font-bold text-[#1B45A8] hover:bg-[#CFE3F6] transition shadow-2xs cursor-pointer"
                title="Open incident workbench to inspect history"
              >
                <FileText className="h-3.5 w-3.5 text-[#1B45A8]" />
                <span>Open Incident Workbench</span>
              </button>

              <button
                type="button"
                onClick={() => setInspectTicket(null)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 transition cursor-pointer"
              >
                Close Drawer
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
