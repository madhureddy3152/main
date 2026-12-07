import { useState, useEffect, useRef, useMemo } from "react";
import { useMyQueue } from "../hooks/useQueues";
import { useUpdateIncident } from "../hooks/useIncidents";
import { useAuthStore } from "../store/authStore";
import { resolveTenantHref, formatMspInternalCustomerLabel } from "../utils/tenantUtils";
import { useNavigate, useSearchParams, useLocation } from "react-router-dom";
import { formatIST, formatCreatedDate } from "../utils/dateUtils";
import { InitialResponseSLABadge, ResolutionSLABadge } from "../components/SLABadges";
import { PaginationControl } from "../components/PaginationControl";
import { useCustomers } from "../hooks/useCustomers";
import {
  CheckSquare,
  Square,
  CheckCircle2,
  Search,
  Inbox,
  UserCheck,
  Filter,
  ArrowRight,
  Clock,
  Building2,
  FileText,
  RotateCcw,
  X,
  AlertTriangle,
  Link2
} from "lucide-react";
import { exportToPdf } from "../utils/exportPdf";
import { getUserTierInfo } from "../utils/roleUtils";

export function MyQueue() {
  const user = useAuthStore((s) => s.user);
  const tierInfo = getUserTierInfo(user);
  const showCustomerColumn = tierInfo.isMspUser && !user?.customer_id;
  const navigate = useNavigate();
  const location = useLocation();
  const updateIncident = useUpdateIncident();

  const [searchParams] = useSearchParams();
  const initialStatus = searchParams.get("status") || "";

  // Server-side Pagination & Filter State
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState(initialStatus);
  const [priorityFilter, setPriorityFilter] = useState("");
  const [customerFilter, setCustomerFilter] = useState("");
  const [responseSlaFilter, setResponseSlaFilter] = useState("");
  const [resolutionSlaFilter, setResolutionSlaFilter] = useState("");
  const [sortField, setSortField] = useState("updated_at");
  const [isFilterOpen, setIsFilterOpen] = useState(false);
  const filterDropdownRef = useRef<HTMLDivElement>(null);

  const { data: mspCustomers = [] } = useCustomers();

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

  const isAnyFilterActive = !!(
    statusFilter ||
    priorityFilter ||
    customerFilter ||
    responseSlaFilter ||
    resolutionSlaFilter ||
    sortField !== "updated_at" ||
    searchQuery
  );

  const activeFiltersCount = useMemo(() => {
    return [
      Boolean(statusFilter && statusFilter !== "all"),
      Boolean(priorityFilter && priorityFilter !== "all"),
      Boolean(customerFilter && customerFilter !== "all"),
      Boolean(responseSlaFilter && responseSlaFilter !== "all"),
      Boolean(resolutionSlaFilter && resolutionSlaFilter !== "all"),
      sortField !== "updated_at",
    ].filter(Boolean).length;
  }, [
    statusFilter,
    priorityFilter,
    customerFilter,
    responseSlaFilter,
    resolutionSlaFilter,
    sortField
  ]);

  const resetAllFilters = () => {
    setStatusFilter("");
    setPriorityFilter("");
    setCustomerFilter("");
    setResponseSlaFilter("");
    setResolutionSlaFilter("");
    setSortField("updated_at");
    setSearchQuery("");
    setPage(1);
    navigate("/my-queue");
  };

  useEffect(() => {
    const statusParam = searchParams.get("status") || "";
    setStatusFilter(statusParam);
  }, [searchParams]);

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

  const { data: responseData, isLoading } = useMyQueue({
    page,
    page_size: pageSize,
    search: searchQuery,
    status: statusFilter || undefined,
    priority: priorityFilter || undefined,
    customer_id: resolvedCustomerId,
    sort_field: sortField,
    sort_order: "desc"
  });

  const uniqueCustomers = useMemo(() => {
    const list = new Set<string>();
    mspCustomers.forEach((c) => {
      if (c.name) list.add(c.name);
    });
    responseData?.items?.forEach((i) => {
      const c = i.customer_name || i.requester?.organization_name || i.created_by_user?.organization_name;
      if (c) list.add(c);
    });
    return Array.from(list).sort();
  }, [mspCustomers, responseData?.items]);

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
    if (statusFilter && statusFilter !== "all" && statusFilter !== "all_with_resolved") {
      list = list.filter((inc) => inc.status?.toLowerCase() === statusFilter.toLowerCase());
    }

    // 3. Priority Filter
    if (priorityFilter && priorityFilter !== "all") {
      list = list.filter((inc) => inc.priority?.toLowerCase() === priorityFilter.toLowerCase());
    }

    // 4. Response SLA Filter
    if (responseSlaFilter && responseSlaFilter !== "all") {
      list = list.filter((inc) => {
        const s = (inc.response_sla?.status || "").toLowerCase();
        return s === responseSlaFilter.toLowerCase();
      });
    }

    // 5. Resolution SLA Filter
    if (resolutionSlaFilter && resolutionSlaFilter !== "all") {
      list = list.filter((inc) => {
        const s = (inc.resolution_sla?.status || "").toLowerCase();
        return s === resolutionSlaFilter.toLowerCase();
      });
    }

    // 6. Search Filter (instant fallback)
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
    responseSlaFilter,
    resolutionSlaFilter
  ]);

  const myTickets = filteredTickets;
  const totalCount = responseData?.total_count ?? filteredTickets.length;
  const totalPages = responseData?.total_pages ?? (Math.ceil(totalCount / pageSize) || 1);

  // Reset to page 1 whenever any filter changes
  useEffect(() => {
    setPage(1);
  }, [
    searchQuery,
    statusFilter,
    priorityFilter,
    customerFilter,
    responseSlaFilter,
    resolutionSlaFilter,
    sortField
  ]);

  const [selectedTicketIds, setSelectedTicketIds] = useState<string[]>([]);
  // Multi-incident selection for Problem Management disabled (Problem Management hidden)
  const canManageProblem = false;
  const [isBulkCreateProblemOpen, setIsBulkCreateProblemOpen] = useState(false);
  const [isLinkToExistingOpen, setIsLinkToExistingOpen] = useState(false);

  const isAllSelected = (myTickets?.length || 0) > 0 && myTickets.every((t) => selectedTicketIds.includes(t.id));
  const isSomeSelected = myTickets?.some((t) => selectedTicketIds.includes(t.id));

  const headerCheckboxRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (headerCheckboxRef.current) {
      headerCheckboxRef.current.indeterminate = isSomeSelected && !isAllSelected;
    }
  }, [isSomeSelected, isAllSelected]);

  const _toggleSelectAll = () => {
    if (!myTickets || myTickets.length === 0) return;
    if (isAllSelected) {
      setSelectedTicketIds([]);
    } else {
      setSelectedTicketIds(myTickets.map((t) => t.id));
    }
  };

  const _toggleSelectOne = (id: string) => {
    setSelectedTicketIds((prev) =>
      prev.includes(id) ? prev.filter((tId) => tId !== id) : [...prev, id]
    );
  };

  const selectedIncidents = useMemo(() => {
    if (!myTickets) return [];
    return myTickets.filter((inc: any) => selectedTicketIds.includes(inc.id));
  }, [myTickets, selectedTicketIds]);

  const selectedCustomerIds = useMemo(() => {
    return Array.from(new Set(selectedIncidents.map((i: any) => i.customer_id || "msp_internal")));
  }, [selectedIncidents]);
  const hasMultipleCustomers = selectedCustomerIds.length > 1;

  const handleBulkResolve = () => {
    if (!selectedTicketIds.length) return;
    selectedTicketIds.forEach((id) => {
      updateIncident.mutate({
        id,
        updates: { status: "Resolved" },
      });
    });
    setSelectedTicketIds([]);
  };

  const handleExportPDF = () => {
    exportToPdf({
      title: "My Active Work Queue Report",
      subtitle: `Operational incidents assigned to ${user?.full_name || user?.email}`,
      stats: [
        { label: "Active Incidents", value: totalCount },
        { label: "Critical (P1)", value: myTickets.filter((i: any) => i.priority === "P1").length },
        { label: "High (P2)", value: myTickets.filter((i: any) => i.priority === "P2").length },
      ],
      columns: [
        { header: "Incident ID", accessor: (i: any) => i.id },
        { header: "Title", accessor: (i: any) => i.title },
        { header: "Customer", accessor: (i: any) => formatMspInternalCustomerLabel(i.customer_name, user?.msp_name, "MSP Internal") },
        { header: "Priority", accessor: (i: any) => i.priority },
        { header: "Status", accessor: (i: any) => i.status },
        { header: "Created At", accessor: (i: any) => i.created_at ? formatCreatedDate(i.created_at).fullIST : "—" },
      ],
      data: myTickets,
    });
  };

  return (
    <div className="flex-1 flex flex-col min-h-0 space-y-4 w-full">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-gray-200 pb-5">
        <div>
          <h1 className="text-[24px] font-semibold text-[#2A262C] tracking-[-0.4px]">
            My Active Work Queue
          </h1>
          <p className="text-[14px] text-[#69666D] mt-1 font-medium">
            Active operational work queue assigned to <strong>{user?.full_name || user?.email}</strong> (Excludes completed work)
          </p>
        </div>

        <div className="flex items-center gap-3 sm:ml-auto">



          <div className="relative w-64 sm:w-72">
            <Search className="pointer-events-none absolute inset-y-0 left-0 my-auto ml-3 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setPage(1);
              }}
              placeholder="Search active work queue..."
              className="w-full rounded-lg border border-slate-300 pl-9 pr-3 py-1.5 text-xs font-medium focus:border-[#1B45A8] focus:ring-[#1B45A8] shadow-2xs bg-white"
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
                      <h4 className="text-xs font-black text-slate-900">Filter My Queue</h4>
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
                      <option value="">All Active Statuses</option>
                      <option value="all_with_resolved">All Statuses (Inc. Resolved & Closed)</option>
                      <option value="New">New</option>
                      <option value="Assigned">Assigned</option>
                      <option value="Acknowledged">Acknowledged</option>
                      <option value="In Progress">In Progress</option>
                      <option value="On Hold">On Hold</option>
                      <option value="Waiting for Customer">Waiting for Customer</option>
                      <option value="Reopened">Reopened</option>
                      <option value="Resolved">Resolved</option>
                      <option value="Closed">Closed</option>
                    </select>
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

                  {/* Sort Field */}
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      Sort By
                    </label>
                    <select
                      value={sortField}
                      onChange={(e) => {
                        setSortField(e.target.value);
                        setPage(1);
                      }}
                      className="w-full h-8 rounded-lg border border-slate-200 bg-slate-50/50 px-2.5 py-1 text-xs font-semibold text-slate-800 focus:border-[#1B45A8] focus:bg-white shadow-2xs outline-none cursor-pointer"
                    >
                      <option value="updated_at">Last Updated</option>
                      <option value="created_at">Created Date</option>
                      <option value="priority">Priority</option>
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
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 shadow-2xs hover:bg-slate-50 transition cursor-pointer active:scale-95 whitespace-nowrap"
            >
              <RotateCcw className="h-3.5 w-3.5 text-slate-500" /> Reset Filters
            </button>
          )}

          {selectedTicketIds.length > 0 && (
            <div className="flex items-center gap-3 bg-brand-50 border border-brand-200 px-4 py-2 rounded-lg">
              <span className="text-xs font-bold text-brand-900">
                {selectedTicketIds.length} Selected
              </span>
              <button
                onClick={handleBulkResolve}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white shadow-sm hover:bg-emerald-500 transition cursor-pointer"
              >
                <CheckCircle2 className="h-3.5 w-3.5" /> Mark Resolved
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Visible Active Filter Chips Bar */}
      {isAnyFilterActive && (
        <div className="flex flex-wrap items-center gap-2 px-1 py-1">
          <span className="text-xs font-bold text-slate-500 mr-1 flex items-center gap-1">
            <Filter className="h-3.5 w-3.5 text-[#1B45A8]" /> Applied Filters:
          </span>

          {statusFilter && statusFilter !== "all" && (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-bold bg-blue-50 text-blue-800 border border-blue-200 shadow-2xs">
              Status: <span className="font-extrabold">{statusFilter}</span>
              <button
                type="button"
                onClick={() => {
                  setStatusFilter("");
                  const p = new URLSearchParams(searchParams);
                  p.delete("status");
                  navigate(`/my-queue${p.toString() ? `?${p.toString()}` : ""}`);
                }}
                className="hover:text-blue-950 ml-0.5 cursor-pointer"
                title="Remove status filter"
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          )}

          {priorityFilter && priorityFilter !== "all" && (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-bold bg-rose-50 text-rose-800 border border-rose-200 shadow-2xs">
              Priority: <span className="font-extrabold">{priorityFilter}</span>
              <button
                type="button"
                onClick={() => setPriorityFilter("")}
                className="hover:text-rose-950 ml-0.5 cursor-pointer"
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          )}

          {responseSlaFilter && responseSlaFilter !== "all" && (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-bold bg-[#EEF6FD] text-[#1B45A8] border border-[#CFE3F6] shadow-2xs">
              Response SLA: <span className="font-extrabold">{responseSlaFilter === "breached" ? "Breached" : responseSlaFilter}</span>
              <button
                type="button"
                onClick={() => setResponseSlaFilter("")}
                className="hover:text-[#153784] ml-0.5 cursor-pointer"
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          )}

          {resolutionSlaFilter && resolutionSlaFilter !== "all" && (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-bold bg-red-50 text-red-900 border border-red-200 shadow-2xs">
              Resolution SLA: <span className="font-extrabold">{resolutionSlaFilter === "breached" ? "Breached" : resolutionSlaFilter}</span>
              <button
                type="button"
                onClick={() => setResolutionSlaFilter("")}
                className="hover:text-red-950 ml-0.5 cursor-pointer"
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          )}

          {customerFilter && customerFilter !== "all" && (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-bold bg-[#EEF6FD] text-[#1B45A8] border border-[#CFE3F6] shadow-2xs">
              Customer: <span className="font-extrabold">{customerFilter === "msp_internal" ? "MSP Internal" : customerFilter}</span>
              <button
                type="button"
                onClick={() => setCustomerFilter("")}
                className="hover:text-[#153784] ml-0.5 cursor-pointer"
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          )}

          <button
            type="button"
            onClick={resetAllFilters}
            className="text-xs font-extrabold text-rose-600 hover:text-rose-800 hover:underline cursor-pointer ml-1.5"
          >
            Clear All
          </button>
        </div>
      )}

      {/* Table Card */}
      <div className="bg-white rounded-lg shadow-sm border border-gray-200 flex-1 flex flex-col min-h-0 overflow-hidden">
        <div className="flex-1 min-h-0 overflow-x-auto overflow-y-auto">
          <table className="w-full min-w-[1100px] divide-y divide-gray-200 text-left border-collapse">
            <thead className="bg-gray-50 text-[13px] font-bold uppercase text-gray-500 sticky top-0 z-10 shadow-2xs">
              <tr className="border-b border-gray-200">
                {canManageProblem && (
                  <th
                    scope="col"
                    className="py-2.5 pl-4 pr-1 text-center w-8 align-middle"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <label
                      className="inline-flex items-center justify-center p-1.5 -m-1.5 cursor-pointer rounded hover:bg-slate-200/60"
                      title={isAllSelected ? "Deselect all visible incidents" : "Select all visible incidents"}
                    >
                      <input
                        type="checkbox"
                        ref={headerCheckboxRef}
                        checked={isAllSelected}
                        onChange={_toggleSelectAll}
                        aria-label="Select all visible incidents"
                        className="h-4 w-4 rounded border-slate-300 text-[#1B45A8] focus:ring-[#1B45A8] cursor-pointer"
                      />
                    </label>
                  </th>
                )}
                <th className="px-6 py-3.5 text-left whitespace-nowrap align-middle min-w-[110px]">Incident</th>
                <th className="px-6 py-3.5 text-left whitespace-nowrap align-middle min-w-[200px] max-w-[340px]">Title</th>
                <th className="px-6 py-3.5 text-left whitespace-nowrap align-middle min-w-[100px]">Status</th>
                <th className="px-6 py-3.5 text-left whitespace-nowrap align-middle min-w-[110px]">Priority</th>
                <th className="px-6 py-3.5 text-center w-36 whitespace-nowrap align-middle min-w-[130px]">Response SLA</th>
                <th className="px-6 py-3.5 text-center w-36 whitespace-nowrap align-middle min-w-[130px]">Resolution SLA</th>
                {showCustomerColumn && <th className="px-6 py-3.5 text-left whitespace-nowrap align-middle min-w-[130px] max-w-[180px]">Customer</th>}
                <th className="px-6 py-3.5 text-left whitespace-nowrap align-middle min-w-[120px]">Last Updated</th>
              </tr>

            </thead>
            <tbody className="divide-y divide-gray-200 text-sm">
              {isLoading ? (
                <tr><td colSpan={(showCustomerColumn ? 8 : 7) + (canManageProblem ? 1 : 0)} className="p-8 text-center text-gray-500">Loading your active work queue...</td></tr>
              ) : myTickets?.length === 0 ? (
                <tr>
                  <td colSpan={(showCustomerColumn ? 8 : 7) + (canManageProblem ? 1 : 0)} className="p-12 text-center text-gray-500">
                    <UserCheck className="h-10 w-10 text-gray-300 mx-auto mb-3" />
                    <p className="font-semibold text-gray-700">No active incidents in your queue!</p>
                    <p className="text-xs text-gray-500 mt-1">Assign active incidents to yourself from the Available Queue or review completed incidents in Incident Management.</p>
                  </td>
                </tr>
              ) : (
                myTickets?.map((inc) => {
                  const updated = formatCreatedDate(inc.updated_at || inc.created_at);
                  const isSelected = selectedTicketIds.includes(inc.id);
                  return (
                    <tr
                      key={inc.id}
                      onClick={() => navigate(`/incidents/${inc.id}`, { state: { from: location.pathname + location.search } })}
                      className={`transition cursor-pointer ${
                        isSelected ? "bg-blue-50/70 hover:bg-blue-50" : "hover:bg-gray-50"
                      }`}
                    >
                      {/* Checkbox */}
                      {canManageProblem && (
                        <td 
                          className="py-2.5 pl-4 pr-1 text-center w-8 align-middle"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <label
                            className="inline-flex items-center justify-center p-1.5 -m-1.5 cursor-pointer rounded hover:bg-blue-100/60"
                            title={`Select incident ${inc.ticket_number}`}
                          >
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={() => _toggleSelectOne(inc.id)}
                              aria-label={`Select incident ${inc.ticket_number}`}
                              className="h-4 w-4 rounded border-slate-300 text-[#1B45A8] focus:ring-[#1B45A8] cursor-pointer"
                            />
                          </label>
                        </td>
                      )}

                      <td
                        className="px-6 py-4 font-bold text-xs font-mono whitespace-nowrap align-middle min-w-[110px]"
                      >
                        <div className="flex flex-col gap-1 items-start">
                          <span className="text-[#1B45A8] hover:underline cursor-pointer">
                            {inc.ticket_number}
                          </span>

                        </div>
                      </td>
                      <td
                        className="px-6 py-4 font-medium text-gray-900 align-middle min-w-[200px] max-w-[340px] whitespace-nowrap"
                        title={inc.title}
                      >
                        <div className="truncate font-medium text-gray-900 max-w-[320px]" title={inc.title}>
                          {inc.title}
                        </div>
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap align-middle">
                        <span className="text-xs font-bold text-slate-900">
                          {inc.status === "Pending MSP" ? (inc.assigned_to_id ? "In Progress" : "New") : inc.status}
                        </span>
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap align-middle">
                        <span className="text-xs font-bold text-slate-900">
                          {inc.priority}
                        </span>
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap text-center align-middle">
                        <InitialResponseSLABadge incident={inc} />
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap text-center align-middle">
                        <ResolutionSLABadge incident={inc} />
                      </td>
                      {showCustomerColumn && (
                        <td className="px-6 py-4 text-xs font-bold text-slate-900 whitespace-nowrap align-middle min-w-[130px] max-w-[180px]">
                          {(() => { const c = inc.customer_name || inc.requester?.organization_name || inc.created_by_user?.organization_name; return c ? <span className="font-bold text-slate-900 truncate block max-w-[180px]" title={c}>{c}</span> : <span className="text-slate-400 text-[11px]">—</span>; })()}
                        </td>
                      )}
                      <td className="px-6 py-4 text-xs font-medium text-gray-700 whitespace-nowrap align-middle" title={updated.fullIST}>
                        <div className="leading-tight">
                          <div className="font-semibold text-slate-800">{updated.datePart}</div>
                          <div className="text-[11px] text-slate-500 font-normal">{updated.timePart}</div>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* ServiceNow Enterprise Pagination Control Footer */}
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

      {/* Floating Multi-Incident Selection Action Toolbar */}
      {selectedTicketIds.length > 0 && (
        <div className="bg-[#1B45A8] text-white px-4 py-2.5 rounded-lg shadow-lg flex flex-wrap items-center justify-between gap-3 animate-in slide-in-from-bottom-2 duration-150">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-extrabold text-xs bg-white/20 px-2.5 py-1 rounded-md">
              {selectedTicketIds.length} Incident{selectedTicketIds.length > 1 ? "s" : ""} Selected
            </span>
            {hasMultipleCustomers && (
              <span className="inline-flex items-center gap-1 text-[11px] font-bold bg-amber-400 text-slate-900 px-2 py-0.5 rounded-md">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                Different customer accounts selected — incidents must share the same customer scope
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={hasMultipleCustomers}
              onClick={() => setIsBulkCreateProblemOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-bold bg-white text-[#1B45A8] hover:bg-slate-100 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer transition-colors shadow-xs"
            >
              <AlertTriangle className="h-3.5 w-3.5" />
              Create Problem
            </button>
            <button
              type="button"
              disabled={hasMultipleCustomers}
              onClick={() => setIsLinkToExistingOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-bold bg-blue-600/80 hover:bg-blue-600 text-white disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer transition-colors"
            >
              <Link2 className="h-3.5 w-3.5" />
              Link to Existing Problem
            </button>
            <button
              type="button"
              onClick={() => setSelectedTicketIds([])}
              className="px-2.5 py-1.5 rounded-md text-xs font-semibold text-white/80 hover:text-white hover:bg-white/10 cursor-pointer transition-colors"
            >
              Deselect All
            </button>
          </div>
        </div>
      )}


    </div>
  );
}
