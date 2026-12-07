import { useState, useRef, useEffect, useMemo } from "react";
import { useAvailableQueue, useAssignTicket } from "../hooks/useQueues";
import { useAcknowledgeTicket } from "../hooks/useIncidents";
import { useAuthStore } from "../store/authStore";
import { getUserTierInfo } from "../utils/roleUtils";
import { formatMspInternalCustomerLabel } from "../utils/tenantUtils";
import { useNavigate, useLocation } from "react-router-dom";
import { AssignTicketModal } from "../components/AssignTicketModal";
import { PaginationControl } from "../components/PaginationControl";
import {
  Inbox,
  UserCheck,
  Search,
  Users,
  CheckCircle,
  Building2,
  Filter,
  RotateCcw,
  FileText,
  X
} from "lucide-react";
import { formatCreatedDate } from "../utils/dateUtils";
import { exportToPdf } from "../utils/exportPdf";
import { InitialResponseSLABadge, ResolutionSLABadge } from "../components/SLABadges";

import { useCustomers } from "../hooks/useCustomers";
import { useAssignmentGroups } from "../hooks/useAssignmentGroups";

export function AvailableQueue() {
  const user = useAuthStore((s) => s.user);
  const tierInfo = getUserTierInfo(user);
  const isManagerOrAdmin = tierInfo.isManager || tierInfo.isAdmin || tierInfo.isCustomerAdmin;
  const showCustomerColumn = tierInfo.isMspUser && !user?.customer_id;
  const navigate = useNavigate();
  const location = useLocation();
  const assignTicket = useAssignTicket();
  const acknowledgeTicket = useAcknowledgeTicket();

  // Server-side Pagination & Filter State
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [searchQuery, setSearchQuery] = useState("");
  const [isFilterOpen, setIsFilterOpen] = useState(false);
  const filterDropdownRef = useRef<HTMLDivElement>(null);

  // Single ticket assignment modal state
  const [activeAssignTicket, setActiveAssignTicket] = useState<{
    id: string;
    number: string;
    title: string;
    groupId?: string;
    assignedToId?: string;
    priority?: string;
  } | null>(null);

  // Column Filter States
  const [customerFilter, setCustomerFilter] = useState("");
  const [groupFilter, setGroupFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [priorityFilter, setPriorityFilter] = useState("");
  const [createdDateFilter, setCreatedDateFilter] = useState("");
  const [endDateFilter, setEndDateFilter] = useState("");

  const todayStr = useMemo(() => {
    const d = new Date();
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  }, []);
  const [responseSlaFilter, setResponseSlaFilter] = useState("");
  const [resolutionSlaFilter, setResolutionSlaFilter] = useState("");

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

  // Dropdown filter data sources
  const { data: mspCustomers = [] } = useCustomers();
  const { data: assignmentGroups = [] } = useAssignmentGroups();

  const uniqueCustomers = useMemo(() => {
    return Array.from(new Set(mspCustomers.map((c) => c.name).filter(Boolean)))
      .filter((c) => !c.toLowerCase().includes("msp") && !c.toLowerCase().includes("internal"))
      .sort();
  }, [mspCustomers]);

  const uniqueGroups = useMemo(() => {
    return Array.from(new Set(assignmentGroups.map((g) => g.name).filter(Boolean))).sort();
  }, [assignmentGroups]);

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

  // Fetch queue data with server-side pagination
  const { data: responseData, isLoading, isError } = useAvailableQueue({
    page,
    page_size: pageSize,
    search: searchQuery ? searchQuery.trim() : undefined,
    customer_id: resolvedCustomerId,
    status: statusFilter || undefined,
    status_filter: statusFilter || undefined,
    priority: priorityFilter || undefined,
    assigned_group: groupFilter || undefined,
    sort_field: "created_at",
    sort_order: "desc"
  });

  const filteredTickets = useMemo(() => {
    let list = responseData?.items || [];

    // 1. Customer Filter
    if (customerFilter && customerFilter !== "all") {
      if (customerFilter === "msp_internal") {
        list = list.filter((inc) => {
          const cName = (inc.customer_name || inc.requester?.organization_name || inc.created_by_user?.organization_name || "").toLowerCase();
          return !inc.customer_id || cName.includes("msp") || cName.includes("internal");
        });
      } else {
        const targetId = selectedCustomerObj?.id;
        const targetName = customerFilter.toLowerCase().trim();
        list = list.filter((inc) => {
          if (targetId && inc.customer_id === targetId) return true;
          const cName = (inc.customer_name || inc.requester?.organization_name || inc.created_by_user?.organization_name || "").toLowerCase();
          return cName.includes(targetName);
        });
      }
    }

    // 2. Status Filter
    if (statusFilter && statusFilter !== "all") {
      list = list.filter((inc) => {
        if (statusFilter.toLowerCase() === "acknowledged" || statusFilter.toLowerCase() === "acknowledge") {
          return inc.status?.toLowerCase() === "acknowledged" || !!inc.acknowledged_at;
        }
        if (statusFilter.toLowerCase() === "new") {
          return inc.status?.toLowerCase() === "new" && !inc.acknowledged_at;
        }
        return inc.status?.toLowerCase() === statusFilter.toLowerCase();
      });
    }

    // 3. Priority Filter
    if (priorityFilter && priorityFilter !== "all") {
      list = list.filter((inc) => inc.priority?.toLowerCase() === priorityFilter.toLowerCase());
    }

    // 4. Assigned Group Filter
    if (groupFilter && groupFilter !== "all") {
      const gFilterLower = groupFilter.toLowerCase().trim();
      list = list.filter((inc) => {
        if (gFilterLower === "unassigned") {
          const isNotAssigned = !inc.assigned_to_id && !inc.assigned_to_name && inc.status !== "In Progress" && inc.status !== "Work In Progress";
          const raw = (inc.assigned_group || "").toLowerCase().trim();
          return isNotAssigned && (!raw || ["unassigned", "general", "available queue", "msp available queue", ""].includes(raw));
        }
        const raw = (inc.assigned_group || "").toLowerCase().trim();
        const objName = (inc.assignment_group?.name || "").toLowerCase().trim();
        const userGrpName = (inc.assigned_to_user?.assignment_group?.name || "").toLowerCase().trim();
        return raw === gFilterLower || objName === gFilterLower || userGrpName === gFilterLower || raw.includes(gFilterLower);
      });
    }

    // 5. Response SLA Filter
    if (responseSlaFilter && responseSlaFilter !== "all") {
      list = list.filter((inc) => {
        const s = (inc.response_sla?.status || "").toLowerCase();
        return s === responseSlaFilter.toLowerCase();
      });
    }

    // 6. Resolution SLA Filter
    if (resolutionSlaFilter && resolutionSlaFilter !== "all") {
      list = list.filter((inc) => {
        const s = (inc.resolution_sla?.status || "").toLowerCase();
        return s === resolutionSlaFilter.toLowerCase();
      });
    }

    // 7. Created Date / Range Filter
    if (createdDateFilter || endDateFilter) {
      list = list.filter((inc) => {
        if (!inc.created_at) return false;
        try {
          const incDate = new Date(inc.created_at).toISOString().slice(0, 10);
          if (createdDateFilter && endDateFilter) {
            return incDate >= createdDateFilter && incDate <= endDateFilter;
          }
          if (createdDateFilter) return incDate >= createdDateFilter;
          if (endDateFilter) return incDate <= endDateFilter;
          return true;
        } catch {
          return false;
        }
      });
    }

    // 8. Search Filter (instant fallback)
    if (searchQuery && searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      list = list.filter((inc) => {
        return (
          (inc.ticket_number && inc.ticket_number.toLowerCase().includes(q)) ||
          (inc.title && inc.title.toLowerCase().includes(q)) ||
          (inc.description && inc.description.toLowerCase().includes(q)) ||
          (inc.customer_name && inc.customer_name.toLowerCase().includes(q)) ||
          (inc.assigned_group && inc.assigned_group.toLowerCase().includes(q)) ||
          (inc.category && inc.category.toLowerCase().includes(q)) ||
          (inc.assigned_to_name && inc.assigned_to_name.toLowerCase().includes(q))
        );
      });
    }

    return list;
  }, [
    responseData?.items,
    searchQuery,
    customerFilter,
    selectedCustomerObj,
    statusFilter,
    priorityFilter,
    groupFilter,
    createdDateFilter,
    responseSlaFilter,
    resolutionSlaFilter
  ]);

  const paginatedTickets = filteredTickets;
  const isAnyFilterActive = !!(
    searchQuery ||
    customerFilter ||
    groupFilter ||
    statusFilter ||
    priorityFilter ||
    createdDateFilter ||
    responseSlaFilter ||
    resolutionSlaFilter
  );

  const totalCount = responseData?.total_count ?? filteredTickets.length;
  const totalPages = responseData?.total_pages ?? (Math.ceil(totalCount / pageSize) || 1);

  // Reset to page 1 whenever any filter changes
  useEffect(() => {
    setPage(1);
  }, [
    searchQuery,
    customerFilter,
    groupFilter,
    statusFilter,
    priorityFilter,
    createdDateFilter,
    responseSlaFilter,
    resolutionSlaFilter
  ]);

  const activeFiltersCount = useMemo(() => {
    return [
      Boolean(customerFilter && customerFilter !== "all"),
      Boolean(groupFilter && groupFilter !== "all"),
      Boolean(statusFilter && statusFilter !== "all"),
      Boolean(priorityFilter && priorityFilter !== "all"),
      Boolean(createdDateFilter || endDateFilter),
      Boolean(responseSlaFilter && responseSlaFilter !== "all"),
      Boolean(resolutionSlaFilter && resolutionSlaFilter !== "all"),
    ].filter(Boolean).length;
  }, [
    customerFilter,
    groupFilter,
    statusFilter,
    priorityFilter,
    createdDateFilter,
    endDateFilter,
    responseSlaFilter,
    resolutionSlaFilter
  ]);

  const resetAllFilters = () => {
    setSearchQuery("");
    setCustomerFilter("");
    setGroupFilter("");
    setStatusFilter("");
    setPriorityFilter("");
    setCreatedDateFilter("");
    setEndDateFilter("");
    setResponseSlaFilter("");
    setResolutionSlaFilter("");
    setPage(1);
  };

  const handleAcknowledge = (ticketId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    acknowledgeTicket.mutate(ticketId);
  };

  const handleQuickAssignToMe = (ticketId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!user?.id) return;
    assignTicket.mutate({
      ticketId,
      assigned_to_id: user.id,
      notes: `Claimed by ${user.full_name || user.email}`,
    });
  };

  const handleExportPDF = () => {
    exportToPdf({
      title: "Available Incidents Queue Report",
      subtitle: "Unassigned operational incidents awaiting triage and group assignment.",
      stats: [
        { label: "Available Incidents", value: totalCount },
        { label: "Critical (P1)", value: paginatedTickets.filter(i => i.priority === "P1 - Critical").length },
        { label: "High (P2)", value: paginatedTickets.filter(i => i.priority === "P2 - High").length },
      ],
      columns: [
        { header: "Incident ID", accessor: (i: any) => i.id },
        { header: "Title", accessor: (i: any) => i.title },
        { header: "Customer", accessor: (i: any) => formatMspInternalCustomerLabel(i.customer_name, user?.msp_name, "MSP Internal") },
        { header: "Group", accessor: (i: any) => i.assignment_group_name || i.assignment_group?.name || "Unassigned" },
        { header: "Priority", accessor: (i: any) => i.priority },
        { header: "Created At", accessor: (i: any) => i.created_at ? formatCreatedDate(i.created_at).fullIST : "—" },
        { header: "Status", accessor: (i: any) => i.status },
      ],
      data: paginatedTickets,
    });
  };

  return (
    <div className="flex-1 flex flex-col min-h-0 space-y-4 w-full">
      {/* Header & Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-gray-200 pb-5">
        <div>
          <h1 className="text-[24px] font-semibold text-[#2A262C] tracking-[-0.4px]">
            Available Queue
          </h1>
          <p className="text-[14px] text-[#69666D] mt-1 font-medium">
            Unassigned incidents in your group queue awaiting team acknowledgment or assignment.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 sm:ml-auto">



          {/* Search */}
          <div className="relative w-72">
            <Search className="pointer-events-none absolute inset-y-0 left-0 my-auto ml-3 h-4 w-4 text-gray-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setPage(1);
              }}
              placeholder="Search available incidents..."
              className="w-full rounded-lg border border-gray-300 pl-9 pr-3 py-2 text-xs focus:border-[#1B45A8] focus:ring-[#1B45A8] shadow-2xs"
            />
          </div>

          {/* Filter Popover Button */}
          <div className="relative shrink-0" ref={filterDropdownRef}>
            <button
              type="button"
              onClick={() => setIsFilterOpen(!isFilterOpen)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3.5 py-2 text-xs font-extrabold shadow-2xs transition cursor-pointer active:scale-95 whitespace-nowrap shrink-0 ${
                isAnyFilterActive
                  ? "border-[#1B45A8] bg-[#EEF6FD] text-[#1B45A8]"
                  : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
              }`}
            >
              <Filter className="h-3.5 w-3.5 text-[#1B45A8] shrink-0" />
              <span>Filter</span>
              {activeFiltersCount > 0 && (
                <span className="ml-1 rounded-lg bg-[#1B45A8] px-1.5 py-0.2 text-[10px] font-bold text-white shrink-0">
                  {activeFiltersCount}
                </span>
              )}
            </button>

            {isFilterOpen && (
              <div className="absolute right-0 top-full mt-2 w-[340px] sm:w-[500px] max-w-[calc(100vw-2rem)] bg-white rounded-lg shadow-xl border border-slate-200 p-4 z-50 animate-in fade-in zoom-in-95 duration-150">
                <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                  <div className="flex items-center gap-2">
                    <Filter className="h-5 w-5 text-[#1B45A8] shrink-0" />
                    <div>
                      <h4 className="text-xs font-black text-slate-900">Filter Available Queue</h4>
                      <p className="text-[10px] text-slate-400 font-medium">Refine queue incidents by attributes</p>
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

                  {/* Assignment Group Filter */}
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      Assignment Group
                    </label>
                    <select
                      value={groupFilter}
                      onChange={(e) => {
                        setGroupFilter(e.target.value);
                        setPage(1);
                      }}
                      className="w-full h-8 rounded-lg border border-slate-200 bg-slate-50/50 px-2.5 py-1 text-xs font-semibold text-slate-800 focus:border-[#1B45A8] focus:bg-white shadow-2xs outline-none cursor-pointer"
                    >
                      <option value="">All Groups</option>
                      <option value="unassigned">Unassigned</option>
                      {uniqueGroups.map((g) => (
                        <option key={g} value={g}>{g}</option>
                      ))}
                    </select>
                  </div>

                  {/* Priority Filter */}
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      Priority
                    </label>
                    <select
                      value={priorityFilter}
                      onChange={(e) => {
                        setPriorityFilter(e.target.value);
                        setPage(1);
                      }}
                      className="w-full h-8 rounded-lg border border-slate-200 bg-slate-50/50 px-2.5 py-1 text-xs font-semibold text-slate-800 focus:border-[#1B45A8] focus:bg-white shadow-2xs outline-none cursor-pointer"
                    >
                      <option value="">All Priorities</option>
                      <option value="P1 - Critical">P1 - Critical</option>
                      <option value="P2 - High">P2 - High</option>
                      <option value="P3 - Moderate">P3 - Moderate</option>
                      <option value="P4 - Low">P4 - Low</option>
                    </select>
                  </div>

                  {/* Status Filter */}
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      Status
                    </label>
                    <select
                      value={statusFilter}
                      onChange={(e) => {
                        setStatusFilter(e.target.value);
                        setPage(1);
                      }}
                      className="w-full h-8 rounded-lg border border-slate-200 bg-slate-50/50 px-2.5 py-1 text-xs font-semibold text-slate-800 focus:border-[#1B45A8] focus:bg-white shadow-2xs outline-none cursor-pointer"
                    >
                      <option value="">All Statuses</option>
                      <option value="New">New</option>
                      <option value="Acknowledged">Acknowledged</option>
                      <option value="Reopened">Reopened</option>
                    </select>
                  </div>

                  {/* Created Date Filter */}
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      Created Date
                    </label>
                    <div className="relative flex items-center">
                      <input
                        type="date"
                        value={createdDateFilter}
                        max={endDateFilter || todayStr}
                        onChange={(e) => {
                          const val = e.target.value;
                          if (val && val > todayStr) return;
                          setCreatedDateFilter(val);
                          setPage(1);
                        }}
                        className="w-full h-8 rounded-lg border border-slate-200 bg-slate-50/50 px-2.5 py-1 text-xs font-semibold text-slate-800 focus:border-[#1B45A8] focus:bg-white shadow-2xs outline-none cursor-pointer"
                      />
                      {createdDateFilter && (
                        <button
                          type="button"
                          onClick={() => {
                            setCreatedDateFilter("");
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
                        value={endDateFilter}
                        min={createdDateFilter || undefined}
                        max={todayStr}
                        onChange={(e) => {
                          const val = e.target.value;
                          if (val && val > todayStr) return;
                          setEndDateFilter(val);
                          setPage(1);
                        }}
                        className="w-full h-8 rounded-lg border border-slate-200 bg-slate-50/50 px-2.5 py-1 text-xs font-semibold text-slate-800 focus:border-[#1B45A8] focus:bg-white shadow-2xs outline-none cursor-pointer"
                      />
                      {endDateFilter && (
                        <button
                          type="button"
                          onClick={() => {
                            setEndDateFilter("");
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

                  {/* Response SLA Filter */}
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      Response SLA
                    </label>
                    <select
                      value={responseSlaFilter}
                      onChange={(e) => {
                        setResponseSlaFilter(e.target.value);
                        setPage(1);
                      }}
                      className="w-full h-8 rounded-lg border border-slate-200 bg-slate-50/50 px-2.5 py-1 text-xs font-semibold text-slate-800 focus:border-[#1B45A8] focus:bg-white shadow-2xs outline-none cursor-pointer"
                    >
                      <option value="">All Response SLAs</option>
                      <option value="met">Met</option>
                      <option value="breached">Breached</option>
                      <option value="near_breach">Near Breach</option>
                      <option value="running">Running</option>
                    </select>
                  </div>

                  {/* Resolution SLA Filter */}
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      Resolution SLA
                    </label>
                    <select
                      value={resolutionSlaFilter}
                      onChange={(e) => {
                        setResolutionSlaFilter(e.target.value);
                        setPage(1);
                      }}
                      className="w-full h-8 rounded-lg border border-slate-200 bg-slate-50/50 px-2.5 py-1 text-xs font-semibold text-slate-800 focus:border-[#1B45A8] focus:bg-white shadow-2xs outline-none cursor-pointer"
                    >
                      <option value="">All Resolution SLAs</option>
                      <option value="met">Met</option>
                      <option value="breached">Breached</option>
                      <option value="near_breach">Near Breach</option>
                      <option value="running">Running</option>
                      <option value="paused">Paused</option>
                    </select>
                  </div>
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
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-700 shadow-2xs hover:bg-slate-50 transition cursor-pointer active:scale-95 whitespace-nowrap shrink-0"
            >
              <RotateCcw className="h-3.5 w-3.5 text-slate-500 shrink-0" />
              <span>Reset Filters</span>
            </button>
          )}
        </div>
      </div>

      {/* Main Table Container */}
      <div className="bg-white rounded-lg shadow-xs border border-slate-200 flex-1 flex flex-col min-h-0 overflow-hidden">
        <div className="flex-1 min-h-0 overflow-x-auto overflow-y-auto scrollbar-thin">
          <table className="w-full min-w-[1180px] text-left border-collapse">
            <thead className="sticky top-0 z-10 bg-slate-50/90 shadow-2xs">
              {/* Header Titles */}
              <tr className="border-b border-slate-200 text-[13px] font-extrabold text-slate-900 uppercase tracking-wider whitespace-nowrap">
                <th className="px-4 py-3.5 whitespace-nowrap min-w-[110px]">Incident</th>
                <th className="px-4 py-3.5 whitespace-nowrap min-w-[200px] max-w-[340px]">Title</th>
                <th className="px-4 py-3.5 whitespace-nowrap min-w-[120px]">Status</th>
                <th className="px-4 py-3.5 whitespace-nowrap min-w-[130px]">Priority</th>
                <th className="px-4 py-3.5 text-center whitespace-nowrap min-w-[130px]">Response SLA</th>
                <th className="px-4 py-3.5 text-center whitespace-nowrap min-w-[130px]">Resolution SLA</th>
                {showCustomerColumn && <th className="px-4 py-3.5 whitespace-nowrap min-w-[160px]">Customer</th>}
                <th className="px-4 py-3.5 text-center whitespace-nowrap min-w-[130px]">Created Date</th>
                <th className="px-4 py-3.5 text-center whitespace-nowrap min-w-[140px]">Actions</th>
              </tr>


            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {isLoading ? (
                <tr>
                  <td colSpan={showCustomerColumn ? 9 : 8} className="p-8 text-center text-slate-500">
                    <div className="inline-flex items-center gap-2 font-semibold">
                      <div className="h-4 w-4 animate-spin rounded-full border-2 border-[#1B45A8] border-t-transparent" />
                      Loading available queue...
                    </div>
                  </td>
                </tr>
              ) : isError ? (
                <tr>
                  <td colSpan={showCustomerColumn ? 9 : 8} className="p-8 text-center text-red-600 font-bold">
                    Failed to load available queue. Please check network connection.
                  </td>
                </tr>
              ) : paginatedTickets.length === 0 ? (
                <tr>
                  <td colSpan={showCustomerColumn ? 9 : 8} className="p-12 text-center text-slate-500">
                    <Inbox className="h-10 w-10 text-slate-300 mx-auto mb-3" />
                    <p className="font-extrabold text-slate-700 text-sm">No unassigned incidents matching filter criteria!</p>
                    <p className="text-xs text-slate-500 mt-1">Try resetting column filters or search criteria.</p>
                  </td>
                </tr>
              ) : (
                paginatedTickets.map((ticket) => {
                  const created = formatCreatedDate(ticket.created_at);
                  const isAcknowledged = ticket.status === "Acknowledged" || !!ticket.acknowledged_at;

                  return (
                    <tr
                      key={ticket.id}
                      onClick={() => navigate(`/incidents/${ticket.id}`, { state: { from: location.pathname + location.search } })}
                      className="hover:bg-blue-50/40 transition-colors duration-150 cursor-pointer group"
                    >
                      <td className="px-4 py-3 whitespace-nowrap align-middle">
                        <span className="font-mono font-bold text-xs text-[#1B45A8]">
                          {ticket.ticket_number}
                        </span>
                      </td>
                      <td className="px-4 py-3 font-medium text-slate-900 align-middle min-w-[200px] max-w-[340px] whitespace-nowrap" title={ticket.title}>
                        <span className="font-bold text-slate-900 block truncate max-w-[320px]" title={ticket.title}>
                          {ticket.title}
                        </span>
                      </td>
                      {/* Status */}
                      <td className="px-4 py-3 whitespace-nowrap align-middle">
                        <span className="text-xs font-bold text-slate-900">
                          {isAcknowledged ? "Acknowledged" : "New"}
                        </span>
                      </td>
                      {/* Priority */}
                      <td className="px-4 py-3 whitespace-nowrap align-middle">
                        <span className="text-xs font-bold text-slate-900">
                          {ticket.priority}
                        </span>
                      </td>
                      {/* Response SLA */}
                      <td className="px-4 py-3 whitespace-nowrap text-center align-middle">
                        <InitialResponseSLABadge incident={ticket} />
                      </td>
                      {/* Resolution SLA */}
                      <td className="px-4 py-3 whitespace-nowrap text-center align-middle">
                        <ResolutionSLABadge incident={ticket} />
                      </td>
                      {/* Customer */}
                      {showCustomerColumn && (
                        <td className="px-4 py-3 text-xs font-bold text-slate-900 whitespace-nowrap align-middle">
                          {(() => {
                            const c = formatMspInternalCustomerLabel(
                              ticket.customer_name || ticket.requester?.organization_name || ticket.created_by_user?.organization_name,
                              user?.msp_name,
                              "MSP Internal"
                            );
                            return (
                              <span className="truncate max-w-[140px] block font-bold text-slate-900" title={c}>{c}</span>
                            );
                          })()}
                        </td>
                      )}
                      {/* Created Date */}
                      <td className="px-4 py-3 text-center whitespace-nowrap text-slate-700 font-semibold align-middle" title={created.fullIST}>
                        <div className="leading-tight flex flex-col items-center justify-center">
                          <div className="text-xs font-bold text-slate-800">{created.datePart}</div>
                          <div className="text-[10px] text-slate-400 font-mono">{created.timePart}</div>
                        </div>
                      </td>
                      {/* Actions */}
                      <td className="px-4 py-3 text-center whitespace-nowrap align-middle" onClick={(e) => e.stopPropagation()}>
                        <div className="inline-flex items-center justify-center gap-2">
                          {!isAcknowledged ? (
                            <button
                              onClick={(e) => handleAcknowledge(ticket.id, e)}
                              title="Accept responsibility on behalf of support team"
                              disabled={acknowledgeTicket.isPending}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-600 px-3 py-1.5 text-xs font-extrabold text-emerald-700 bg-transparent hover:bg-emerald-50 transition cursor-pointer active:scale-95 shadow-2xs"
                            >
                              <CheckCircle className="h-3.5 w-3.5" /> Acknowledge
                            </button>
                          ) : (!ticket.assigned_to_id && !ticket.assigned_to_name) ? (
                            !isManagerOrAdmin ? (
                              <button
                                onClick={(e) => handleQuickAssignToMe(ticket.id, e)}
                                title="Assign incident to self"
                                disabled={assignTicket.isPending}
                                className="inline-flex items-center gap-1 rounded-lg border border-[#1B45A8] px-3 py-1.5 text-xs font-bold text-[#1B45A8] bg-transparent hover:bg-[#EEF6FD] transition cursor-pointer active:scale-95 shadow-2xs"
                              >
                                Assign
                              </button>
                            ) : (
                              <button
                                onClick={() => setActiveAssignTicket({
                                  id: ticket.id,
                                  number: ticket.ticket_number,
                                  title: ticket.title,
                                  groupId: ticket.assignment_group_id,
                                  assignedToId: ticket.assigned_to_id,
                                  priority: ticket.priority,
                                })}
                                title="Reassign or assign incident"
                                className="inline-flex items-center gap-1 rounded-lg border border-[#1B45A8] px-3 py-1.5 text-xs font-bold text-[#1B45A8] bg-transparent hover:bg-[#EEF6FD] transition cursor-pointer active:scale-95 shadow-2xs"
                              >
                                Assign...
                              </button>
                            )
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Enterprise Pagination Control Footer */}
        <PaginationControl
          currentPage={page}
          totalPages={totalPages}
          totalCount={totalCount}
          pageSize={pageSize}
          onPageChange={(newPage) => setPage(newPage)}
          onPageSizeChange={(newPageSize) => {
            setPageSize(newPageSize);
            setPage(1);
          }}
        />
      </div>

      {/* Single Ticket Assignment Modal */}
      {activeAssignTicket && (
        <AssignTicketModal
          isOpen={!!activeAssignTicket}
          onClose={() => setActiveAssignTicket(null)}
          ticketId={activeAssignTicket.id}
          ticketNumber={activeAssignTicket.number}
          title={activeAssignTicket.title}
          currentGroupId={activeAssignTicket.groupId}
          currentAssignedToId={activeAssignTicket.assignedToId}
          currentPriority={activeAssignTicket.priority}
        />
      )}
    </div>
  );
}
