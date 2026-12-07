import React, { useState, useMemo, useRef, useEffect } from "react";
import { useTeamQueue, useAssignTicket } from "../hooks/useQueues";
import { useAcknowledgeTicket, useIncidents } from "../hooks/useIncidents";
import { useCustomers } from "../hooks/useCustomers";
import { useCategories } from "../hooks/useCategories";
import { useAssignmentGroups, useMyAssignmentGroups } from "../hooks/useAssignmentGroups";
import { useAuthStore } from "../store/authStore";
import { getUserTierInfo } from "../utils/roleUtils";
import { useManagerDashboard, type EngineerWorkload } from "../hooks/useManagerDashboard";
import { useUsers } from "../hooks/useUsers";
import { useNavigate, useSearchParams, useLocation } from "react-router-dom";
import { AssignTicketModal } from "../components/AssignTicketModal";
import { PaginationControl } from "../components/PaginationControl";
import { InitialResponseSLABadge, ResolutionSLABadge } from "../components/SLABadges";
import { formatCreatedDate, parseUTC } from "../utils/dateUtils";
import {
  Users,
  Search,
  ArrowRight,
  UserCheck,
  User,
  Activity,
  Filter,
  ArrowLeft,
  ShieldAlert,
  AlertTriangle,
  Clock,
  CheckCircle2,
  Inbox,
  X,
  ExternalLink,
  Building2,
  FileText,
  RotateCcw
} from "lucide-react";
import { exportToPdf } from "../utils/exportPdf";

function isRespBreached(t: any): boolean {
  const respStatus = (t.response_sla?.status || "").toLowerCase();
  if (respStatus === "breached") return true;
  if (t.response_breached === true) return true;
  if (respStatus === "met" || respStatus === "on_track") return false;
  if (["Resolved", "Closed", "Cancelled"].includes(t.status)) return false;

  const isEscalated = t.status === "Pending MSP" || t.is_escalated === true || !!t.escalated_at;
  const startRaw = t.response_sla_start || (isEscalated ? t.escalated_at : null) || t.created_at;
  const parsed = parseUTC(startRaw);
  const startMs = parsed ? parsed.getTime() : Date.now();

  const rawAck = t.accepted_at || t.acknowledged_at;
  if (rawAck) {
    const ackObj = parseUTC(rawAck);
    if (ackObj && (!isEscalated || ackObj.getTime() >= startMs)) {
      const dueTimeMs = parseUTC(t.response_sla_due)?.getTime();
      const pausedSec = t.total_paused_seconds || 0;
      if (dueTimeMs && ackObj.getTime() > (dueTimeMs + pausedSec * 1000)) {
        return true;
      }
      return false;
    }
  }

  if (t.assigned_to_id || t.assigned_to_name) return false;
  if (["In Progress", "Work In Progress", "Waiting for Customer", "Pending Customer", "Pending Vendor", "On Hold"].includes(t.status)) return false;
  if (!t.response_sla_due) return false;

  const dueTimeMs = parseUTC(t.response_sla_due)?.getTime();
  if (!dueTimeMs) return false;
  const pausedSec = t.total_paused_seconds || 0;
  return Date.now() > (dueTimeMs + pausedSec * 1000);
}

function isResBreached(t: any): boolean {
  if (t.status === "Resolved" || t.status === "Closed" || t.status === "Cancelled") return false;
  if (t.resolution_breached === true) return true;
  const resStatus = (t.resolution_sla?.status || "").toLowerCase();
  if (resStatus === "breached") return true;
  if (resStatus === "met" || resStatus === "on_track") return false;
  if (!t.resolution_sla_due) return false;

  const dueTimeMs = parseUTC(t.resolution_sla_due)?.getTime();
  if (!dueTimeMs) return false;
  const pausedSec = t.total_paused_seconds || 0;
  return Date.now() > (dueTimeMs + pausedSec * 1000);
}

export function TeamQueue() {
  const user = useAuthStore((s) => s.user);
  const tierInfo = getUserTierInfo(user);
  const showCustomerColumn = tierInfo.isMspUser && !user?.customer_id;
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const acknowledgeTicket = useAcknowledgeTicket();
  const assignTicket = useAssignTicket();

  // Multi-Team Scope State (supports URL query param ?team_id=... & ?group=... & ?customer=...)
  const initialTeamParam = searchParams.get("team_id") || "all";
  const initialCustomerParam = searchParams.get("customer") || "all";
  const initialGroupParam = searchParams.get("group") || "all";
  const [selectedTeamId, setSelectedTeamId] = useState<string>(initialTeamParam);
  const [selectedCustomer, setSelectedCustomer] = useState<string>(initialCustomerParam);
  const [selectedGroup, setSelectedGroup] = useState<string>(initialGroupParam);

  // Server-side Pagination & Filter State
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [searchQuery, setSearchQuery] = useState("");

  // Additional Table Filter States
  const [inspectingEngineer, setInspectingEngineer] = useState<EngineerWorkload | null>(null);
  const initialStatusParam = searchParams.get("status") || "all";
  const initialSlaParam = searchParams.get("sla") || "all";
  const initialPriorityParam = searchParams.get("priority") || "all";
  const initialCategoryParam = searchParams.get("category") || "all";
  const [selectedStatus, setSelectedStatus] = useState<string>(initialStatusParam);
  const [selectedSlaFilter, setSelectedSlaFilter] = useState<string>(initialSlaParam);
  const [selectedPriority, setSelectedPriority] = useState<string>(initialPriorityParam);
  const [selectedCategory, setSelectedCategory] = useState<string>(initialCategoryParam);

  // Synchronize state when URL query parameters change
  useEffect(() => {
    const teamParam = searchParams.get("team_id") || "all";
    const statusParam = searchParams.get("status") || "all";
    const slaParam = searchParams.get("sla") || "all";
    const priorityParam = searchParams.get("priority") || "all";
    const categoryParam = searchParams.get("category") || "all";
    const customerParam = searchParams.get("customer") || "all";
    const groupParam = searchParams.get("group") || "all";

    setSelectedTeamId(teamParam);
    setSelectedStatus(statusParam);
    setSelectedSlaFilter(slaParam);
    setSelectedPriority(priorityParam);
    setSelectedCategory(categoryParam);
    setSelectedCustomer(customerParam);
    setSelectedGroup(groupParam);
  }, [searchParams]);

  // Fetch Customer list, Categories, and Assignment Groups
  const { data: mspCustomers = [] } = useCustomers();
  const { data: dbCategories = [] } = useCategories();
  const { data: assignmentGroups = [] } = useAssignmentGroups();
  const { data: myGroups = [] } = useMyAssignmentGroups();
  const { data: managerMetrics, isLoading: isManagerLoading } = useManagerDashboard(user?.id, selectedTeamId);
  const { data: usersData } = useUsers();

  const uniqueCustomers = useMemo(() => {
    return Array.from(
      new Set(mspCustomers.map((c) => c.name).filter(Boolean))
    )
      .filter((c) => !c.toLowerCase().includes("msp") && !c.toLowerCase().includes("internal"))
      .sort();
  }, [mspCustomers]);

  const uniqueGroups = useMemo(() => {
    if (tierInfo.isManager && !tierInfo.isAdmin) {
      return Array.from(new Set(
        (managerMetrics?.managed_teams || []).map((t: any) => t.name || t.team_name).filter(Boolean)
      )).sort();
    }
    if (!tierInfo.isAdmin && myGroups.length > 0) {
      return Array.from(new Set(myGroups.map((g) => g.name).filter(Boolean))).sort();
    }
    const fromApi = assignmentGroups.map((g) => g.name).filter(Boolean);
    const fromManager = (managerMetrics?.managed_teams || []).map((t: any) => t.name || t.team_name).filter(Boolean);
    return Array.from(new Set([...fromApi, ...fromManager])).sort();
  }, [assignmentGroups, managerMetrics, tierInfo.isManager, tierInfo.isAdmin, myGroups]);

  const activeScopeList = useMemo(() => {
    if (managerMetrics?.managed_teams && managerMetrics.managed_teams.length > 0) {
      return managerMetrics.managed_teams;
    }
    if (myGroups.length > 0) {
      return myGroups.map((g) => ({
        id: g.id,
        name: g.name,
        support_level: g.support_level || "L1",
        open_tickets_count: 0,
        engineers_count: 0,
      }));
    }
    return [];
  }, [managerMetrics?.managed_teams, myGroups]);

  // Inspecting Engineer Filter State
  const [engineerSlaFilter, setEngineerSlaFilter] = useState<string>("all");
  const [engIncidentFilter, setEngIncidentFilter] = useState<string>("");
  const [engPriorityFilter, setEngPriorityFilter] = useState<string>("");
  const [engStatusFilter, setEngStatusFilter] = useState<string>("");
  const [engTitleFilter, setEngTitleFilter] = useState<string>("");
  const [engDateFilter, setEngDateFilter] = useState<string>("");

  const todayStr = useMemo(() => {
    const d = new Date();
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  }, []);

  const [isFilterOpen, setIsFilterOpen] = useState(false);
  const filterDropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (filterDropdownRef.current && !filterDropdownRef.current.contains(event.target as Node)) {
        setIsFilterOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const isDropdownFilterActive = !!(
    (selectedCustomer && selectedCustomer !== "all") ||
    (selectedGroup && selectedGroup !== "all") ||
    (selectedPriority && selectedPriority !== "all") ||
    (selectedCategory && selectedCategory !== "all") ||
    (selectedSlaFilter && selectedSlaFilter !== "all") ||
    (selectedStatus && selectedStatus !== "all")
  );

  const isAnyFilterActive = isDropdownFilterActive || (selectedTeamId !== "all" && !!searchQuery);

  const activeFiltersCount = useMemo(() => {
    return [
      Boolean(selectedCustomer && selectedCustomer !== "all"),
      Boolean(selectedGroup && selectedGroup !== "all"),
      Boolean(selectedPriority && selectedPriority !== "all"),
      Boolean(selectedCategory && selectedCategory !== "all"),
      Boolean(selectedSlaFilter && selectedSlaFilter !== "all"),
      Boolean(selectedStatus && selectedStatus !== "all"),
    ].filter(Boolean).length;
  }, [
    selectedCustomer,
    selectedGroup,
    selectedPriority,
    selectedCategory,
    selectedSlaFilter,
    selectedStatus
  ]);

  const resetAllFilters = () => {
    setSelectedCustomer("all");
    setSelectedGroup("all");
    setSelectedPriority("all");
    setSelectedCategory("all");
    setSelectedSlaFilter("all");
    setSelectedStatus("all");
    setSearchQuery("");
    setPage(1);
    updateQueryParams({
      customer: null,
      group: null,
      priority: null,
      category: null,
      sla: null,
      status: null,
    });
  };

  React.useEffect(() => {
    const statusParam = searchParams.get("status");
    setSelectedStatus(statusParam || "all");

    const slaParam = searchParams.get("sla");
    setSelectedSlaFilter(slaParam || "all");

    const customerParam = searchParams.get("customer");
    setSelectedCustomer(customerParam || "all");

    const groupParam = searchParams.get("group");
    setSelectedGroup(groupParam || "all");

    const teamIdParam = searchParams.get("team_id");
    setSelectedTeamId(teamIdParam || "all");

    const priorityParam = searchParams.get("priority");
    setSelectedPriority(priorityParam || "all");

    const categoryParam = searchParams.get("category");
    setSelectedCategory(categoryParam || "all");
  }, [searchParams]);

  const updateQueryParams = (newParams: Record<string, string | null>) => {
    const current = new URLSearchParams(searchParams);
    Object.entries(newParams).forEach(([key, value]) => {
      if (value === null || value === "all" || value === "") {
        current.delete(key);
      } else {
        current.set(key, value);
      }
    });
    setSearchParams(current);
  };

  const [visibleColumns] = useState({
    createdDate: false,
    category: false,
    requester: false
  });

  const { data: responseData, isLoading } = useTeamQueue({
    page,
    page_size: pageSize,
    search: searchQuery ? searchQuery.trim() : undefined,
    assignment_group_id: selectedTeamId === "all" ? undefined : selectedTeamId,
    assignment_group_name: selectedGroup !== "all" ? selectedGroup : undefined,
    customer: selectedCustomer !== "all" ? selectedCustomer : undefined,
    sla: selectedSlaFilter !== "all" ? selectedSlaFilter : undefined,
    status: selectedStatus === "all" ? undefined : selectedStatus,
    priority: selectedPriority === "all" ? undefined : selectedPriority,
    category: selectedCategory === "all" ? undefined : selectedCategory,
    sort_field: "created_at",
    sort_order: "desc"
  });

  const isManagerOrAdmin = tierInfo.isManager || tierInfo.isAdmin || tierInfo.isCustomerAdmin || (managerMetrics?.managed_teams && managerMetrics.managed_teams.length > 0);

  // Fetch engineer-specific incidents for modal inspection
  const { data: engineerIncidentsData } = useIncidents(
    inspectingEngineer
      ? {
        assigned_to_id: inspectingEngineer.engineer_id,
        page_size: 100,
        sort_field: "created_at",
        sort_order: "desc"
      }
      : { page_size: 0 }
  );

  const paginatedTickets = useMemo(() => {
    let list = responseData?.items || [];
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
  }, [responseData?.items, searchQuery]);
  const totalCount = responseData?.total_count ?? paginatedTickets.length;
  const totalPages = responseData?.total_pages ?? (Math.ceil(totalCount / pageSize) || 1);

  const engineerOptions = useMemo(() => {
    const nonEngineerRoles = new Set([
      "admin", "msp_admin", "customer_admin",
      "manager", "user", "end_user", "employee", "requester", "deleted_customer_user"
    ]);
    const isCustomerUser = Boolean(user?.customer_id);

    const rawList = (managerMetrics?.engineer_workload && managerMetrics.engineer_workload.length > 0)
      ? managerMetrics.engineer_workload.map(eng => ({ id: eng.engineer_id, full_name: eng.engineer_name }))
      : (usersData?.filter(u => {
          if (!u.role || nonEngineerRoles.has(u.role.toLowerCase())) return false;
          if (isCustomerUser) return u.customer_id === user?.customer_id;
          return !u.customer_id && u.user_type !== "customer" && u.role.toLowerCase() !== "customer_agent";
        })?.map(u => ({ id: u.id, full_name: u.full_name })) || []);

    const seen = new Set<string>();
    const uniqueList: Array<{ id: string; full_name: string }> = [];
    for (const item of rawList) {
      if (item && item.id && !seen.has(item.id)) {
        const matchedUser = usersData?.find(u => u.id === item.id);
        const role = matchedUser?.role || "";
        if (role && nonEngineerRoles.has(role.toLowerCase())) {
          continue;
        }
        if (matchedUser) {
          if (isCustomerUser && matchedUser.customer_id !== user?.customer_id) continue;
          if (!isCustomerUser && (matchedUser.customer_id || matchedUser.user_type === "customer" || role.toLowerCase() === "customer_agent")) continue;
        }
        seen.add(item.id);
        uniqueList.push({ id: item.id, full_name: item.full_name });
      }
    }
    return uniqueList;
  }, [managerMetrics?.engineer_workload, usersData, user]);

  const [activeAssignTicket, setActiveAssignTicket] = useState<{
    id: string;
    number: string;
    title: string;
    groupId?: string;
    assignedToId?: string;
    priority?: string;
  } | null>(null);

  // Check if manager or agent oversees/belongs to multiple teams
  const hasMultipleTeams = (managerMetrics?.managed_teams?.length || 0) > 1 || activeScopeList.length > 1;
  const activeTeamObj = activeScopeList.find(t => t.id === selectedTeamId) || managerMetrics?.managed_teams?.find(t => t.id === selectedTeamId);
  const isOverviewMode = selectedTeamId === "all" && !isDropdownFilterActive && (hasMultipleTeams || (isManagerLoading && activeScopeList.length > 1));

  // Extract unique categories for filter dropdown
  const categoriesList = useMemo(() => {
    return Array.from(new Set(dbCategories.map((c) => c.name).filter(Boolean))).sort();
  }, [dbCategories]);

  const handleSelectTeam = (teamId: string) => {
    setSelectedTeamId(teamId);
    setSearchParams(teamId === "all" ? {} : { team_id: teamId });
    setPage(1);
  };

  // FULL PAGE VIEW: Engineer Performance & Workload Profile
  if (inspectingEngineer) {
    const fetchedTickets = engineerIncidentsData?.items || [];
    let displayedEngineerTickets = fetchedTickets;
    if (engineerSlaFilter === "resolved_today") {
      displayedEngineerTickets = fetchedTickets.filter(t => t.status === "Resolved" && t.resolved_at && new Date(t.resolved_at).toDateString() === new Date().toDateString());
    } else if (engineerSlaFilter === "response_breached") {
      displayedEngineerTickets = fetchedTickets.filter(t => isRespBreached(t) && !["Resolved", "Closed", "Cancelled"].includes(t.status));
    } else if (engineerSlaFilter === "resolution_breached") {
      displayedEngineerTickets = fetchedTickets.filter(t => isResBreached(t) && !["Resolved", "Closed", "Cancelled"].includes(t.status));
    } else {
      displayedEngineerTickets = fetchedTickets.filter(t => !["Closed", "Cancelled"].includes(t.status));
    }

    if (engIncidentFilter) {
      const q = engIncidentFilter.toLowerCase().trim();
      displayedEngineerTickets = displayedEngineerTickets.filter(t =>
        (t.ticket_number && t.ticket_number.toLowerCase().includes(q)) ||
        (t.id && t.id.toLowerCase().includes(q))
      );
    }
    if (engPriorityFilter) {
      displayedEngineerTickets = displayedEngineerTickets.filter(t =>
        t.priority === engPriorityFilter || t.priority?.startsWith(engPriorityFilter.split(" - ")[0])
      );
    }
    if (engStatusFilter) {
      displayedEngineerTickets = displayedEngineerTickets.filter(t => {
        const effStatus = t.status === "Pending MSP" ? (t.assigned_to_id ? "In Progress" : "New") : t.status;
        return effStatus === engStatusFilter;
      });
    }
    if (engTitleFilter) {
      const q = engTitleFilter.toLowerCase().trim();
      displayedEngineerTickets = displayedEngineerTickets.filter(t =>
        t.title && t.title.toLowerCase().includes(q)
      );
    }
    if (engDateFilter) {
      displayedEngineerTickets = displayedEngineerTickets.filter(t => {
        if (!t.created_at) return false;
        try {
          const d = new Date(t.created_at).toISOString().slice(0, 10);
          return d === engDateFilter;
        } catch {
          return false;
        }
      });
    }

    return (
      <div className="space-y-4 w-full pb-2">
        {/* Navigation & Header */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-slate-200 pb-5">
          <div>
            <div className="flex items-center gap-2 text-xs font-bold text-slate-500 mb-1">
              <span>Operations</span>
              <span>&bull;</span>
              <button
                type="button"
                onClick={() => setInspectingEngineer(null)}
                className="text-brand-600 font-extrabold hover:underline cursor-pointer"
              >
                Work Queue
              </button>
              <span>&bull;</span>
              <span className="text-slate-900 font-extrabold">{inspectingEngineer.engineer_name} Workload Profile</span>
            </div>
            <h1 className="text-[24px] font-semibold text-[#2A262C] tracking-[-0.4px]">
              {inspectingEngineer.engineer_name} — Workload & Incident Profile
            </h1>
            <p className="text-[14px] text-[#69666D] mt-1 font-medium">
              Detailed performance metrics and active incident queue assigned to {inspectingEngineer.engineer_name}.
            </p>
          </div>

          <button
            type="button"
            onClick={() => setInspectingEngineer(null)}
            className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-xs font-extrabold text-white shadow-sm hover:bg-slate-800 transition cursor-pointer self-start sm:self-auto"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to Team Roster
          </button>
        </div>

        {/* Hero Banner Card */}
        <div className="bg-[#629AF1] text-white rounded-lg px-5 py-3.5 shadow-sm relative overflow-hidden">
          <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 relative z-10">
            <div className="flex items-center gap-3">
              <div className="h-12 w-12 rounded-lg bg-white/20 text-white border border-white/30 flex items-center justify-center font-black text-xl shadow-inner">
                {inspectingEngineer.engineer_name.charAt(0).toUpperCase()}
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-lg font-black text-white">{inspectingEngineer.engineer_name}</h2>
                  <span className="px-2.5 py-0.5 rounded-lg text-xs font-extrabold bg-white/20 text-white border border-white/30">
                    {inspectingEngineer.team_name || "General Support"}
                  </span>
                </div>
                <p className="text-xs text-white/90 font-medium mt-1">
                  Active Technician &bull; Support Level {inspectingEngineer.team_name?.includes("L2") ? "L2" : "L1"}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-4 text-xs bg-white/10 backdrop-blur-md px-4 py-3 rounded-lg border border-white/10">
              <Clock className="h-4 w-4 text-brand-300" />
              <div>
                <span className="text-slate-300 block text-[10px] uppercase font-bold">Last Incident Assigned</span>
                <strong className="text-white font-mono">
                  {inspectingEngineer.last_assigned
                    ? new Date(inspectingEngineer.last_assigned).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })
                    : "No recent assignment"}
                </strong>
              </div>
            </div>
          </div>
        </div>

        {/* Assigned Incident Queue Table */}
        <div className="bg-white rounded-lg shadow-sm border border-slate-200 overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-100 bg-slate-50/70 flex items-center justify-between">
            <div>
              <h3 className="font-extrabold text-slate-900 text-[15px] flex items-center gap-2">
                <Activity className="h-4 w-4 text-brand-600" />
                Active Assigned Incidents — {inspectingEngineer.engineer_name}
              </h3>
              <p className="text-[13px] text-slate-500 mt-0.5">
                All active incidents assigned to this technician in the system queue.
              </p>
            </div>
            <span className="text-xs font-bold text-slate-500 font-mono">
              {displayedEngineerTickets.length} Incidents
            </span>
          </div>

          <div className="overflow-x-auto overflow-y-auto max-h-[500px]">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-slate-50 text-[13px] font-bold uppercase text-slate-500 sticky top-0 z-10 shadow-2xs">
                <tr>
                  <th className="px-6 py-2.5 text-left">Incident</th>
                  <th className="px-6 py-2.5 text-left">Title</th>
                  <th className="px-6 py-2.5 text-left">Status</th>
                  <th className="px-6 py-2.5 text-left">Priority</th>
                  <th className="px-6 py-2.5 text-left">Created Date</th>
                  <th className="px-6 py-2.5 text-right">Action</th>
                </tr>
                <tr className="bg-slate-50/80 border-t border-slate-200 text-xs font-normal normal-case">
                  {/* Incident search */}
                  <th className="px-6 py-1.5 text-left align-middle">
                    <input
                      type="text"
                      placeholder="Filter ID..."
                      value={engIncidentFilter}
                      onChange={(e) => setEngIncidentFilter(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 focus:border-brand-500 focus:ring-brand-500 shadow-2xs max-w-[110px]"
                    />
                  </th>
                  {/* Title Filter */}
                  <th className="px-6 py-1.5 text-left align-middle">
                    <input
                      type="text"
                      placeholder="Filter title..."
                      value={engTitleFilter}
                      onChange={(e) => setEngTitleFilter(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 focus:border-brand-500 focus:ring-brand-500 shadow-2xs max-w-[160px]"
                    />
                  </th>
                  {/* Status Filter */}
                  <th className="px-6 py-1.5 text-left align-middle">
                    <select
                      value={engStatusFilter}
                      onChange={(e) => setEngStatusFilter(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 focus:border-brand-500 focus:ring-brand-500 shadow-2xs cursor-pointer max-w-[120px]"
                    >
                      <option value="">All Statuses</option>
                      <option value="New">New</option>
                      <option value="Assigned">Assigned</option>
                      <option value="Acknowledged">Acknowledged</option>
                      <option value="In Progress">In Progress</option>
                      <option value="On Hold">On Hold</option>
                      <option value="Waiting for Customer">Waiting for Customer</option>
                      <option value="Resolved">Resolved</option>
                    </select>
                  </th>
                  {/* Priority Filter */}
                  <th className="px-6 py-1.5 text-left align-middle">
                    <select
                      value={engPriorityFilter}
                      onChange={(e) => setEngPriorityFilter(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 focus:border-brand-500 focus:ring-brand-500 shadow-2xs cursor-pointer max-w-[120px]"
                    >
                      <option value="">All Priorities</option>
                      <option value="P1 - Critical">P1 - Critical</option>
                      <option value="P2 - High">P2 - High</option>
                      <option value="P3 - Moderate">P3 - Moderate</option>
                      <option value="P4 - Low">P4 - Low</option>
                    </select>
                  </th>
                  {/* Created Date Filter */}
                  <th className="px-6 py-1.5 text-left align-middle">
                    <input
                      type="date"
                      value={engDateFilter}
                      max={todayStr}
                      onChange={(e) => {
                        const val = e.target.value;
                        if (val && val > todayStr) return;
                        setEngDateFilter(val);
                      }}
                      className="rounded-lg border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-700 focus:border-brand-500 focus:ring-brand-500 shadow-2xs cursor-pointer max-w-[130px]"
                    />
                  </th>
                  {/* Action / Reset */}
                  <th className="px-6 py-1.5 text-right align-middle">
                    {(engIncidentFilter || engPriorityFilter || engStatusFilter || engTitleFilter || engDateFilter) && (
                      <button
                        type="button"
                        onClick={() => {
                          setEngIncidentFilter("");
                          setEngPriorityFilter("");
                          setEngStatusFilter("");
                          setEngTitleFilter("");
                          setEngDateFilter("");
                        }}
                        className="text-[11px] font-bold text-red-600 hover:text-red-800 hover:underline cursor-pointer"
                      >
                        Reset
                      </button>
                    )}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {displayedEngineerTickets.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="p-12 text-center text-xs text-slate-500 font-medium">
                      <UserCheck className="h-10 w-10 text-slate-300 mx-auto mb-2" />
                      No incidents matching the current filter assigned to {inspectingEngineer.engineer_name}.
                    </td>
                  </tr>
                ) : (
                  displayedEngineerTickets.map((t) => (
                    <tr
                      key={t.id}
                      onClick={() => navigate(`/incidents/${t.id}`, { state: { from: location.pathname + location.search } })}
                      className="hover:bg-slate-50/80 transition cursor-pointer"
                    >
                      <td className="px-6 py-3.5 font-mono font-normal text-black">
                        {t.ticket_number || t.id.substring(0, 8)}
                      </td>
                      <td className="px-6 py-3.5 font-bold text-slate-900 max-w-xs truncate">
                        {t.title}
                      </td>
                      <td className="px-6 py-3.5 text-xs font-bold text-slate-900">
                        {t.status === "Pending MSP" ? (t.assigned_to_id ? "In Progress" : "New") : t.status}
                      </td>
                      <td className="px-6 py-3.5 text-xs font-bold text-slate-900">
                        {t.priority || "P3 - Moderate"}
                      </td>
                      <td className="px-6 py-3.5 text-xs font-semibold text-slate-500 font-mono">
                        {formatCreatedDate(t.created_at).fullIST}
                      </td>
                      <td className="px-6 py-3.5 text-right whitespace-nowrap space-x-2">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            navigate(`/incidents/${t.id}`, { state: { from: location.pathname + location.search } });
                          }}
                          className="px-2.5 py-1 rounded-lg text-xs font-extrabold bg-brand-600 text-white hover:bg-brand-500 cursor-pointer"
                        >
                          View Details &rarr;
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Assignment Dialog Modal */}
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

  return (
    <div className="flex-1 flex flex-col min-h-0 space-y-4 w-full">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-slate-200 pb-4">
        <div className="flex items-center gap-3 min-w-0">
          {/* Back to All Teams Button (in front of the title) */}
          {hasMultipleTeams && selectedTeamId !== "all" && (
            <button
              onClick={() => handleSelectTeam("all")}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 shadow-2xs hover:bg-slate-50 hover:text-[#1B45A8] transition cursor-pointer shrink-0"
            >
              <ArrowLeft className="h-4 w-4" />
              Back To All Teams
            </button>
          )}

          <div className="min-w-0">
            <h1 className="text-xl sm:text-2xl font-semibold text-[#2A262C] tracking-tight truncate">
              {isOverviewMode
                ? "Team Queue Overview"
                : activeTeamObj?.name
                  ? `Team Queue — ${activeTeamObj.name}`
                  : "Team Operational Queue"}
            </h1>
            <p className="text-xs sm:text-sm text-[#69666D] mt-0.5 font-medium truncate">
              {isOverviewMode
                ? "Select a team below to drill into its workload roster, SLAs, and active incident queue."
                : `Team workload roster & active incident queue for ${activeTeamObj?.name || "your support scope"}`}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 sm:gap-3 shrink-0 sm:ml-auto">

          {/* Team Context Selector Dropdown (Rendered for Managers, Admins, and Agents with multiple teams) */}
          {hasMultipleTeams && (
            <div className="flex items-center gap-2 bg-slate-100 px-2.5 py-1 rounded-lg border border-slate-200 shadow-2xs">
              <span className="text-xs font-bold text-slate-600 pl-0.5">Scope:</span>
              <select
                value={selectedTeamId}
                onChange={(e) => handleSelectTeam(e.target.value)}
                className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs font-bold text-slate-900 shadow-xs focus:border-[#1B45A8] focus:ring-[#1B45A8] cursor-pointer max-w-[220px] truncate"
              >
                <option value="all">All My Teams ({activeScopeList.length})</option>
                {activeScopeList.map((team) => (
                  <option key={team.id} value={team.id}>
                    {team.name} ({team.support_level})
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Search Box */}
          <div className="relative w-48 sm:w-64">
            <Search className="pointer-events-none absolute inset-y-0 left-0 my-auto ml-3 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setPage(1);
              }}
              placeholder={isOverviewMode ? "Search teams by name..." : "Search active work queue..."}
              className="w-full rounded-lg border border-slate-300 pl-9 pr-3 py-1.5 text-xs focus:border-[#1B45A8] focus:ring-[#1B45A8] shadow-2xs bg-white"
            />
          </div>

          {/* Filter Popover Button & Columns Chooser Toggle (Rendered when inspecting a specific team or when filters are active) */}
          {!isOverviewMode && (
            <>
              <div className="relative" ref={filterDropdownRef}>
                <button
                  type="button"
                  onClick={() => setIsFilterOpen(!isFilterOpen)}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-3.5 py-2 text-xs font-extrabold shadow-2xs transition cursor-pointer active:scale-95 ${isAnyFilterActive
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
                          <h4 className="text-xs font-black text-slate-900">Filter Team Queue</h4>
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
                            value={selectedCustomer}
                            onChange={(e) => {
                              setSelectedCustomer(e.target.value);
                              setPage(1);
                              updateQueryParams({ customer: e.target.value === "all" ? null : e.target.value });
                            }}
                            className="w-full h-8 rounded-lg border border-slate-200 bg-slate-50/50 px-2.5 py-1 text-xs font-semibold text-slate-800 focus:border-[#1B45A8] focus:bg-white shadow-2xs outline-none cursor-pointer"
                          >
                            <option value="all">All Customers</option>
                            <option value="msp_internal">MSP Internal</option>
                            {uniqueCustomers.map((c) => (
                              <option key={c} value={c}>{c}</option>
                            ))}
                          </select>
                        </div>
                      )}

                      {/* Assignment Group Filter */}
                      {uniqueGroups.length > 0 && (
                        <div>
                          <label className="block text-[11px] font-bold text-slate-700 mb-1">
                            Assignment Group
                          </label>
                          <select
                            value={selectedGroup}
                            onChange={(e) => {
                              setSelectedGroup(e.target.value);
                              setPage(1);
                              updateQueryParams({ group: e.target.value === "all" ? null : e.target.value });
                            }}
                            className="w-full h-8 rounded-lg border border-slate-200 bg-slate-50/50 px-2.5 py-1 text-xs font-semibold text-slate-800 focus:border-[#1B45A8] focus:bg-white shadow-2xs outline-none cursor-pointer"
                          >
                            <option value="all">All Groups</option>
                            {uniqueGroups.map((g) => (
                              <option key={g} value={g}>{g}</option>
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
                            updateQueryParams({ priority: e.target.value === "all" ? null : e.target.value });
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

                      {/* Status Filter */}
                      <div>
                        <label className="block text-[11px] font-bold text-slate-700 mb-1">
                          Status
                        </label>
                        <select
                          value={selectedStatus}
                          onChange={(e) => {
                            setSelectedStatus(e.target.value);
                            setPage(1);
                            updateQueryParams({ status: e.target.value === "all" ? null : e.target.value });
                          }}
                          className="w-full h-8 rounded-lg border border-slate-200 bg-slate-50/50 px-2.5 py-1 text-xs font-semibold text-slate-800 focus:border-[#1B45A8] focus:bg-white shadow-2xs outline-none cursor-pointer"
                        >
                          <option value="all">All Active Statuses</option>
                          <option value="Unassigned">Unassigned</option>
                          <option value="New">New</option>
                          <option value="Assigned">Assigned</option>
                          <option value="Acknowledged">Acknowledged</option>
                          <option value="In Progress">In Progress</option>
                          <option value="On Hold">On Hold</option>
                          <option value="Reopened">Reopened</option>
                          <option value="Resolved">Resolved</option>
                          <option value="Closed">Closed</option>
                        </select>
                      </div>

                      {/* SLA Filter */}
                      <div>
                        <label className="block text-[11px] font-bold text-slate-700 mb-1">
                          SLA Status
                        </label>
                        <select
                          value={selectedSlaFilter}
                          onChange={(e) => {
                            const val = e.target.value;
                            setSelectedSlaFilter(val);
                            setPage(1);
                            updateQueryParams({ sla: val === "all" ? null : val });
                          }}
                          className="w-full h-8 rounded-lg border border-slate-200 bg-slate-50/50 px-2.5 py-1 text-xs font-semibold text-slate-800 focus:border-[#1B45A8] focus:bg-white shadow-2xs outline-none cursor-pointer"
                        >
                          <option value="all">All SLAs</option>
                          <option value="response_breached">⚠️ Response SLA Breached</option>
                          <option value="resolution_breached">🚨 Resolution SLA Breached</option>
                        </select>
                      </div>

                      {/* Category Filter */}
                      {categoriesList.length > 0 && (
                        <div>
                          <label className="block text-[11px] font-bold text-slate-700 mb-1">
                            Category
                          </label>
                          <select
                            value={selectedCategory}
                            onChange={(e) => {
                              setSelectedCategory(e.target.value);
                              setPage(1);
                              updateQueryParams({ category: e.target.value === "all" ? null : e.target.value });
                            }}
                            className="w-full h-8 rounded-lg border border-slate-200 bg-slate-50/50 px-2.5 py-1 text-xs font-semibold text-slate-800 focus:border-[#1B45A8] focus:bg-white shadow-2xs outline-none cursor-pointer"
                          >
                            <option value="all">All Categories</option>
                            {categoriesList.map((cat) => (
                              <option key={cat} value={cat}>{cat}</option>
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
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 shadow-2xs hover:bg-slate-50 transition cursor-pointer active:scale-95 whitespace-nowrap shrink-0"
                >
                  <RotateCcw className="h-3.5 w-3.5 text-slate-500 shrink-0" />
                  <span>Reset Filters</span>
                </button>
              )}

            </>
          )}
        </div>
      </div>

      {/* Visible Active Filter Chips Bar */}
      {isDropdownFilterActive && (
        <div className="flex flex-wrap items-center gap-2 px-1 py-1">
          <span className="text-xs font-bold text-slate-500 mr-1 flex items-center gap-1">
            <Filter className="h-3.5 w-3.5 text-[#1B45A8]" /> Applied Filters:
          </span>

          {selectedStatus && selectedStatus !== "all" && (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-bold bg-blue-50 text-blue-800 border border-blue-200 shadow-2xs">
              Status: <span className="font-extrabold">{selectedStatus === "active" ? "Active" : selectedStatus}</span>
              <button
                type="button"
                onClick={() => {
                  setSelectedStatus("all");
                  updateQueryParams({ status: null });
                }}
                className="hover:text-blue-950 ml-0.5 cursor-pointer"
                title="Remove status filter"
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          )}

          {selectedSlaFilter && selectedSlaFilter !== "all" && (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-bold bg-red-50 text-red-900 border border-red-200 shadow-2xs">
              {selectedSlaFilter === "response_breached" ? (
                <>Response SLA: <span className="font-extrabold">Breached</span></>
              ) : selectedSlaFilter === "resolution_breached" ? (
                <>Resolution SLA: <span className="font-extrabold">Breached</span></>
              ) : (
                <>SLA: <span className="font-extrabold">{selectedSlaFilter}</span></>
              )}
              <button
                type="button"
                onClick={() => {
                  setSelectedSlaFilter("all");
                  updateQueryParams({ sla: null });
                }}
                className="hover:text-red-950 ml-0.5 cursor-pointer"
                title="Remove SLA filter"
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          )}

          {selectedPriority && selectedPriority !== "all" && (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-bold bg-rose-50 text-rose-800 border border-rose-200 shadow-2xs">
              Priority: <span className="font-extrabold">{selectedPriority}</span>
              <button
                type="button"
                onClick={() => {
                  setSelectedPriority("all");
                  updateQueryParams({ priority: null });
                }}
                className="hover:text-rose-950 ml-0.5 cursor-pointer"
                title="Remove priority filter"
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          )}

          {selectedCustomer && selectedCustomer !== "all" && (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-bold bg-[#EEF6FD] text-[#1B45A8] border border-[#CFE3F6] shadow-2xs">
              Customer: <span className="font-extrabold">{selectedCustomer === "msp_internal" ? "MSP Internal" : selectedCustomer}</span>
              <button
                type="button"
                onClick={() => {
                  setSelectedCustomer("all");
                  updateQueryParams({ customer: null });
                }}
                className="hover:text-slate-900 ml-0.5 cursor-pointer"
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          )}

          {selectedGroup && selectedGroup !== "all" && (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-bold bg-slate-100 text-slate-800 border border-slate-300 shadow-2xs">
              Group: <span className="font-extrabold">{selectedGroup}</span>
              <button
                type="button"
                onClick={() => {
                  setSelectedGroup("all");
                  updateQueryParams({ group: null });
                }}
                className="hover:text-slate-950 ml-0.5 cursor-pointer"
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          )}

          {selectedCategory && selectedCategory !== "all" && (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-bold bg-slate-100 text-slate-800 border border-slate-300 shadow-2xs">
              Category: <span className="font-extrabold">{selectedCategory}</span>
              <button
                type="button"
                onClick={() => {
                  setSelectedCategory("all");
                  updateQueryParams({ category: null });
                }}
                className="hover:text-slate-950 ml-0.5 cursor-pointer"
                title="Remove category filter"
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

      {/* 1. MULTI-TEAM SUMMARY SECTION (Rendered ONLY if manager manages multiple teams AND viewing "All Teams" with no filters) */}
      {isOverviewMode && (
        <div className="space-y-4">
          {isManagerLoading && !managerMetrics ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {[1, 2, 3, 4, 5, 6].map((i) => (
                <div key={i} className="bg-white rounded-lg p-5 border border-slate-200 shadow-xs animate-pulse space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="space-y-1.5 flex-1">
                      <div className="h-4 bg-slate-200 rounded w-2/3"></div>
                      <div className="h-3 bg-slate-100 rounded w-1/3"></div>
                    </div>
                    <div className="h-4 bg-slate-100 rounded w-12"></div>
                  </div>
                  <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-100">
                    <div className="bg-slate-50 rounded-lg p-2 h-14"></div>
                    <div className="bg-slate-50 rounded-lg p-2 h-14"></div>
                    <div className="bg-slate-50 rounded-lg p-2 h-14"></div>
                  </div>
                  <div className="h-3 bg-slate-100 rounded w-1/2"></div>
                </div>
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {(() => {
                const baseTeams = (managerMetrics?.teams_breakdown && managerMetrics.teams_breakdown.length > 0)
                  ? managerMetrics.teams_breakdown
                  : activeScopeList.map((g) => ({
                      group_id: g.id,
                      group_name: g.name,
                      support_level: g.support_level,
                      open_tickets: g.open_tickets_count || 0,
                      sla_breached: 0,
                      response_sla_breached: 0,
                      avg_mttr_minutes: 0,
                      engineers_count: g.engineers_count || 1,
                      unassigned_count: 0,
                    }));

                const teamsList = baseTeams.filter((tb) => {
                  if (!searchQuery || !searchQuery.trim()) return true;
                  const q = searchQuery.trim().toLowerCase();
                  return (
                    (tb.group_name || "").toLowerCase().includes(q) ||
                    (tb.support_level || "").toLowerCase().includes(q)
                  );
                });

                if (teamsList.length === 0) {
                  return (
                    <div className="col-span-full bg-white rounded-lg p-10 border border-slate-200 text-center text-slate-500 text-sm font-medium">
                      No teams found matching "{searchQuery}".
                    </div>
                  );
                }

                return teamsList.map((tb) => (
                  <div
                    key={tb.group_id}
                    onClick={() => handleSelectTeam(tb.group_id)}
                    className="group bg-white rounded-lg p-5 border border-slate-200 shadow-xs hover:shadow-md hover:border-brand-300 transition-all cursor-pointer flex flex-col justify-between h-full space-y-3 relative overflow-hidden"
                  >
                    <div className="flex items-start justify-between gap-3 min-w-0">
                      <div className="min-w-0 flex-1">
                        <h3 className="font-extrabold text-slate-900 text-sm group-hover:text-[#1B45A8] transition-colors truncate" title={tb.group_name}>
                          {tb.group_name}
                        </h3>
                        <span className="inline-block mt-0.5 text-[11px] font-bold text-slate-500 font-mono truncate block">
                          {tb.support_level} &bull; {tb.engineers_count} Engineers
                        </span>
                      </div>
                      <span className="text-xs font-bold text-[#1B45A8] group-hover:translate-x-1 transition-transform flex items-center gap-0.5 shrink-0 whitespace-nowrap pt-0.5">
                        View &rarr;
                      </span>
                    </div>

                    <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-100 text-center">
                      <div className="bg-slate-50 rounded-lg p-2 flex flex-col justify-between min-h-[58px]">
                        <span className="text-[10px] font-bold text-slate-500 tracking-wider block truncate" title="Active Incidents">Active</span>
                        <span className="text-base font-extrabold text-slate-900">{tb.open_tickets ?? 0}</span>
                      </div>
                      <div
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedTeamId(tb.group_id);
                          setSelectedStatus("Unassigned");
                          updateQueryParams({ team_id: tb.group_id, status: "Unassigned" });
                          setPage(1);
                        }}
                        className="bg-amber-50/70 hover:bg-amber-100/80 transition-colors rounded-lg p-2 border border-amber-200/60 flex flex-col justify-between min-h-[58px] cursor-pointer"
                        title="Click to view unassigned incidents for this team"
                      >
                        <span className="text-[10px] font-bold text-amber-700 tracking-wider block truncate" title="Unassigned Incidents">Unassigned</span>
                        <span className="text-base font-extrabold text-amber-900">{tb.unassigned_count ?? 0}</span>
                      </div>
                      <div className="bg-slate-50 rounded-lg p-2 flex flex-col justify-between min-h-[58px]">
                        <span className="text-[10px] font-bold text-slate-500 tracking-wider block truncate" title="SLA Breached">SLA Breached</span>
                        <span className="text-base font-extrabold text-slate-900">{tb.sla_breached ?? 0}</span>
                      </div>
                    </div>

                    <div className="flex items-center justify-between text-[11px] font-bold text-slate-500 pt-1 border-t border-slate-50">
                      <span className="truncate">Resp Breached: <strong className="text-slate-900 font-extrabold">{tb.response_sla_breached || 0}</strong></span>
                    </div>
                  </div>
                ));
              })()}
            </div>
          )}
        </div>
      )}





      {/* 4. ACTIVE INCIDENT QUEUE TABLE (Rendered when inspecting a specific team or when filter is active) */}
      {!isOverviewMode && (
        <div className="bg-white rounded-lg shadow-sm border border-slate-200 flex-1 flex flex-col min-h-0 overflow-hidden">


          {/* Work Queue Table Container with dedicated scrollbar */}
          <div className="flex-1 min-h-0 overflow-x-auto overflow-y-auto scrollbar-thin">
            <table className="w-full min-w-[1200px] text-left border-collapse">
              <thead className="bg-slate-50 text-[12px] font-extrabold uppercase text-slate-600 sticky top-0 z-10 shadow-2xs">
                <tr className="border-b border-slate-200">
                  <th className="px-3.5 py-3 text-left whitespace-nowrap min-w-[95px] align-middle">Incident</th>
                  <th className="px-3.5 py-3 text-left whitespace-nowrap min-w-[200px] max-w-[320px] align-middle">Title</th>
                  <th className="px-3.5 py-3 text-left whitespace-nowrap min-w-[100px] align-middle">Status</th>
                  <th className="px-3.5 py-3 text-left whitespace-nowrap min-w-[95px] align-middle">Priority</th>
                  <th className="px-3.5 py-3 text-left whitespace-nowrap min-w-[120px] align-middle">Assignment Group</th>
                  <th className="px-3.5 py-3 text-center whitespace-nowrap min-w-[105px] align-middle">Response SLA</th>
                  <th className="px-3.5 py-3 text-center whitespace-nowrap min-w-[105px] align-middle">Resolution SLA</th>
                  {showCustomerColumn && <th className="px-3.5 py-3 text-left whitespace-nowrap min-w-[120px] max-w-[180px] align-middle">Customer</th>}
                  {visibleColumns.category && <th className="px-3.5 py-3 text-left whitespace-nowrap min-w-[110px] align-middle">Category</th>}
                  {visibleColumns.requester && <th className="px-3.5 py-3 text-left whitespace-nowrap min-w-[110px] align-middle">Requester</th>}
                  {visibleColumns.createdDate && <th className="px-3.5 py-3 text-center whitespace-nowrap min-w-[120px] align-middle">Created Date</th>}
                  {paginatedTickets.some((inc) => (inc.status === "New" && !inc.acknowledged_at) || (!inc.assigned_to_id && !inc.assigned_to_name)) && (
                    <th className="px-3.5 py-3 text-center font-extrabold uppercase tracking-wider whitespace-nowrap min-w-[110px] align-middle">Actions</th>
                  )}
                </tr>

              </thead>
              <tbody className="divide-y divide-slate-200 text-sm">
                {(() => {
                  const hasActionable = paginatedTickets.some(
                    (inc) => (inc.status === "New" && !inc.acknowledged_at) || (!inc.assigned_to_id && !inc.assigned_to_name)
                  );
                  const totalColCount = 7 + (showCustomerColumn ? 1 : 0) + (visibleColumns.category ? 1 : 0) + (visibleColumns.requester ? 1 : 0) + (visibleColumns.createdDate ? 1 : 0) + (hasActionable ? 1 : 0);
                  return (
                    <>{isLoading ? (
                      <tr><td colSpan={totalColCount} className="p-8 text-center text-slate-500">Loading active work queue...</td></tr>
                    ) : paginatedTickets.length === 0 ? (
                      <tr><td colSpan={totalColCount} className="p-10 text-center text-slate-500 font-medium">No active incidents matching selected queue filters.</td></tr>
                    ) : (
                      paginatedTickets.map((inc) => (
                        <tr
                          key={inc.id}
                          onClick={() => navigate(`/incidents/${inc.id}`, { state: { from: location.pathname + location.search } })}
                          className="hover:bg-slate-50 transition cursor-pointer"
                        >
                          <td className="px-3.5 py-3 font-mono font-bold text-xs text-[#1B45A8] whitespace-nowrap align-middle">
                            {inc.ticket_number}
                          </td>
                          <td className="px-3.5 py-3 font-medium text-slate-900 align-middle min-w-[200px] max-w-[320px] whitespace-nowrap" title={inc.title}>
                            <div className="truncate font-medium text-slate-900 max-w-[320px]" title={inc.title}>
                              {inc.title}
                            </div>
                          </td>
                          <td className="px-3.5 py-3 whitespace-nowrap align-middle">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="text-xs font-bold text-slate-900">
                                {inc.status === "Acknowledged" ? "Acknowledged" : inc.status === "Pending MSP" ? (inc.assigned_to_id ? "In Progress" : "New") : inc.status}
                              </span>
                              {(!inc.assigned_to_id && !inc.assigned_to_name) && (
                                <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-extrabold bg-amber-50 text-amber-700 border border-amber-200">
                                  Unassigned
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-3.5 py-3 whitespace-nowrap align-middle">
                            <span className="text-xs font-bold text-slate-900">
                              {inc.priority}
                            </span>
                          </td>
                          <td className="px-3.5 py-3 whitespace-nowrap align-middle">
                            <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-bold bg-slate-100 text-slate-800 border border-slate-200">
                              {inc.assigned_group || "Unassigned"}
                            </span>
                          </td>
                          <td className="px-3.5 py-3 whitespace-nowrap text-center align-middle">
                            <InitialResponseSLABadge incident={inc} />
                          </td>
                          <td className="px-3.5 py-3 whitespace-nowrap text-center align-middle">
                            <ResolutionSLABadge incident={inc} />
                          </td>
                          {showCustomerColumn && (
                            <td className="px-3.5 py-3 text-xs font-bold text-slate-900 whitespace-nowrap align-middle min-w-[120px] max-w-[180px]">
                              {(() => { const c = inc.customer_name || inc.requester?.organization_name || inc.created_by_user?.organization_name; return c ? <span className="font-bold text-slate-900 truncate block max-w-[180px]" title={c}>{c}</span> : <span className="text-slate-400 text-[11px]">—</span>; })()}
                            </td>
                          )}
                          {visibleColumns.category && (
                            <td className="px-3.5 py-3 text-xs font-semibold text-slate-600 whitespace-nowrap align-middle">
                              {inc.category || "General IT"}
                            </td>
                          )}
                          {visibleColumns.requester && (
                            <td className="px-3.5 py-3 text-xs font-semibold text-slate-700 whitespace-nowrap align-middle">
                              {inc.requester_name || "Employee"}
                            </td>
                          )}
                          {visibleColumns.createdDate && (
                            <td className="px-3.5 py-3 text-xs text-slate-600 whitespace-nowrap align-middle">
                              {formatCreatedDate(inc.created_at).fullIST}
                            </td>
                          )}
                          {hasActionable && (
                            <td className="px-3.5 py-3 text-center whitespace-nowrap align-middle" onClick={(e) => e.stopPropagation()}>
                              <div className="flex items-center justify-center gap-2">
                                {inc.status === "New" && !inc.acknowledged_at ? (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      acknowledgeTicket.mutate(inc.id);
                                    }}
                                    disabled={acknowledgeTicket.isPending}
                                    className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-600 text-emerald-700 bg-transparent hover:bg-emerald-50 px-3 py-1.5 text-xs font-extrabold transition cursor-pointer active:scale-95 disabled:opacity-50"
                                    title="Acknowledge incident and stop response SLA timer"
                                  >
                                    <CheckCircle2 className="h-3.5 w-3.5" /> Acknowledge
                                  </button>
                                ) : (!inc.assigned_to_id && !inc.assigned_to_name) ? (
                                  !isManagerOrAdmin ? (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        if (!user?.id) return;
                                        assignTicket.mutate({
                                          ticketId: inc.id,
                                          assigned_to_id: user.id,
                                          notes: `Self-assigned by ${user.full_name || user.email}`,
                                        });
                                      }}
                                      disabled={assignTicket.isPending}
                                      className="inline-flex items-center gap-1 rounded-lg border border-[#1B45A8] text-[#1B45A8] bg-transparent hover:bg-[#EEF6FD] px-3.5 py-1.5 text-xs font-extrabold transition cursor-pointer active:scale-95"
                                      title="Assign incident to self"
                                    >
                                      Assign
                                    </button>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setActiveAssignTicket({
                                          id: inc.id,
                                          number: inc.ticket_number || inc.id.substring(0, 8),
                                          title: inc.title,
                                          groupId: inc.assignment_group_id,
                                          assignedToId: inc.assigned_to_id,
                                          priority: inc.priority
                                        });
                                      }}
                                      className="inline-flex items-center gap-1 rounded-lg border border-[#1B45A8] text-[#1B45A8] bg-transparent hover:bg-[#EEF6FD] px-3.5 py-1.5 text-xs font-extrabold transition cursor-pointer active:scale-95"
                                      title="Assign ticket to a team member"
                                    >
                                      Assign...
                                    </button>
                                  )
                                ) : null}
                              </div>
                            </td>
                          )}
                        </tr>
                      ))
                    )}</>);
                })()}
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
      )}

      {/* Assignment Dialog Modal */}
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
