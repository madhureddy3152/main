import React, { useState, useMemo } from "react";
import { Link } from "react-router-dom";
import {
  Wrench,
  Search,
  Filter,
  CheckCircle2,
  XCircle,
  Clock,
  AlertTriangle,
  GitPullRequest,
  ShieldCheck,
  User,
  Loader2,
  Check,
  X,
  FileText
} from "lucide-react";
import { useProblems, type Problem } from "../../hooks/useProblems";
import { useCustomers } from "../../hooks/useCustomers";
import { VerifyProblemModal } from "../../components/problem/VerifyProblemModal";
import { useAuthStore } from "../../store/authStore";
import { getUserTierInfo } from "../../utils/roleUtils";
import { formatISTShort } from "../../utils/dateUtils";

const FIX_TABS = [
  { id: "all", label: "All Fixes" },
  { id: "in_progress", label: "In Progress" },
  { id: "pending_verification", label: "Pending Verification" },
  { id: "verified", label: "Verified" },
  { id: "failed", label: "Verification Failed" },
];

export function FixVerificationPage() {
  const { user } = useAuthStore();
  const tierInfo = getUserTierInfo(user);
  const isProblemManager = tierInfo.isProblemManager || tierInfo.isAdmin || tierInfo.isCustomerAdmin;

  const [activeTab, setActiveTab] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [customerFilter, setCustomerFilter] = useState("all");
  const [priorityFilter, setPriorityFilter] = useState("all");

  // Verify modal state
  const [verifyingProblem, setVerifyingProblem] = useState<Problem | null>(null);

  const { data: customers = [] } = useCustomers();

  // Query problems with status in progress, resolved, or with permanent fix defined
  const queryParams = useMemo(() => {
    return {
      search: searchQuery.trim() || undefined,
      customer_id: customerFilter !== "all" ? customerFilter : undefined,
      priority: priorityFilter !== "all" ? priorityFilter : undefined,
      page: 1,
      size: 100,
      sort_by: "created_at",
      sort_order: "desc",
    };
  }, [searchQuery, customerFilter, priorityFilter]);

  const { data, isLoading, refetch } = useProblems(queryParams);
  const problems = data?.items || [];

  // Filter according to fix & verification status
  const filteredProblems = useMemo(() => {
    return problems.filter((p) => {
      const hasFix = !!p.permanent_fix || p.status === "Fix in Progress" || !!p.verification_status;
      if (!hasFix && activeTab !== "all") return false;

      if (activeTab === "in_progress") return p.status === "Fix in Progress";
      if (activeTab === "pending_verification") return p.status === "Fix in Progress" || p.verification_status === "Pending" || (!p.verification_status && p.permanent_fix);
      if (activeTab === "verified") return p.verification_status === "Verified" || p.status === "Resolved";
      if (activeTab === "failed") return p.verification_status === "Failed";

      return true;
    });
  }, [problems, activeTab]);

  const stats = useMemo(() => {
    let inProgress = 0;
    let pendingVerify = 0;
    let verified = 0;
    let failed = 0;

    problems.forEach((p) => {
      if (p.status === "Fix in Progress") inProgress++;
      if (p.verification_status === "Verified" || p.status === "Resolved") verified++;
      else if (p.verification_status === "Failed") failed++;
      else if (p.permanent_fix || p.status === "Fix in Progress") pendingVerify++;
    });

    return { inProgress, pendingVerify, verified, failed };
  }, [problems]);

  const getPriorityBadgeClass = (priority?: string) => {
    if (!priority) return "bg-slate-50 text-slate-600 border-slate-200 font-medium";
    const p = String(priority);
    if (p.includes("Critical") || p.includes("1")) return "bg-rose-50 text-rose-700 border-rose-200 font-bold";
    if (p.includes("High") || p.includes("2")) return "bg-orange-50 text-orange-700 border-orange-200 font-bold";
    if (p.includes("Moderate") || p.includes("3") || p.includes("Medium")) return "bg-amber-50 text-amber-700 border-amber-200 font-semibold";
    return "bg-slate-50 text-slate-600 border-slate-200 font-medium";
  };

  const getVerificationBadge = (status?: string | null) => {
    switch (status) {
      case "Verified":
        return <span className="px-2 py-0.5 rounded text-[10.5px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 flex items-center gap-1"><Check className="h-3 w-3" /> Verified</span>;
      case "Failed":
        return <span className="px-2 py-0.5 rounded text-[10.5px] font-bold bg-rose-50 text-rose-700 border border-rose-200 flex items-center gap-1"><X className="h-3 w-3" /> Failed</span>;
      default:
        return <span className="px-2 py-0.5 rounded text-[10.5px] font-bold bg-amber-50 text-amber-700 border border-amber-200 flex items-center gap-1"><Clock className="h-3 w-3" /> Pending</span>;
    }
  };

  return (
    <div className="space-y-4 max-w-[1600px] mx-auto w-full">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 bg-white p-4 rounded-lg border border-[#E2E8F0] shadow-2xs">
        <div>
          <div className="flex items-center gap-2">
            <div className="p-2 bg-blue-50 text-[#1F6FEB] rounded-lg">
              <Wrench className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-xl font-black text-[#111827] tracking-tight">
                Fix & Verification Governance
              </h1>
              <p className="text-xs text-[#64748B] mt-0.5">
                Track permanent engineering fixes, correlate with Change Requests (RFC), and perform formal post-implementation verification.
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="bg-white p-3.5 rounded-lg border border-[#E2E8F0] shadow-2xs">
          <p className="text-[11px] font-bold uppercase tracking-wider text-amber-700">Fixes in Progress</p>
          <p className="text-2xl font-black text-amber-600 mt-1">{stats.inProgress}</p>
          <p className="text-[11px] text-amber-600/80 mt-0.5">Remediation development</p>
        </div>
        <div className="bg-white p-3.5 rounded-lg border border-[#E2E8F0] shadow-2xs">
          <p className="text-[11px] font-bold uppercase tracking-wider text-blue-700">Pending Verification</p>
          <p className="text-2xl font-black text-blue-600 mt-1">{stats.pendingVerify}</p>
          <p className="text-[11px] text-blue-600/80 mt-0.5">Awaiting manager sign-off</p>
        </div>
        <div className="bg-white p-3.5 rounded-lg border border-[#E2E8F0] shadow-2xs">
          <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-700">Verified Fixes</p>
          <p className="text-2xl font-black text-emerald-600 mt-1">{stats.verified}</p>
          <p className="text-[11px] text-emerald-600/80 mt-0.5">Successfully validated</p>
        </div>
        <div className="bg-white p-3.5 rounded-lg border border-[#E2E8F0] shadow-2xs">
          <p className="text-[11px] font-bold uppercase tracking-wider text-rose-700">Verification Failed</p>
          <p className="text-2xl font-black text-rose-600 mt-1">{stats.failed}</p>
          <p className="text-[11px] text-rose-600/80 mt-0.5">Requires re-investigation</p>
        </div>
      </div>

      {/* Stage Tabs */}
      <div className="flex items-center gap-1.5 border-b border-[#E2E8F0] bg-white px-3 py-1.5 rounded-lg shadow-2xs overflow-x-auto scrollbar-thin">
        {FIX_TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`px-3 py-1.5 text-xs font-bold rounded-md whitespace-nowrap transition cursor-pointer ${
              activeTab === tab.id
                ? "bg-[#0B3D91] text-white shadow-2xs"
                : "text-[#64748B] hover:text-[#111827] hover:bg-slate-100"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Filter Bar */}
      <div className="bg-white p-3.5 rounded-lg border border-[#E2E8F0] shadow-2xs space-y-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative flex-1 min-w-[240px] max-w-sm">
            <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-[#64748B]" />
            <input
              type="text"
              placeholder="Search by Problem #, fix details, or RFC..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-3 py-1.5 text-xs rounded-lg border border-[#E2E8F0] bg-white text-[#111827] focus:outline-none focus:ring-2 focus:ring-[#1F6FEB]"
            />
          </div>

          <select
            value={customerFilter}
            onChange={(e) => setCustomerFilter(e.target.value)}
            className="py-1.5 px-2.5 text-xs rounded-lg border border-[#E2E8F0] bg-white text-[#111827] font-medium"
          >
            <option value="all">All Scopes</option>
            <option value="msp">MSP Internal</option>
            {customers.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>

          <select
            value={priorityFilter}
            onChange={(e) => setPriorityFilter(e.target.value)}
            className="py-1.5 px-2.5 text-xs rounded-lg border border-[#E2E8F0] bg-white text-[#111827] font-medium"
          >
            <option value="all">All Priorities</option>
            <option value="P1 - Critical">P1 Critical</option>
            <option value="P2 - High">P2 High</option>
            <option value="P3 - Medium">P3 Medium</option>
            <option value="P4 - Low">P4 Low</option>
          </select>
        </div>
      </div>

      {/* Fixes Table */}
      <div className="bg-white rounded-lg border border-[#E2E8F0] shadow-2xs overflow-hidden">
        <div className="overflow-x-auto scrollbar-thin">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-[#64748B] font-bold uppercase tracking-wider text-[10.5px]">
                <th className="py-2.5 px-3 whitespace-nowrap">Problem ID</th>
                <th className="py-2.5 px-3 min-w-[240px]">Problem Title & Scope</th>
                <th className="py-2.5 px-3 text-center whitespace-nowrap">Priority</th>
                <th className="py-2.5 px-3 min-w-[260px]">Permanent Fix Plan</th>
                <th className="py-2.5 px-3 whitespace-nowrap">Related Change (RFC)</th>
                <th className="py-2.5 px-3 text-center whitespace-nowrap">Verification Status</th>
                <th className="py-2.5 px-3 text-center whitespace-nowrap">Updated</th>
                <th className="py-2.5 px-3 text-center whitespace-nowrap">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0]">
              {isLoading ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-[#64748B]">
                    <Loader2 className="h-6 w-6 animate-spin mx-auto text-[#1F6FEB] mb-2" />
                    Loading fix verification records...
                  </td>
                </tr>
              ) : filteredProblems.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-[#64748B]">
                    <Wrench className="h-8 w-8 mx-auto text-slate-300 mb-2" />
                    <p className="font-bold text-slate-700">No fix records found</p>
                    <p className="text-[11px] text-slate-400 mt-0.5">Problems entering the Fix phase will be tracked here.</p>
                  </td>
                </tr>
              ) : (
                filteredProblems.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50/80 transition">
                    <td className="py-2.5 px-3 font-mono font-bold text-[#1F6FEB] whitespace-nowrap">
                      <Link to={`/problems/${p.id}`} className="hover:underline">
                        {p.problem_number}
                      </Link>
                    </td>
                    <td className="py-2.5 px-3">
                      <p className="font-bold text-[#111827] line-clamp-1">{p.title}</p>
                      <p className="text-[11px] text-[#64748B] mt-0.5">
                        {!p.customer_name || p.customer_name.toLowerCase() === "nan" ? "MSP Internal" : p.customer_name}
                      </p>
                    </td>
                    <td className="py-2.5 px-3 text-center whitespace-nowrap">
                      <span className={`px-2 py-0.5 rounded text-[10.5px] border ${getPriorityBadgeClass(p.priority)}`}>
                        {p.priority}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 max-w-sm">
                      {p.permanent_fix ? (
                        <p className="text-slate-800 line-clamp-2 text-[11.5px] font-medium" title={p.permanent_fix}>
                          {p.permanent_fix}
                        </p>
                      ) : (
                        <span className="text-slate-400 italic text-[11px]">Fix in definition...</span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      {p.rfc_number || p.change_request_number ? (
                        <span className="inline-flex items-center gap-1 font-mono font-bold text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded border border-indigo-200 text-[10.5px]">
                          <GitPullRequest className="h-3 w-3" />
                          {p.rfc_number || p.change_request_number}
                        </span>
                      ) : (
                        <span className="text-slate-400 text-[11px] italic">No RFC linked</span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-center whitespace-nowrap">
                      {getVerificationBadge(p.verification_status)}
                    </td>
                    <td className="py-2.5 px-3 text-center text-[#64748B] whitespace-nowrap text-[11px]">
                      {formatISTShort(p.updated_at || p.created_at)}
                    </td>
                    <td className="py-2.5 px-3 text-center whitespace-nowrap">
                      <div className="flex items-center justify-center gap-1.5">
                        <Link
                          to={`/problems/${p.id}`}
                          className="px-2.5 py-1 text-xs font-bold text-[#1F6FEB] hover:bg-blue-50 rounded transition"
                        >
                          View
                        </Link>
                        {isProblemManager && p.verification_status !== "Verified" && (
                          <button
                            type="button"
                            onClick={() => setVerifyingProblem(p)}
                            className="px-2.5 py-1 text-xs font-bold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded transition cursor-pointer"
                          >
                            Sign-off Fix
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Verify Problem Modal */}
      {verifyingProblem && (
        <VerifyProblemModal
          isOpen={!!verifyingProblem}
          onClose={() => setVerifyingProblem(null)}
          problemId={verifyingProblem.id}
          problemNumber={verifyingProblem.problem_number}
          parentNumber={verifyingProblem.parent_problem?.problem_number}
          onSuccess={() => {
            setVerifyingProblem(null);
            refetch();
          }}
        />
      )}
    </div>
  );
}

export default FixVerificationPage;

