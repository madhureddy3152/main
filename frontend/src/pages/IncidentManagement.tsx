import { useState, useRef, useEffect, useMemo } from "react";
import { useIncidents } from "../hooks/useIncidents";
import { CreateIncidentModal } from "../components/CreateIncidentModal";
import { PaginationControl } from "../components/PaginationControl";
import { useAuthStore } from "../store/authStore";
import { resolveTenantHref } from "../utils/tenantUtils";
import { useNavigate, useSearchParams, useLocation } from "react-router-dom";
import { formatIST, formatCreatedDate } from "../utils/dateUtils";
import { PlusCircle, ShieldAlert, Search, Filter, Layers, Building2, X, FileText, RotateCcw, AlertTriangle, Link2, AlertCircle } from "lucide-react";
import { InitialResponseSLABadge, ResolutionSLABadge } from "../components/SLABadges";
import { exportToPdf } from "../utils/exportPdf";
import { getUserTierInfo } from "../utils/roleUtils";
import { useCustomers } from "../hooks/useCustomers";
import { useCustomerContextStore } from "../store/customerContextStore";
import { useCategories } from "../hooks/useCategories";

import { useAssignmentGroups } from "../hooks/useAssignmentGroups";
import { useUsers } from "../hooks/useUsers";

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

function normalizePriorityParam(p: string | null): string {
  if (!p) return "";
  const lower = p.toLowerCase().trim();
  if (lower === "p1" || lower.includes("critical")) return "P1 - Critical";
  if (lower === "p2" || lower.includes("high")) return "P2 - High";
  if (lower === "p3" || lower.includes("moderate") || lower.includes("medium")) return "P3 - Moderate";
  if (lower === "p4" || lower.includes("low")) return "P4 - Low";
  return p;
}

export function IncidentManagement() {
  const [isModalOpen, setIsModalOpen] = useState(false);
  const user = useAuthStore((s) => s.user);
  const tierInfo = getUserTierInfo(user);
  const roleKey = tierInfo.roleKey;
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const { selectedCustomerId, selectedCustomerName, setSelectedCustomerId } = useCustomerContextStore();

  const targetCustomerId = searchParams.get("customer_id") || (selectedCustomerId !== "all" ? selectedCustomerId : "");
  const isEscalatedOnly = searchParams.get("escalated") === "true";

  // Support Agents, End-Users, Employees, or ?mine=true URL parameter: strictly show ONLY tickets raised by/requested for current user
  const isAgentRole = (tierInfo.isL1Agent || tierInfo.isL2Engineer || tierInfo.isL3Engineer || tierInfo.isIncidentAgent || tierInfo.isProblemAgent) && !tierInfo.isManager && !tierInfo.isAdmin && !tierInfo.isCustomerAdmin && !tierInfo.isProblemManager;
  const isMineOnly = location.pathname.includes("my-tickets") || searchParams.get("mine") === "true" || (!tierInfo.isMspUser && isAgentRole) || tierInfo.isEndUser || tierInfo.isEmployee;

  // Multi-incident selection for Problem Management disabled (Problem Management hidden)
  const canManageProblem = false;
  const [selectedIncidentIds, setSelectedIncidentIds] = useState<string[]>([]);
  const [isBulkCreateProblemOpen, setIsBulkCreateProblemOpen] = useState(false);
  const [isLinkToExistingOpen, setIsLinkToExistingOpen] = useState(false);

  // Pagination state
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [search, setSearch] = useState(() => searchParams.get("search") || "");
  const [statusFilter, setStatusFilter] = useState(() => searchParams.get("status") || "");
  const [priorityFilter, setPriorityFilter] = useState(() => normalizePriorityParam(searchParams.get("priority")));
  const [slaFilter, setSlaFilter] = useState(() => {
    const raw = searchParams.get("sla") || searchParams.get("sla_status") || (searchParams.get("sla_breached") === "true" ? "breached" : "");
    if (raw?.toLowerCase() === "breached" || (isEscalatedOnly && raw === "resolution_breached")) return "breached";
    return "";
  });
  const [responseSlaFilter, setResponseSlaFilter] = useState(() => {
    const raw = searchParams.get("response_sla");
    if (raw) return raw;
    const sla = searchParams.get("sla");
    if (sla === "response_breached") return "breached";
    if (sla === "response_at_risk" || sla === "response_near_breach") return "at_risk";
    return "";
  });
  const [resolutionSlaFilter, setResolutionSlaFilter] = useState(() => {
    if (isEscalatedOnly && (searchParams.get("sla") === "breached" || searchParams.get("sla") === "resolution_breached")) {
      return "";
    }
    const raw = searchParams.get("resolution_sla");
    if (raw) return raw;
    const sla = searchParams.get("sla");
    if (sla === "resolution_breached") return "breached";
    if (sla === "at_risk" || sla === "near_breach" || sla === "resolution_at_risk") return "at_risk";
    return "";
  });
  const [engineerFilter, setEngineerFilter] = useState(() => searchParams.get("engineer") || "");
  const [groupFilter, setGroupFilter] = useState(() => searchParams.get("group") || "");
  const [categoryFilter, setCategoryFilter] = useState(() => searchParams.get("category") || "");
  const [createdDateFilter, setCreatedDateFilter] = useState(() => searchParams.get("created_date") || "");
  const [endDateFilter, setEndDateFilter] = useState(() => searchParams.get("end_date") || "");

  const todayStr = useMemo(() => {
    const d = new Date();
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  }, []);
  const [customerFilter, setCustomerFilter] = useState(() => searchParams.get("customer") || "");
  const [sourceFilter, setSourceFilter] = useState("");
  const [sortField, setSortField] = useState("created_at");
  const [sortOrder, setSortOrder] = useState<"asc" | "desc">("desc");
  const [isFilterOpen, setIsFilterOpen] = useState(false);
  const filterDropdownRef = useRef<HTMLDivElement>(null);

  const handleSort = (field: string) => {
    if (sortField === field) {
      setSortOrder((prev) => (prev === "asc" ? "desc" : "asc"));
    } else {
      setSortField(field);
      setSortOrder("asc");
    }
    setPage(1);
  };

  // Sync parameters from URL
  useEffect(() => {
    const urlSearch = searchParams.get("search") ?? "";
    if (urlSearch !== search) {
      setSearch(urlSearch);
      setPage(1);
    }
    const urlStatus = searchParams.get("status") ?? "";
    if (urlStatus !== statusFilter) {
      setStatusFilter(urlStatus);
      setPage(1);
    }
    const urlPriority = normalizePriorityParam(searchParams.get("priority"));
    if (urlPriority !== priorityFilter) {
      setPriorityFilter(urlPriority);
      setPage(1);
    }
    const slaParam = searchParams.get("sla");
    const rawSla = slaParam || searchParams.get("sla_status") || (searchParams.get("sla_breached") === "true" ? "breached" : "");
    const urlSla = (rawSla?.toLowerCase() === "breached" || (isEscalatedOnly && rawSla === "resolution_breached")) ? "breached" : "";
    if (urlSla !== slaFilter) {
      setSlaFilter(urlSla);
      setPage(1);
    }
    const urlRespSla = urlSla === "breached" ? "" : (searchParams.get("response_sla") || (
      slaParam === "response_breached" ? "breached" : (slaParam === "response_at_risk" || slaParam === "response_near_breach" ? "at_risk" : "")
    ));
    if (urlRespSla !== responseSlaFilter) {
      setResponseSlaFilter(urlRespSla);
      setPage(1);
    }
    const urlResSla = (isEscalatedOnly && urlSla === "breached") ? "" : (searchParams.get("resolution_sla") || (
      slaParam === "resolution_breached" ? "breached" : (slaParam === "at_risk" || slaParam === "near_breach" || slaParam === "resolution_at_risk" ? "at_risk" : "")
    ));
    if (urlResSla !== resolutionSlaFilter) {
      setResolutionSlaFilter(urlResSla);
      setPage(1);
    }
    const urlEngineer = searchParams.get("engineer") ?? "";
    if (urlEngineer !== engineerFilter) {
      setEngineerFilter(urlEngineer);
      setPage(1);
    }
    const urlGroup = searchParams.get("group");
    if (urlGroup !== null && urlGroup !== groupFilter) {
      setGroupFilter(urlGroup);
      setPage(1);
    }
    const urlCategory = searchParams.get("category") ?? "";
    if (urlCategory !== categoryFilter) {
      setCategoryFilter(urlCategory);
      setPage(1);
    }
    const urlCustomer = searchParams.get("customer") ?? "";
    if (urlCustomer && urlCustomer !== customerFilter) {
      setCustomerFilter(urlCustomer);
      setPage(1);
    }
    const urlCreatedDate = searchParams.get("created_date") ?? "";
    if (urlCreatedDate !== createdDateFilter) {
      setCreatedDateFilter(urlCreatedDate);
      setPage(1);
    }
  }, [searchParams]);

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

  const resetAllFilters = () => {
    setSearch("");
    setStatusFilter("");
    setPriorityFilter("");
    setCategoryFilter("");
    setSlaFilter("");
    setResponseSlaFilter("");
    setResolutionSlaFilter("");
    setEngineerFilter("");
    setGroupFilter("");
    setCreatedDateFilter("");
    setEndDateFilter("");
    setCustomerFilter("");
    setSourceFilter("");
    setSortField("created_at");
    setSortOrder("desc");
    setPage(1);
    setSearchParams(new URLSearchParams());
  };

  const isAnyFilterActive = Boolean(
    search ||
    statusFilter ||
    priorityFilter ||
    categoryFilter ||
    slaFilter ||
    responseSlaFilter ||
    resolutionSlaFilter ||
    engineerFilter ||
    groupFilter ||
    createdDateFilter ||
    endDateFilter ||
    customerFilter ||
    sourceFilter ||
    isEscalatedOnly
  );

  const activeFiltersCount = useMemo(() => {
    return [
      Boolean(customerFilter && customerFilter !== "all"),
      Boolean(isEscalatedOnly),
      Boolean(statusFilter && statusFilter !== "all"),
      Boolean(priorityFilter && priorityFilter !== "all"),
      Boolean(categoryFilter && categoryFilter !== "all"),
      Boolean(slaFilter && slaFilter !== "all"),
      Boolean(responseSlaFilter && responseSlaFilter !== "all"),
      Boolean(resolutionSlaFilter && resolutionSlaFilter !== "all"),
      Boolean(engineerFilter && engineerFilter !== "all"),
      Boolean(groupFilter && groupFilter !== "all"),
      Boolean(createdDateFilter || endDateFilter),
      Boolean(sourceFilter && sourceFilter !== "all"),
    ].filter(Boolean).length;
  }, [
    customerFilter,
    isEscalatedOnly,
    statusFilter,
    priorityFilter,
    categoryFilter,
    responseSlaFilter,
    resolutionSlaFilter,
    engineerFilter,
    groupFilter,
    createdDateFilter,
    endDateFilter,
    sourceFilter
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

  // Dropdown filter data sources
  const { data: assignmentGroups = [] } = useAssignmentGroups();
  const { data: usersData = [] } = useUsers();
  const { data: mspCustomers = [] } = useCustomers();
  const { data: dbCategories = [] } = useCategories();

  const availableCategories = useMemo(() => {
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
    if (!groupFilter || groupFilter === "all" || groupFilter.toLowerCase() === "unassigned" || groupFilter.toLowerCase() === "assigned" || groupFilter.toLowerCase() === "routed") return null;
    return assignmentGroups.find(
      (g: any) => g.name?.toLowerCase() === groupFilter.toLowerCase() || g.id === groupFilter
    );
  }, [groupFilter, assignmentGroups]);

  const hasSlaFilter = Boolean(slaFilter || responseSlaFilter || resolutionSlaFilter);

  // Staff & Admins: load ALL scope tickets with exact server-side pagination
  const { data: responseData, isLoading, isError } = useIncidents({
    page,
    page_size: pageSize,
    status: statusFilter
      ? statusFilter
      : (isMineOnly ? "all" : "active"),
    priority: priorityFilter || undefined,
    category: categoryFilter && categoryFilter !== "all" ? categoryFilter : undefined,
    response_sla: responseSlaFilter || (slaFilter === "breached" ? "breached" : undefined),
    resolution_sla: resolutionSlaFilter || (slaFilter === "breached" ? "breached" : undefined),
    sla: (responseSlaFilter || resolutionSlaFilter) ? undefined : (slaFilter === "breached" ? "breached" : undefined),
    search: search ? search.trim() : undefined,
    assigned_group: groupFilter && groupFilter !== "all" ? groupFilter : undefined,
    assignment_group_id: selectedGroupObj?.id || undefined,
    unassigned_only: engineerFilter === "Unassigned" ? true : undefined,
    assigned_to_id: selectedEngineerObj?.id || undefined,
    assigned_to_name: !selectedEngineerObj && engineerFilter && engineerFilter !== "all" && engineerFilter !== "Unassigned" ? engineerFilter : undefined,
    customer_id: isEscalatedOnly && (!resolvedCustomerId || resolvedCustomerId === "all") ? "customer_escalated" : resolvedCustomerId,
    escalated: isEscalatedOnly ? "true" : undefined,
    created_date: effectiveCreatedDate,
    created_by_only: isMineOnly,
    sort_field: sortField,
    sort_order: sortOrder
  });

  // Server-side paginated incidents (all filters are applied server-side)
  const rawIncidents = responseData?.items || [];
  const incidents = useMemo(() => {
    // In Active Incident Management module, strictly exclude Closed and Cancelled tickets ONLY when viewing active tickets
    let list = rawIncidents;
    if (!isMineOnly && statusFilter.toLowerCase() !== "all" && statusFilter.toLowerCase() !== "closed") {
      list = list.filter((inc: any) => {
        const s = (inc?.status || "").trim().toLowerCase();
        return s !== "closed" && s !== "cancelled" && !s.includes("closed") && !s.includes("cancel");
      });
    }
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
  }, [rawIncidents, isMineOnly, statusFilter, isEscalatedOnly, slaFilter, resolutionSlaFilter, responseSlaFilter, priorityFilter]);

  const totalCount = responseData?.total_count ?? (responseData?.items?.length || 0);
  const totalPages = responseData?.total_pages ?? (Math.ceil(totalCount / pageSize) || 1);

  // Clear selection on page/filter change
  useEffect(() => {
    setSelectedIncidentIds([]);
  }, [page, search, statusFilter, priorityFilter, customerFilter, engineerFilter, groupFilter, isEscalatedOnly, slaFilter]);

  const selectedIncidents = useMemo(() => {
    if (!incidents) return [];
    return incidents.filter((inc) => selectedIncidentIds.includes(inc.id));
  }, [incidents, selectedIncidentIds]);

  const selectedCustomerIds = useMemo(() => {
    return Array.from(new Set(selectedIncidents.map((i) => i.customer_id || "msp_internal")));
  }, [selectedIncidents]);
  const hasMultipleCustomers = selectedCustomerIds.length > 1;

  const uniqueCategories = useMemo(() => {
    return Array.from(new Set(selectedIncidents.map((i) => i.category).filter(Boolean)));
  }, [selectedIncidents]);
  const hasMixedCategories = uniqueCategories.length > 1;

  const derivedPriority = useMemo(() => {
    if (selectedIncidents.some((i) => i.priority?.includes("1") || i.priority?.includes("Critical"))) return "P1 - Critical";
    if (selectedIncidents.some((i) => i.priority?.includes("2") || i.priority?.includes("High"))) return "P2 - High";
    if (selectedIncidents.some((i) => i.priority?.includes("3") || i.priority?.includes("Moderate"))) return "P3 - Moderate";
    return "P4 - Low";
  }, [selectedIncidents]);

  const handleToggleSelect = (id: string) => {
    setSelectedIncidentIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const isAllSelected = (incidents?.length || 0) > 0 && incidents.every((i) => selectedIncidentIds.includes(i.id));
  const isSomeSelected = incidents?.some((i) => selectedIncidentIds.includes(i.id));

  const headerCheckboxRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (headerCheckboxRef.current) {
      headerCheckboxRef.current.indeterminate = isSomeSelected && !isAllSelected;
    }
  }, [isSomeSelected, isAllSelected]);

  const handleSelectAll = () => {
    if (!incidents || incidents.length === 0) return;
    if (isAllSelected) {
      setSelectedIncidentIds([]);
    } else {
      setSelectedIncidentIds(incidents.map((i) => i.id));
    }
  };

  // Reset to page 1 whenever any filter changes
  useEffect(() => {
    setPage(1);
  }, [
    search,
    statusFilter,
    priorityFilter,
    categoryFilter,
    responseSlaFilter,
    resolutionSlaFilter,
    customerFilter,
    engineerFilter,
    groupFilter,
    createdDateFilter,
    sourceFilter,
  ]);

  // Role-based Header Copy
  const titleByRole: Record<string, string> = {
    user: "My Support Incidents",
    agent: "Service Desk Incident Queue",
    l1_agent: "Service Desk Incident Queue",
    l2_engineer: "Service Desk Incident Queue",
    l3_engineer: "Service Desk Incident Queue",
    manager: "Management Oversight Incident Queue",
    admin: "Enterprise Incident Management Console"
  };

  const subtitleByRole: Record<string, string> = {
    user: "Track, manage, and monitor resolution progress for your IT service requests.",
    agent: "Triage, claim, escalate, and resolve active service desk incidents.",
    l1_agent: "Triage, claim, escalate, and resolve active service desk incidents.",
    l2_engineer: "Triage, claim, escalate, and resolve active service desk incidents.",
    l3_engineer: "Triage, claim, escalate, and resolve active service desk incidents.",
    manager: "Comprehensive team SLA performance and workload management view.",
    admin: "Complete enterprise operational oversight across all assignment groups."
  };


  // Only show SLA columns for staff (agents, managers, admins) — hide for end users / employees
  const showSLA = !tierInfo.isEndUser && !tierInfo.isEmployee;

  const showCustomerColumn = tierInfo.isMspUser && !user?.customer_id;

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
                  {totalCount} Incidents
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

      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-gray-200 pb-3">

        <div>
          <h1 className="text-[24px] font-semibold text-[#2A262C] tracking-[-0.4px]">
            {isMineOnly ? "My Incidents" : groupFilter?.toLowerCase() === "unassigned" ? "Unassigned Incidents" : (groupFilter?.toLowerCase() === "assigned" || groupFilter?.toLowerCase() === "routed") ? "Group Assigned Incidents" : statusFilter.toLowerCase() === "pending" ? "Pending Incidents" : statusFilter.toLowerCase() === "resolved" ? "Resolved Incidents" : statusFilter.toLowerCase() === "closed" ? "Closed Incidents" : (slaFilter === "breached" || resolutionSlaFilter === "breached" || responseSlaFilter === "breached") ? "SLA Breached Incidents" : (responseSlaFilter === "met" && resolutionSlaFilter === "met") ? "SLA Met Incidents" : (statusFilter.toLowerCase() === "all" || hasSlaFilter) ? "All Incidents" : "Active Incidents"} ({totalCount})
          </h1>
          <p className="text-[14px] text-[#69666D] mt-0.5">
            {isMineOnly ? "View and manage incidents raised by you." : groupFilter?.toLowerCase() === "unassigned" ? "View and manage unassigned incidents pending triage." : (groupFilter?.toLowerCase() === "assigned" || groupFilter?.toLowerCase() === "routed") ? "View and manage incidents routed and assigned to functional teams." : statusFilter.toLowerCase() === "pending" ? "View and manage pending unresolved incidents." : statusFilter.toLowerCase() === "resolved" ? "View and manage resolved incidents." : statusFilter.toLowerCase() === "closed" ? "View and manage closed incidents." : (slaFilter === "breached" || resolutionSlaFilter === "breached" || responseSlaFilter === "breached") ? "View and manage SLA breached incidents." : (responseSlaFilter === "met" && resolutionSlaFilter === "met") ? "View and manage SLA met incidents." : (statusFilter.toLowerCase() === "all" || hasSlaFilter) ? "View and manage all incidents across lifecycles." : "View and manage in-progress, on-hold, and active incidents."}
          </p>
        </div>

        <div className="flex items-center gap-3 sm:ml-auto">
          <div className="relative w-64 sm:w-72">
            <Search className="pointer-events-none absolute inset-y-0 left-0 my-auto ml-3 h-4 w-4 text-gray-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search incidents..."
              className="w-full rounded-lg border border-gray-300 pl-9 pr-3 py-2 text-xs focus:border-[#1B45A8] focus:ring-[#1B45A8] shadow-2xs bg-white text-slate-900 font-medium"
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
                      <h4 className="text-xs font-black text-slate-900">
                        Filter {isMineOnly ? "My Incidents" : "Incidents"}
                      </h4>
                      <p className="text-[10px] text-slate-400 font-medium">Refine incidents list by attributes</p>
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
                      <option value="">{isMineOnly ? "All Incidents" : "All Active"}</option>
                      {isMineOnly && <option value="active">All Active</option>}
                      <option value="New">New</option>
                      <option value="In Progress">In Progress</option>
                      <option value="On Hold">On Hold</option>
                      <option value="Waiting for Customer">Waiting for Customer</option>
                      <option value="Reopened">Reopened</option>
                      <option value="Resolved">Resolved</option>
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

                  {/* Response SLA */}
                  {showSLA && (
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
                        <option value="at_risk">At Risk (≤15m remaining)</option>
                        <option value="running">Running</option>
                      </select>
                    </div>
                  )}

                  {/* Resolution SLA */}
                  {showSLA && (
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
                        <option value="at_risk">At Risk (≤30m / ≤30% remaining)</option>
                        <option value="running">Running</option>
                        <option value="paused">Paused</option>
                      </select>
                    </div>
                  )}

                  {/* Assigned Engineer - Hidden for End Users */}
                  {!tierInfo.isEndUser && !tierInfo.isEmployee && (
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-1">
                        Assigned Agent
                      </label>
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

                  {/* Assigned Group - Hidden for End Users */}
                  {!tierInfo.isEndUser && !tierInfo.isEmployee && (
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-1">
                        Assigned Group
                      </label>
                      <select
                        value={groupFilter}
                        onChange={(e) => {
                          const val = e.target.value;
                          setGroupFilter(val);
                          setPage(1);
                          setSearchParams((prev) => {
                            const p = new URLSearchParams(prev);
                            if (val && val !== "all") {
                              p.set("group", val);
                            } else {
                              p.delete("group");
                            }
                            return p;
                          });
                        }}
                        className="w-full h-8 rounded-lg border border-slate-200 bg-slate-50/50 px-2.5 py-1 text-xs font-semibold text-slate-800 focus:border-[#1B45A8] focus:bg-white shadow-2xs outline-none cursor-pointer"
                      >
                        <option value="">All Groups</option>
                        <option value="Unassigned">Unassigned</option>
                        {uniqueGroups.map((grp) => (
                          <option key={grp} value={grp}>{grp}</option>
                        ))}
                      </select>
                    </div>
                  )}

                  {/* Category Filter */}
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      Category
                    </label>
                    <select
                      value={categoryFilter}
                      onChange={(e) => {
                        setCategoryFilter(e.target.value);
                        setPage(1);
                      }}
                      className="w-full h-8 rounded-lg border border-slate-200 bg-slate-50/50 px-2.5 py-1 text-xs font-semibold text-slate-800 focus:border-[#1B45A8] focus:bg-white shadow-2xs outline-none cursor-pointer"
                    >
                      <option value="">All Categories</option>
                      {availableCategories.map((cat) => (
                        <option key={cat} value={cat}>{cat}</option>
                      ))}
                    </select>
                  </div>

                  {/* Created Date */}
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      Created Date
                    </label>
                    <div className="relative flex items-center">
                      <input
                        type="date"
                        value={createdDateFilter.includes(":") ? "" : createdDateFilter}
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

          {!tierInfo.isAdmin && !tierInfo.isCustomerAdmin && (
            <button
              type="button"
              onClick={() => window.dispatchEvent(new CustomEvent("open-create-incident-modal"))}
              className="inline-flex items-center gap-2 rounded-lg bg-brand-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-brand-500 transition cursor-pointer active:scale-95 whitespace-nowrap"
            >
              <PlusCircle className="h-4 w-4" />
              {roleKey === "user" ? "New Incident" : "Create Incident"}
            </button>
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
              Status: <span className="font-extrabold">{statusFilter.toLowerCase() === "active" ? "Active" : statusFilter}</span>
              <button
                type="button"
                onClick={() => {
                  setStatusFilter("");
                  const p = new URLSearchParams(searchParams);
                  p.delete("status");
                  setSearchParams(p);
                }}
                className="hover:text-blue-950 ml-0.5 cursor-pointer"
                title="Remove status filter"
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          )}

          {isEscalatedOnly && (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-bold bg-indigo-50 text-indigo-800 border border-indigo-200 shadow-2xs">
              Scope: <span className="font-extrabold">Customer Escalated</span>
              <button
                type="button"
                onClick={() => {
                  const p = new URLSearchParams(searchParams);
                  p.delete("escalated");
                  setSearchParams(p);
                }}
                className="hover:text-indigo-950 ml-0.5 cursor-pointer"
                title="Remove customer escalated filter"
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          )}

          {priorityFilter && priorityFilter !== "all" && (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-bold bg-rose-50 text-rose-800 border border-rose-200 shadow-2xs">
              Priority: <span className="font-extrabold">{priorityFilter.startsWith("P1") ? "P1" : priorityFilter}</span>
              <button
                type="button"
                onClick={() => {
                  setPriorityFilter("");
                  const p = new URLSearchParams(searchParams);
                  p.delete("priority");
                  setSearchParams(p);
                }}
                className="hover:text-rose-950 ml-0.5 cursor-pointer"
                title="Remove priority filter"
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          )}

          {categoryFilter && categoryFilter !== "all" && (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-bold bg-[#EEF6FD] text-[#1B45A8] border border-[#CFE3F6] shadow-2xs">
              Category: <span className="font-extrabold">{categoryFilter}</span>
              <button
                type="button"
                onClick={() => {
                  setCategoryFilter("");
                  const p = new URLSearchParams(searchParams);
                  p.delete("category");
                  setSearchParams(p);
                }}
                className="hover:text-[#153784] ml-0.5 cursor-pointer"
                title="Remove category filter"
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          )}

          {slaFilter === "breached" && (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-bold bg-rose-50 text-rose-800 border border-rose-200 shadow-2xs">
              SLA: <span className="font-extrabold">Breached</span>
              <button
                type="button"
                onClick={() => {
                  setSlaFilter("");
                  const p = new URLSearchParams(searchParams);
                  p.delete("sla");
                  p.delete("sla_status");
                  p.delete("resolution_sla");
                  p.delete("response_sla");
                  setSearchParams(p);
                }}
                className="hover:text-rose-950 ml-0.5 cursor-pointer"
                title="Remove SLA filter"
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          )}

          {responseSlaFilter && responseSlaFilter !== "all" && (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-bold bg-[#EEF6FD] text-[#1B45A8] border border-[#CFE3F6] shadow-2xs">
              Response SLA: <span className="font-extrabold">{responseSlaFilter === "breached" ? "Breached" : responseSlaFilter === "at_risk" ? "At Risk (≤15m)" : responseSlaFilter}</span>
              <button
                type="button"
                onClick={() => {
                  setResponseSlaFilter("");
                  const p = new URLSearchParams(searchParams);
                  p.delete("response_sla");
                  p.delete("sla");
                  setSearchParams(p);
                }}
                className="hover:text-[#153784] ml-0.5 cursor-pointer"
                title="Remove response SLA filter"
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          )}

          {resolutionSlaFilter && resolutionSlaFilter !== "all" && (
            <span className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-bold shadow-2xs ${
              resolutionSlaFilter === "at_risk"
                ? "bg-amber-50 text-amber-900 border border-amber-200"
                : resolutionSlaFilter === "paused"
                ? "bg-slate-100 text-slate-800 border border-slate-300"
                : "bg-red-50 text-red-900 border border-red-200"
            }`}>
              Resolution SLA: <span className="font-extrabold">{resolutionSlaFilter === "breached" ? "Breached" : resolutionSlaFilter === "at_risk" ? "At Risk (≤30m / ≤30%)" : resolutionSlaFilter === "paused" ? "Paused" : resolutionSlaFilter}</span>
              <button
                type="button"
                onClick={() => {
                  setResolutionSlaFilter("");
                  const p = new URLSearchParams(searchParams);
                  p.delete("resolution_sla");
                  p.delete("sla");
                  setSearchParams(p);
                }}
                className={`ml-0.5 cursor-pointer ${resolutionSlaFilter === "at_risk" ? "hover:text-amber-950" : "hover:text-red-950"}`}
                title="Remove resolution SLA filter"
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
                onClick={() => {
                  setCustomerFilter("");
                  const p = new URLSearchParams(searchParams);
                  p.delete("customer");
                  setSearchParams(p);
                }}
                className="hover:text-[#153784] ml-0.5 cursor-pointer"
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          )}

          {engineerFilter && engineerFilter !== "all" && (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-bold bg-slate-100 text-slate-800 border border-slate-300 shadow-2xs">
              Assignee: <span className="font-extrabold">{engineerFilter}</span>
              <button
                type="button"
                onClick={() => {
                  setEngineerFilter("");
                  const p = new URLSearchParams(searchParams);
                  p.delete("engineer");
                  setSearchParams(p);
                }}
                className="hover:text-slate-950 ml-0.5 cursor-pointer"
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          )}

          {groupFilter && groupFilter !== "all" && (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-bold bg-slate-100 text-slate-800 border border-slate-300 shadow-2xs">
              Group: <span className="font-extrabold">{groupFilter.toLowerCase() === "assigned" ? "Assigned" : groupFilter.toLowerCase() === "unassigned" ? "Unassigned" : groupFilter}</span>
              <button
                type="button"
                onClick={() => {
                  setGroupFilter("");
                  const p = new URLSearchParams(searchParams);
                  p.delete("group");
                  setSearchParams(p);
                }}
                className="hover:text-slate-950 ml-0.5 cursor-pointer"
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          )}

          {(createdDateFilter || endDateFilter) && (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-bold bg-[#EEF6FD] text-[#1B45A8] border border-[#CFE3F6] shadow-2xs">
              Date: <span className="font-extrabold">{createdDateFilter && endDateFilter ? `${createdDateFilter} to ${endDateFilter}` : createdDateFilter ? `From ${createdDateFilter}` : `Until ${endDateFilter}`}</span>
              <button
                type="button"
                onClick={() => {
                  setCreatedDateFilter("");
                  setEndDateFilter("");
                  const p = new URLSearchParams(searchParams);
                  p.delete("created_date");
                  p.delete("end_date");
                  setSearchParams(p);
                }}
                className="hover:text-blue-950 ml-0.5 cursor-pointer"
                title="Remove date filter"
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          )}

          <button
            type="button"
            onClick={() => {
              resetAllFilters();
              setSearchParams(new URLSearchParams());
            }}
            className="text-xs font-extrabold text-rose-600 hover:text-rose-800 hover:underline cursor-pointer ml-1.5"
          >
            Clear All
          </button>
        </div>
      )}

      <div className="border border-slate-300 shadow-xs rounded-lg bg-white flex-1 flex flex-col min-h-0 overflow-hidden">
        <div className="flex-1 min-h-0 overflow-x-auto overflow-y-auto">
          <table className="w-full min-w-[1200px] divide-y divide-gray-300 text-left border-collapse">
            <thead className="bg-slate-100 text-[13px] font-semibold uppercase text-slate-600 sticky top-0 z-10">
              <tr className="border-b border-slate-200">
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
                <th
                  scope="col"
                  className="py-2.5 pl-4 pr-3 text-left sm:pl-6 font-extrabold whitespace-nowrap align-middle min-w-[100px] select-none"
                >
                  <div className="flex items-center gap-1">
                    <span>Incident</span>
                  </div>
                </th>
                <th
                  scope="col"
                  className="px-3 py-2.5 text-left font-extrabold whitespace-nowrap align-middle min-w-[220px] max-w-[340px] select-none"
                >
                  <div className="flex items-center gap-1">
                    <span>Title</span>
                  </div>
                </th>
                <th
                  scope="col"
                  className="px-3 py-2.5 text-center font-extrabold whitespace-nowrap align-middle min-w-[95px] select-none"
                >
                  <div className="flex items-center justify-center gap-1">
                    <span>Status</span>
                  </div>
                </th>
                <th
                  scope="col"
                  className="px-3 py-2.5 text-center font-extrabold whitespace-nowrap align-middle min-w-[110px] select-none"
                >
                  <div className="flex items-center justify-center gap-1">
                    <span>Priority</span>
                  </div>
                </th>
                {showSLA && (
                  <th
                    scope="col"
                    className="px-3 py-2.5 text-center w-36 font-extrabold whitespace-nowrap align-middle min-w-[130px] select-none"
                  >
                    <div className="flex items-center justify-center gap-1">
                      <span>Response SLA</span>
                    </div>
                  </th>
                )}
                {showSLA && (
                  <th
                    scope="col"
                    className="px-3 py-2.5 text-center w-36 font-extrabold whitespace-nowrap align-middle min-w-[130px] select-none"
                  >
                    <div className="flex items-center justify-center gap-1">
                      <span>Resolution SLA</span>
                    </div>
                  </th>
                )}
                {showCustomerColumn && (
                  <th
                    scope="col"
                    className="px-3 py-2.5 text-left font-extrabold whitespace-nowrap align-middle min-w-[140px] max-w-[200px] select-none"
                  >
                    <div className="flex items-center gap-1">
                      <span>Customer</span>
                    </div>
                  </th>
                )}
                <th
                  scope="col"
                  className="px-3 py-2.5 text-center font-extrabold whitespace-nowrap align-middle min-w-[130px] max-w-[180px] select-none"
                >
                  <div className="flex items-center justify-center gap-1">
                    <span>Assigned Group</span>
                  </div>
                </th>
                <th
                  scope="col"
                  className="px-3 py-2.5 text-left font-extrabold whitespace-nowrap align-middle min-w-[130px] max-w-[180px] select-none"
                >
                  <div className="flex items-center gap-1">
                    <span>Assigned Engineer</span>
                  </div>
                </th>
                <th
                  scope="col"
                  className="px-3 py-2.5 text-center font-extrabold whitespace-nowrap align-middle min-w-[130px] select-none"
                >
                  <div className="flex items-center justify-center gap-1">
                    <span>Created Date & Time</span>
                  </div>
                </th>
              </tr>

            </thead>
            <tbody className="divide-y divide-gray-200 bg-white text-sm">
              {isLoading && (
                <tr>
                  <td colSpan={showSLA ? (canManageProblem ? 11 : 10) : (canManageProblem ? 9 : 8)} className="py-12 text-center text-gray-500">
                    <div className="inline-block h-6 w-6 animate-spin rounded-full border-2 border-solid border-brand-600 border-r-transparent mb-2" />
                    <p>Loading incidents...</p>
                  </td>
                </tr>
              )}
              {isError && (
                <tr>
                  <td colSpan={showSLA ? (canManageProblem ? 11 : 10) : (canManageProblem ? 9 : 8)} className="py-12 text-center text-red-500 font-medium">
                    <ShieldAlert className="h-8 w-8 mx-auto mb-2 text-red-500" />
                    Failed to load incidents. Please check connection.
                  </td>
                </tr>
              )}
              {!isLoading && !isError && incidents?.length === 0 && (
                <tr>
                  <td colSpan={showSLA ? (canManageProblem ? 11 : 10) : (canManageProblem ? 9 : 8)} className="py-12 text-center text-gray-500">
                    No active incidents found. Incidents with status In Progress, On Hold, or active will appear here.
                  </td>
                </tr>
              )}
              {!isLoading && !isError && incidents?.map((incident) => {
                const created = formatCreatedDate(incident.created_at);
                const isSelected = selectedIncidentIds.includes(incident.id);
                return (
                  <tr 
                    key={incident.id} 
                    onClick={() => navigate(`/incidents/${incident.id}`, { state: { from: location.pathname + location.search } })}
                    className={`cursor-pointer transition-colors ${isSelected ? "bg-blue-50/70 hover:bg-blue-50" : "hover:bg-gray-50"}`}
                  >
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
                            onChange={() => handleToggleSelect(incident.id)}
                            aria-label={`Select incident ${incident.ticket_number}`}
                            className="h-4 w-4 rounded border-slate-300 text-[#1B45A8] focus:ring-[#1B45A8] cursor-pointer"
                          />
                        </label>
                      </td>
                    )}
                    <td className="whitespace-nowrap py-2.5 pl-4 pr-3 text-xs font-bold sm:pl-6 font-mono align-middle">
                      <div className="flex flex-col gap-1 items-start">
                        <div className="inline-flex items-center gap-1.5">
                          <span className="text-[#1B45A8] font-bold">{incident.ticket_number}</span>
                          {incident.source && incident.source !== "ITSM" && (
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-extrabold bg-[#EEF6FD] text-[#1B45A8] border border-[#CFE3F6]">
                              {incident.source}
                            </span>
                          )}
                        </div>

                      </div>
                    </td>
                    <td className="px-3 py-2.5 text-xs text-gray-900 font-medium align-middle min-w-[220px] max-w-[340px] whitespace-nowrap" title={incident.title}>
                      <div className="truncate font-medium text-gray-900 max-w-[320px]" title={incident.title}>
                        {incident.title}
                      </div>
                    </td>

                    {/* Status */}
                    <td className="whitespace-nowrap px-3 py-2.5 text-xs font-bold text-slate-900 align-middle text-center min-w-[95px]">
                      {(() => {
                        const s = incident.status;
                        if (s === "Open" || s === "open") return "New";
                        if (s === "Pending MSP" || s === "Acknowledged" || s === "Assigned") {
                          return incident.assigned_to_id ? "In Progress" : "New";
                        }
                        return s || "New";
                      })()}
                    </td>

                    {/* Priority */}
                    <td className="whitespace-nowrap px-3 py-2.5 text-xs font-bold text-slate-900 align-middle text-center min-w-[110px]">
                      {incident.priority}
                    </td>

                    {/* Response SLA */}
                    {showSLA && (
                      <td className="whitespace-nowrap px-3 py-2.5 text-sm text-center align-middle">
                        <InitialResponseSLABadge incident={incident} />
                      </td>
                    )}

                    {/* Resolution SLA */}
                    {showSLA && (
                      <td className="whitespace-nowrap px-3 py-2.5 text-sm text-center align-middle">
                        <ResolutionSLABadge incident={incident} />
                      </td>
                    )}

                    {showCustomerColumn && (
                      <td className="px-3 py-2.5 text-xs font-bold text-slate-900 align-middle min-w-[140px] max-w-[200px] whitespace-nowrap">
                        {(() => { const c = incident.customer_name || incident.requester?.organization_name || incident.created_by_user?.organization_name; return c ? <span className="font-bold text-slate-900 truncate block max-w-[190px]" title={c}>{c}</span> : <span className="text-slate-400 text-[11px]">—</span>; })()}
                      </td>
                    )}

                    {/* Assigned Group */}
                    <td className="px-3 py-2.5 text-xs font-bold text-slate-900 align-middle text-center min-w-[130px] max-w-[180px] whitespace-nowrap">
                      {(() => {
                        const grp = getDisplayGroup(incident);
                        return grp === "Unassigned" ? (
                          <span className="text-slate-500 font-semibold italic">Unassigned</span>
                        ) : (
                          <span className="font-bold text-slate-900 truncate block max-w-[170px]" title={grp}>
                            {grp}
                          </span>
                        );
                      })()}
                    </td>

                    {/* Assigned Engineer */}
                    <td className="px-3 py-2.5 text-xs font-bold text-slate-900 align-middle text-left min-w-[130px] max-w-[180px] whitespace-nowrap">
                      <span className="font-bold text-slate-900 truncate block max-w-[170px]" title={incident.assigned_to_name || "Unassigned"}>
                        {incident.assigned_to_name || "Unassigned"}
                      </span>
                    </td>

                    {/* 10. Created Date & Time */}
                    <td className="whitespace-nowrap px-3 py-2.5 text-xs font-medium text-gray-700 align-middle text-center" title={created.fullIST}>
                      <div className="leading-tight flex flex-col items-center justify-center text-center">
                        <div className="font-semibold text-slate-800">{created.datePart}</div>
                        <div className="text-[11px] text-slate-500 font-normal">{created.timePart}</div>
                      </div>
                    </td>
                  </tr>
                );
              })}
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
            {!hasMultipleCustomers && hasMixedCategories && (
              <span className="inline-flex items-center gap-1 text-[11px] font-medium bg-blue-500/40 text-blue-100 px-2 py-0.5 rounded-md">
                <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                Different categories ({uniqueCategories.slice(0, 2).join(", ")}) — confirm shared root cause
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={hasMultipleCustomers}
              onClick={() => setIsBulkCreateProblemOpen(true)}
              className="px-3.5 py-1.5 text-xs font-bold bg-white text-[#1B45A8] hover:bg-slate-100 rounded-lg shadow-2xs transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-1.5"
              title={hasMultipleCustomers ? "Cannot create problem from incidents belonging to different customers" : "Create a Problem record from selected incidents"}
            >
              <PlusCircle className="h-3.5 w-3.5 text-[#1B45A8]" />
              Create Problem
            </button>
            <button
              type="button"
              disabled={hasMultipleCustomers}
              onClick={() => setIsLinkToExistingOpen(true)}
              className="px-3.5 py-1.5 text-xs font-bold bg-white/10 hover:bg-white/20 text-white border border-white/30 rounded-lg shadow-2xs transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-1.5"
              title={hasMultipleCustomers ? "Cannot link incidents belonging to different customers" : "Link selected incidents to an existing active problem"}
            >
              <Link2 className="h-3.5 w-3.5" />
              Link to Existing Problem
            </button>
            <button
              type="button"
              onClick={() => setSelectedIncidentIds([])}
              className="px-2.5 py-1.5 text-xs font-medium text-blue-200 hover:text-white transition cursor-pointer"
            >
              Clear
            </button>
          </div>
        </div>
      )}

      {isModalOpen && (
        <CreateIncidentModal isOpen={isModalOpen} onClose={() => setIsModalOpen(false)} />
      )}


    </div>
  );
}

export default IncidentManagement;
