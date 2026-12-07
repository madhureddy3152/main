import React, { useState, useMemo } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  Activity,
  Search,
  Filter,
  CheckCircle2,
  XCircle,
  Clock,
  AlertTriangle,
  User,
  ShieldCheck,
  ChevronRight,
  ExternalLink,
  Loader2,
  Check,
  X,
  FileText,
  RotateCcw,
  Sparkles,
  ArrowRight
} from "lucide-react";
import {
  useProblems,
  useReviewProblemInvestigation,
  useReviewProblemRCA,
  useInvestigationApprovalQueue,
  useRcaApprovalQueue,
  type Problem
} from "../../hooks/useProblems";
import { useCustomers } from "../../hooks/useCustomers";
import { useAssignmentGroups } from "../../hooks/useAssignmentGroups";
import { useAuthStore } from "../../store/authStore";
import { getUserTierInfo } from "../../utils/roleUtils";
import { formatISTShort } from "../../utils/dateUtils";

const RCA_TABS = [
  { id: "all", label: "All Records" },
  { id: "in_progress", label: "Under Investigation & RCA" },
  { id: "approved", label: "Root Cause Confirmed" },
  { id: "fix_in_progress", label: "Fix in Progress" },
  { id: "resolved", label: "Resolved / Closed" },
];

export function InvestigationRcaPage() {
  const navigate = useNavigate();
  const { user } = useAuthStore();
  const tierInfo = getUserTierInfo(user);
  const isProblemManager = tierInfo.isProblemManager || tierInfo.isAdmin || tierInfo.isCustomerAdmin;

  const [activeTab, setActiveTab] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [priorityFilter, setPriorityFilter] = useState("all");
  const [customerFilter, setCustomerFilter] = useState("all");
  const [groupFilter, setGroupFilter] = useState("all");
  const [page, setPage] = useState(1);
  const pageSize = 100;

  // Review modal state
  const [reviewProblem, setReviewProblem] = useState<Problem | null>(null);
  const [reviewType, setReviewType] = useState<"investigation" | "rca">("investigation");
  const [rejectionReason, setRejectionReason] = useState("");
  const [reviewComments, setReviewComments] = useState("");
  const [reviewAction, setReviewAction] = useState<"approve" | "reject">("approve");
  const [reviewError, setReviewError] = useState<string | null>(null);

  const { data: customers = [] } = useCustomers();
  const { data: assignmentGroups = [] } = useAssignmentGroups(customerFilter !== "all" ? customerFilter : undefined);

  // Fetch all problems within active scope
  const queryParams = useMemo(() => {
    return {
      search: searchQuery.trim() || undefined,
      priority: priorityFilter !== "all" ? priorityFilter : undefined,
      assignment_group_id: groupFilter !== "all" ? groupFilter : undefined,
      customer_id: customerFilter !== "all" ? customerFilter : undefined,
      page,
      size: pageSize,
      sort_by: "created_at",
      sort_order: "desc",
    };
  }, [searchQuery, priorityFilter, groupFilter, customerFilter, page, pageSize]);

  const { data, isLoading, refetch } = useProblems(queryParams);
  const problems = data?.items || [];
  const total = data?.total || 0;

  const reviewInvestigationMutation = useReviewProblemInvestigation();
  const reviewRcaMutation = useReviewProblemRCA();

  // Dedicated Queues from backend
  const { data: invQueueData, isLoading: isLoadingInv, refetch: refetchInv } = useInvestigationApprovalQueue();
  const { data: rcaQueueData, isLoading: isLoadingRca, refetch: refetchRca } = useRcaApprovalQueue();

  const invQueue = useMemo(() => {
    if (Array.isArray(invQueueData)) return invQueueData;
    return invQueueData?.items || [];
  }, [invQueueData]);

  const rcaQueue = useMemo(() => {
    if (Array.isArray(rcaQueueData)) return rcaQueueData;
    return rcaQueueData?.items || [];
  }, [rcaQueueData]);

  // Filter problems by stage tab
  const filteredProblems = useMemo(() => {
    let sourceList: Problem[] = [];

    if (activeTab === "in_progress") {
      sourceList = problems.filter((p) =>
        ["New", "Assess", "Investigation", "Under Investigation", "RCA", "In Progress"].includes(p.status)
      );
    } else if (activeTab === "approved") {
      sourceList = problems.filter((p) =>
        Boolean(p.root_cause || p.rca_title || p.rca_status === "Approved" || p.rca_approval_status === "Approved")
      );
    } else if (activeTab === "fix_in_progress") {
      sourceList = problems.filter((p) => p.status === "Fix in Progress");
    } else if (activeTab === "resolved") {
      sourceList = problems.filter((p) => ["Resolved", "Closed"].includes(p.status));
    } else {
      sourceList = problems;
    }

    // Apply toolbar filters (search, priority, customer, group) to sourceList
    return sourceList.filter((p) => {
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const matches =
          (p.problem_number || "").toLowerCase().includes(q) ||
          (p.title || "").toLowerCase().includes(q) ||
          (p.root_cause || "").toLowerCase().includes(q) ||
          (p.assigned_to_name || "").toLowerCase().includes(q);
        if (!matches) return false;
      }
      if (priorityFilter !== "all" && p.priority !== priorityFilter) return false;
      if (customerFilter !== "all" && p.customer_id !== customerFilter) return false;
      if (groupFilter !== "all" && p.assignment_group_id !== groupFilter) return false;
      return true;
    });
  }, [problems, activeTab, searchQuery, priorityFilter, customerFilter, groupFilter]);

  // Tab count calculations across all known problems
  const stats = useMemo(() => {
    let inProgressCount = 0;
    let approvedCount = 0;
    let fixCount = 0;
    let resolvedCount = 0;
    let highCritCount = 0;

    problems.forEach((p) => {
      if (["New", "Assess", "Investigation", "Under Investigation", "RCA", "In Progress"].includes(p.status)) inProgressCount++;
      if (p.root_cause || p.rca_title || p.rca_status === "Approved" || p.rca_approval_status === "Approved") approvedCount++;
      if (p.status === "Fix in Progress") fixCount++;
      if (["Resolved", "Closed"].includes(p.status)) resolvedCount++;
      if (p.priority?.includes("1") || p.priority?.includes("2") || p.priority?.includes("Critical") || p.priority?.includes("High")) highCritCount++;
    });

    return {
      inProgressCount,
      approvedCount,
      fixCount,
      resolvedCount,
      highCritCount,
    };
  }, [problems]);

  const handleOpenReview = (p: Problem, type: "investigation" | "rca") => {
    setReviewProblem(p);
    setReviewType(type);
    setReviewAction("approve");
    setRejectionReason("");
    setReviewComments("");
    setReviewError(null);
  };

  const handleSubmitReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reviewProblem) return;
    setReviewError(null);

    if (reviewAction === "reject" && !rejectionReason.trim()) {
      setReviewError(`A specific reason is mandatory when returning an ${reviewType === "investigation" ? "Investigation" : "RCA"} for rework.`);
      return;
    }

    try {
      if (reviewType === "investigation") {
        await reviewInvestigationMutation.mutateAsync({
          problemId: reviewProblem.id,
          data: {
            action: reviewAction,
            rejection_reason: reviewAction === "reject" ? rejectionReason.trim() : undefined,
            review_comments: reviewComments.trim() || undefined,
          },
        });
      } else {
        await reviewRcaMutation.mutateAsync({
          problemId: reviewProblem.id,
          data: {
            action: reviewAction,
            rejection_reason: reviewAction === "reject" ? rejectionReason.trim() : undefined,
            review_comments: reviewComments.trim() || undefined,
          },
        });
      }

      setReviewProblem(null);
      refetch();
      refetchInv();
      refetchRca();
    } catch (err: any) {
      setReviewError(err?.response?.data?.detail || "Failed to submit review action.");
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

  const getInvestigationStatusBadge = (status?: string | null) => {
    switch (status) {
      case "Approved":
        return <span className="px-2 py-0.5 rounded text-[10.5px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 inline-flex items-center gap-1"><Check className="h-3 w-3" /> Approved</span>;
      case "Pending Approval":
        return <span className="px-2 py-0.5 rounded text-[10.5px] font-bold bg-amber-50 text-amber-800 border border-amber-200 inline-flex items-center gap-1"><Clock className="h-3 w-3" /> Pending</span>;
      case "Rework Required":
        return <span className="px-2 py-0.5 rounded text-[10.5px] font-bold bg-rose-50 text-rose-700 border border-rose-200 inline-flex items-center gap-1"><X className="h-3 w-3" /> Rework</span>;
      case "Draft":
        return <span className="px-2 py-0.5 rounded text-[10.5px] font-bold bg-slate-100 text-slate-700 border border-slate-200">Draft</span>;
      default:
        return <span className="px-2 py-0.5 rounded text-[10.5px] font-medium bg-slate-50 text-slate-500 border border-slate-200">{status || "Draft"}</span>;
    }
  };

  const getRcaStatusBadge = (status?: string | null) => {
    switch (status) {
      case "Approved":
        return <span className="px-2 py-0.5 rounded text-[10.5px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 inline-flex items-center gap-1"><Check className="h-3 w-3" /> Approved</span>;
      case "Submitted for Review":
      case "Pending Approval":
        return <span className="px-2 py-0.5 rounded text-[10.5px] font-bold bg-sky-50 text-sky-800 border border-sky-200 inline-flex items-center gap-1"><Clock className="h-3 w-3" /> Pending</span>;
      case "Rejected":
      case "Rework Required":
        return <span className="px-2 py-0.5 rounded text-[10.5px] font-bold bg-rose-50 text-rose-700 border border-rose-200 inline-flex items-center gap-1"><X className="h-3 w-3" /> Rework</span>;
      case "Draft":
        return <span className="px-2 py-0.5 rounded text-[10.5px] font-bold bg-slate-100 text-slate-700 border border-slate-200">Draft</span>;
      default:
        return <span className="px-2 py-0.5 rounded text-[10.5px] font-medium bg-slate-50 text-slate-500 border border-slate-200">Not Submitted</span>;
    }
  };

  return (
    <div className="space-y-4 max-w-[1600px] mx-auto w-full">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 bg-white p-4 rounded-lg border border-[#E2E8F0] shadow-2xs">
        <div>
          <div className="flex items-center gap-2">
            <div className="p-2 bg-blue-50 text-[#1F6FEB] rounded-lg">
              <Activity className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-xl font-black text-[#111827] tracking-tight">
                Problem Investigation & RCA
              </h1>
              <p className="text-xs text-[#64748B] mt-0.5">
                Exclusively for technical investigation and Root Cause Analysis (RCA) submissions performed by assigned Problem Agents on existing problems. Review submitted investigation findings, diagnostic evidence, and root causes to approve stage progression or return for rework.
              </p>
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <Link
            to="/problems"
            className="px-3.5 py-1.5 text-xs font-bold text-[#0B3D91] bg-[#EEF6FD] hover:bg-[#CFE3F6] rounded-lg border border-[#BFDBFE] transition inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <span>All Problems</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </Link>
        </div>
      </div>

      {/* Unified Workflow Guide */}
      <div className="bg-[#EEF6FD]/60 border border-[#CFE3F6] rounded-lg p-3 text-xs shadow-2xs">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-start sm:items-center gap-3">
            <div className="p-1.5 bg-[#0B3D91] text-white rounded-md shrink-0 mt-0.5 sm:mt-0">
              <ShieldCheck className="h-4 w-4" />
            </div>
            <div className="space-y-0.5">
              <span className="font-bold text-[#0B3D91]">
                Unified Technical Investigation & Root Cause Analysis (RCA)
              </span>
              <p className="text-[11px] text-slate-600 leading-relaxed">
                Technical investigation diagnostics, checklist, and Root Cause Analysis are unified into a single streamlined workspace. Findings save directly without manager approval delays and can be progressed immediately to Fix in Progress.
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* KPI Summary Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        <div
          onClick={() => { setActiveTab("in_progress"); setPage(1); }}
          className={`bg-white p-3.5 rounded-lg border shadow-2xs cursor-pointer transition ${
            activeTab === "in_progress" ? "border-[#0B3D91] ring-2 ring-[#0B3D91]/20" : "border-[#E2E8F0] hover:border-[#0B3D91]/50"
          }`}
        >
          <p className="text-[10.5px] font-bold uppercase tracking-wider text-[#0B3D91]">Active Analysis</p>
          <p className="text-2xl font-black text-[#0B3D91] mt-1">{stats.inProgressCount}</p>
          <p className="text-[11px] text-slate-500 mt-0.5">Under Investigation & RCA</p>
        </div>
        <div
          onClick={() => { setActiveTab("approved"); setPage(1); }}
          className={`bg-white p-3.5 rounded-lg border shadow-2xs cursor-pointer transition ${
            activeTab === "approved" ? "border-emerald-400 ring-2 ring-emerald-500/20" : "border-[#E2E8F0] hover:border-emerald-300"
          }`}
        >
          <p className="text-[10.5px] font-bold uppercase tracking-wider text-emerald-800">Root Cause Confirmed</p>
          <p className="text-2xl font-black text-emerald-600 mt-1">{stats.approvedCount}</p>
          <p className="text-[11px] text-emerald-700/80 mt-0.5">Diagnosed root causes</p>
        </div>
        <div
          onClick={() => { setActiveTab("fix_in_progress"); setPage(1); }}
          className={`bg-white p-3.5 rounded-lg border shadow-2xs cursor-pointer transition ${
            activeTab === "fix_in_progress" ? "border-sky-400 ring-2 ring-sky-500/20" : "border-[#E2E8F0] hover:border-sky-300"
          }`}
        >
          <p className="text-[10.5px] font-bold uppercase tracking-wider text-sky-800">Fix in Progress</p>
          <p className="text-2xl font-black text-[#1F6FEB] mt-1">{stats.fixCount}</p>
          <p className="text-[11px] text-sky-700/80 mt-0.5">Engineering resolution</p>
        </div>
        <div
          onClick={() => { setActiveTab("all"); setPage(1); }}
          className="bg-white p-3.5 rounded-lg border border-[#E2E8F0] shadow-2xs cursor-pointer hover:border-rose-300 transition"
        >
          <p className="text-[10.5px] font-bold uppercase tracking-wider text-rose-700">High / Critical</p>
          <p className="text-2xl font-black text-rose-600 mt-1">{stats.highCritCount}</p>
          <p className="text-[11px] text-rose-600/80 mt-0.5">P1/P2 investigations</p>
        </div>
        <div
          onClick={() => { setActiveTab("all"); setPage(1); }}
          className={`bg-white p-3.5 rounded-lg border shadow-2xs cursor-pointer transition ${
            activeTab === "all" ? "border-slate-400 ring-2 ring-slate-400/20" : "border-[#E2E8F0] hover:border-slate-300"
          }`}
        >
          <p className="text-[10.5px] font-bold uppercase tracking-wider text-[#64748B]">All Problems</p>
          <p className="text-2xl font-black text-[#111827] mt-1">{total || problems.length}</p>
          <p className="text-[11px] text-slate-400 mt-0.5">Total backlog records</p>
        </div>
      </div>

      {/* RCA Stage Tabs */}
      <div className="flex items-center gap-1.5 border-b border-[#E2E8F0] bg-white px-3 py-1.5 rounded-lg shadow-2xs overflow-x-auto scrollbar-thin">
        {RCA_TABS.map((tab) => {
          let badgeCount = 0;
          if (tab.id === "in_progress") badgeCount = stats.inProgressCount;
          if (tab.id === "approved") badgeCount = stats.approvedCount;
          if (tab.id === "fix_in_progress") badgeCount = stats.fixCount;
          if (tab.id === "resolved") badgeCount = stats.resolvedCount;
          if (tab.id === "all") badgeCount = total || problems.length;

          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setActiveTab(tab.id);
                setPage(1);
              }}
              className={`px-3 py-1.5 text-xs font-bold rounded-md whitespace-nowrap transition cursor-pointer flex items-center gap-1.5 ${
                activeTab === tab.id
                  ? "bg-[#0B3D91] text-white shadow-2xs"
                  : "text-[#64748B] hover:text-[#111827] hover:bg-slate-100"
              }`}
            >
              <span>{tab.label}</span>
              {badgeCount > 0 && (
                <span className={`px-1.5 py-0.2 rounded-lg text-[10px] ${
                  activeTab === tab.id ? "bg-white/20 text-white" : "bg-slate-100 text-slate-700"
                }`}>
                  {badgeCount}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Filter Controls Toolbar */}
      <div className="bg-white p-3.5 rounded-lg border border-[#E2E8F0] shadow-2xs space-y-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative flex-1 min-w-[240px] max-w-sm">
            <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-[#64748B]" />
            <input
              type="text"
              placeholder="Search by Problem #, title, or root cause..."
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setPage(1);
              }}
              className="w-full pl-9 pr-3 py-1.5 text-xs rounded-lg border border-[#E2E8F0] bg-white text-[#111827] focus:outline-none focus:ring-2 focus:ring-[#1F6FEB]"
            />
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <select
              value={priorityFilter}
              onChange={(e) => {
                setPriorityFilter(e.target.value);
                setPage(1);
              }}
              className="py-1.5 px-2.5 text-xs rounded-lg border border-[#E2E8F0] bg-white text-[#111827] font-medium"
            >
              <option value="all">All Priorities</option>
              <option value="P1 - Critical">P1 Critical</option>
              <option value="P2 - High">P2 High</option>
              <option value="P3 - Moderate">P3 Moderate</option>
              <option value="P4 - Low">P4 Low</option>
            </select>

            <select
              value={customerFilter}
              onChange={(e) => {
                setCustomerFilter(e.target.value);
                setPage(1);
              }}
              className="py-1.5 px-2.5 text-xs rounded-lg border border-[#E2E8F0] bg-white text-[#111827] font-medium"
            >
              <option value="all">All Scopes</option>
              {customers.map((c: any) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>

            <select
              value={groupFilter}
              onChange={(e) => {
                setGroupFilter(e.target.value);
                setPage(1);
              }}
              className="py-1.5 px-2.5 text-xs rounded-lg border border-[#E2E8F0] bg-white text-[#111827] font-medium"
            >
              <option value="all">All Groups</option>
              {assignmentGroups.map((g: any) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Main Table */}
      <div className="bg-white rounded-lg border border-[#E2E8F0] shadow-2xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead className="bg-[#F8FAFC] text-[11px] font-bold text-[#64748B] uppercase border-b border-[#E2E8F0] tracking-wider">
              <tr>
                <th className="py-2.5 px-3 whitespace-nowrap">Problem ID</th>
                <th className="py-2.5 px-3 min-w-[240px]">Title & Scope</th>
                <th className="py-2.5 px-3 text-center whitespace-nowrap">Priority</th>
                <th className="py-2.5 px-3 whitespace-nowrap">Assigned Group & Engineer</th>
                <th className="py-2.5 px-3 text-center whitespace-nowrap">Lifecycle Stage</th>
                <th className="py-2.5 px-3 min-w-[220px]">Root Cause / RCA Summary</th>
                <th className="py-2.5 px-3 text-center whitespace-nowrap">Created</th>
                <th className="py-2.5 px-3 text-center whitespace-nowrap">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0]">
              {isLoading ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-[#64748B]">
                    <Loader2 className="h-6 w-6 animate-spin mx-auto text-[#1F6FEB] mb-2" />
                    Loading problem investigations...
                  </td>
                </tr>
              ) : filteredProblems.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-[#64748B]">
                    <Activity className="h-8 w-8 mx-auto text-slate-300 mb-2" />
                    <p className="font-bold text-slate-700 text-sm">
                      {activeTab === "in_progress" && "No problems under active investigation"}
                      {activeTab === "approved" && "No problems with confirmed root cause yet"}
                      {activeTab === "fix_in_progress" && "No problems currently in Fix in Progress"}
                      {activeTab === "resolved" && "No resolved or closed problems"}
                      {activeTab === "all" && "No problems found matching criteria"}
                    </p>
                    <p className="text-[11px] text-slate-400 mt-0.5 max-w-md mx-auto">
                      Open any problem to document technical investigation findings, checklist, and Root Cause Analysis in the unified Investigation & RCA workspace.
                    </p>
                    <div className="flex items-center justify-center gap-2 mt-3">
                      {activeTab !== "all" && (
                        <button
                          type="button"
                          onClick={() => { setActiveTab("all"); setPage(1); }}
                          className="px-3 py-1.5 text-xs font-bold text-[#1F6FEB] bg-blue-50 hover:bg-blue-100 rounded-lg transition cursor-pointer"
                        >
                          View All Problems ({problems.length})
                        </button>
                      )}
                      <Link
                        to="/problems"
                        className="px-3 py-1.5 text-xs font-bold text-white bg-[#0B3D91] hover:bg-[#082a66] rounded-lg transition"
                      >
                        Go to Problem Backlog
                      </Link>
                    </div>
                  </td>
                </tr>
              ) : (
                filteredProblems.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50/80 transition">
                    <td className="py-2.5 px-3 font-mono font-bold text-[#111827] whitespace-nowrap">
                      <Link
                        to={`/problems/${p.id}?tab=${p.root_cause ? "rca" : "investigation"}`}
                        className="text-[#0B3D91] hover:underline"
                      >
                        {p.problem_number}
                      </Link>
                    </td>
                    <td className="py-2.5 px-3">
                      <p className="font-bold text-[#111827] line-clamp-1">{p.title}</p>
                      <p className="text-[11px] text-[#64748B] mt-0.5">
                        Customer: <span className="font-semibold text-slate-700">{p.customer_name || "MSP Internal"}</span> • Category: <span className="font-semibold text-slate-700">{p.category || "General"}</span>
                      </p>
                    </td>
                    <td className="py-2.5 px-3 text-center whitespace-nowrap">
                      <span className={`px-2 py-0.5 rounded text-[10.5px] border ${getPriorityBadgeClass(p.priority)}`}>
                        {p.priority || "Moderate"}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <p className="font-semibold text-slate-800">{p.assignment_group_name || "Unassigned Group"}</p>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        {p.assigned_to_name ? (
                          <span className="font-medium text-slate-700">{p.assigned_to_name}</span>
                        ) : (
                          <span className="italic text-slate-400">Unassigned Engineer</span>
                        )}
                      </p>
                    </td>
                    <td className="py-2.5 px-3 text-center whitespace-nowrap">
                      <span className="px-2 py-0.5 rounded text-[10.5px] font-bold bg-[#EEF6FD] text-[#0B3D91] border border-[#BFDBFE]">
                        {p.status}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 max-w-xs text-[#64748B]">
                      {p.root_cause || p.rca_title ? (
                        <div>
                          <p className="line-clamp-1 text-[11.5px] text-emerald-800 font-bold flex items-center gap-1">
                            <Check className="w-3 h-3 text-emerald-600 inline shrink-0" />
                            {p.rca_title || "Confirmed Root Cause"}
                          </p>
                          <p className="line-clamp-1 text-[11px] text-slate-600 mt-0.5" title={p.root_cause}>
                            {p.root_cause}
                          </p>
                        </div>
                      ) : (
                        <span className="text-slate-400 italic text-[11px]">Analysis in progress...</span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-center text-[#64748B] whitespace-nowrap text-[11px]">
                      {formatISTShort(p.created_at)}
                    </td>
                    <td className="py-2.5 px-3 text-center whitespace-nowrap">
                      <div className="flex items-center justify-center gap-1.5 flex-wrap">
                        <Link
                          to={`/problems/${p.id}?tab=${p.root_cause ? "rca" : "investigation"}`}
                          className="px-2.5 py-1 text-xs font-bold text-white bg-[#0B3D91] hover:bg-[#1F6FEB] rounded shadow-2xs transition whitespace-nowrap cursor-pointer inline-flex items-center gap-1"
                        >
                          <FileText className="w-3 h-3" />
                          <span>{p.root_cause ? "View RCA" : "Investigate"}</span>
                        </Link>
                        <Link
                          to={`/problems/${p.id}`}
                          className="px-2.5 py-1 text-xs font-bold text-[#1F6FEB] hover:bg-blue-50 rounded transition"
                        >
                          Details
                        </Link>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Review Modal (Supports Investigation & RCA Approval Gates) */}
      {reviewProblem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white rounded-lg shadow-2xl border border-[#E2E8F0] w-full max-w-xl p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-[#E2E8F0] pb-3">
              <div>
                <h3 className="text-sm font-black text-[#111827]">
                  {reviewType === "investigation"
                    ? "Review Investigation — Stage 2 Mandatory Approval"
                    : "Review Root Cause Analysis — Stage 4 Mandatory Approval"}
                </h3>
                <p className="text-xs text-[#64748B] mt-0.5">
                  Problem {reviewProblem.problem_number}: {reviewProblem.title}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setReviewProblem(null)}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {reviewError && (
              <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700">
                {reviewError}
              </div>
            )}

            <div className="space-y-3 text-xs max-h-[60vh] overflow-y-auto pr-1">
              {reviewType === "investigation" ? (
                <>
                  <div>
                    <span className="font-bold text-slate-700 block mb-1">Investigation Summary</span>
                    <div className="p-2.5 bg-slate-50 rounded-lg border border-slate-200 text-slate-800 font-medium whitespace-pre-wrap">
                      {reviewProblem.investigation_summary || "No investigation summary provided."}
                    </div>
                  </div>

                  <div>
                    <span className="font-bold text-slate-700 block mb-1">Technical Findings</span>
                    <div className="p-2.5 bg-slate-50 rounded-lg border border-slate-200 text-slate-800 font-medium whitespace-pre-wrap">
                      {reviewProblem.technical_findings || "No technical findings documented."}
                    </div>
                  </div>

                  {reviewProblem.investigation_evidence && (
                    <div>
                      <span className="font-bold text-slate-700 block mb-1">Evidence & Attachments</span>
                      <div className="p-2 bg-slate-50 rounded-lg border border-slate-200 text-slate-600 font-mono text-[11px]">
                        {reviewProblem.investigation_evidence}
                      </div>
                    </div>
                  )}

                  {reviewProblem.investigation_agent_comments && (
                    <div>
                      <span className="font-bold text-slate-700 block mb-1">Agent Comments</span>
                      <div className="p-2 bg-slate-50 rounded-lg border border-slate-200 text-slate-600">
                        {reviewProblem.investigation_agent_comments}
                      </div>
                    </div>
                  )}
                </>
              ) : (
                <>
                  <div>
                    <span className="font-bold text-slate-700 block mb-1">Diagnosed Root Cause</span>
                    <div className="p-2.5 bg-slate-50 rounded-lg border border-slate-200 text-slate-800 font-medium whitespace-pre-wrap">
                      {reviewProblem.rca_title ? `${reviewProblem.rca_title}: ` : ""}
                      {reviewProblem.rca_description || reviewProblem.root_cause || "No root cause documented yet."}
                    </div>
                  </div>

                  {reviewProblem.technical_explanation && (
                    <div>
                      <span className="font-bold text-slate-700 block mb-1">Technical Explanation</span>
                      <div className="p-2.5 bg-slate-50 rounded-lg border border-slate-200 text-slate-600">
                        {reviewProblem.technical_explanation}
                      </div>
                    </div>
                  )}

                  {reviewProblem.contributing_factors && (
                    <div>
                      <span className="font-bold text-slate-700 block mb-1">Contributing Factors</span>
                      <div className="p-2 bg-slate-50 rounded-lg border border-slate-200 text-slate-600">
                        {reviewProblem.contributing_factors}
                      </div>
                    </div>
                  )}

                  {reviewProblem.permanent_fix_recommendation && (
                    <div>
                      <span className="font-bold text-slate-700 block mb-1">Permanent Fix Recommendation</span>
                      <div className="p-2 bg-slate-50 rounded-lg border border-slate-200 text-slate-600">
                        {reviewProblem.permanent_fix_recommendation}
                      </div>
                    </div>
                  )}
                </>
              )}

              <div className="space-y-1.5 pt-2 border-t border-slate-100">
                <span className="font-bold text-slate-700 block">Governance Action</span>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setReviewAction("approve")}
                    className={`py-2 px-3 text-xs font-bold rounded-lg border text-center transition cursor-pointer ${
                      reviewAction === "approve"
                        ? "bg-emerald-600 text-white border-emerald-600 shadow-2xs"
                        : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
                    }`}
                  >
                    {reviewType === "investigation" ? "Approve Investigation" : "Approve RCA"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setReviewAction("reject")}
                    className={`py-2 px-3 text-xs font-bold rounded-lg border text-center transition cursor-pointer ${
                      reviewAction === "reject"
                        ? "bg-rose-600 text-white border-rose-600 shadow-2xs"
                        : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
                    }`}
                  >
                    {reviewType === "investigation" ? "Return for Rework" : "Return for Rework"}
                  </button>
                </div>
              </div>

              {reviewAction === "reject" && (
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    Mandatory Rejection / Rework Reason <span className="text-red-500">*</span>
                  </label>
                  <textarea
                    required
                    rows={3}
                    value={rejectionReason}
                    onChange={(e) => setRejectionReason(e.target.value)}
                    placeholder={`Explain specific corrections or additional evidence required before ${reviewType === "investigation" ? "investigation approval" : "RCA sign-off"}...`}
                    className="w-full p-2.5 rounded-lg border border-slate-300 font-medium"
                  />
                </div>
              )}

              {reviewAction === "approve" && (
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    Optional Review Comments
                  </label>
                  <textarea
                    rows={2}
                    value={reviewComments}
                    onChange={(e) => setReviewComments(e.target.value)}
                    placeholder="Sign-off notes for the Problem Agent..."
                    className="w-full p-2.5 rounded-lg border border-slate-300 font-medium"
                  />
                </div>
              )}
            </div>

            <div className="flex items-center justify-between gap-2 pt-3 border-t border-[#E2E8F0]">
              <Link
                to={`/problems/${reviewProblem.id}?tab=${reviewType === "investigation" ? "investigation" : "rca"}`}
                className="text-xs font-bold text-[#1F6FEB] hover:underline flex items-center gap-1"
              >
                Open Full Problem Record <ArrowRight className="w-3.5 h-3.5" />
              </Link>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setReviewProblem(null)}
                  className="px-3.5 py-1.5 text-xs font-bold text-[#64748B] hover:bg-slate-100 rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleSubmitReview}
                  disabled={reviewInvestigationMutation.isPending || reviewRcaMutation.isPending}
                  className="px-4 py-1.5 text-xs font-bold text-white bg-[#0B3D91] hover:bg-[#1F6FEB] rounded-lg shadow-2xs cursor-pointer disabled:opacity-50"
                >
                  {reviewInvestigationMutation.isPending || reviewRcaMutation.isPending ? "Submitting..." : "Confirm Review"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default InvestigationRcaPage;
