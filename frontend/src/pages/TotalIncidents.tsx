import { useState, useRef, useEffect, useMemo } from "react";
import { useIncidents } from "../hooks/useIncidents";
import type { Incident } from "../hooks/useIncidents";
import { useAuthStore } from "../store/authStore";
import { resolveTenantHref, formatMspInternalCustomerLabel } from "../utils/tenantUtils";
import { useNavigate, useSearchParams, useLocation } from "react-router-dom";
import { formatCreatedDate, formatIST } from "../utils/dateUtils";
import {
  PlusCircle,
  Search,
  Building2,
  X,
  Inbox,
  LifeBuoy,
  RotateCcw,
  Filter,
  AlertTriangle,
  Link2
} from "lucide-react";
import { PaginationControl } from "../components/PaginationControl";
import { InitialResponseSLABadge, ResolutionSLABadge } from "../components/SLABadges";
import { getUserTierInfo } from "../utils/roleUtils";
import { useCustomers } from "../hooks/useCustomers";
import { useCustomerContextStore } from "../store/customerContextStore";
import { CreateIncidentModal } from "../components/CreateIncidentModal";
import { useAssignmentGroups } from "../hooks/useAssignmentGroups";
import { useUsers } from "../hooks/useUsers";
import { useCategories } from "../hooks/useCategories";

const UNASSIGNED_GROUPS = ["unassigned", "general", "available queue", "msp available queue", "pending msp", ""];

function getDisplayGroup(incident: any): string {
  const rawGroup = (incident.assigned_group || "").trim();
  const lower = rawGroup.toLowerCase();
  if (rawGroup && !UNASSIGNED_GROUPS.includes(lower)) {
    return rawGroup;
  }
  if (incident.assigned_to_user?.assignment_group?.name) {
    const grpName = incident.assigned_to_user.assignment_group.name.trim();
    if (!UNASSIGNED_GROUPS.includes(grpName.toLowerCase())) {
      return grpName;
    }
  }
  return "Unassigned";
}

export function TotalIncidents() {
  const navigate = useNavigate();
  const location = useLocation();
  const user = useAuthStore((s) => s.user);
  const tierInfo = getUserTierInfo(user);
  const [searchParams, setSearchParams] = useSearchParams();
  const { selectedCustomerId, selectedCustomerName, setSelectedCustomerId } = useCustomerContextStore();
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);

  const targetCustomerId = searchParams.get("customer_id") || (selectedCustomerId !== "all" ? selectedCustomerId : "");
  const isEscalatedOnly = searchParams.get("escalated") === "true";

  // Active Statuses (All active statuses except Closed)
  const ACTIVE_STATUSES = [
    "New",
    "Assigned",
    "In Progress",
    "On Hold",
    "Waiting for Customer",
    "Reopened",
    "Resolved"
  ];

  // Pagination & Filter state
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [searchQuery, setSearchQuery] = useState(() => searchParams.get("search") || "");
  const [statusFilter, setStatusFilter] = useState<string>(() => searchParams.get("status") || "");
  const [priorityFilter, setPriorityFilter] = useState<string>("");
  const [categoryFilter, setCategoryFilter] = useState<string>(() => searchParams.get("category") || "");
  const [groupFilter, setGroupFilter] = useState<string>("");
  const [engineerFilter, setEngineerFilter] = useState<string>("");
  const [customerFilter, setCustomerFilter] = useState<string>("");
  const [createdDateFilter, setCreatedDateFilter] = useState<string>("");
  const [endDateFilter, setEndDateFilter] = useState<string>("");
  const [slaFilter, setSlaFilter] = useState<string>(() => {
    const raw = searchParams.get("sla") || searchParams.get("sla_status");
    if (raw?.toLowerCase() === "breached" || (isEscalatedOnly && raw === "resolution_breached")) return "breached";
    return "";
  });
  const [responseSlaFilter, setResponseSlaFilter] = useState<string>("");
  const [resolutionSlaFilter, setResolutionSlaFilter] = useState<string>("");
  const [sortField, setSortField] = useState<string>("created_at");
  const [sortOrder, setSortOrder] = useState<"asc" | "desc">("desc");
  const [isFilterDropdownOpen, setIsFilterDropdownOpen] = useState(false);
  const filterDropdownRef = useRef<HTMLDivElement>(null);

  const todayStr = useMemo(() => {
    const d = new Date();
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  }, []);

  const handleSort = (field: string) => {
    if (sortField === field) {
      setSortOrder((prev) => (prev === "asc" ? "desc" : "asc"));
    } else {
      setSortField(field);
      setSortOrder("asc");
    }
    setPage(1);
  };

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (filterDropdownRef.current && !filterDropdownRef.current.contains(event.target as Node)) {
        setIsFilterDropdownOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const activeFiltersCount = useMemo(() => {
    let count = 0;
    if (statusFilter && statusFilter !== "all") count++;
    if (priorityFilter && priorityFilter !== "all") count++;
    if (categoryFilter && categoryFilter !== "all") count++;
    if (groupFilter && groupFilter !== "all") count++;
    if (engineerFilter && engineerFilter !== "all") count++;
    if (customerFilter && customerFilter !== "all") count++;
    if (responseSlaFilter && responseSlaFilter !== "all") count++;
    if (resolutionSlaFilter && resolutionSlaFilter !== "all") count++;
    if (createdDateFilter || endDateFilter) count++;
    return count;
  }, [
    statusFilter,
    priorityFilter,
    categoryFilter,
    groupFilter,
    engineerFilter,
    customerFilter,
    responseSlaFilter,
    resolutionSlaFilter,
    createdDateFilter,
    endDateFilter
  ]);

  const effectiveCreatedDate = useMemo(() => {
    if (createdDateFilter && endDateFilter) {
      return `${createdDateFilter}:${endDateFilter}`;
    }
    if (createdDateFilter) {
      return createdDateFilter;
    }
    if (endDateFilter) {
      return `1970-01-01:${endDateFilter}`;
    }
    return undefined;
  }, [createdDateFilter, endDateFilter]);

  // Sync search parameter from URL
  useEffect(() => {
    const urlSearch = searchParams.get("search") ?? "";
    if (urlSearch !== searchQuery) {
      setSearchQuery(urlSearch);
      setPage(1);
    }
    const urlStatus = searchParams.get("status") ?? "";
    if (urlStatus !== statusFilter) {
      setStatusFilter(urlStatus);
      setPage(1);
    }
    const urlGroup = searchParams.get("group");
    if (urlGroup !== null && urlGroup !== groupFilter) {
      setGroupFilter(urlGroup);
      setPage(1);
    }
  }, [searchParams]);

  // Dropdown filter sources
  const { data: assignmentGroups = [] } = useAssignmentGroups();
  const { data: usersData = [] } = useUsers();
  const { data: mspCustomers = [] } = useCustomers();
  const { data: dbCategories = [] } = useCategories();

  const uniqueCategories = useMemo(() => {
    return Array.from(new Set(dbCategories.map((c: any) => c.name).filter(Boolean))).sort() as string[];
  }, [dbCategories]);

  const uniqueEngineers = useMemo(() => {
    const nonAgentRoles = new Set([
      "admin", "msp_admin", "customer_admin",
      "manager", "user", "end_user", "employee", "requester", "deleted_customer_user"
    ]);

    const isCustomerUser = Boolean(user?.customer_id);

    const agentUsers = (usersData || []).filter((u: any) => {
      if (u.is_active === false) return false;
      const r = (u.role || "").toLowerCase().trim();
      if (!r || nonAgentRoles.has(r)) return false;

      if (isCustomerUser) {
        // Customer view: strictly show agents belonging to this customer
        return u.customer_id === user?.customer_id;
      }

      // MSP view: strictly exclude customer agents and any customer users
      return !u.customer_id && u.user_type !== "customer" && r !== "customer_agent";
    });

    return Array.from(new Set(agentUsers.map((u) => u.full_name || u.email).filter(Boolean))).sort() as string[];
  }, [usersData, user]);

  const uniqueGroups = useMemo(() => {
    return Array.from(
      new Set(
        assignmentGroups
          .map((g) => g.name)
          .filter((g) => g && !UNASSIGNED_GROUPS.includes(g.trim().toLowerCase()))
      )
    ).sort() as string[];
  }, [assignmentGroups]);

  const uniqueCustomers = useMemo(() => {
    return Array.from(new Set(mspCustomers.map((c) => c.name).filter(Boolean)))
      .filter((c) => Boolean(c) && !c.toLowerCase().includes("msp") && !c.toLowerCase().includes("internal"))
      .sort();
  }, [mspCustomers]);

  const selectedCustomerObj = useMemo(() => {
    if (!customerFilter || customerFilter === "all" || customerFilter === "msp_internal") return null;
    return mspCustomers.find(
      (c) => c.id === customerFilter || c.name.toLowerCase() === customerFilter.toLowerCase()
    );
  }, [customerFilter, mspCustomers]);

  const resolvedCustomerId = useMemo(() => {
    if (targetCustomerId && targetCustomerId !== "all") {
      return targetCustomerId;
    }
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
  }, [targetCustomerId, customerFilter, selectedCustomerObj]);

  const selectedEngineerObj = useMemo(() => {
    if (!engineerFilter || engineerFilter === "all" || engineerFilter === "Unassigned") return null;
    const isCustomerUser = Boolean(user?.customer_id);
    return usersData.find((u) => {
      const match = (u.full_name || u.email)?.toLowerCase() === engineerFilter.toLowerCase() || u.id === engineerFilter;
      if (!match) return false;
      if (isCustomerUser) return u.customer_id === user?.customer_id;
      return !u.customer_id && u.user_type !== "customer" && (u.role || "").toLowerCase().trim() !== "customer_agent";
    });
  }, [engineerFilter, usersData, user]);

  const selectedGroupObj = useMemo(() => {
    if (!groupFilter || groupFilter === "all" || groupFilter === "Unassigned") return null;
    return assignmentGroups.find(
      (g: any) => g.name?.toLowerCase() === groupFilter.toLowerCase() || g.id === groupFilter
    );
  }, [groupFilter, assignmentGroups]);

  const { data: responseData, isLoading, isError } = useIncidents({
    page,
    page_size: pageSize,
    status: statusFilter || "active",
    priority: priorityFilter || undefined,
    category: categoryFilter && categoryFilter !== "all" ? categoryFilter : undefined,
    response_sla: responseSlaFilter || (slaFilter === "breached" ? "breached" : undefined),
    resolution_sla: resolutionSlaFilter || (slaFilter === "breached" ? "breached" : undefined),
    sla: (responseSlaFilter || resolutionSlaFilter) ? undefined : (slaFilter === "breached" ? "breached" : undefined),
    search: searchQuery ? searchQuery.trim() : undefined,
    assigned_group: groupFilter && groupFilter !== "all" ? groupFilter : undefined,
    assignment_group_id: selectedGroupObj?.id || undefined,
    unassigned_only: engineerFilter === "Unassigned" ? true : undefined,
    assigned_to_id: selectedEngineerObj?.id || undefined,
    assigned_to_name: !selectedEngineerObj && engineerFilter && engineerFilter !== "all" && engineerFilter !== "Unassigned" ? engineerFilter : undefined,
    customer_id: isEscalatedOnly && (!resolvedCustomerId || resolvedCustomerId === "all") ? "customer_escalated" : resolvedCustomerId,
    escalated: isEscalatedOnly ? "true" : undefined,
    created_date: effectiveCreatedDate,
    sort_field: sortField,
    sort_order: sortOrder
  });

  // Server-side paginated incidents (all filters are applied server-side)
  const rawPaginated = responseData?.items || [];
  const paginatedIncidents = useMemo(() => {
    let list = rawPaginated.filter((inc: any) => {
      const s = (inc?.status || "").trim().toLowerCase();
      return s !== "closed" && s !== "cancelled" && !s.includes("closed") && !s.includes("cancel");
    });
    if (isEscalatedOnly) {
      list = list.filter((inc: any) => Boolean(inc.customer_id) && inc.customer_id !== "msp_internal");
    }
    if (slaFilter === "breached" || resolutionSlaFilter === "breached" || responseSlaFilter === "breached") {
      list = list.filter((inc: any) => {
        const s = (inc?.status || "").trim().toLowerCase();
        if (s === "closed" || s === "cancelled" || s.includes("closed") || s.includes("cancel")) return false;

        const isRespBreached =
          inc.response_sla?.status === "breached" ||
          inc.response_breached === true ||
          (inc.response_sla_due && new Date(inc.response_sla_due) < new Date(inc.acknowledged_at || Date.now()) && !inc.acknowledged_at && inc.response_sla?.status !== "met");

        const isResPaused =
          inc.resolution_sla?.status === "paused" ||
          inc.sla_paused === true ||
          ["On Hold", "Paused", "Waiting for Customer", "Pending Customer", "Pending Vendor"].includes(inc.status);

        const isResBreached =
          !isResPaused && (
            inc.resolution_sla?.status === "breached" ||
            inc.resolution_breached === true ||
            (inc.resolved_at && inc.resolution_sla_due && new Date(inc.resolved_at) > new Date(inc.resolution_sla_due)) ||
            (!["Closed", "Cancelled", "Resolved"].includes(inc.status) && inc.resolution_sla_due && new Date(inc.resolution_sla_due) < new Date() && inc.resolution_sla?.status !== "met")
          );

        if (responseSlaFilter === "breached" && resolutionSlaFilter === "breached") {
          return isRespBreached && isResBreached;
        }
        if (responseSlaFilter === "breached" && !resolutionSlaFilter) {
          return isRespBreached;
        }
        if (resolutionSlaFilter === "breached" && !responseSlaFilter) {
          return isResBreached;
        }
        return isRespBreached || isResBreached;
      });
    }
    if (priorityFilter && priorityFilter !== "all") {
      list = list.filter((inc: any) => {
        const p = (inc?.priority || "").toLowerCase().trim();
        const fp = priorityFilter.toLowerCase().trim();
        if (fp.includes("p1") || fp.includes("critical")) return p.includes("p1") || p.includes("critical") || p === "1";
        if (fp.includes("p2") || fp.includes("high")) return p.includes("p2") || p.includes("high") || p === "2";
        if (fp.includes("p3") || fp.includes("moderate") || fp.includes("medium")) return p.includes("p3") || p.includes("moderate") || p.includes("medium") || p === "3";
        if (fp.includes("p4") || fp.includes("low")) return p.includes("p4") || p.includes("low") || p === "4";
        return p === fp;
      });
    }
    return list;
  }, [rawPaginated, isEscalatedOnly, slaFilter, resolutionSlaFilter, responseSlaFilter, priorityFilter]);

  // Multi-incident selection for Problem Management disabled (Problem Management hidden)
  const canManageProblem = false;
  const [selectedIncidentIds, setSelectedIncidentIds] = useState<string[]>([]);
  const [isBulkCreateProblemOpen, setIsBulkCreateProblemOpen] = useState(false);
  const [isLinkToExistingOpen, setIsLinkToExistingOpen] = useState(false);

  useEffect(() => {
    setSelectedIncidentIds([]);
  }, [page, pageSize, searchQuery, statusFilter, priorityFilter, groupFilter, engineerFilter, customerFilter, responseSlaFilter, resolutionSlaFilter, createdDateFilter]);

  const isAllSelected = paginatedIncidents.length > 0 && paginatedIncidents.every((inc) => selectedIncidentIds.includes(inc.id));
  const isSomeSelected = paginatedIncidents.some((inc) => selectedIncidentIds.includes(inc.id));

  const headerCheckboxRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (headerCheckboxRef.current) {
      headerCheckboxRef.current.indeterminate = isSomeSelected && !isAllSelected;
    }
  }, [isSomeSelected, isAllSelected]);

  const handleSelectAll = () => {
    if (!paginatedIncidents || paginatedIncidents.length === 0) return;
    if (isAllSelected) {
      setSelectedIncidentIds([]);
    } else {
      setSelectedIncidentIds(paginatedIncidents.map((i) => i.id));
    }
  };

  const toggleIncidentSelection = (incidentId: string) => {
    setSelectedIncidentIds((prev) =>
      prev.includes(incidentId)
        ? prev.filter((id) => id !== incidentId)
        : [...prev, incidentId]
    );
  };

  const selectedIncidents = useMemo(() => {
    if (!paginatedIncidents) return [];
    return paginatedIncidents.filter((inc) => selectedIncidentIds.includes(inc.id));
  }, [paginatedIncidents, selectedIncidentIds]);

  const selectedCustomerIds = useMemo(() => {
    return Array.from(new Set(selectedIncidents.map((i) => i.customer_id || "msp_internal")));
  }, [selectedIncidents]);
  const hasMultipleCustomers = selectedCustomerIds.length > 1;

  const isAnyFilterActive = Boolean(
    searchQuery ||
    statusFilter ||
    priorityFilter ||
    categoryFilter ||
    engineerFilter ||
    groupFilter ||
    createdDateFilter ||
    responseSlaFilter ||
    resolutionSlaFilter ||
    customerFilter
  );

  const resetAllFilters = () => {
    setSearchQuery("");
    setStatusFilter("");
    setPriorityFilter("");
    setCategoryFilter("");
    setEngineerFilter("");
    setGroupFilter("");
    setCreatedDateFilter("");
    setEndDateFilter("");
    setResponseSlaFilter("");
    setResolutionSlaFilter("");
    setCustomerFilter("");
    setSortField("created_at");
    setSortOrder("desc");
    setPage(1);
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      next.delete("search");
      next.delete("category");
      next.delete("group");
      return next;
    });
  };

  const totalCount = responseData?.total_count ?? (responseData?.items?.length || 0);
  const totalPages = responseData?.total_pages ?? (Math.ceil(totalCount / pageSize) || 1);

  // Helper for Status Badge styling
  const getStatusBadge = (statusStr: string) => {
    let display = statusStr;
    if (statusStr === "Open" || statusStr === "open") display = "New";
    else if (statusStr === "Pending MSP") display = "In Progress";
    else if (statusStr === "Pending Customer" || statusStr === "Pending Vendor") display = "On Hold";
    return <span className="text-xs font-bold text-slate-900">{display || statusStr}</span>;
  };

  // Helper for Priority Badge styling
  const getPriorityBadge = (priorityStr: string) => {
    let display = priorityStr || "P4 - Low";
    if (priorityStr.includes("P1") || priorityStr.toLowerCase().includes("critical")) display = "P1 - Critical";
    else if (priorityStr.includes("P2") || priorityStr.toLowerCase().includes("high")) display = "P2 - High";
    else if (priorityStr.includes("P3") || priorityStr.toLowerCase().includes("moderate") || priorityStr.toLowerCase().includes("medium")) display = "P3 - Moderate";
    else if (priorityStr.includes("P4") || priorityStr.toLowerCase().includes("low")) display = "P4 - Low";
    return <span className="text-xs font-bold text-slate-900">{display}</span>;
  };

  return (
    <div className="flex flex-col h-full space-y-4">
      {/* Dynamic Multi-Tenant Context Banner */}
      {selectedCustomerId && selectedCustomerId !== "all" && (
        <div className="bg-[#EEF6FD] border border-[#CFE3F6] rounded-lg px-4 py-2.5 flex items-center justify-between shadow-2xs">
          <div className="flex items-center gap-2.5">
            <div className="h-7 w-7 rounded-lg bg-[#1B45A8] flex items-center justify-center text-white font-bold text-xs shadow-2xs">
              <Building2 className="h-4 w-4" />
            </div>
            <div>
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#1B45A8]">Filtered Tenant Scope</span>
              <p className="text-xs font-extrabold text-slate-900 flex items-center gap-1.5">
                {selectedCustomerName || "Specific Customer Organization"}
                <span className="text-[10px] font-bold text-[#1B45A8] bg-white px-2 py-0.5 rounded-lg border border-[#CFE3F6]">
                  {totalCount} Active Incidents
                </span>
              </p>
            </div>
          </div>
          <button
            onClick={() => setSelectedCustomerId("all")}
            className="text-xs font-bold text-slate-700 hover:text-slate-900 bg-white hover:bg-slate-50 px-3 py-1 rounded-lg border border-slate-300 transition shadow-2xs flex items-center gap-1 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" /> Show All Customers Incidents
          </button>
        </div>
      )}

      {/* Header Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-slate-200 pb-3">
        <div>
          <h1 className="text-[24px] font-semibold text-[#2A262C] tracking-[-0.4px] flex items-center gap-2">
            <LifeBuoy className="h-6 w-6 text-[#1B45A8]" /> Active Incidents ({totalCount})
          </h1>
          <p className="text-[14px] text-[#69666D] mt-0.5">
            Complete operational overview of all active incidents across all statuses (excluding closed incidents).
          </p>
        </div>

        <div className="flex items-center gap-2 sm:gap-3 flex-wrap sm:ml-auto">
          {/* Table Search Box */}
          <div className="relative w-64 sm:w-72">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400 pointer-events-none" />
            <input
              type="text"
              placeholder="Search incident, title..."
              value={searchQuery}
              onChange={(e) => {
                const val = e.target.value;
                setSearchQuery(val);
                setPage(1);
                setSearchParams((prev) => {
                  const next = new URLSearchParams(prev);
                  if (val.trim()) {
                    next.set("search", val);
                  } else {
                    next.delete("search");
                  }
                  return next;
                });
              }}
              className="w-full rounded-lg border border-slate-200 pl-9 pr-8 py-1.5 text-xs font-semibold text-slate-800 bg-white focus:border-[#1B45A8] focus:ring-2 focus:ring-[#1B45A8]/20 shadow-2xs outline-none transition"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery("");
                  setPage(1);
                  setSearchParams((prev) => {
                    const next = new URLSearchParams(prev);
                    next.delete("search");
                    return next;
                  });
                }}
                className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {/* Unified Filter Button & Popover */}
          <div className="relative" ref={filterDropdownRef}>
            <button
              type="button"
              onClick={() => setIsFilterDropdownOpen((prev) => !prev)}
              className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs font-bold transition shadow-2xs cursor-pointer ${activeFiltersCount > 0
                ? "bg-blue-50/80 border-[#1B45A8] text-[#1B45A8]"
                : "bg-white border-slate-200 text-slate-700 hover:bg-slate-50 hover:text-slate-900"
                }`}
            >
              <Filter className="h-3.5 w-3.5 text-[#1B45A8]" />
              <span>Filter</span>
              {activeFiltersCount > 0 && (
                <span className="bg-[#1B45A8] text-white text-[10px] font-black h-4 min-w-4 px-1.5 rounded-lg flex items-center justify-center">
                  {activeFiltersCount}
                </span>
              )}
            </button>

            {/* Filter Dropdown Popover */}
            {isFilterDropdownOpen && (
              <div className="absolute left-0 sm:left-auto sm:right-0 top-full mt-2 w-[340px] sm:w-[520px] max-w-[calc(100vw-2rem)] bg-white rounded-lg shadow-xl border border-slate-200 p-4 z-50 animate-in fade-in zoom-in-95 duration-150">
                {/* Popover Header */}
                <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                  <div className="flex items-center gap-2">
                    <Filter className="h-5 w-5 text-[#1B45A8] shrink-0" />
                    <div>
                      <h4 className="text-xs font-black text-slate-900">Filter Active Incidents</h4>
                      <p className="text-[10px] text-slate-400 font-medium">Refine incidents list by attributes</p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    {activeFiltersCount > 0 && (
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
                      onClick={() => setIsFilterDropdownOpen(false)}
                      className="text-slate-400 hover:text-slate-600 p-1 rounded-lg hover:bg-slate-100 transition cursor-pointer"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                {/* Filter Grid */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 py-3">
                  {/* Status */}
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">Status</label>
                    <select
                      value={statusFilter}
                      onChange={(e) => {
                        setStatusFilter(e.target.value);
                        setPage(1);
                      }}
                      className="w-full h-8 rounded-lg border border-slate-200 bg-slate-50/50 px-2.5 py-1 text-xs font-semibold text-slate-800 focus:border-[#1B45A8] focus:bg-white shadow-2xs outline-none cursor-pointer"
                    >
                      <option value="">All Statuses</option>
                      {ACTIVE_STATUSES.map((st) => (
                        <option key={st} value={st}>{st}</option>
                      ))}
                    </select>
                  </div>

                  {/* Priority */}
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">Priority</label>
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

                  {/* Customer Filter (MSP only) */}
                  {tierInfo.isMspUser && (
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-1">Customer</label>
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

                  {/* Assigned Group - Hidden for End Users */}
                  {!tierInfo.isEndUser && !tierInfo.isEmployee && (
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-1">Assigned Group</label>
                      <select
                        value={groupFilter}
                        onChange={(e) => {
                          const val = e.target.value;
                          setGroupFilter(val);
                          setPage(1);
                          setSearchParams((prev) => {
                            const next = new URLSearchParams(prev);
                            if (val && val !== "all") {
                              next.set("group", val);
                            } else {
                              next.delete("group");
                            }
                            return next;
                          });
                        }}
                        className="w-full h-8 rounded-lg border border-slate-200 bg-slate-50/50 px-2.5 py-1 text-xs font-semibold text-slate-800 focus:border-[#1B45A8] focus:bg-white shadow-2xs outline-none cursor-pointer"
                      >
                        <option value="">All Groups</option>
                        <option value="Unassigned">Unassigned</option>
                        {uniqueGroups.map((g) => (
                          <option key={g} value={g}>{g}</option>
                        ))}
                      </select>
                    </div>
                  )}

                  {/* Assigned Agent - Hidden for End Users */}
                  {!tierInfo.isEndUser && !tierInfo.isEmployee && (
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-1">Assigned Agent</label>
                      <select
                        value={engineerFilter}
                        onChange={(e) => {
                          setEngineerFilter(e.target.value);
                          setPage(1);
                        }}
                        className="w-full h-8 rounded-lg border border-slate-200 bg-slate-50/50 px-2.5 py-1 text-xs font-semibold text-slate-800 focus:border-[#1B45A8] focus:bg-white shadow-2xs outline-none cursor-pointer"
                      >
                        <option value="">All Agents</option>
                        <option value="Unassigned">Unassigned</option>
                        {uniqueEngineers.map((eng) => (
                          <option key={eng} value={eng}>{eng}</option>
                        ))}
                      </select>
                    </div>
                  )}

                  {/* Response SLA */}
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">Response SLA</label>
                    <select
                      value={responseSlaFilter}
                      onChange={(e) => {
                        setResponseSlaFilter(e.target.value);
                        setPage(1);
                      }}
                      className="w-full h-8 rounded-lg border border-slate-200 bg-slate-50/50 px-2.5 py-1 text-xs font-semibold text-slate-800 focus:border-[#1B45A8] focus:bg-white shadow-2xs outline-none cursor-pointer"
                    >
                      <option value="">All SLAs</option>
                      <option value="met">Met</option>
                      <option value="breached">Breached</option>
                      <option value="near_breach">Near Breach</option>
                      <option value="running">Running</option>
                    </select>
                  </div>

                  {/* Resolution SLA */}
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">Resolution SLA</label>
                    <select
                      value={resolutionSlaFilter}
                      onChange={(e) => {
                        setResolutionSlaFilter(e.target.value);
                        setPage(1);
                      }}
                      className="w-full h-8 rounded-lg border border-slate-200 bg-slate-50/50 px-2.5 py-1 text-xs font-semibold text-slate-800 focus:border-[#1B45A8] focus:bg-white shadow-2xs outline-none cursor-pointer"
                    >
                      <option value="">All SLAs</option>
                      <option value="met">Met</option>
                      <option value="breached">Breached</option>
                      <option value="near_breach">Near Breach</option>
                      <option value="running">Running</option>
                      <option value="paused">Paused</option>
                    </select>
                  </div>

                  {/* Category */}
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">Category</label>
                    <select
                      value={categoryFilter}
                      onChange={(e) => {
                        setCategoryFilter(e.target.value);
                        setPage(1);
                      }}
                      className="w-full h-8 rounded-lg border border-slate-200 bg-slate-50/50 px-2.5 py-1 text-xs font-semibold text-slate-800 focus:border-[#1B45A8] focus:bg-white shadow-2xs outline-none cursor-pointer"
                    >
                      <option value="">All Categories</option>
                      {uniqueCategories.map((cat) => (
                        <option key={cat} value={cat}>{cat}</option>
                      ))}
                    </select>
                  </div>

                  {/* Created Date */}
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">Created Date</label>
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

                  {/* End Date */}
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">End Date</label>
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
                </div>

                {/* Popover Footer */}
                <div className="flex items-center justify-between pt-3 border-t border-slate-100">
                  <span className="text-[11px] font-semibold text-slate-500">
                    Showing <span className="font-bold text-slate-900">{totalCount}</span> matching incidents
                  </span>
                  <button
                    type="button"
                    onClick={() => setIsFilterDropdownOpen(false)}
                    className="px-3.5 py-1.5 bg-[#1B45A8] hover:bg-[#153784] text-white text-xs font-bold rounded-lg shadow-xs transition cursor-pointer"
                  >
                    Done
                  </button>
                </div>
              </div>
            )}
          </div>

          {!tierInfo.isAdmin && !tierInfo.isMspUser && !tierInfo.isCustomerAdmin && (
            <button
              onClick={() => setIsCreateModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#1B45A8] hover:bg-[#153784] px-3.5 py-1.5 text-xs font-extrabold text-white shadow-xs active:scale-95 transition cursor-pointer"
            >
              <PlusCircle className="h-4 w-4" /> Create Incident
            </button>
          )}
        </div>
      </div>

      {/* Active Filter Badges */}
      {activeFiltersCount > 0 && (
        <div className="flex items-center gap-1.5 flex-wrap px-1">
          <span className="text-[11px] font-bold text-slate-400 mr-1">Active filters:</span>
          {statusFilter && statusFilter !== "all" && (
            <span className="inline-flex items-center gap-1 text-[11px] font-bold bg-[#EEF6FD] text-[#1B45A8] border border-[#CFE3F6] px-2.5 py-0.5 rounded-lg shadow-2xs">
              Status: {statusFilter}
              <button type="button" onClick={() => { setStatusFilter(""); setPage(1); }} className="hover:text-[#102C69] cursor-pointer"><X className="h-3 w-3" /></button>
            </span>
          )}
          {priorityFilter && priorityFilter !== "all" && (
            <span className="inline-flex items-center gap-1 text-[11px] font-bold bg-[#EEF6FD] text-[#1B45A8] border border-[#CFE3F6] px-2.5 py-0.5 rounded-lg shadow-2xs">
              Priority: {priorityFilter}
              <button type="button" onClick={() => { setPriorityFilter(""); setPage(1); }} className="hover:text-[#102C69] cursor-pointer"><X className="h-3 w-3" /></button>
            </span>
          )}
          {categoryFilter && categoryFilter !== "all" && (
            <span className="inline-flex items-center gap-1 text-[11px] font-bold bg-[#EEF6FD] text-[#1B45A8] border border-[#CFE3F6] px-2.5 py-0.5 rounded-lg shadow-2xs">
              Category: {categoryFilter}
              <button type="button" onClick={() => { setCategoryFilter(""); setPage(1); }} className="hover:text-[#102C69] cursor-pointer"><X className="h-3 w-3" /></button>
            </span>
          )}
          {customerFilter && customerFilter !== "all" && (
            <span className="inline-flex items-center gap-1 text-[11px] font-bold bg-[#EEF6FD] text-[#1B45A8] border border-[#CFE3F6] px-2.5 py-0.5 rounded-lg shadow-2xs">
              Customer: {customerFilter === "msp_internal" ? "MSP Internal" : customerFilter}
              <button type="button" onClick={() => { setCustomerFilter(""); setPage(1); }} className="hover:text-[#102C69] cursor-pointer"><X className="h-3 w-3" /></button>
            </span>
          )}
          {groupFilter && groupFilter !== "all" && (
            <span className="inline-flex items-center gap-1 text-[11px] font-bold bg-[#EEF6FD] text-[#1B45A8] border border-[#CFE3F6] px-2.5 py-0.5 rounded-lg shadow-2xs">
              Group: {groupFilter}
              <button type="button" onClick={() => { setGroupFilter(""); setPage(1); }} className="hover:text-[#102C69] cursor-pointer"><X className="h-3 w-3" /></button>
            </span>
          )}
          {engineerFilter && engineerFilter !== "all" && (
            <span className="inline-flex items-center gap-1 text-[11px] font-bold bg-[#EEF6FD] text-[#1B45A8] border border-[#CFE3F6] px-2.5 py-0.5 rounded-lg shadow-2xs">
              Agent: {engineerFilter}
              <button type="button" onClick={() => { setEngineerFilter(""); setPage(1); }} className="hover:text-[#102C69] cursor-pointer"><X className="h-3 w-3" /></button>
            </span>
          )}
          {responseSlaFilter && responseSlaFilter !== "all" && (
            <span className="inline-flex items-center gap-1 text-[11px] font-bold bg-[#EEF6FD] text-[#1B45A8] border border-[#CFE3F6] px-2.5 py-0.5 rounded-lg shadow-2xs">
              Response SLA: {responseSlaFilter}
              <button type="button" onClick={() => { setResponseSlaFilter(""); setPage(1); }} className="hover:text-[#102C69] cursor-pointer"><X className="h-3 w-3" /></button>
            </span>
          )}
          {resolutionSlaFilter && resolutionSlaFilter !== "all" && (
            <span className="inline-flex items-center gap-1 text-[11px] font-bold bg-[#EEF6FD] text-[#1B45A8] border border-[#CFE3F6] px-2.5 py-0.5 rounded-lg shadow-2xs">
              Resolution SLA: {resolutionSlaFilter}
              <button type="button" onClick={() => { setResolutionSlaFilter(""); setPage(1); }} className="hover:text-[#102C69] cursor-pointer"><X className="h-3 w-3" /></button>
            </span>
          )}
          {(createdDateFilter || endDateFilter) && (
            <span className="inline-flex items-center gap-1 text-[11px] font-bold bg-[#EEF6FD] text-[#1B45A8] border border-[#CFE3F6] px-2.5 py-0.5 rounded-lg shadow-2xs">
              Date: {createdDateFilter && endDateFilter ? `${createdDateFilter} to ${endDateFilter}` : createdDateFilter ? `From ${createdDateFilter}` : `Until ${endDateFilter}`}
              <button type="button" onClick={() => { setCreatedDateFilter(""); setEndDateFilter(""); setPage(1); }} className="hover:text-[#102C69] cursor-pointer"><X className="h-3 w-3" /></button>
            </span>
          )}
          <button
            type="button"
            onClick={resetAllFilters}
            className="text-[11px] font-bold text-rose-600 hover:text-rose-700 underline ml-1 cursor-pointer"
          >
            Clear all
          </button>
        </div>
      )}

      {/* Main Incidents Table Card */}
      <div className="flex-1 min-h-0 bg-white border border-slate-200 rounded-lg shadow-xs overflow-hidden flex flex-col">
        <div className="flex-1 overflow-x-auto overflow-y-auto scrollbar-thin">
          <table className="w-full text-left border-collapse min-w-[1240px]">
            <thead className="sticky top-0 z-10 bg-slate-50/90 shadow-2xs">
              <tr className="border-b border-slate-200 text-[13px] font-extrabold text-slate-600 uppercase tracking-wider whitespace-nowrap">
                {canManageProblem && (
                  <th
                    scope="col"
                    className="py-2.5 pl-3 pr-1 text-center w-8 align-middle"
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
                        onChange={handleSelectAll}
                        aria-label="Select all visible incidents"
                        className="h-4 w-4 rounded border-slate-300 text-[#1B45A8] focus:ring-[#1B45A8] cursor-pointer"
                      />
                    </label>
                  </th>
                )}
                <th className="px-4 py-3.5 whitespace-nowrap min-w-[110px] select-none text-left">
                  <div className="flex items-center gap-1">
                    <span>Incident</span>
                  </div>
                </th>
                <th className="px-4 py-3.5 whitespace-nowrap min-w-[200px] max-w-[340px] select-none text-left">
                  <div className="flex items-center gap-1">
                    <span>Title</span>
                  </div>
                </th>
                <th className="px-4 py-3.5 whitespace-nowrap min-w-[120px] select-none text-left">
                  <div className="flex items-center gap-1">
                    <span>Status</span>
                  </div>
                </th>
                <th className="px-4 py-3.5 whitespace-nowrap min-w-[130px] select-none text-left">
                  <div className="flex items-center gap-1">
                    <span>Priority</span>
                  </div>
                </th>
                <th className="px-4 py-3.5 text-center whitespace-nowrap min-w-[120px] select-none">
                  <div className="flex items-center justify-center gap-1">
                    <span>Response SLA</span>
                  </div>
                </th>
                <th className="px-4 py-3.5 text-center whitespace-nowrap min-w-[120px] select-none">
                  <div className="flex items-center justify-center gap-1">
                    <span>Resolution SLA</span>
                  </div>
                </th>
                {tierInfo.isMspUser && (
                  <th className="px-4 py-3.5 whitespace-nowrap min-w-[160px] select-none text-left">
                    <div className="flex items-center gap-1">
                      <span>Customer</span>
                    </div>
                  </th>
                )}
                <th className="px-4 py-3.5 text-center whitespace-nowrap min-w-[140px] select-none">
                  <div className="flex items-center justify-center gap-1">
                    <span>Assigned Group</span>
                  </div>
                </th>
                <th className="px-4 py-3.5 whitespace-nowrap min-w-[140px] select-none text-left">
                  <div className="flex items-center gap-1">
                    <span>Assigned Engineer</span>
                  </div>
                </th>
                <th className="px-4 py-3.5 text-center whitespace-nowrap min-w-[130px] select-none">
                  <div className="flex items-center justify-center gap-1">
                    <span>Created Date & Time</span>
                  </div>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {isLoading ? (
                <tr>
                  <td colSpan={(tierInfo.isMspUser ? 10 : 9) + (canManageProblem ? 1 : 0)} className="p-8 text-center text-slate-500">
                    <div className="inline-flex items-center gap-2 font-semibold">
                      <div className="h-4 w-4 animate-spin rounded-full border-2 border-[#1B45A8] border-t-transparent" />
                      Loading active incidents...
                    </div>
                  </td>
                </tr>
              ) : isError ? (
                <tr>
                  <td colSpan={(tierInfo.isMspUser ? 10 : 9) + (canManageProblem ? 1 : 0)} className="p-8 text-center text-red-600 font-bold">
                    Failed to load incidents. Please check network connection.
                  </td>
                </tr>
              ) : paginatedIncidents.length === 0 ? (
                <tr>
                  <td colSpan={(tierInfo.isMspUser ? 10 : 9) + (canManageProblem ? 1 : 0)} className="p-12 text-center text-slate-500">
                    <Inbox className="h-10 w-10 text-slate-300 mx-auto mb-3" />
                    <p className="font-extrabold text-slate-700 text-sm">No active incidents match your filters!</p>
                    <p className="text-xs text-slate-500 mt-1">Try resetting filter options or search queries.</p>
                  </td>
                </tr>
              ) : (
                paginatedIncidents.map((incident) => {
                  const createdDateObj = formatCreatedDate(incident.created_at);
                  const isUnassigned = !incident.assigned_to_id && (!incident.assigned_to_name || incident.assigned_to_name === "Unassigned");
                  const isSelected = selectedIncidentIds.includes(incident.id);

                  return (
                    <tr
                      key={incident.id}
                      onClick={() => navigate(`/incidents/${incident.id}`, { state: { from: location.pathname + location.search } })}
                      className={`transition-colors duration-150 cursor-pointer group ${isSelected ? "bg-blue-50/70 hover:bg-blue-50" : "hover:bg-blue-50/40"
                        }`}
                    >
                      {/* Checkbox */}
                      {canManageProblem && (
                        <td
                          className="py-2.5 pl-3 pr-1 text-center w-8 align-middle"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <label
                            className="inline-flex items-center justify-center p-1.5 -m-1.5 cursor-pointer rounded hover:bg-blue-100/60"
                            title={`Select incident ${incident.ticket_number}`}
                          >
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={() => toggleIncidentSelection(incident.id)}
                              aria-label={`Select incident ${incident.ticket_number}`}
                              className="h-4 w-4 rounded border-slate-300 text-[#1B45A8] focus:ring-[#1B45A8] cursor-pointer"
                            />
                          </label>
                        </td>
                      )}

                      {/* Ticket # */}
                      <td className="px-4 py-3 whitespace-nowrap align-middle">
                        <div className="flex flex-col gap-1 items-start">
                          <span className="font-mono font-bold text-xs text-[#1B45A8]">
                            {incident.ticket_number}
                          </span>

                        </div>
                      </td>

                      {/* Title */}
                      <td className="px-4 py-3 align-middle min-w-[200px] max-w-[340px] whitespace-nowrap" title={incident.title}>
                        <span
                          className="font-bold text-slate-900 block text-xs truncate max-w-[320px]"
                          title={incident.title}
                        >
                          {incident.title || "—"}
                        </span>
                      </td>

                      {/* Status */}
                      <td className="px-4 py-3 whitespace-nowrap align-middle">
                        {getStatusBadge(incident.status)}
                      </td>

                      {/* Priority */}
                      <td className="px-4 py-3 whitespace-nowrap align-middle">
                        {getPriorityBadge(incident.priority)}
                      </td>

                      {/* Response SLA */}
                      <td className="px-4 py-3 text-center whitespace-nowrap align-middle">
                        <InitialResponseSLABadge incident={incident} ticket={incident} />
                      </td>

                      {/* Resolution SLA */}
                      <td className="px-4 py-3 text-center whitespace-nowrap align-middle">
                        <ResolutionSLABadge incident={incident} ticket={incident} />
                      </td>

                      {/* Customer */}
                      {tierInfo.isMspUser && (
                        <td className="px-4 py-3 whitespace-nowrap text-xs font-bold text-slate-900 align-middle">
                          {(() => {
                            const c = formatMspInternalCustomerLabel(
                              incident.customer_name || incident.requester?.organization_name || incident.created_by_user?.organization_name,
                              user?.msp_name,
                              "MSP Internal"
                            );
                            return (
                              <span className="truncate max-w-[140px] block font-bold text-slate-900" title={c}>{c}</span>
                            );
                          })()}
                        </td>
                      )}

                      {/* Assigned Group */}
                      <td className="px-4 py-3 text-center whitespace-nowrap text-xs font-bold text-slate-900 align-middle">
                        {(() => {
                          const grp = getDisplayGroup(incident);
                          return grp === "Unassigned" ? (
                            <span className="text-slate-500 font-semibold italic">Unassigned</span>
                          ) : (
                            <span className="font-bold text-slate-900">{grp}</span>
                          );
                        })()}
                      </td>

                      {/* Assigned Agent */}
                      <td className="px-4 py-3 whitespace-nowrap text-xs font-bold text-slate-900 align-middle">
                        <span className="font-bold text-slate-900">
                          {incident.assigned_to_name || "Unassigned"}
                        </span>
                      </td>

                      {/* Created Date */}
                      <td className="px-4 py-3 text-center whitespace-nowrap text-slate-700 font-semibold align-middle" title={createdDateObj.fullIST}>
                        <div className="leading-tight flex flex-col items-center justify-center">
                          <div className="text-xs font-bold text-slate-800">{createdDateObj.datePart}</div>
                          <div className="text-[10px] text-slate-400 font-mono">{createdDateObj.timePart}</div>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Footer */}
        <PaginationControl
          currentPage={page}
          totalPages={totalPages}
          pageSize={pageSize}
          totalCount={totalCount}
          onPageChange={(p) => setPage(p)}
          onPageSizeChange={(sz) => {
            setPageSize(sz);
            setPage(1);
          }}
        />
      </div>

      {/* Floating Multi-Incident Selection Action Toolbar */}
      {selectedIncidentIds.length > 0 && (
        <div className="bg-[#1B45A8] text-white px-4 py-2.5 rounded-lg shadow-lg flex flex-wrap items-center justify-between gap-3 animate-in slide-in-from-bottom-2 duration-150">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-extrabold text-xs bg-white/20 px-2.5 py-1 rounded-md">
              {selectedIncidentIds.length} Incident{selectedIncidentIds.length > 1 ? "s" : ""} Selected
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
              onClick={() => setSelectedIncidentIds([])}
              className="px-2.5 py-1.5 rounded-md text-xs font-semibold text-white/80 hover:text-white hover:bg-white/10 cursor-pointer transition-colors"
            >
              Deselect All
            </button>
          </div>
        </div>
      )}



      {/* Create Incident Modal */}
      {isCreateModalOpen && (
        <CreateIncidentModal
          isOpen={isCreateModalOpen}
          onClose={() => setIsCreateModalOpen(false)}
        />
      )}
    </div>
  );
}

export default TotalIncidents;
