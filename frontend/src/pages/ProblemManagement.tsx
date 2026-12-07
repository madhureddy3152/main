import React, { useState, useMemo } from "react";
import { useNavigate, useSearchParams, useLocation, Link } from "react-router-dom";
import {
  AlertTriangle,
  PlusCircle,
  Search,
  Filter,
  RotateCcw,
  BookOpen,
  CheckCircle2,
  Clock,
  Layers,
  ChevronLeft,
  ChevronRight,
  ShieldAlert,
  Download,
  Calendar,
  X,
  GitMerge,
  FileSearch,
  Activity,
  Wrench,
  UserCheck,
  Inbox,
  Users,
  Play,
  ArrowRight,
  Archive,
} from "lucide-react";
import {
  useProblems,
  useMyProblemInvestigations,
  useTeamProblems,
  useAvailableProblems,
  type Problem,
} from "../hooks/useProblems";
import { useAssignmentGroups } from "../hooks/useAssignmentGroups";
import { useCustomers } from "../hooks/useCustomers";
import { useAuthStore } from "../store/authStore";
import { getUserTierInfo } from "../utils/roleUtils";
import { resolveTenantHref } from "../utils/tenantUtils";
import { CreateProblemModal } from "../components/problem/CreateProblemModal";
import { CreateParentProblemModal } from "../components/problem/CreateParentProblemModal";
import { MergeDuplicatesModal } from "../components/problem/MergeDuplicatesModal";
import { ProblemInvestigationRequestsView } from "../components/problem/ProblemInvestigationRequestsView";
import { api } from "../lib/api";

interface ProblemManagementProps {
  defaultView?: "all" | "closed" | "my_investigations" | "team" | "available" | "investigation" | "rca" | "resolved";
}

export function ProblemManagement({ defaultView }: ProblemManagementProps = {}) {
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const { user } = useAuthStore();
  const isMspUser = !user?.customer_id;

  const isClosedRoute = location.pathname.includes("/closed") || location.pathname.includes("/closed-problems");
  const currentView = searchParams.get("view") || (isClosedRoute ? "closed" : defaultView) || "all";

  // Filter state synced with search params
  const [searchQuery, setSearchQuery] = useState(searchParams.get("search") || "");
  const [statusFilter, setStatusFilter] = useState(searchParams.get("status") || "all");
  const [priorityFilter, setPriorityFilter] = useState(searchParams.get("priority") || "all");
  const [typeFilter, setTypeFilter] = useState(searchParams.get("type") || "all");
  const [groupFilter, setGroupFilter] = useState(searchParams.get("group") || "all");
  const [customerFilter, setCustomerFilter] = useState(searchParams.get("customer") || "all");
  const [createdFrom, setCreatedFrom] = useState(searchParams.get("from") || "");
  const [createdTo, setCreatedTo] = useState(searchParams.get("to") || "");

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [isCreateParentModalOpen, setIsCreateParentModalOpen] = useState(false);
  const [isMergeModalOpen, setIsMergeModalOpen] = useState(false);
  const [selectedProblemIds, setSelectedProblemIds] = useState<string[]>([]);
  const [isExporting, setIsExporting] = useState(false);

  // Queries
  const { data: customers = [] } = useCustomers();
  const { data: groups = [] } = useAssignmentGroups(
    customerFilter && customerFilter !== "all" && customerFilter !== "msp_internal"
      ? { customer_id: customerFilter }
      : undefined
  );

  const { data: myInvData, isLoading: isMyInvLoading, refetch: refetchMyInv } = useMyProblemInvestigations({
    page,
    page_size: pageSize,
  });

  const { data: teamData, isLoading: isTeamLoading, refetch: refetchTeam } = useTeamProblems({
    page,
    page_size: pageSize,
  });

  const { data: availableData, isLoading: isAvailableLoading, refetch: refetchAvailable } = useAvailableProblems({
    page,
    page_size: pageSize,
  });

  const effectiveStatusParam = useMemo(() => {
    if (currentView === "closed") return "Closed";
    if (statusFilter !== "all") return statusFilter;
    if (currentView === "investigation") return "investigation";
    if (currentView === "rca") return "rca";
    if (currentView === "resolved") return "resolved";
    // For default "all" view, exclude Closed so Closed Problems are in their separate module
    return "exclude_closed";
  }, [statusFilter, currentView]);

  const queryParams = useMemo(() => {
    return {
      search: searchQuery.trim() || undefined,
      status: effectiveStatusParam,
      priority: priorityFilter !== "all" ? priorityFilter : undefined,
      problem_type: typeFilter !== "all" ? typeFilter : undefined,
      assignment_group_id: groupFilter !== "all" ? groupFilter : undefined,
      customer_id: customerFilter !== "all" ? customerFilter : undefined,
      created_from: createdFrom ? new Date(createdFrom).toISOString() : undefined,
      created_to: createdTo ? new Date(createdTo + "T23:59:59").toISOString() : undefined,
      page,
      size: pageSize,
      sort_by: "created_at",
      sort_order: "desc",
    };
  }, [searchQuery, effectiveStatusParam, priorityFilter, typeFilter, groupFilter, customerFilter, createdFrom, createdTo, page, pageSize]);

  const { data, isLoading, isError, refetch } = useProblems(queryParams);

  const problems = data?.items || [];
  const displayProblems = useMemo(() => {
    if (currentView === "my_investigations" || currentView === "mine") return myInvData?.items || [];
    if (currentView === "team") return teamData?.items || [];
    if (currentView === "available") return availableData?.items || [];
    return problems;
  }, [currentView, myInvData, teamData, availableData, problems]);

  const isProblemsLoading = currentView === "my_investigations" || currentView === "mine"
    ? isMyInvLoading
    : currentView === "team"
    ? isTeamLoading
    : currentView === "available"
    ? isAvailableLoading
    : isLoading;

  const totalRecords = currentView === "my_investigations" || currentView === "mine"
    ? (myInvData?.total || 0)
    : currentView === "team"
    ? (teamData?.total || 0)
    : currentView === "available"
    ? (availableData?.total || 0)
    : (data?.total || 0);

  const totalPages = Math.max(1, Math.ceil(totalRecords / pageSize));

  const selectedProblems = useMemo(() => {
    return problems.filter((p) => selectedProblemIds.includes(p.id));
  }, [problems, selectedProblemIds]);

  const toggleRowSelection = (id: string) => {
    setSelectedProblemIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const isAllSelected = problems.length > 0 && problems.every((p) => selectedProblemIds.includes(p.id));
  const isSomeSelected = problems.some((p) => selectedProblemIds.includes(p.id));

  const handleSelectAllRows = () => {
    if (!problems || problems.length === 0) return;
    if (isAllSelected) {
      setSelectedProblemIds([]);
    } else {
      setSelectedProblemIds(problems.map((p) => p.id));
    }
  };

  const resetAllFilters = () => {
    setSearchQuery("");
    setStatusFilter("all");
    setPriorityFilter("all");
    setTypeFilter("all");
    setGroupFilter("all");
    setCustomerFilter("all");
    setCreatedFrom("");
    setCreatedTo("");
    setPage(1);
    setSearchParams(new URLSearchParams());
  };

  const isAnyFilterActive =
    searchQuery.trim() !== "" ||
    statusFilter !== "all" ||
    priorityFilter !== "all" ||
    typeFilter !== "all" ||
    groupFilter !== "all" ||
    customerFilter !== "all" ||
    createdFrom !== "" ||
    createdTo !== "";

  const handleExportCSV = async () => {
    try {
      setIsExporting(true);
      const res = await api.get("/problems/export", {
        params: {
          search: searchQuery.trim() || undefined,
          status: effectiveStatusParam,
          priority: priorityFilter !== "all" ? priorityFilter : undefined,
          problem_type: typeFilter !== "all" ? typeFilter : undefined,
          customer_id: customerFilter !== "all" ? customerFilter : undefined,
        },
        responseType: "blob",
      });
      const blob = new Blob([res.data], { type: "text/csv" });
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${currentView === "closed" ? "closed_problems" : "problems"}_export_${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.URL.revokeObjectURL(url);
    } catch (err) {
      console.error("Export failed:", err);
    } finally {
      setIsExporting(false);
    }
  };

  // Status Badge Helper
  const getStatusBadge = (status: string) => {
    switch (status) {
      case "New":
        return "bg-slate-100 text-slate-700 border-slate-300";
      case "Assess":
        return "bg-blue-50 text-blue-700 border-blue-200";
      case "RCA":
      case "In Progress":
        return "bg-indigo-50 text-indigo-700 border-indigo-200";
      case "Fix in Progress":
        return "bg-amber-50 text-amber-700 border-amber-200";
      case "Known Error":
        return "bg-amber-100 text-amber-900 border-amber-300";
      case "Resolved":
        return "bg-emerald-50 text-emerald-700 border-emerald-200";
      case "Closed":
        return "bg-slate-100 text-slate-500 border-slate-200";
      case "Cancelled":
        return "bg-rose-50 text-rose-700 border-rose-200";
      default:
        return "bg-slate-100 text-slate-700 border-slate-300";
    }
  };

  // Priority Badge Helper
  const getPriorityBadge = (priority: string) => {
    if (priority.includes("Critical") || priority.includes("1")) {
      return "bg-rose-50 text-rose-700 border-rose-200 font-bold";
    }
    if (priority.includes("High") || priority.includes("2")) {
      return "bg-orange-50 text-orange-700 border-orange-200 font-bold";
    }
    if (priority.includes("Moderate") || priority.includes("3")) {
      return "bg-amber-50 text-amber-700 border-amber-200 font-semibold";
    }
    return "bg-slate-50 text-slate-600 border-slate-200 font-medium";
  };

  const formatDate = (isoStr?: string) => {
    if (!isoStr) return "—";
    try {
      const d = new Date(isoStr);
      return d.toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
      });
    } catch {
      return isoStr;
    }
  };

  const tierInfo = useMemo(() => getUserTierInfo(user), [user]);
  const canCreateProblem = Boolean(
    tierInfo.isProblemManager ||
    tierInfo.isAdmin ||
    tierInfo.isCustomerAdmin ||
    (user?.role && ["admin", "msp_admin", "customer_admin", "super_admin", "problem_manager", "problemmanager"].includes(user.role.toLowerCase()))
  );

  return (
    <div className="flex flex-col h-full w-full space-y-3.5 pb-6">
      {/* 1. Header & Primary Action Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white p-4.5 rounded-lg border border-[#E2E8F0] shadow-2xs">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl sm:text-2xl font-black text-[#111827] tracking-tight flex items-center gap-2">
              {currentView === "closed" && <CheckCircle2 className="h-6 w-6 text-slate-600" />}
              {currentView === "my_investigations" || currentView === "mine"
                ? "My Problems"
                : currentView === "team"
                ? "Team Problems"
                : currentView === "available"
                ? "Available Problems"
                : currentView === "investigation"
                ? "In Investigation"
                : currentView === "rca"
                ? "RCA & Findings"
                : currentView === "resolved"
                ? "Resolved Problems"
                : currentView === "closed"
                ? "Closed Problems"
                : "All Problems"}
            </h1>
            <span className={`px-2.5 py-0.5 text-xs font-bold rounded-lg border ${
              currentView === "closed"
                ? "bg-slate-100 text-slate-700 border-slate-300"
                : "bg-[#EEF6FD] text-[#0B3D91] border-[#CFE3F6]"
            }`}>
              {totalRecords} Total
            </span>
          </div>
          <p className="text-xs text-[#64748B] mt-0.5">
            {currentView === "my_investigations" || currentView === "mine"
              ? "Problems where you are assigned as Primary Problem Agent or Technical Owner."
              : currentView === "team"
              ? "Problems assigned to your Problem Assignment Groups."
              : currentView === "available"
              ? "Unassigned problems awaiting assignment or pickup."
              : currentView === "investigation"
              ? "Problems currently under active assessment, investigation, and fix development."
              : currentView === "rca"
              ? "Problems requiring Root Cause Analysis submission, review, or rework."
              : currentView === "resolved"
              ? "Resolved problem records awaiting final closure verification."
              : currentView === "closed"
              ? "Archive of permanently closed and resolved problem records with root causes and closure post-mortems."
              : "Manage active reactive and proactive problems across authorized customer environments."}
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={handleExportCSV}
            disabled={isExporting || totalRecords === 0}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-[#111827] bg-white hover:bg-slate-50 border border-[#E2E8F0] rounded-lg shadow-2xs transition disabled:opacity-50 cursor-pointer"
            title="Export problem records to CSV"
          >
            <Download className="h-3.5 w-3.5 text-[#64748B]" />
            <span>{isExporting ? "Exporting..." : "Export CSV"}</span>
          </button>

          {canCreateProblem && currentView !== "closed" && (
            <button
              type="button"
              onClick={() => setIsCreateModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold text-white bg-[#1F6FEB] hover:bg-[#0B3D91] rounded-lg shadow-2xs transition cursor-pointer"
            >
              <PlusCircle className="h-4 w-4" />
              <span>Create Problem</span>
            </button>
          )}
        </div>
      </div>

      {/* 2. Filter & Search Controls Toolbar */}
      <div className="bg-white p-3.5 rounded-lg border border-[#E2E8F0] shadow-2xs space-y-3">
        <div className="flex flex-wrap items-center gap-2.5">
          {/* Search Box */}
          <div className="relative flex-1 min-w-[240px] max-w-sm">
            <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
            <input
              type="text"
              placeholder="Search by problem number, title, description, or RCA..."
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setPage(1);
              }}
              className="w-full pl-9 pr-3 py-1.5 text-xs rounded-lg border border-slate-300 focus:outline-hidden focus:ring-1 focus:ring-[#1B45A8] focus:border-[#1B45A8]"
            />
          </div>

          {/* Status Filter */}
          {currentView !== "closed" ? (
            <select
              value={statusFilter}
              onChange={(e) => {
                const val = e.target.value;
                if (val === "Closed") {
                  navigate(resolveTenantHref("/problems/closed", user));
                  return;
                }
                setStatusFilter(val);
                setPage(1);
              }}
              className="px-2.5 py-1.5 text-xs font-bold text-slate-700 border border-slate-300 rounded-lg bg-white focus:outline-hidden focus:border-[#1B45A8] cursor-pointer"
            >
              <option value="all">All Active Statuses</option>
              <option value="active">Active (Open)</option>
              <option value="New">New</option>
              <option value="Assess">Assess</option>
              <option value="RCA">Root Cause Analysis (RCA)</option>
              <option value="Fix in Progress">Fix in Progress</option>
              <option value="In Progress">In Progress</option>
              <option value="Known Error">Known Error</option>
              <option value="Resolved">Resolved</option>
              <option value="Cancelled">Cancelled</option>
              <option value="Closed">Closed (View Archive)</option>
            </select>
          ) : (
            <div className="px-3 py-1.5 text-xs font-bold text-slate-700 bg-slate-100 border border-slate-300 rounded-lg flex items-center gap-1.5 shadow-2xs">
              <CheckCircle2 className="h-3.5 w-3.5 text-slate-500" />
              <span>Status: Closed</span>
            </div>
          )}

          {/* Priority Filter */}
          <select
            value={priorityFilter}
            onChange={(e) => {
              setPriorityFilter(e.target.value);
              setPage(1);
            }}
            className="px-2.5 py-1.5 text-xs font-bold text-slate-700 border border-slate-300 rounded-lg bg-white focus:outline-hidden focus:border-[#1B45A8] cursor-pointer"
          >
            <option value="all">All Priorities</option>
            <option value="P1 - Critical">P1 - Critical</option>
            <option value="P2 - High">P2 - High</option>
            <option value="P3 - Moderate">P3 - Moderate</option>
            <option value="P4 - Low">P4 - Low</option>
          </select>

          {/* Problem Type Filter */}
          <select
            value={typeFilter}
            onChange={(e) => {
              setTypeFilter(e.target.value);
              setPage(1);
            }}
            className="px-2.5 py-1.5 text-xs font-bold text-slate-700 border border-slate-300 rounded-lg bg-white focus:outline-hidden focus:border-[#1B45A8] cursor-pointer"
          >
            <option value="all">All Types</option>
            <option value="Reactive">Reactive</option>
            <option value="Proactive">Proactive</option>
          </select>

          {/* Assignment Group Filter */}
          <select
            value={groupFilter}
            onChange={(e) => {
              setGroupFilter(e.target.value);
              setPage(1);
            }}
            className="px-2.5 py-1.5 text-xs font-bold text-slate-700 border border-slate-300 rounded-lg bg-white focus:outline-hidden focus:border-[#1B45A8] cursor-pointer max-w-[170px]"
          >
            <option value="all">All Groups</option>
            {groups.map((g: any) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>

          {/* Customer Filter (for MSP users) */}
          {isMspUser && (
            <select
              value={customerFilter}
              onChange={(e) => {
                setCustomerFilter(e.target.value);
                setGroupFilter("all");
                setPage(1);
              }}
              className="px-2.5 py-1.5 text-xs font-bold text-slate-700 border border-slate-300 rounded-lg bg-white focus:outline-hidden focus:border-[#1B45A8] cursor-pointer max-w-[160px]"
            >
              <option value="all">All Customers</option>
              <option value="msp_internal">MSP Internal</option>
              {customers.map((c: any) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          )}

          {/* Date range filters */}
          <div className="flex items-center gap-1.5 text-xs text-slate-600 bg-slate-50 border border-slate-200 px-2.5 py-1 rounded-lg">
            <Calendar className="h-3.5 w-3.5 text-slate-400 shrink-0" />
            <input
              type="date"
              value={createdFrom}
              onChange={(e) => {
                setCreatedFrom(e.target.value);
                setPage(1);
              }}
              className="bg-transparent text-xs text-slate-700 focus:outline-hidden cursor-pointer"
              title="Created From"
            />
            <span className="text-slate-400">to</span>
            <input
              type="date"
              value={createdTo}
              onChange={(e) => {
                setCreatedTo(e.target.value);
                setPage(1);
              }}
              className="bg-transparent text-xs text-slate-700 focus:outline-hidden cursor-pointer"
              title="Created To"
            />
          </div>

          {isAnyFilterActive && (
            <button
              type="button"
              onClick={resetAllFilters}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold text-rose-600 hover:text-rose-800 bg-rose-50 border border-rose-200 transition cursor-pointer"
            >
              <X className="h-3 w-3" /> Clear
            </button>
          )}
        </div>
      </div>

      {/* 3. Problems or Tasks Data Table */}
      <div className="border border-slate-300 shadow-xs rounded-lg bg-white flex-1 flex flex-col min-h-0 overflow-hidden">
          <div className="flex-1 min-h-0 overflow-x-auto overflow-y-auto">
            <table className="w-full min-w-[1200px] divide-y divide-gray-300 text-left border-collapse">
              <thead className="bg-slate-100 text-[12px] font-extrabold uppercase text-slate-600 sticky top-0 z-10 shadow-2xs">
              <tr className="border-b border-slate-200">
                <th scope="col" className="py-2.5 pl-4 pr-1 text-center w-8 align-middle">
                  <label className="inline-flex items-center justify-center p-1.5 -m-1.5 cursor-pointer rounded hover:bg-slate-200/50">
                    <input
                      type="checkbox"
                      ref={(el) => {
                        if (el) {
                          el.indeterminate = isSomeSelected && !isAllSelected;
                        }
                      }}
                      checked={isAllSelected}
                      onChange={handleSelectAllRows}
                      aria-label="Select all problems"
                      className="h-4 w-4 rounded border-slate-300 text-[#1B45A8] focus:ring-[#1B45A8] cursor-pointer"
                    />
                  </label>
                </th>
                <th scope="col" className="py-2.5 pl-2 pr-3 text-left whitespace-nowrap min-w-[130px] align-middle">
                  Problem ID
                </th>
                <th scope="col" className="px-3 py-2.5 text-left whitespace-nowrap min-w-[220px] max-w-[340px] align-middle">
                  Title
                </th>
                <th scope="col" className="px-3 py-2.5 text-center whitespace-nowrap min-w-[110px] align-middle">
                  Priority
                </th>
                <th scope="col" className="px-3 py-2.5 text-center whitespace-nowrap min-w-[110px] align-middle">
                  Status
                </th>
                <th scope="col" className="px-3 py-2.5 text-center whitespace-nowrap min-w-[120px] align-middle">
                  Work Mode
                </th>
                <th scope="col" className="px-3 py-2.5 text-center whitespace-nowrap min-w-[95px] align-middle">
                  Type
                </th>
                <th scope="col" className="px-3 py-2.5 text-left whitespace-nowrap min-w-[130px] max-w-[180px] align-middle">
                  Assignment Group
                </th>
                <th scope="col" className="px-3 py-2.5 text-left whitespace-nowrap min-w-[130px] max-w-[180px] align-middle">
                  Assigned Owner
                </th>
                <th scope="col" className="px-3 py-2.5 text-center whitespace-nowrap min-w-[90px] align-middle">
                  Incidents
                </th>
                <th scope="col" className="px-3 py-2.5 text-center whitespace-nowrap min-w-[90px] align-middle">
                  Known Error
                </th>
                {isMspUser && (
                  <th scope="col" className="px-3 py-2.5 text-left whitespace-nowrap min-w-[130px] max-w-[190px] align-middle">
                    Customer
                  </th>
                )}
                <th scope="col" className="px-3 py-2.5 text-center whitespace-nowrap min-w-[110px] align-middle">
                  Created Date
                </th>
                <th scope="col" className="px-3 py-2.5 text-center whitespace-nowrap min-w-[110px] align-middle">
                  Updated Date
                </th>
              </tr>
            </thead>

            <tbody className="divide-y divide-gray-200 bg-white text-xs">
              {isProblemsLoading && (
                <tr>
                  <td colSpan={isMspUser ? 14 : 13} className="py-12 text-center text-slate-500">
                    <div className="inline-block h-6 w-6 animate-spin rounded-full border-2 border-solid border-[#1F6FEB] border-r-transparent mb-2" />
                    <p className="font-bold text-xs">Loading problem records...</p>
                  </td>
                </tr>
              )}

              {isError && (
                <tr>
                  <td colSpan={isMspUser ? 14 : 13} className="py-12 text-center text-red-500 font-medium">
                    <ShieldAlert className="h-8 w-8 mx-auto mb-2 text-red-500" />
                    Failed to load problems. Please verify connection.
                  </td>
                </tr>
              )}

              {!isProblemsLoading && !isError && displayProblems.length === 0 && (
                <tr>
                  <td colSpan={isMspUser ? 14 : 13} className="py-12 text-center text-slate-500">
                    <AlertTriangle className="h-8 w-8 mx-auto mb-2 text-slate-300" />
                    <p className="font-bold text-slate-700">No problems found matching criteria.</p>
                    <p className="text-[11px] text-slate-400 mt-0.5">
                      {currentView === "my_investigations"
                        ? "You currently have no problems assigned to you as Primary Technical Owner."
                        : "Create a problem record or clear your active filters."}
                    </p>
                  </td>
                </tr>
              )}

              {!isProblemsLoading &&
                !isError &&
                displayProblems.map((prob) => {
                  const created = formatDate(prob.created_at);
                  const updated = formatDate(prob.updated_at || prob.created_at);
                  const isChecked = selectedProblemIds.includes(prob.id);
                  return (
                    <tr
                      key={prob.id}
                      onClick={() => navigate(resolveTenantHref(`/problems/${prob.id}`, user))}
                      className={`cursor-pointer transition-colors ${
                        isChecked ? "bg-blue-50/60 hover:bg-blue-50/80" : "hover:bg-slate-50/80"
                      }`}
                    >
                      {/* Selection Checkbox */}
                      <td
                        className="py-2.5 pl-4 pr-1 text-center w-8 align-middle"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <label className="inline-flex items-center justify-center p-1.5 -m-1.5 cursor-pointer rounded hover:bg-blue-100/60">
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => toggleRowSelection(prob.id)}
                            aria-label={`Select problem ${prob.problem_number}`}
                            className="h-4 w-4 rounded border-slate-300 text-[#1B45A8] focus:ring-[#1B45A8] cursor-pointer"
                          />
                        </label>
                      </td>

                      {/* 1. Problem ID & Relationship Badges */}
                      <td className="whitespace-nowrap py-2.5 pl-2 pr-3 font-mono font-bold text-xs text-[#1B45A8] align-middle">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span>{prob.problem_number}</span>
                          {prob.is_parent && (
                            <span
                              title={`Parent Problem with ${prob.child_problems_count || 0} child problem(s)`}
                              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9.5px] font-bold bg-[#EEF6FD] text-[#0B3D91] border border-[#CFE3F6]"
                            >
                              <Layers className="h-2.5 w-2.5" />
                              Parent ({prob.child_problems_count || 0})
                            </span>
                          )}
                          {prob.parent_number && (
                            <span
                              title={`Child of parent problem ${prob.parent_number}`}
                              className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[9.5px] font-semibold bg-blue-50 text-blue-700 border border-blue-200"
                            >
                              Child of {prob.parent_number}
                            </span>
                          )}
                          {prob.duplicate_of_number && (
                            <span
                              title={`Merged duplicate of ${prob.duplicate_of_number}`}
                              className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[9.5px] font-semibold bg-slate-100 text-slate-600 border border-slate-200"
                            >
                              Dup of {prob.duplicate_of_number}
                            </span>
                          )}
                        </div>
                      </td>

                      {/* 2. Title */}
                      <td
                        className="px-3 py-2.5 text-xs text-gray-900 font-medium align-middle min-w-[220px] max-w-[340px] whitespace-nowrap"
                        title={prob.title}
                      >
                        <div className="truncate font-bold text-slate-900 max-w-[320px]" title={prob.title}>
                          {prob.title}
                        </div>
                      </td>

                      {/* 3. Priority */}
                      <td className="px-3 py-2.5 text-center whitespace-nowrap align-middle">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-lg text-[10.5px] border ${getPriorityBadge(
                            prob.priority
                          )}`}
                        >
                          {prob.priority.replace(" - ", " ")}
                        </span>
                      </td>

                      {/* 4. Status */}
                      <td className="px-3 py-2.5 text-center whitespace-nowrap align-middle">
                        <span
                          className={`inline-flex items-center px-2.5 py-0.5 rounded-lg text-[10.5px] font-bold border ${getStatusBadge(
                            prob.status
                          )}`}
                        >
                          {prob.status}
                        </span>
                      </td>

                      {/* 4b. Work Mode */}
                      <td className="px-3 py-2.5 text-center whitespace-nowrap align-middle">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-lg text-[10px] font-bold border ${
                            prob.work_mode === "Delegated Resolution"
                              ? "bg-indigo-50 text-indigo-800 border-indigo-200"
                              : "bg-blue-50 text-[#1B45A8] border-blue-200"
                          }`}
                        >
                          {prob.work_mode === "Delegated Resolution" ? "Delegated" : "Individual"}
                        </span>
                      </td>

                      {/* 5. Problem Type */}
                      <td className="px-3 py-2.5 text-center whitespace-nowrap align-middle">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold ${
                            prob.problem_type === "Proactive"
                              ? "bg-indigo-50 text-indigo-700 border border-indigo-200"
                              : "bg-blue-50 text-blue-700 border border-blue-200"
                          }`}
                        >
                          {prob.problem_type || "Reactive"}
                        </span>
                      </td>

                      {/* 6. Assigned Group */}
                      <td className="px-3 py-2.5 text-slate-700 font-medium whitespace-nowrap truncate max-w-[180px] align-middle">
                        {prob.assignment_group_name || prob.assigned_group || "Unassigned"}
                      </td>

                      {/* 7. Assigned Owner */}
                      <td className="px-3 py-2.5 text-slate-700 font-medium whitespace-nowrap truncate max-w-[180px] align-middle">
                        {prob.assigned_to_name || "Unassigned"}
                      </td>

                      {/* 8. Incident Count */}
                      <td className="px-3 py-2.5 text-center whitespace-nowrap align-middle">
                        <span className="inline-flex items-center justify-center min-w-[22px] px-1.5 py-0.5 rounded-lg text-[11px] font-bold bg-slate-100 text-slate-700 border border-slate-200">
                          {prob.linked_incidents_count || 0}
                        </span>
                      </td>

                      {/* 8b. Known Error */}
                      <td className="px-3 py-2.5 text-center whitespace-nowrap align-middle">
                        {prob.is_known_error ? (
                          <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
                            KEDB
                          </span>
                        ) : (
                          <span className="text-slate-400 text-[11px]">—</span>
                        )}
                      </td>

                      {/* 9. Customer (MSP view) */}
                      {isMspUser && (
                        <td
                          className="px-3 py-2.5 text-slate-700 font-medium whitespace-nowrap truncate max-w-[190px] align-middle"
                          title={!prob.customer_name || prob.customer_name.toLowerCase() === "nan" ? "MSP Internal" : prob.customer_name}
                        >
                          {!prob.customer_name || prob.customer_name.toLowerCase() === "nan" ? "MSP Internal" : prob.customer_name}
                        </td>
                      )}

                      {/* 10. Created Date */}
                      <td className="px-3 py-2.5 text-center text-slate-500 whitespace-nowrap text-[11.5px] align-middle">
                        {created}
                      </td>

                      {/* 11. Updated Date */}
                      <td className="px-3 py-2.5 text-center text-slate-500 whitespace-nowrap text-[11.5px] align-middle">
                        {updated}
                      </td>
                    </tr>
                  );
                })}
            </tbody>
          </table>
        </div>

        {/* 4. Pagination Footer */}
        <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50/70 px-4 py-2 text-xs text-slate-600 shrink-0">
          <div>
            Showing{" "}
            <span className="font-bold text-slate-900">
              {totalRecords === 0 ? 0 : (page - 1) * pageSize + 1}
            </span>{" "}
            to{" "}
            <span className="font-bold text-slate-900">
              {Math.min(page * pageSize, totalRecords)}
            </span>{" "}
            of <span className="font-bold text-slate-900">{totalRecords}</span> records
          </div>

          <div className="flex items-center gap-2">
            <span className="text-[11px] text-slate-500">Rows per page:</span>
            <select
              value={pageSize}
              onChange={(e) => {
                setPageSize(Number(e.target.value));
                setPage(1);
              }}
              className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs font-bold text-slate-700 focus:outline-hidden"
            >
              <option value={10}>10</option>
              <option value={25}>25</option>
              <option value={50}>50</option>
            </select>

            <button
              type="button"
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={page <= 1}
              className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              <span>Previous</span>
            </button>

            <span className="font-bold text-slate-900 px-1">
              Page {page} of {totalPages}
            </span>

            <button
              type="button"
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              disabled={page >= totalPages}
              className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
            >
              <span>Next</span>
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* 5. Create Problem Modal */}
      <CreateProblemModal
        isOpen={isCreateModalOpen}
        onClose={() => setIsCreateModalOpen(false)}
        onSuccess={(id) => {
          navigate(resolveTenantHref(`/problems/${id}`, user));
        }}
      />

      {/* 6. Create Parent Problem Modal */}
      <CreateParentProblemModal
        isOpen={isCreateParentModalOpen}
        onClose={() => setIsCreateParentModalOpen(false)}
        selectedProblems={selectedProblems}
        onSuccess={(newParentId) => {
          setSelectedProblemIds([]);
          refetch();
          navigate(resolveTenantHref(`/problems/${newParentId}`, user));
        }}
      />

      {/* 7. Merge Duplicates Modal */}
      <MergeDuplicatesModal
        isOpen={isMergeModalOpen}
        onClose={() => setIsMergeModalOpen(false)}
        selectedProblems={selectedProblems}
        onSuccess={(survivorId) => {
          setSelectedProblemIds([]);
          refetch();
          navigate(resolveTenantHref(`/problems/${survivorId}`, user));
        }}
      />

      {/* 8. Floating Bulk Action Bar */}
      {selectedProblemIds.length > 0 && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-40 bg-slate-900 text-white px-5 py-3 rounded-xl shadow-2xl border border-slate-700 flex items-center gap-4 animate-in fade-in slide-in-from-bottom-3 duration-200">
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center justify-center h-6 min-w-[24px] px-1.5 text-xs font-bold bg-[#1B45A8] text-white rounded-lg">
              {selectedProblemIds.length}
            </span>
            <span className="text-xs font-semibold text-slate-200">
              problems selected
            </span>
          </div>

          <div className="h-4 w-px bg-slate-700" />

          <button
            type="button"
            onClick={() => setIsCreateParentModalOpen(true)}
            disabled={selectedProblemIds.length < 2}
            title={
              selectedProblemIds.length < 2
                ? "Select at least 2 problems to create a parent"
                : "Correlate selected problems under a parent problem"
            }
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-[#1B45A8] hover:bg-[#163888] text-white disabled:opacity-40 disabled:cursor-not-allowed transition"
          >
            <Layers className="h-3.5 w-3.5" />
            Create Parent Problem
          </button>

          <button
            type="button"
            onClick={() => setIsMergeModalOpen(true)}
            disabled={selectedProblemIds.length < 2}
            title={
              selectedProblemIds.length < 2
                ? "Select at least 2 problems to merge duplicates"
                : "Merge duplicate problems into a surviving record"
            }
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-amber-600 hover:bg-amber-700 text-white disabled:opacity-40 disabled:cursor-not-allowed transition"
          >
            <GitMerge className="h-3.5 w-3.5" />
            Merge Duplicates
          </button>

          <div className="h-4 w-px bg-slate-700" />

          <button
            type="button"
            onClick={() => setSelectedProblemIds([])}
            className="text-xs text-slate-400 hover:text-white font-medium transition cursor-pointer"
          >
            Deselect All
          </button>
        </div>
      )}
    </div>
  );
}
