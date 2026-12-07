import React, { useState, useMemo } from "react";
import { Link } from "react-router-dom";
import {
  ShieldCheck,
  Search,
  Filter,
  CheckCircle2,
  Clock,
  AlertTriangle,
  X,
  ExternalLink,
  Copy,
  Check,
  BookOpen,
  ArrowRight,
  Loader2,
  AlertCircle,
  FileCheck,
  RefreshCw,
  Plus,
  History,
  Ban,
  FileEdit,
  Eye,
  Undo2,
  CheckSquare,
  HelpCircle,
  Layers,
  ArrowLeftRight,
  Sparkles,
  Send,
  Info
} from "lucide-react";
import {
  useWorkarounds,
  useWorkaround,
  useCreateWorkaround,
  useUpdateWorkaround,
  useReviewWorkaroundAction,
  useRetireWorkaroundAction,
  useWorkaroundExecutions,
  useProblems,
  type ProblemWorkaround,
  type Problem
} from "../../hooks/useProblems";
import { useAuthStore } from "../../store/authStore";
import { getUserTierInfo } from "../../utils/roleUtils";
import { formatISTShort } from "../../utils/dateUtils";

const STATUS_CONFIG: Record<
  string,
  { label: string; badgeClass: string; dotClass: string }
> = {
  Draft: {
    label: "Draft",
    badgeClass: "bg-slate-100 text-slate-700 border-slate-300",
    dotClass: "bg-slate-400",
  },
  "Pending Review": {
    label: "Pending Review",
    badgeClass: "bg-amber-50 text-amber-800 border-amber-300 font-bold",
    dotClass: "bg-amber-500",
  },
  "Changes Requested": {
    label: "Changes Requested",
    badgeClass: "bg-purple-50 text-purple-800 border-purple-300 font-bold",
    dotClass: "bg-purple-500",
  },
  Rejected: {
    label: "Rejected",
    badgeClass: "bg-rose-50 text-rose-800 border-rose-300",
    dotClass: "bg-rose-500",
  },
  Approved: {
    label: "Approved",
    badgeClass: "bg-sky-50 text-sky-800 border-sky-300 font-bold",
    dotClass: "bg-sky-500",
  },
  Published: {
    label: "Published",
    badgeClass: "bg-emerald-50 text-emerald-800 border-emerald-300 font-bold",
    dotClass: "bg-emerald-500",
  },
  Retired: {
    label: "Retired",
    badgeClass: "bg-gray-100 text-gray-600 border-gray-300",
    dotClass: "bg-gray-400",
  },
};

const TABS = [
  { id: "all", label: "All Workarounds", key: "all" },
  { id: "pending", label: "Pending Review", key: "pending" },
  { id: "published", label: "Published", key: "published" },
  { id: "draft", label: "Draft", key: "draft" },
  { id: "changes_requested", label: "Changes Requested", key: "changes_requested" },
  { id: "rejected", label: "Rejected", key: "rejected" },
  { id: "retired", label: "Retired", key: "retired" },
] as const;

export function WorkaroundManagementPage() {
  const user = useAuthStore((s) => s.user);
  const tierInfo = getUserTierInfo(user);
  const isProblemManager =
    tierInfo.isProblemManager ||
    tierInfo.isAdmin ||
    user?.role === "problem_manager" ||
    user?.role === "admin" ||
    user?.role === "msp_admin";

  const [activeTab, setActiveTab] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [page, setPage] = useState(1);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Modals state
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [editingWorkaround, setEditingWorkaround] = useState<ProblemWorkaround | null>(null);
  const [reviewingWorkaround, setReviewingWorkaround] = useState<ProblemWorkaround | null>(null);
  const [viewingWorkaround, setViewingWorkaround] = useState<ProblemWorkaround | null>(null);
  const [retiringWorkaround, setRetiringWorkaround] = useState<ProblemWorkaround | null>(null);
  const [historyWorkaround, setHistoryWorkaround] = useState<ProblemWorkaround | null>(null);

  // Review modal form state
  const [reviewAction, setReviewAction] = useState<"approve" | "publish" | "request_changes" | "reject">("approve");
  const [reviewComments, setReviewComments] = useState("");
  const [rejectionReason, setRejectionReason] = useState("");
  const [changesRequestedComments, setChangesRequestedComments] = useState("");
  const [publishToKedb, setPublishToKedb] = useState(true);
  const [reviewError, setReviewError] = useState<string | null>(null);

  // Retire modal state
  const [retirementReason, setRetirementReason] = useState("");
  const [retireError, setRetireError] = useState<string | null>(null);

  // Data fetching
  const { data, isLoading, refetch, isRefetching } = useWorkarounds({
    tab: activeTab !== "all" ? activeTab : undefined,
    status: statusFilter || undefined,
    search: searchQuery || undefined,
    page,
    size: 50,
  });

  const { data: problemsData } = useProblems({ page: 1, size: 100 });
  const activeProblems = useMemo(() => {
    if (!problemsData) return [];
    const items = Array.isArray(problemsData) ? problemsData : problemsData.items || [];
    return items.filter((p: Problem) => !["Closed", "Cancelled"].includes(p.status));
  }, [problemsData]);

  // Mutations
  const createMutation = useCreateWorkaround();
  const updateMutation = useUpdateWorkaround();
  const reviewMutation = useReviewWorkaroundAction();
  const retireMutation = useRetireWorkaroundAction();

  // Handle Review Submission
  const handleReviewSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reviewingWorkaround) return;
    setReviewError(null);

    if (reviewAction === "reject" && !rejectionReason.trim()) {
      setReviewError("Rejection reason is mandatory.");
      return;
    }
    if (reviewAction === "request_changes" && !changesRequestedComments.trim()) {
      setReviewError("Change request comments are mandatory.");
      return;
    }

    try {
      await reviewMutation.mutateAsync({
        workaroundId: reviewingWorkaround.id,
        data: {
          action: reviewAction,
          review_comments: reviewComments.trim() || undefined,
          rejection_reason: reviewAction === "reject" ? rejectionReason.trim() : undefined,
          changes_requested_comments: reviewAction === "request_changes" ? changesRequestedComments.trim() : undefined,
          publish_to_kedb: publishToKedb,
        },
      });
      setReviewingWorkaround(null);
      setReviewComments("");
      setRejectionReason("");
      setChangesRequestedComments("");
      refetch();
    } catch (err: any) {
      setReviewError(err?.response?.data?.detail || "Failed to submit review.");
    }
  };

  // Handle Retire Submission
  const handleRetireSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!retiringWorkaround) return;
    setRetireError(null);

    if (!retirementReason.trim()) {
      setRetireError("Retirement reason is mandatory.");
      return;
    }

    try {
      await retireMutation.mutateAsync({
        workaroundId: retiringWorkaround.id,
        data: { retirement_reason: retirementReason.trim() },
      });
      setRetiringWorkaround(null);
      setRetirementReason("");
      refetch();
    } catch (err: any) {
      setRetireError(err?.response?.data?.detail || "Failed to retire workaround.");
    }
  };

  const handleCopyInstructions = (w: ProblemWorkaround) => {
    navigator.clipboard.writeText(w.instructions || "");
    setCopiedId(w.id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const counts = data?.counts || {
    all: 0,
    pending: 0,
    published: 0,
    draft: 0,
    changes_requested: 0,
    rejected: 0,
    retired: 0,
  };

  return (
    <div className="flex flex-col h-full w-full space-y-4 pb-6">
      {/* 1. Header & Primary Action Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-4 bg-white p-4.5 rounded-xl border border-slate-200/90 shadow-2xs">
        <div className="flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-blue-500/10 via-indigo-500/10 to-blue-600/20 border border-blue-200/80 flex items-center justify-center shadow-2xs shrink-0">
            <ShieldCheck className="w-6 h-6 text-[#0B3D91]" />
          </div>
          <div>
            <div className="flex items-center gap-2.5 flex-wrap">
              <h1 className="text-lg font-black text-slate-900 tracking-tight">
                Workaround Management
              </h1>
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg text-[11px] font-bold bg-blue-50 text-[#0B3D91] border border-blue-200/70">
                <BookOpen className="w-3 h-3 text-[#0B3D91]" />
                <span>KEDB Catalog</span>
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Standardized repository of verified interim resolutions, bypass procedures, and incident recovery workarounds.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => refetch()}
            disabled={isRefetching}
            className="p-2 text-slate-600 hover:text-slate-900 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 shadow-2xs transition cursor-pointer flex items-center justify-center"
            title="Refresh list"
          >
            <RefreshCw className={`w-4 h-4 ${isRefetching ? "animate-spin text-[#0B3D91]" : ""}`} />
          </button>

          <button
            type="button"
            onClick={() => {
              setEditingWorkaround(null);
              setIsCreateModalOpen(true);
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-[#0B3D91] hover:bg-[#1F6FEB] rounded-lg shadow-2xs transition cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Create Workaround</span>
          </button>
        </div>
      </div>

      {/* 2. Interactive KPI Stats Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3.5">
        {/* Total */}
        <div
          onClick={() => {
            setActiveTab("all");
            setPage(1);
          }}
          className={`bg-white p-4 rounded-xl border transition-all cursor-pointer shadow-2xs hover:shadow-xs ${
            activeTab === "all"
              ? "border-[#0B3D91] ring-2 ring-[#0B3D91]/15 bg-blue-50/10"
              : "border-slate-200/90 hover:border-slate-300"
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Total Catalog</span>
            <div className="w-7 h-7 rounded-lg bg-slate-100 flex items-center justify-center text-slate-600">
              <Layers className="w-3.5 h-3.5" />
            </div>
          </div>
          <div className="text-2xl font-black text-slate-900 mt-1">{counts.all}</div>
          <div className="text-[11px] text-slate-500 mt-0.5 font-medium">Documented across problems</div>
        </div>

        {/* Pending Review */}
        <div
          onClick={() => {
            setActiveTab("pending");
            setPage(1);
          }}
          className={`bg-white p-4 rounded-xl border transition-all cursor-pointer shadow-2xs hover:shadow-xs ${
            activeTab === "pending"
              ? "border-amber-400 ring-2 ring-amber-400/20 bg-amber-50/30"
              : "border-amber-200/80 bg-amber-50/15 hover:border-amber-300"
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-amber-800 uppercase tracking-wider">Pending Review</span>
            <div className="flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse" />
              <div className="w-7 h-7 rounded-lg bg-amber-100 flex items-center justify-center text-amber-700">
                <Clock className="w-3.5 h-3.5" />
              </div>
            </div>
          </div>
          <div className="text-2xl font-black text-amber-900 mt-1">{counts.pending}</div>
          <div className="text-[11px] text-amber-700 mt-0.5 font-medium">Awaiting Manager decision</div>
        </div>

        {/* Published */}
        <div
          onClick={() => {
            setActiveTab("published");
            setPage(1);
          }}
          className={`bg-white p-4 rounded-xl border transition-all cursor-pointer shadow-2xs hover:shadow-xs ${
            activeTab === "published"
              ? "border-emerald-500 ring-2 ring-emerald-500/20 bg-emerald-50/30"
              : "border-emerald-200/80 bg-emerald-50/15 hover:border-emerald-300"
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-emerald-800 uppercase tracking-wider">Published</span>
            <div className="w-7 h-7 rounded-lg bg-emerald-100 flex items-center justify-center text-emerald-700">
              <CheckCircle2 className="w-3.5 h-3.5" />
            </div>
          </div>
          <div className="text-2xl font-black text-emerald-900 mt-1">{counts.published}</div>
          <div className="text-[11px] text-emerald-700 mt-0.5 font-medium">Available for Incidents</div>
        </div>

        {/* Changes Requested */}
        <div
          onClick={() => {
            setActiveTab("changes_requested");
            setPage(1);
          }}
          className={`bg-white p-4 rounded-xl border transition-all cursor-pointer shadow-2xs hover:shadow-xs ${
            activeTab === "changes_requested"
              ? "border-purple-400 ring-2 ring-purple-400/20 bg-purple-50/30"
              : "border-purple-200/80 bg-purple-50/15 hover:border-purple-300"
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-purple-800 uppercase tracking-wider">Changes Requested</span>
            <div className="w-7 h-7 rounded-lg bg-purple-100 flex items-center justify-center text-purple-700">
              <AlertTriangle className="w-3.5 h-3.5" />
            </div>
          </div>
          <div className="text-2xl font-black text-purple-900 mt-1">{counts.changes_requested}</div>
          <div className="text-[11px] text-purple-700 mt-0.5 font-medium">Returned for agent revision</div>
        </div>

        {/* Draft & Retired */}
        <div
          onClick={() => {
            setActiveTab("draft");
            setPage(1);
          }}
          className={`bg-white p-4 rounded-xl border transition-all cursor-pointer shadow-2xs hover:shadow-xs ${
            ["draft", "retired"].includes(activeTab)
              ? "border-slate-500 ring-2 ring-slate-400/20 bg-slate-50"
              : "border-slate-200/90 hover:border-slate-300"
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Draft & Retired</span>
            <div className="w-7 h-7 rounded-lg bg-slate-100 flex items-center justify-center text-slate-600">
              <FileEdit className="w-3.5 h-3.5" />
            </div>
          </div>
          <div className="text-2xl font-black text-slate-800 mt-1">{counts.draft + counts.retired}</div>
          <div className="text-[11px] text-slate-500 mt-0.5 font-medium flex items-center gap-1.5">
            <span className="inline-block px-1.5 py-0.2 rounded bg-slate-100 text-slate-700 font-semibold">{counts.draft} Draft</span>
            <span>•</span>
            <span className="inline-block px-1.5 py-0.2 rounded bg-slate-100 text-slate-700 font-semibold">{counts.retired} Retired</span>
          </div>
        </div>
      </div>

      {/* 3. Status Tabs Navigation */}
      <div className="bg-white p-1.5 rounded-xl border border-slate-200/80 shadow-2xs flex items-center gap-1 overflow-x-auto scrollbar-thin">
        {TABS.map((tab) => {
          const isActive = activeTab === tab.id;
          const count = (counts as any)[tab.key] || 0;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setActiveTab(tab.id);
                setPage(1);
              }}
              className={`shrink-0 whitespace-nowrap flex items-center gap-2 px-3.5 py-1.5 text-xs font-bold rounded-lg transition-all cursor-pointer ${
                isActive
                  ? "bg-[#0B3D91] text-white shadow-2xs"
                  : "text-slate-600 hover:text-slate-900 hover:bg-slate-100/70"
              }`}
            >
              <span>{tab.label}</span>
              <span
                className={`px-1.5 py-0.2 rounded-lg text-[10.5px] font-mono transition-colors ${
                  isActive
                    ? "bg-white/20 text-white font-bold"
                    : "bg-slate-100 text-slate-600"
                }`}
              >
                {count}
              </span>
            </button>
          );
        })}
      </div>

      {/* 4. Filter and Search Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white p-3 rounded-xl border border-slate-200/80 shadow-2xs">
        <div className="relative flex-1 min-w-[280px] max-w-lg">
          <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setPage(1);
            }}
            placeholder="Search by WRK ID, PRB ID, title, or instructions..."
            className="w-full pl-9 pr-8 py-1.5 text-xs rounded-lg border border-slate-300 bg-white font-medium text-slate-800 placeholder-slate-400 focus:outline-hidden focus:border-[#0B3D91] focus:ring-1 focus:ring-[#0B3D91]"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery("")}
              className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <div className="text-xs text-slate-500 font-medium mr-1 hidden sm:inline">
            Showing <span className="font-bold text-slate-800">{data?.items?.length || 0}</span> workarounds
          </div>

          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            className="px-2.5 py-1.5 text-xs font-semibold border border-slate-300 rounded-lg bg-white text-slate-700 focus:outline-hidden focus:border-[#0B3D91] cursor-pointer"
          >
            <option value="">All Statuses</option>
            <option value="Draft">Draft</option>
            <option value="Pending Review">Pending Review</option>
            <option value="Changes Requested">Changes Requested</option>
            <option value="Rejected">Rejected</option>
            <option value="Approved">Approved</option>
            <option value="Published">Published</option>
            <option value="Retired">Retired</option>
          </select>

          {(searchQuery || statusFilter) && (
            <button
              type="button"
              onClick={() => {
                setSearchQuery("");
                setStatusFilter("");
                setPage(1);
              }}
              className="px-2.5 py-1.5 text-xs font-bold text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-lg transition cursor-pointer"
            >
              Clear filters
            </button>
          )}
        </div>
      </div>

      {/* 5. Main Table & Empty State */}
      <div className="bg-white rounded-xl border border-slate-200/90 shadow-2xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50/90 text-slate-700 border-b border-slate-200 text-[11px] font-bold uppercase tracking-wider">
              <tr>
                <th className="py-3 px-3.5 whitespace-nowrap">WRK ID</th>
                <th className="py-3 px-3.5 whitespace-nowrap">Linked PRB ID</th>
                <th className="py-3 px-3.5">Workaround Title & Scope</th>
                <th className="py-3 px-3.5 min-w-[200px]">Instructions Preview</th>
                <th className="py-3 px-3.5 text-center whitespace-nowrap">Status</th>
                <th className="py-3 px-3.5 whitespace-nowrap">Submitted</th>
                <th className="py-3 px-3.5">Approval Details</th>
                <th className="py-3 px-3.5 text-right whitespace-nowrap">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {isLoading ? (
                <tr>
                  <td colSpan={8} className="py-16 text-center text-slate-500">
                    <Loader2 className="w-7 h-7 animate-spin mx-auto text-[#0B3D91] mb-2.5" />
                    <p className="font-bold text-slate-700 text-sm">Loading workaround catalog...</p>
                    <p className="text-xs text-slate-400 mt-0.5">Fetching standardized resolutions and KEDB records</p>
                  </td>
                </tr>
              ) : !data || data.items.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-14 px-4">
                    <div className="max-w-md mx-auto text-center">
                      <div className="w-14 h-14 rounded-2xl bg-blue-50 border border-blue-100 flex items-center justify-center mx-auto mb-3.5 shadow-2xs">
                        <ShieldCheck className="w-7 h-7 text-[#0B3D91]" />
                      </div>
                      <h3 className="text-base font-black text-slate-800">
                        No Workarounds Documented
                      </h3>
                      <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                        There are no workarounds matching your criteria. Document an interim resolution or bypass procedure for active problems to speed up incident recovery.
                      </p>

                      <div className="flex items-center justify-center gap-2.5 mt-5">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingWorkaround(null);
                            setIsCreateModalOpen(true);
                          }}
                          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-[#0B3D91] hover:bg-[#1F6FEB] rounded-lg shadow-2xs transition cursor-pointer"
                        >
                          <Plus className="w-4 h-4" />
                          <span>Create Workaround</span>
                        </button>

                        {(searchQuery || statusFilter || activeTab !== "all") && (
                          <button
                            type="button"
                            onClick={() => {
                              setSearchQuery("");
                              setStatusFilter("");
                              setActiveTab("all");
                              setPage(1);
                            }}
                            className="px-3.5 py-2 text-xs font-bold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition cursor-pointer"
                          >
                            Reset all filters
                          </button>
                        )}
                      </div>

                      {/* Informational Guidance Cards */}
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 mt-8 text-left border-t border-slate-100 pt-6">
                        <div className="p-3 rounded-lg bg-slate-50 border border-slate-100">
                          <div className="text-[11px] font-bold text-slate-800 flex items-center gap-1.5">
                            <Sparkles className="w-3.5 h-3.5 text-[#0B3D91]" />
                            <span>Instant Recovery</span>
                          </div>
                          <p className="text-[10.5px] text-slate-500 mt-1 leading-tight">
                            Published workarounds can be applied directly to active incidents by Service Desk agents.
                          </p>
                        </div>

                        <div className="p-3 rounded-lg bg-slate-50 border border-slate-100">
                          <div className="text-[11px] font-bold text-slate-800 flex items-center gap-1.5">
                            <FileCheck className="w-3.5 h-3.5 text-emerald-600" />
                            <span>Governance</span>
                          </div>
                          <p className="text-[10.5px] text-slate-500 mt-1 leading-tight">
                            Requires review and sign-off by a Problem Manager before publication to KEDB.
                          </p>
                        </div>

                        <div className="p-3 rounded-lg bg-slate-50 border border-slate-100">
                          <div className="text-[11px] font-bold text-slate-800 flex items-center gap-1.5">
                            <History className="w-3.5 h-3.5 text-purple-600" />
                            <span>Audit & Usage</span>
                          </div>
                          <p className="text-[10.5px] text-slate-500 mt-1 leading-tight">
                            Tracks execution logs and incident links to monitor workaround effectiveness.
                          </p>
                        </div>
                      </div>
                    </div>
                  </td>
                </tr>
              ) : (
                data.items.map((w) => {
                  const cfg = STATUS_CONFIG[w.status] || STATUS_CONFIG.Draft;
                  const isAwaitingReview = w.status === "Pending Review";

                  return (
                    <tr key={w.id} className="hover:bg-slate-50/80 transition">
                      {/* WRK ID */}
                      <td className="py-2.5 px-3 font-mono font-bold whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => setViewingWorkaround(w)}
                          className="text-[#0B3D91] hover:underline font-extrabold cursor-pointer"
                        >
                          {w.workaround_number}
                        </button>
                        {w.kedb_number && (
                          <div className="text-[10px] text-emerald-700 font-mono flex items-center gap-0.5 mt-0.5">
                            <BookOpen className="w-2.5 h-2.5" />
                            <span>{w.kedb_number}</span>
                          </div>
                        )}
                      </td>

                      {/* Linked PRB ID */}
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <Link
                          to={`/problems/${w.problem_id}`}
                          className="font-mono font-bold text-[#1F6FEB] hover:underline inline-flex items-center gap-1"
                        >
                          <span>{w.problem_number || "PRB"}</span>
                          <ExternalLink className="w-3 h-3 text-slate-400" />
                        </Link>
                        {w.problem_title && (
                          <p className="text-[10.5px] text-slate-500 truncate max-w-[140px]" title={w.problem_title}>
                            {w.problem_title}
                          </p>
                        )}
                      </td>

                      {/* Workaround Title & Scope */}
                      <td className="py-2.5 px-3 max-w-xs">
                        <p className="font-bold text-slate-900 line-clamp-1">{w.title}</p>
                        <p className="text-[11px] text-slate-500 mt-0.5 flex items-center gap-1.5">
                          <span>{w.category || "General"}</span>
                          {w.customer_name && <span>• {w.customer_name}</span>}
                        </p>
                      </td>

                      {/* Instructions Preview */}
                      <td className="py-2.5 px-3">
                        <p className="text-slate-600 line-clamp-2 text-[11.5px] font-mono leading-tight bg-slate-50 p-1.5 rounded border border-slate-100">
                          {w.instructions}
                        </p>
                        <div className="flex items-center gap-1.5 mt-1">
                          {w.prerequisites && (
                            <span className="text-[9.5px] px-1 py-0.2 rounded bg-amber-100/70 text-amber-800 font-medium">
                              Prereqs
                            </span>
                          )}
                          {w.impact && (
                            <span className="text-[9.5px] px-1 py-0.2 rounded bg-rose-100/70 text-rose-800 font-medium">
                              Impact
                            </span>
                          )}
                          {w.rollback_steps && (
                            <span className="text-[9.5px] px-1 py-0.2 rounded bg-purple-100/70 text-purple-800 font-medium">
                              Rollback
                            </span>
                          )}
                        </div>
                      </td>

                      {/* Status */}
                      <td className="py-2.5 px-3 text-center whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10.5px] border ${cfg.badgeClass}`}
                        >
                          <span className={`w-1.5 h-1.5 rounded-full ${cfg.dotClass}`} />
                          <span>{w.status}</span>
                        </span>
                      </td>

                      {/* Submitted Date & Submitter */}
                      <td className="py-2.5 px-3 whitespace-nowrap text-[11px] text-slate-600">
                        <div>{w.submitted_at ? formatISTShort(w.submitted_at) : (w.created_at ? formatISTShort(w.created_at) : "—")}</div>
                        <div className="text-slate-400 text-[10px] mt-0.5">{w.submitted_by_name || "Agent"}</div>
                      </td>

                      {/* Approval Details */}
                      <td className="py-2.5 px-3 max-w-xs text-[11px]">
                        {w.status === "Published" || w.status === "Approved" ? (
                          <div className="text-emerald-800">
                            <span className="font-semibold">Approved by:</span> {w.approved_by_name || "Problem Manager"}
                            {w.approved_at && (
                              <div className="text-[10px] text-slate-500">{formatISTShort(w.approved_at)}</div>
                            )}
                          </div>
                        ) : w.status === "Pending Review" ? (
                          <div className="text-amber-700 font-medium flex items-center gap-1">
                            <Clock className="w-3 h-3 shrink-0" />
                            <span>Awaiting Manager Review</span>
                          </div>
                        ) : w.status === "Changes Requested" ? (
                          <div className="text-purple-700 font-medium">
                            <span className="font-bold">Requested:</span> {w.changes_requested_comments || "Review comments"}
                          </div>
                        ) : w.status === "Rejected" ? (
                          <div className="text-rose-700 font-medium">
                            <span className="font-bold">Reason:</span> {w.rejection_reason || "Rejected"}
                          </div>
                        ) : w.status === "Retired" ? (
                          <div className="text-slate-500 font-medium">
                            <span className="font-bold">Retired:</span> {w.retirement_reason || "Permanent fix deployed"}
                          </div>
                        ) : (
                          <div className="text-slate-400 italic">Work in progress draft</div>
                        )}
                      </td>

                      {/* Actions */}
                      <td className="py-2.5 px-3 text-right whitespace-nowrap">
                        <div className="flex items-center justify-end gap-1.5">
                          {/* Manager Review only for records awaiting review */}
                          {isAwaitingReview && isProblemManager && (
                            <button
                              type="button"
                              onClick={() => {
                                setReviewingWorkaround(w);
                                setReviewAction("approve");
                                setReviewComments("");
                                setRejectionReason("");
                                setChangesRequestedComments("");
                                setPublishToKedb(true);
                                setReviewError(null);
                              }}
                              className="px-2.5 py-1 text-xs font-bold text-white bg-[#0B3D91] hover:bg-[#1F6FEB] rounded shadow-2xs transition cursor-pointer inline-flex items-center gap-1"
                            >
                              <FileCheck className="w-3 h-3" />
                              <span>Review</span>
                            </button>
                          )}

                          {/* Published records actions: View, Edit, Retire, Usage History */}
                          {w.status === "Published" && (
                            <>
                              <button
                                type="button"
                                onClick={() => setViewingWorkaround(w)}
                                className="px-2 py-1 text-xs font-bold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded shadow-2xs transition cursor-pointer inline-flex items-center gap-1"
                                title="View full details"
                              >
                                <Eye className="w-3 h-3" />
                                <span>View</span>
                              </button>

                              <button
                                type="button"
                                onClick={() => setHistoryWorkaround(w)}
                                className="px-2 py-1 text-xs font-bold text-[#0B3D91] bg-blue-50 border border-blue-200 hover:bg-blue-100 rounded shadow-2xs transition cursor-pointer inline-flex items-center gap-1"
                                title="View incident usage history"
                              >
                                <History className="w-3 h-3" />
                                <span>Usage ({w.usage_count || 0})</span>
                              </button>

                              {isProblemManager && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setRetiringWorkaround(w);
                                    setRetirementReason("");
                                    setRetireError(null);
                                  }}
                                  className="px-2 py-1 text-xs font-bold text-rose-700 bg-white border border-rose-200 hover:bg-rose-50 rounded shadow-2xs transition cursor-pointer inline-flex items-center gap-1"
                                  title="Retire this workaround"
                                >
                                  <Ban className="w-3 h-3" />
                                  <span>Retire</span>
                                </button>
                              )}
                            </>
                          )}

                          {/* Draft & Changes Requested actions */}
                          {["Draft", "Changes Requested"].includes(w.status) && (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingWorkaround(w);
                                setIsCreateModalOpen(true);
                              }}
                              className="px-2.5 py-1 text-xs font-bold text-white bg-[#0B3D91] hover:bg-[#1F6FEB] rounded shadow-2xs transition cursor-pointer inline-flex items-center gap-1"
                            >
                              <FileEdit className="w-3 h-3" />
                              <span>Edit & Submit</span>
                            </button>
                          )}

                          {/* Rejected actions */}
                          {w.status === "Rejected" && (
                            <button
                              type="button"
                              onClick={() => setViewingWorkaround(w)}
                              className="px-2 py-1 text-xs font-bold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded shadow-2xs transition cursor-pointer"
                            >
                              <span>View Reason</span>
                            </button>
                          )}

                          {/* Retired actions */}
                          {w.status === "Retired" && (
                            <>
                              <button
                                type="button"
                                onClick={() => setViewingWorkaround(w)}
                                className="px-2 py-1 text-xs font-bold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded shadow-2xs transition cursor-pointer"
                              >
                                <span>View</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => setHistoryWorkaround(w)}
                                className="px-2 py-1 text-xs font-bold text-slate-600 bg-slate-100 hover:bg-slate-200 rounded transition cursor-pointer"
                              >
                                <span>Usage ({w.usage_count || 0})</span>
                              </button>
                            </>
                          )}

                          {/* Copy button */}
                          <button
                            type="button"
                            onClick={() => handleCopyInstructions(w)}
                            className="p-1 text-slate-400 hover:text-slate-600 rounded transition cursor-pointer"
                            title="Copy instructions"
                          >
                            {copiedId === w.id ? (
                              <Check className="w-3.5 h-3.5 text-emerald-600" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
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
      </div>

      {/* ── CREATE / EDIT WORKAROUND MODAL ── */}
      {isCreateModalOpen && (
        <CreateEditWorkaroundModal
          isOpen={isCreateModalOpen}
          onClose={() => {
            setIsCreateModalOpen(false);
            setEditingWorkaround(null);
          }}
          activeProblems={activeProblems}
          initialData={editingWorkaround}
          onSuccess={() => {
            setIsCreateModalOpen(false);
            setEditingWorkaround(null);
            refetch();
          }}
        />
      )}

      {/* ── MANAGER REVIEW MODAL ── */}
      {reviewingWorkaround && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="relative w-full max-w-2xl bg-white rounded-xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[90vh]">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 bg-slate-50">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-[#0B3D91] text-white flex items-center justify-center font-bold">
                  <FileCheck className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    Manager Review: {reviewingWorkaround.workaround_number}
                  </h3>
                  <p className="text-xs text-slate-500">
                    Linked Problem: <span className="font-mono font-bold text-[#0B3D91]">{reviewingWorkaround.problem_number}</span> • {reviewingWorkaround.title}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setReviewingWorkaround(null)}
                className="text-slate-400 hover:text-slate-600 p-1.5 rounded-lg hover:bg-slate-100 transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleReviewSubmit} className="flex-1 overflow-y-auto p-6 space-y-4 text-xs">
              {reviewError && (
                <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg font-medium text-rose-700 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
                  <span>{reviewError}</span>
                </div>
              )}

              {/* Workaround Summary Card */}
              <div className="p-3.5 bg-slate-50 rounded-lg border border-slate-200 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-700">Submitted Instructions:</span>
                  <span className="text-[11px] text-slate-500 font-mono">By {reviewingWorkaround.submitted_by_name || "Agent"}</span>
                </div>
                <div className="p-2.5 bg-white rounded border border-slate-200 font-mono text-[11px] text-slate-800 whitespace-pre-wrap max-h-36 overflow-y-auto">
                  {reviewingWorkaround.instructions}
                </div>
                {reviewingWorkaround.prerequisites && (
                  <p className="text-slate-600">
                    <span className="font-bold">Prerequisites:</span> {reviewingWorkaround.prerequisites}
                  </p>
                )}
                {reviewingWorkaround.impact && (
                  <p className="text-slate-600">
                    <span className="font-bold">Impact / Risks:</span> {reviewingWorkaround.impact}
                  </p>
                )}
                {reviewingWorkaround.rollback_steps && (
                  <p className="text-slate-600">
                    <span className="font-bold">Rollback Steps:</span> {reviewingWorkaround.rollback_steps}
                  </p>
                )}
              </div>

              {/* Decision Action Selector */}
              <div>
                <label className="block font-bold text-slate-800 mb-1.5">Review Decision <span className="text-red-500">*</span></label>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                  {[
                    { id: "approve", label: "Approve", desc: "Mark approved internally", color: "border-sky-300 text-sky-900 bg-sky-50" },
                    { id: "publish", label: "Publish", desc: "Available for Incidents", color: "border-emerald-300 text-emerald-900 bg-emerald-50" },
                    { id: "request_changes", label: "Request Changes", desc: "Return to Agent", color: "border-purple-300 text-purple-900 bg-purple-50" },
                    { id: "reject", label: "Reject", desc: "Decline workaround", color: "border-rose-300 text-rose-900 bg-rose-50" },
                  ].map((act) => {
                    const isSelected = reviewAction === act.id;
                    return (
                      <button
                        key={act.id}
                        type="button"
                        onClick={() => setReviewAction(act.id as any)}
                        className={`p-2.5 text-left rounded-lg border transition cursor-pointer ${
                          isSelected
                            ? `${act.color} ring-2 ring-[#0B3D91]`
                            : "bg-white border-slate-200 text-slate-600 hover:bg-slate-50"
                        }`}
                      >
                        <div className="font-bold">{act.label}</div>
                        <div className="text-[10px] opacity-80 mt-0.5">{act.desc}</div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Conditional Inputs based on action */}
              {reviewAction === "request_changes" && (
                <div>
                  <label className="block font-bold text-purple-900 mb-1">
                    Requested Changes / Clarifications <span className="text-red-500">*</span>
                  </label>
                  <textarea
                    rows={3}
                    value={changesRequestedComments}
                    onChange={(e) => setChangesRequestedComments(e.target.value)}
                    placeholder="Specify the revisions, missing rollback steps, or safety precautions needed..."
                    className="w-full p-2.5 rounded-lg border border-purple-300 font-medium text-xs text-slate-900 bg-white focus:outline-hidden focus:border-purple-600"
                    required
                  />
                </div>
              )}

              {reviewAction === "reject" && (
                <div>
                  <label className="block font-bold text-rose-900 mb-1">
                    Rejection Reason <span className="text-red-500">*</span>
                  </label>
                  <textarea
                    rows={3}
                    value={rejectionReason}
                    onChange={(e) => setRejectionReason(e.target.value)}
                    placeholder="Explain why this workaround is unacceptable or unsafe..."
                    className="w-full p-2.5 rounded-lg border border-rose-300 font-medium text-xs text-slate-900 bg-white focus:outline-hidden focus:border-rose-600"
                    required
                  />
                </div>
              )}

              {/* Optional Review Comments */}
              <div>
                <label className="block font-bold text-slate-700 mb-1">Manager Review Notes (Optional)</label>
                <textarea
                  rows={2}
                  value={reviewComments}
                  onChange={(e) => setReviewComments(e.target.value)}
                  placeholder="Internal evaluation notes, verified test results, or approval comments..."
                  className="w-full p-2.5 rounded-lg border border-slate-300 font-medium text-xs text-slate-900 bg-white focus:outline-hidden focus:border-[#0B3D91]"
                />
              </div>

              {/* KEDB Integration Checkbox */}
              {(reviewAction === "approve" || reviewAction === "publish") && (
                <label className="flex items-center gap-2 p-2.5 rounded-lg border border-slate-200 bg-slate-50 cursor-pointer text-slate-700 font-semibold">
                  <input
                    type="checkbox"
                    checked={publishToKedb}
                    onChange={(e) => setPublishToKedb(e.target.checked)}
                    className="rounded text-[#0B3D91] focus:ring-[#0B3D91]"
                  />
                  <span>Integrate with KEDB (Known Error Database) without creating duplicates</span>
                </label>
              )}

              {/* Footer */}
              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setReviewingWorkaround(null)}
                  className="px-3.5 py-1.5 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-lg transition cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={reviewMutation.isPending}
                  className="px-4 py-1.5 text-xs font-bold text-white bg-[#0B3D91] hover:bg-[#1F6FEB] rounded-lg shadow-2xs transition cursor-pointer flex items-center gap-1.5 disabled:opacity-50"
                >
                  {reviewMutation.isPending ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Saving Decision...</span>
                    </>
                  ) : (
                    <>
                      <Check className="w-3.5 h-3.5" />
                      <span>Confirm Decision</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── RETIRE MODAL ── */}
      {retiringWorkaround && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="relative w-full max-w-md bg-white rounded-xl shadow-2xl border border-slate-200 overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 bg-rose-50/50">
              <div className="flex items-center gap-2">
                <Ban className="w-5 h-5 text-rose-700" />
                <h3 className="text-sm font-bold text-rose-900">
                  Retire Workaround {retiringWorkaround.workaround_number}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setRetiringWorkaround(null)}
                className="text-slate-400 hover:text-slate-600 p-1"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleRetireSubmit} className="p-5 space-y-3.5 text-xs">
              <p className="text-slate-600">
                Retiring this workaround marks it obsolete and prevents Incident Agents from applying it to future incidents.
              </p>

              {retireError && (
                <div className="p-2.5 bg-rose-50 border border-rose-200 rounded-lg text-rose-700 font-medium">
                  {retireError}
                </div>
              )}

              <div>
                <label className="block font-bold text-slate-800 mb-1">
                  Retirement Reason <span className="text-red-500">*</span>
                </label>
                <textarea
                  rows={3}
                  value={retirementReason}
                  onChange={(e) => setRetirementReason(e.target.value)}
                  placeholder="e.g. Permanent engineering fix deployed in release v2.4.0; workaround no longer valid."
                  className="w-full p-2.5 rounded-lg border border-slate-300 font-medium text-xs text-slate-900 bg-white focus:outline-hidden focus:border-rose-600"
                  required
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setRetiringWorkaround(null)}
                  className="px-3.5 py-1.5 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={retireMutation.isPending}
                  className="px-4 py-1.5 text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 rounded-lg shadow-2xs transition flex items-center gap-1.5 disabled:opacity-50"
                >
                  {retireMutation.isPending ? "Retiring..." : "Retire Workaround"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── USAGE HISTORY MODAL ── */}
      {historyWorkaround && (
        <UsageHistoryModal
          workaround={historyWorkaround}
          onClose={() => setHistoryWorkaround(null)}
        />
      )}

      {/* ── VIEW WORKAROUND DETAILS DRAWER / MODAL ── */}
      {viewingWorkaround && (
        <ViewWorkaroundModal
          workaround={viewingWorkaround}
          onClose={() => setViewingWorkaround(null)}
          onEdit={() => {
            setEditingWorkaround(viewingWorkaround);
            setViewingWorkaround(null);
            setIsCreateModalOpen(true);
          }}
        />
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// CREATE / EDIT WORKAROUND MODAL COMPONENT
// ─────────────────────────────────────────────────────────────────────────────

interface CreateEditWorkaroundModalProps {
  isOpen: boolean;
  onClose: () => void;
  activeProblems: Problem[];
  initialData?: ProblemWorkaround | null;
  onSuccess: () => void;
}

function CreateEditWorkaroundModal({
  isOpen,
  onClose,
  activeProblems,
  initialData,
  onSuccess,
}: CreateEditWorkaroundModalProps) {
  const isEditing = Boolean(initialData);
  const [problemId, setProblemId] = useState(initialData?.problem_id || activeProblems[0]?.id || "");
  const [title, setTitle] = useState(initialData?.title || "");
  const [summary, setSummary] = useState(initialData?.summary || "");
  const [instructions, setInstructions] = useState(initialData?.instructions || "");
  const [prerequisites, setPrerequisites] = useState(initialData?.prerequisites || "");
  const [impact, setImpact] = useState(initialData?.impact || "");
  const [rollbackSteps, setRollbackSteps] = useState(initialData?.rollback_steps || "");
  const [verificationSteps, setVerificationSteps] = useState(initialData?.verification_steps || "");
  const [error, setError] = useState<string | null>(null);

  const createMutation = useCreateWorkaround();
  const updateMutation = useUpdateWorkaround();
  const isSubmitting = createMutation.isPending || updateMutation.isPending;

  const handleSubmit = async (saveAsDraft: boolean) => {
    setError(null);
    if (!title.trim()) {
      setError("Workaround title is mandatory.");
      return;
    }
    if (!instructions.trim()) {
      setError("Step-by-step workaround instructions are mandatory.");
      return;
    }
    if (!isEditing && !problemId) {
      setError("Please select a problem record.");
      return;
    }

    try {
      if (isEditing && initialData) {
        await updateMutation.mutateAsync({
          workaroundId: initialData.id,
          data: {
            title: title.trim(),
            summary: summary.trim() || undefined,
            instructions: instructions.trim(),
            prerequisites: prerequisites.trim() || undefined,
            impact: impact.trim() || undefined,
            rollback_steps: rollbackSteps.trim() || undefined,
            verification_steps: verificationSteps.trim() || undefined,
            submit_for_review: !saveAsDraft,
          },
        });
      } else {
        await createMutation.mutateAsync({
          problem_id: problemId,
          title: title.trim(),
          summary: summary.trim() || undefined,
          instructions: instructions.trim(),
          prerequisites: prerequisites.trim() || undefined,
          impact: impact.trim() || undefined,
          rollback_steps: rollbackSteps.trim() || undefined,
          verification_steps: verificationSteps.trim() || undefined,
          save_as_draft: saveAsDraft,
        });
      }
      onSuccess();
    } catch (err: any) {
      setError(err?.response?.data?.detail || "Failed to save workaround.");
    }
  };

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="relative w-full max-w-3xl bg-white rounded-xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 bg-slate-50">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-[#0B3D91] text-white flex items-center justify-center font-bold">
              <ShieldCheck className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900">
                {isEditing ? `Edit Workaround ${initialData?.workaround_number}` : "Create Problem Workaround"}
              </h3>
              <p className="text-xs text-slate-500">
                Document step-by-step bypass or recovery procedure to restore service before permanent defect fix.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-600 p-1.5 rounded-lg hover:bg-slate-100 transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-4 text-xs">
          {error && (
            <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg font-medium text-rose-700 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
              <span>{error}</span>
            </div>
          )}

          {/* Problem Selector (if creating) */}
          {!isEditing ? (
            <div>
              <label className="block font-bold text-slate-800 mb-1">
                Linked Problem Record <span className="text-red-500">*</span>
              </label>
              <select
                value={problemId}
                onChange={(e) => setProblemId(e.target.value)}
                className="w-full p-2.5 rounded-lg border border-slate-300 font-medium text-xs text-slate-900 bg-white focus:outline-hidden focus:border-[#0B3D91]"
              >
                {activeProblems.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.problem_number} — {p.title} ({p.priority || "P3"})
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <div className="p-2.5 bg-blue-50/50 rounded-lg border border-blue-100 text-slate-700 font-medium">
              Linked to Problem: <span className="font-mono font-bold text-[#0B3D91]">{initialData?.problem_number}</span> — {initialData?.problem_title}
            </div>
          )}

          {/* Title & Summary */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="md:col-span-2">
              <label className="block font-bold text-slate-800 mb-1">
                Workaround Title <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Restart Redis Cache Service and Clear Stale Session Keys"
                className="w-full p-2.5 rounded-lg border border-slate-300 font-medium text-xs text-slate-900 bg-white focus:outline-hidden focus:border-[#0B3D91]"
                required
              />
            </div>
            <div>
              <label className="block font-bold text-slate-800 mb-1">Brief Summary (Optional)</label>
              <input
                type="text"
                value={summary}
                onChange={(e) => setSummary(e.target.value)}
                placeholder="Short high-level description"
                className="w-full p-2.5 rounded-lg border border-slate-300 font-medium text-xs text-slate-900 bg-white focus:outline-hidden focus:border-[#0B3D91]"
              />
            </div>
          </div>

          {/* Step-by-Step Instructions */}
          <div>
            <label className="block font-bold text-slate-800 mb-1">
              Step-by-Step Instructions <span className="text-red-500">*</span>
            </label>
            <p className="text-[11px] text-slate-500 mb-1.5">
              Provide exact procedural steps, commands, UI navigation, and parameters required for an Incident Agent to safely apply this workaround.
            </p>
            <textarea
              rows={5}
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
              placeholder="1. Login to admin console&#10;2. Navigate to System > Caches&#10;3. Click Flush Cache&#10;4. Verify user can authenticate"
              className="w-full p-2.5 rounded-lg border border-slate-300 font-mono text-xs text-slate-900 bg-white focus:outline-hidden focus:border-[#0B3D91]"
              required
            />
          </div>

          {/* Prerequisites & Impact */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className="block font-bold text-slate-800 mb-1">Prerequisites & Requirements</label>
              <textarea
                rows={2}
                value={prerequisites}
                onChange={(e) => setPrerequisites(e.target.value)}
                placeholder="e.g. Server admin credentials, maintenance notification, SSH access"
                className="w-full p-2.5 rounded-lg border border-slate-300 font-medium text-xs text-slate-900 bg-white focus:outline-hidden focus:border-[#0B3D91]"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-800 mb-1">Service Impact & Risks</label>
              <textarea
                rows={2}
                value={impact}
                onChange={(e) => setImpact(e.target.value)}
                placeholder="e.g. Users will be logged out and need to re-login once"
                className="w-full p-2.5 rounded-lg border border-slate-300 font-medium text-xs text-slate-900 bg-white focus:outline-hidden focus:border-[#0B3D91]"
              />
            </div>
          </div>

          {/* Rollback Steps & Verification */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className="block font-bold text-slate-800 mb-1">Rollback Procedure</label>
              <textarea
                rows={2}
                value={rollbackSteps}
                onChange={(e) => setRollbackSteps(e.target.value)}
                placeholder="Steps to revert changes if the workaround fails or causes degradation"
                className="w-full p-2.5 rounded-lg border border-slate-300 font-medium text-xs text-slate-900 bg-white focus:outline-hidden focus:border-[#0B3D91]"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-800 mb-1">Verification Steps</label>
              <textarea
                rows={2}
                value={verificationSteps}
                onChange={(e) => setVerificationSteps(e.target.value)}
                placeholder="How the agent should confirm service has returned to normal"
                className="w-full p-2.5 rounded-lg border border-slate-300 font-medium text-xs text-slate-900 bg-white focus:outline-hidden focus:border-[#0B3D91]"
              />
            </div>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="flex items-center justify-between px-6 py-4 border-t border-slate-200 bg-slate-50">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-1.5 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-lg transition"
          >
            Cancel
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={isSubmitting}
              onClick={() => handleSubmit(true)}
              className="px-4 py-1.5 text-xs font-bold text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded-lg shadow-2xs transition cursor-pointer disabled:opacity-50"
            >
              Save as Draft
            </button>
            <button
              type="button"
              disabled={isSubmitting}
              onClick={() => handleSubmit(false)}
              className="px-4 py-1.5 text-xs font-bold text-white bg-[#0B3D91] hover:bg-[#1F6FEB] rounded-lg shadow-2xs transition cursor-pointer flex items-center gap-1.5 disabled:opacity-50"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Submitting...</span>
                </>
              ) : (
                <>
                  <Send className="w-3.5 h-3.5" />
                  <span>Submit for Review</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// USAGE HISTORY MODAL COMPONENT
// ─────────────────────────────────────────────────────────────────────────────

interface UsageHistoryModalProps {
  workaround: ProblemWorkaround;
  onClose: () => void;
}

function UsageHistoryModal({ workaround, onClose }: UsageHistoryModalProps) {
  const { data: executions, isLoading } = useWorkaroundExecutions(workaround.id);

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="relative w-full max-w-2xl bg-white rounded-xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[85vh]">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 bg-slate-50">
          <div className="flex items-center gap-2">
            <History className="w-5 h-5 text-[#0B3D91]" />
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Usage History: {workaround.workaround_number}
              </h3>
              <p className="text-xs text-slate-500">
                Incidents where this workaround was applied ({workaround.usage_count || 0} total)
              </p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="text-slate-400 hover:text-slate-600 p-1">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 text-xs">
          {isLoading ? (
            <div className="py-8 text-center text-slate-500">
              <Loader2 className="w-5 h-5 animate-spin mx-auto text-[#0B3D91] mb-2" />
              <span>Loading usage history...</span>
            </div>
          ) : !executions || executions.length === 0 ? (
            <div className="py-8 text-center text-slate-500">
              <HelpCircle className="w-8 h-8 text-slate-300 mx-auto mb-1.5" />
              <p className="font-bold text-slate-700">No incident applications logged yet.</p>
              <p className="text-[11px] text-slate-400">
                When Incident Agents apply this published workaround, execution timestamps and outcomes will appear here.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg overflow-hidden">
              <div className="bg-slate-50 px-3.5 py-2 font-bold text-[11px] text-slate-600 uppercase grid grid-cols-4">
                <span>Incident #</span>
                <span>Applied By</span>
                <span>Outcome</span>
                <span className="text-right">Applied At</span>
              </div>
              {executions.map((e) => (
                <div key={e.id} className="p-3.5 hover:bg-slate-50 transition grid grid-cols-4 items-center">
                  <Link
                    to={`/incidents/${e.incident_id}`}
                    className="font-mono font-bold text-[#0B3D91] hover:underline"
                  >
                    {e.incident_number || "Incident"}
                  </Link>
                  <div className="text-slate-700 font-medium">{e.executed_by_name || "Agent"}</div>
                  <div>
                    <span
                      className={`px-2 py-0.5 rounded text-[10.5px] font-bold ${
                        e.outcome === "Successful"
                          ? "bg-emerald-100 text-emerald-800"
                          : e.outcome === "Partially Successful"
                          ? "bg-amber-100 text-amber-800"
                          : "bg-rose-100 text-rose-800"
                      }`}
                    >
                      {e.outcome}
                    </span>
                  </div>
                  <div className="text-right text-slate-500 text-[11px]">
                    {formatISTShort(e.executed_at)}
                  </div>
                  {e.execution_notes && (
                    <div className="col-span-4 mt-2 p-2 bg-slate-50 rounded text-[11px] text-slate-600 font-mono">
                      <span className="font-bold text-slate-700">Notes:</span> {e.execution_notes}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="p-4 border-t border-slate-200 bg-slate-50 text-right">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 text-xs font-bold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-100"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// VIEW WORKAROUND DETAILS MODAL COMPONENT
// ─────────────────────────────────────────────────────────────────────────────

interface ViewWorkaroundModalProps {
  workaround: ProblemWorkaround;
  onClose: () => void;
  onEdit: () => void;
}

function ViewWorkaroundModal({ workaround: w, onClose, onEdit }: ViewWorkaroundModalProps) {
  const cfg = STATUS_CONFIG[w.status] || STATUS_CONFIG.Draft;
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    navigator.clipboard.writeText(w.instructions || "");
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="relative w-full max-w-2xl bg-white rounded-xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[90vh]">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 bg-slate-50">
          <div className="flex items-center gap-2.5">
            <span className="font-mono font-black text-sm text-[#0B3D91] bg-white px-2 py-1 rounded border border-blue-200">
              {w.workaround_number}
            </span>
            <div>
              <h3 className="text-base font-bold text-slate-900 line-clamp-1">{w.title}</h3>
              <p className="text-xs text-slate-500">
                Linked Problem:{" "}
                <Link to={`/problems/${w.problem_id}`} className="font-mono font-bold text-[#1F6FEB] hover:underline">
                  {w.problem_number}
                </Link>
                {w.kedb_number && (
                  <span className="ml-2 font-mono text-emerald-700 font-bold">• KEDB: {w.kedb_number}</span>
                )}
              </p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="text-slate-400 hover:text-slate-600 p-1.5">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-4 text-xs">
          {/* Status Banner */}
          <div className="flex items-center justify-between p-3 rounded-lg border border-slate-200 bg-slate-50">
            <div className="flex items-center gap-2">
              <span className={`px-2.5 py-0.5 rounded text-[11px] font-bold border ${cfg.badgeClass}`}>
                {w.status}
              </span>
              <span className="text-slate-500">
                Applied to <span className="font-bold text-slate-800">{w.usage_count || 0}</span> incidents
              </span>
            </div>
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-bold text-[#0B3D91] bg-white border border-slate-300 rounded hover:bg-slate-50"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? "Copied!" : "Copy Steps"}</span>
            </button>
          </div>

          {/* Instructions */}
          <div>
            <h4 className="font-bold text-slate-800 uppercase tracking-wider text-[11px] mb-1.5">
              Step-by-Step Execution Instructions
            </h4>
            <div className="p-3.5 bg-slate-50 rounded-lg border border-slate-200 font-mono text-xs text-slate-900 whitespace-pre-wrap leading-relaxed">
              {w.instructions}
            </div>
          </div>

          {/* Prerequisites & Impact */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="p-3 bg-white rounded-lg border border-slate-200 space-y-1">
              <span className="font-bold text-slate-700 block">Prerequisites:</span>
              <p className="text-slate-600">{w.prerequisites || "No specific prerequisites required."}</p>
            </div>
            <div className="p-3 bg-white rounded-lg border border-slate-200 space-y-1">
              <span className="font-bold text-slate-700 block">Service Impact & Risks:</span>
              <p className="text-slate-600">{w.impact || "No adverse service impact identified."}</p>
            </div>
          </div>

          {/* Rollback & Verification */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="p-3 bg-white rounded-lg border border-slate-200 space-y-1">
              <span className="font-bold text-slate-700 block">Rollback Steps:</span>
              <p className="text-slate-600">{w.rollback_steps || "Standard service restart procedure."}</p>
            </div>
            <div className="p-3 bg-white rounded-lg border border-slate-200 space-y-1">
              <span className="font-bold text-slate-700 block">Verification Steps:</span>
              <p className="text-slate-600">{w.verification_steps || "Verify incident resolution with end-user."}</p>
            </div>
          </div>

          {/* Audit & Governance Details */}
          <div className="p-3 bg-slate-50 rounded-lg border border-slate-200 space-y-1.5 text-[11px]">
            <span className="font-bold text-slate-700 uppercase tracking-wider text-[10px] block">
              Governance & Audit Information
            </span>
            <div className="grid grid-cols-2 gap-2 text-slate-600">
              <div>
                <span className="font-semibold text-slate-700">Submitted:</span>{" "}
                {w.submitted_at ? formatISTShort(w.submitted_at) : "—"} by {w.submitted_by_name || "Agent"}
              </div>
              <div>
                <span className="font-semibold text-slate-700">Reviewed / Approved:</span>{" "}
                {w.approved_at ? formatISTShort(w.approved_at) : "—"} by {w.approved_by_name || "Problem Manager"}
              </div>
            </div>
            {w.review_comments && (
              <p className="text-slate-700 mt-1">
                <span className="font-semibold">Review Notes:</span> {w.review_comments}
              </p>
            )}
            {w.changes_requested_comments && (
              <p className="text-purple-800 font-semibold mt-1">
                <span>Changes Requested:</span> {w.changes_requested_comments}
              </p>
            )}
            {w.rejection_reason && (
              <p className="text-rose-800 font-semibold mt-1">
                <span>Rejection Reason:</span> {w.rejection_reason}
              </p>
            )}
            {w.retirement_reason && (
              <p className="text-slate-600 font-semibold mt-1">
                <span>Retirement Reason:</span> {w.retirement_reason}
              </p>
            )}
          </div>
        </div>

        <div className="flex items-center justify-between p-4 border-t border-slate-200 bg-slate-50">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-1.5 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-lg"
          >
            Close
          </button>
          <button
            type="button"
            onClick={onEdit}
            className="px-4 py-1.5 text-xs font-bold text-white bg-[#0B3D91] hover:bg-[#1F6FEB] rounded-lg shadow-2xs transition"
          >
            Edit Record
          </button>
        </div>
      </div>
    </div>
  );
}
