import React, { useState } from "react";
import { useParams, Link, useNavigate } from "react-router-dom";
import {
  ArrowLeft, BookOpen, CheckCircle2, Clock, Wrench, AlertCircle,
  User, Shield, Layers, FileText, Activity, Paperclip, ChevronDown,
  ChevronRight, Edit, ThumbsUp, ThumbsDown, Eye, Copy, Check,
  RotateCcw, Archive, AlertTriangle, ExternalLink, Loader2,
  X, Info, GitPullRequest, History, CheckSquare
} from "lucide-react";
import {
  useKnownError, useReviewKEDBWorkaround, useUpdateKEDBPermanentFix,
  useRetireKnownError, useReactivateKnownError, useUpdateKnownError,
  useKEDBWorkaroundExecutions, type KnownError
} from "../../hooks/useProblems";
import { useAuthStore } from "../../store/authStore";
import { formatISTShort } from "../../utils/dateUtils";

const WORKAROUND_STATUS_COLORS: Record<string, string> = {
  "Draft": "bg-slate-100 text-slate-700 border-slate-200",
  "Pending Approval": "bg-amber-50 text-amber-700 border-amber-200",
  "Approved": "bg-emerald-50 text-emerald-700 border-emerald-200",
  "Published": "bg-green-50 text-green-700 border-green-200",
  "Rejected": "bg-red-50 text-red-700 border-red-200",
  "Withdrawn": "bg-gray-100 text-gray-600 border-gray-200",
};

const FIX_STATUS_STEPS = [
  "Not Started", "Planned", "In Progress", "Pending Verification", "Verified"
];

function SectionCard({
  sectionNumber,
  title,
  icon: Icon,
  children,
  defaultOpen = true,
}: {
  sectionNumber?: number;
  title: string;
  icon: React.ElementType;
  children: React.ReactNode;
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="bg-white rounded-lg border border-[#E2E8F0] shadow-2xs overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full flex items-center justify-between px-4 py-3 border-b border-[#E2E8F0] hover:bg-[#F8FAFC] transition cursor-pointer text-left"
      >
        <div className="flex items-center gap-2.5">
          <div className="w-6 h-6 rounded-md bg-[#EBF2FF] text-[#0B3D91] flex items-center justify-center shrink-0 font-bold text-xs">
            {sectionNumber ? sectionNumber : <Icon className="h-3.5 w-3.5" />}
          </div>
          <Icon className="h-4 w-4 text-[#0B3D91]" />
          <span className="text-sm font-black text-[#111827]">{title}</span>
        </div>
        {open ? <ChevronDown className="h-4 w-4 text-[#64748B]" /> : <ChevronRight className="h-4 w-4 text-[#64748B]" />}
      </button>
      {open && <div className="p-4">{children}</div>}
    </div>
  );
}

function FieldRow({ label, value }: { label: string; value?: string | null }) {
  if (!value) return null;
  return (
    <div>
      <span className="text-[11px] font-bold uppercase tracking-wider text-[#64748B] block mb-0.5">{label}</span>
      <p className="text-sm text-[#111827] font-medium whitespace-pre-wrap">{value}</p>
    </div>
  );
}

export function KnownErrorDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { user } = useAuthStore();
  const [copiedWorkaround, setCopiedWorkaround] = useState(false);
  const [showRetireModal, setShowRetireModal] = useState(false);
  const [retireReason, setRetireReason] = useState("");
  const [showWorkaroundReviewModal, setShowWorkaroundReviewModal] = useState<string | null>(null);
  const [rejectionReason, setRejectionReason] = useState("");

  const { data: ke, isLoading, error } = useKnownError(id);
  const { data: executions = [], isLoading: isLoadingExecutions } = useKEDBWorkaroundExecutions(id);

  const reviewWorkaroundMutation = useReviewKEDBWorkaround();
  const retireMutation = useRetireKnownError();
  const reactivateMutation = useReactivateKnownError();
  const updateFixMutation = useUpdateKEDBPermanentFix();

  // Role check
  const isProblemManager = (() => {
    const r = ((user as any)?.role || "").toLowerCase();
    const mr = ((user as any)?.module_roles || []);
    return r.includes("problem_manager") || mr.some((x: string) => x?.toLowerCase().includes("problem_manager"))
      || r.includes("admin") || r.includes("msp_admin");
  })();

  const handleCopyWorkaround = () => {
    if (!ke?.workaround_instructions) return;
    navigator.clipboard.writeText(ke.workaround_instructions);
    setCopiedWorkaround(true);
    setTimeout(() => setCopiedWorkaround(false), 2500);
  };

  const handleWorkaroundReview = async (action: string) => {
    if (!ke || !id) return;
    try {
      await reviewWorkaroundMutation.mutateAsync({
        kedbId: id,
        data: { action: action as any, rejection_reason: rejectionReason || undefined },
      });
      setShowWorkaroundReviewModal(null);
      setRejectionReason("");
    } catch (err: any) {
      alert(err?.response?.data?.detail || "Failed to review workaround.");
    }
  };

  const handleRetire = async () => {
    if (!id || !retireReason.trim()) return;
    try {
      await retireMutation.mutateAsync({ kedbId: id, data: { retirement_reason: retireReason.trim() } });
      setShowRetireModal(false);
      setRetireReason("");
    } catch (err: any) {
      alert(err?.response?.data?.detail || "Failed to retire Known Error.");
    }
  };

  const handleReactivate = async () => {
    if (!id) return;
    if (!window.confirm("Reactivate this Known Error?")) return;
    try {
      await reactivateMutation.mutateAsync({ kedbId: id });
    } catch (err: any) {
      alert(err?.response?.data?.detail || "Failed to reactivate.");
    }
  };

  const handleMarkFixVerified = async () => {
    if (!id) return;
    const notes = prompt("Enter verification findings / evidence:", "Permanent fix validated in production environment.");
    if (notes === null) return;
    try {
      await updateFixMutation.mutateAsync({
        kedbId: id,
        data: {
          mark_verified: true,
          fix_verification_result: notes.trim(),
        },
      });
    } catch (err: any) {
      alert(err?.response?.data?.detail || "Failed to mark fix as verified.");
    }
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <Loader2 className="h-8 w-8 animate-spin text-[#1F6FEB]" />
      </div>
    );
  }

  if (error || !ke) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[400px] gap-3">
        <AlertCircle className="h-8 w-8 text-red-400" />
        <p className="font-bold text-slate-700">Known Error not found</p>
        <button onClick={() => navigate(-1)} className="text-[#1F6FEB] text-sm hover:underline cursor-pointer">Go back</button>
      </div>
    );
  }

  const isApprovedWorkaround = ke.workaround_status === "Approved" || ke.workaround_status === "Published";
  const fixStepIndex = FIX_STATUS_STEPS.indexOf(ke.fix_status);

  return (
    <div className="space-y-4 max-w-[1300px] mx-auto w-full">
      {/* Top Header Card */}
      <div className="bg-white rounded-lg border border-[#E2E8F0] shadow-2xs p-4">
        <div className="flex flex-wrap items-start gap-3 justify-between">
          <div>
            <div className="flex items-center gap-2 mb-2">
              <button onClick={() => navigate(-1)} className="text-[#64748B] hover:text-[#111827] cursor-pointer">
                <ArrowLeft className="h-4 w-4" />
              </button>
              <Link to="/problems/known-errors" className="text-[11px] text-[#64748B] hover:underline">Known Errors</Link>
              <ChevronRight className="h-3 w-3 text-[#64748B]" />
              <span className="font-mono text-sm font-black text-[#111827]">{ke.kedb_number}</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="px-2 py-1 rounded text-xs font-black bg-[#EBF2FF] text-[#0B3D91] border border-[#BFDBFE]">KEDB</span>
              <span className="font-mono font-black text-lg text-[#0B3D91]">{ke.kedb_number}</span>
              {ke.problem_number && (
                <>
                  <span className="text-[#64748B]">/</span>
                  <Link to={`/problems/${ke.problem_id}`} className="font-mono text-sm text-[#1F6FEB] hover:underline flex items-center gap-1 font-bold">
                    Problem: {ke.problem_number} <ExternalLink className="h-3 w-3" />
                  </Link>
                </>
              )}
              <span className={`px-2 py-0.5 rounded text-xs font-bold border ${ke.status === "Active" ? "bg-emerald-50 text-emerald-700 border-emerald-200" : "bg-slate-100 text-slate-600 border-slate-200"}`}>
                {ke.status}
              </span>
            </div>
            <h1 className="text-xl font-black text-[#111827] mt-2">{ke.title}</h1>
            {ke.category && (
              <p className="text-xs text-[#64748B] mt-0.5">
                {ke.category}{ke.subcategory ? ` › ${ke.subcategory}` : ""}{ke.affected_service ? ` · Service: ${ke.affected_service}` : ""}{ke.configuration_item ? ` · CI: ${ke.configuration_item}` : ""}
              </p>
            )}
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            {isProblemManager && ke.status === "Active" && (
              <button
                type="button"
                onClick={() => setShowRetireModal(true)}
                className="px-3.5 py-1.5 text-xs font-bold text-slate-700 border border-[#E2E8F0] hover:bg-slate-50 rounded-lg cursor-pointer flex items-center gap-1.5 shadow-2xs"
              >
                <Archive className="h-3.5 w-3.5 text-slate-500" />
                Retire Known Error
              </button>
            )}
            {isProblemManager && ke.status === "Retired" && (
              <button
                type="button"
                onClick={handleReactivate}
                disabled={reactivateMutation.isPending}
                className="px-3.5 py-1.5 text-xs font-bold text-[#0B3D91] border border-[#BFDBFE] hover:bg-[#EBF2FF] rounded-lg cursor-pointer flex items-center gap-1.5 shadow-2xs"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reactivate
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Main Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Main Content Column (2/3 width) */}
        <div className="lg:col-span-2 space-y-4">

          {/* Section 1: Overview */}
          <SectionCard sectionNumber={1} title="Overview" icon={Info}>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 text-xs">
              <div>
                <span className="text-[11px] font-bold uppercase tracking-wider text-[#64748B] block mb-0.5">KEDB Number</span>
                <p className="font-mono font-black text-[#0B3D91] text-sm">{ke.kedb_number}</p>
              </div>
              <div>
                <span className="text-[11px] font-bold uppercase tracking-wider text-[#64748B] block mb-0.5">Source Problem</span>
                {ke.problem_number ? (
                  <Link to={`/problems/${ke.problem_id}`} className="font-mono font-bold text-[#1F6FEB] hover:underline flex items-center gap-1">
                    {ke.problem_number} <ExternalLink className="h-3 w-3" />
                  </Link>
                ) : <span className="text-[#64748B]">—</span>}
              </div>
              <div>
                <span className="text-[11px] font-bold uppercase tracking-wider text-[#64748B] block mb-0.5">Category</span>
                <p className="font-medium text-[#111827]">{ke.category || "—"}</p>
              </div>
              <div>
                <span className="text-[11px] font-bold uppercase tracking-wider text-[#64748B] block mb-0.5">Subcategory</span>
                <p className="font-medium text-[#111827]">{ke.subcategory || "—"}</p>
              </div>
              <div>
                <span className="text-[11px] font-bold uppercase tracking-wider text-[#64748B] block mb-0.5">Affected Service</span>
                <p className="font-medium text-[#111827]">{ke.affected_service || "—"}</p>
              </div>
              <div>
                <span className="text-[11px] font-bold uppercase tracking-wider text-[#64748B] block mb-0.5">Configuration Item</span>
                <p className="font-medium text-[#111827]">{ke.configuration_item || "—"}</p>
              </div>
              <div>
                <span className="text-[11px] font-bold uppercase tracking-wider text-[#64748B] block mb-0.5">Priority</span>
                <p className="font-medium text-[#111827]">{ke.priority || "—"}</p>
              </div>
              <div>
                <span className="text-[11px] font-bold uppercase tracking-wider text-[#64748B] block mb-0.5">Published By</span>
                <p className="font-medium text-[#111827]">{ke.published_by_name || "—"}</p>
              </div>
              <div>
                <span className="text-[11px] font-bold uppercase tracking-wider text-[#64748B] block mb-0.5">Published Date</span>
                <p className="font-medium text-[#111827]">{ke.published_at ? formatISTShort(ke.published_at) : "—"}</p>
              </div>
            </div>
          </SectionCard>

          {/* Section 2: Symptoms & Error Messages */}
          <SectionCard sectionNumber={2} title="Symptoms & Error Messages" icon={AlertCircle}>
            <div className="space-y-3 text-xs">
              <div>
                <span className="font-bold text-slate-700 block mb-1">Observable Symptoms</span>
                <div className="p-3 bg-slate-50 rounded-lg border border-slate-200 text-slate-800 whitespace-pre-wrap leading-relaxed">
                  {ke.symptoms || "No specific symptoms recorded."}
                </div>
              </div>
              {ke.error_messages && (
                <div>
                  <span className="font-bold text-slate-700 block mb-1">Error Messages & Stack Traces</span>
                  <div className="p-3 bg-red-50/60 rounded-lg border border-red-200 text-red-950 font-mono text-[11px] whitespace-pre-wrap leading-relaxed">
                    {ke.error_messages}
                  </div>
                </div>
              )}
            </div>
          </SectionCard>

          {/* Section 3: Confirmed Root Cause */}
          <SectionCard sectionNumber={3} title="Confirmed Root Cause" icon={CheckCircle2}>
            <div className="p-3 bg-slate-50 rounded-lg border border-slate-200 text-slate-900 font-medium whitespace-pre-wrap text-xs leading-relaxed">
              {ke.root_cause}
            </div>
          </SectionCard>

          {/* Section 4: Technical Diagnosis & Evidence */}
          <SectionCard sectionNumber={4} title="Technical Diagnosis & Evidence" icon={FileText}>
            <div className="space-y-3 text-xs">
              <div>
                <span className="font-bold text-slate-700 block mb-1">Technical Diagnosis Findings</span>
                <div className="p-3 bg-slate-50 rounded-lg border border-slate-200 text-slate-800 whitespace-pre-wrap leading-relaxed">
                  {ke.technical_diagnosis || "Technical diagnosis confirmed during RCA investigation."}
                </div>
              </div>
              {ke.evidence_references && (
                <div>
                  <span className="font-bold text-slate-700 block mb-1">Technical Evidence References</span>
                  <div className="p-3 bg-slate-50 rounded-lg border border-slate-200 text-slate-800 whitespace-pre-wrap leading-relaxed font-mono text-[11px]">
                    {ke.evidence_references}
                  </div>
                </div>
              )}
            </div>
          </SectionCard>

          {/* Section 5: Available Workaround */}
          <SectionCard sectionNumber={5} title="Available Workaround" icon={Wrench}>
            <div className="space-y-3 text-xs">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="font-bold text-slate-700">Workaround Status:</span>
                  <span className={`px-2.5 py-0.5 rounded text-[11px] font-bold border ${WORKAROUND_STATUS_COLORS[ke.workaround_status] || "bg-slate-100 text-slate-600"}`}>
                    {ke.workaround_status}
                  </span>
                </div>
                {isApprovedWorkaround && ke.workaround_instructions && (
                  <button
                    type="button"
                    onClick={handleCopyWorkaround}
                    className="px-3 py-1.5 text-xs font-bold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg cursor-pointer flex items-center gap-1.5 transition"
                  >
                    {copiedWorkaround ? <><Check className="h-3.5 w-3.5 text-emerald-600" /> Copied!</> : <><Copy className="h-3.5 w-3.5" /> Copy Instructions</>}
                  </button>
                )}
              </div>

              {ke.workaround_instructions && isApprovedWorkaround && (
                <div>
                  <span className="font-bold text-slate-700 block mb-1">Operational Step-by-Step Instructions</span>
                  <div className="p-3 bg-emerald-50 rounded-lg border border-emerald-200 text-emerald-950 font-mono text-[11.5px] whitespace-pre-wrap leading-relaxed">
                    {ke.workaround_instructions}
                  </div>
                </div>
              )}

              {ke.workaround_instructions && !isApprovedWorkaround && (
                <div className="p-3 bg-amber-50 rounded-lg border border-amber-200 text-amber-900 text-xs">
                  <AlertTriangle className="h-4 w-4 inline mr-1 text-amber-700" />
                  This workaround is in <strong>{ke.workaround_status}</strong> status and has not been approved for standard operational execution by Incident Agents.
                </div>
              )}

              {!ke.workaround_instructions && (
                <div className="p-3 bg-slate-50 rounded-lg border border-slate-200 text-slate-500 italic">
                  No workaround currently available. Permanent fix pending.
                </div>
              )}

              {ke.workaround_prerequisites && (
                <div>
                  <span className="font-bold text-slate-700 block mb-1">Workaround Prerequisites</span>
                  <div className="p-2.5 bg-slate-50 rounded-lg border border-slate-200 text-slate-700 whitespace-pre-wrap">{ke.workaround_prerequisites}</div>
                </div>
              )}
              {ke.workaround_risks && (
                <div>
                  <span className="font-bold text-slate-700 block mb-1">Workaround Risks & Side Effects</span>
                  <div className="p-2.5 bg-red-50 rounded-lg border border-red-200 text-red-900 whitespace-pre-wrap">{ke.workaround_risks}</div>
                </div>
              )}
              {ke.workaround_verification_steps && (
                <div>
                  <span className="font-bold text-slate-700 block mb-1">Post-Execution Verification Steps</span>
                  <div className="p-2.5 bg-slate-50 rounded-lg border border-slate-200 text-slate-700 whitespace-pre-wrap">{ke.workaround_verification_steps}</div>
                </div>
              )}

              {/* Workaround Governance Actions */}
              {isProblemManager && ke.status === "Active" && (
                <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-[#E2E8F0]">
                  <span className="text-[11px] font-bold text-[#64748B]">Problem Manager Actions:</span>
                  {(ke.workaround_status === "Draft" || ke.workaround_status === "Pending Approval") && (
                    <>
                      <button
                        type="button"
                        onClick={() => setShowWorkaroundReviewModal("approve")}
                        className="px-3 py-1 text-xs font-bold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg cursor-pointer"
                      >
                        Approve Workaround
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowWorkaroundReviewModal("reject")}
                        className="px-3 py-1 text-xs font-bold text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 rounded-lg cursor-pointer"
                      >
                        Reject Workaround
                      </button>
                    </>
                  )}
                  {ke.workaround_status === "Approved" && (
                    <button
                      type="button"
                      onClick={() => handleWorkaroundReview("publish")}
                      className="px-3 py-1 text-xs font-bold text-green-700 bg-green-50 hover:bg-green-100 border border-green-200 rounded-lg cursor-pointer"
                    >
                      Publish to Operations
                    </button>
                  )}
                  {(ke.workaround_status === "Approved" || ke.workaround_status === "Published") && (
                    <button
                      type="button"
                      onClick={() => handleWorkaroundReview("withdraw")}
                      className="px-3 py-1 text-xs font-bold text-slate-600 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg cursor-pointer"
                    >
                      Withdraw Workaround
                    </button>
                  )}
                </div>
              )}
            </div>
          </SectionCard>

          {/* Section 6: Workaround Approval History */}
          <SectionCard sectionNumber={6} title="Workaround Approval History" icon={Activity} defaultOpen={false}>
            {ke.workaround_approval_history && ke.workaround_approval_history.length > 0 ? (
              <div className="space-y-2 text-xs">
                {ke.workaround_approval_history.map((h: any, i: number) => (
                  <div key={i} className="flex items-start gap-3 p-3 bg-slate-50 rounded-lg border border-slate-200">
                    <div className="flex-1">
                      <div className="flex items-center gap-2">
                        <span className="font-bold capitalize text-[#111827]">{h.action}</span>
                        <span className="text-[#64748B]">by {h.by_name || "Manager"}</span>
                        <span className="text-[#64748B]">· {h.at ? formatISTShort(h.at) : ""}</span>
                      </div>
                      {h.previous_status && <p className="text-[#64748B] mt-0.5">Status Transition: {h.previous_status} → {h.action}</p>}
                      {h.reason && <p className="text-red-700 font-medium mt-1">Reason: {h.reason}</p>}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-slate-500 italic">No formal workaround approval history recorded.</p>
            )}
          </SectionCard>

          {/* Section 7: Permanent Fix Details */}
          <SectionCard sectionNumber={7} title="Permanent Fix Details" icon={Shield}>
            <div className="space-y-3 text-xs">
              {/* Fix status stepper */}
              <div className="flex items-center gap-1 overflow-x-auto pb-2">
                {FIX_STATUS_STEPS.map((step, i) => {
                  const isActive = ke.fix_status === step;
                  const isPast = fixStepIndex > i;
                  return (
                    <React.Fragment key={step}>
                      <div className={`flex flex-col items-center min-w-[80px] ${isActive ? "opacity-100 font-bold" : isPast ? "opacity-75" : "opacity-40"}`}>
                        <div className={`w-6 h-6 rounded-full border-2 flex items-center justify-center mb-1 ${
                          isActive ? "bg-[#0B3D91] border-[#0B3D91] text-white" :
                          isPast ? "bg-emerald-500 border-emerald-500 text-white" :
                          "bg-white border-slate-300 text-slate-400"
                        }`}>
                          {isPast ? <Check className="h-3 w-3" /> : <span className="text-[9px] font-black">{i + 1}</span>}
                        </div>
                        <span className="text-[9.5px] text-center leading-tight">{step}</span>
                      </div>
                      {i < FIX_STATUS_STEPS.length - 1 && <div className={`h-0.5 flex-1 min-w-[16px] ${isPast || isActive ? "bg-[#0B3D91]" : "bg-slate-200"}`} />}
                    </React.Fragment>
                  );
                })}
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 mt-3">
                <FieldRow label="Permanent Fix Status" value={ke.fix_status} />
                <FieldRow label="Fix Owner" value={ke.fix_owner_name} />
                <FieldRow label="Target Date" value={ke.target_date ? formatISTShort(ke.target_date) : undefined} />
                <FieldRow label="Related Change" value={ke.related_change_number} />
                <FieldRow label="Verified Date" value={ke.fix_verified_at ? formatISTShort(ke.fix_verified_at) : undefined} />
                <FieldRow label="Verified By" value={ke.fix_verified_by_name} />
              </div>

              {ke.permanent_fix_description && (
                <div>
                  <span className="font-bold text-slate-700 block mb-1">Fix Description & Implementation Plan</span>
                  <div className="p-3 bg-blue-50/60 rounded-lg border border-blue-200 text-blue-950 whitespace-pre-wrap">{ke.permanent_fix_description}</div>
                </div>
              )}

              {ke.fix_implementation_evidence && (
                <div>
                  <span className="font-bold text-slate-700 block mb-1">Fix Implementation Evidence</span>
                  <div className="p-2.5 bg-slate-50 rounded-lg border border-slate-200 text-slate-700 whitespace-pre-wrap">{ke.fix_implementation_evidence}</div>
                </div>
              )}

              {ke.fix_verification_result && (
                <div>
                  <span className="font-bold text-slate-700 block mb-1">Verification Findings & Results</span>
                  <div className="p-2.5 bg-emerald-50 rounded-lg border border-emerald-200 text-emerald-950 whitespace-pre-wrap font-medium">{ke.fix_verification_result}</div>
                </div>
              )}

              {/* Verify action for Problem Manager */}
              {isProblemManager && ke.status === "Active" && ke.fix_status !== "Verified" && (
                <div className="pt-2 border-t border-[#E2E8F0] flex items-center justify-end">
                  <button
                    type="button"
                    onClick={handleMarkFixVerified}
                    disabled={updateFixMutation.isPending}
                    className="px-3.5 py-1.5 text-xs font-bold text-white bg-[#0B3D91] hover:bg-[#1F6FEB] rounded-lg shadow-2xs cursor-pointer flex items-center gap-1.5 transition"
                  >
                    <CheckSquare className="h-3.5 w-3.5" />
                    Verify Permanent Fix
                  </button>
                </div>
              )}
            </div>
          </SectionCard>

          {/* Section 8: Related Incidents & Workaround Applications */}
          <SectionCard sectionNumber={8} title={`Related Incidents & Workaround Applications (${executions.length})`} icon={Clock}>
            {isLoadingExecutions ? (
              <div className="py-6 text-center text-xs text-slate-500">
                <Loader2 className="h-4 w-4 animate-spin mx-auto text-[#1F6FEB] mb-1" />
                Loading related incident executions...
              </div>
            ) : executions.length > 0 ? (
              <div className="overflow-x-auto scrollbar-thin">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-[#64748B] font-bold uppercase tracking-wider text-[10px]">
                      <th className="py-2 px-3">Incident #</th>
                      <th className="py-2 px-3">Executed By</th>
                      <th className="py-2 px-3">Execution Date</th>
                      <th className="py-2 px-3 text-center">Outcome</th>
                      <th className="py-2 px-3">Execution Notes</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E8F0]">
                    {executions.map((ex) => (
                      <tr key={ex.id} className="hover:bg-slate-50/70">
                        <td className="py-2 px-3 font-mono font-bold text-[#1F6FEB]">
                          <Link to={`/incidents/${ex.incident_id}`} className="hover:underline">
                            {ex.incident_number || "Incident"}
                          </Link>
                        </td>
                        <td className="py-2 px-3 text-slate-700">{ex.executed_by_name || "Agent"}</td>
                        <td className="py-2 px-3 text-slate-500 whitespace-nowrap">{formatISTShort(ex.executed_at)}</td>
                        <td className="py-2 px-3 text-center whitespace-nowrap">
                          <span className={`px-2 py-0.5 rounded text-[10px] font-bold border ${
                            ex.outcome === "Successful" ? "bg-emerald-50 text-emerald-700 border-emerald-200" :
                            ex.outcome === "Partially Successful" ? "bg-amber-50 text-amber-700 border-amber-200" :
                            "bg-red-50 text-red-700 border-red-200"
                          }`}>
                            {ex.outcome}
                          </span>
                        </td>
                        <td className="py-2 px-3 text-slate-700 max-w-xs truncate" title={ex.execution_notes || ""}>
                          {ex.execution_notes || "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="text-xs text-slate-500 italic">No incidents have applied this workaround yet.</p>
            )}
          </SectionCard>

          {/* Section 9: Linked Problem */}
          <SectionCard sectionNumber={9} title="Linked Problem Record" icon={Layers}>
            <div className="p-4 bg-[#F8FAFC] rounded-lg border border-[#E2E8F0] space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="font-mono font-bold text-sm text-[#0B3D91]">{ke.problem_number || "Problem Record"}</span>
                  {ke.category && <span className="text-[#64748B]">· {ke.category}</span>}
                </div>
                {ke.problem_id && (
                  <Link
                    to={`/problems/${ke.problem_id}`}
                    className="px-3 py-1 text-xs font-bold text-[#0B3D91] bg-white border border-[#BFDBFE] hover:bg-[#EBF2FF] rounded-lg shadow-2xs flex items-center gap-1.5 transition"
                  >
                    Open Problem Details <ExternalLink className="h-3 w-3" />
                  </Link>
                )}
              </div>
              <p className="font-medium text-[#111827]">{ke.problem_title || ke.title}</p>
              <div className="pt-2 border-t border-slate-200 flex flex-wrap gap-4 text-[11px] text-[#64748B]">
                <span>Customer: <strong>{ke.customer_name || "MSP Internal"}</strong></span>
                <span>Priority: <strong>{ke.priority || "P3 - Moderate"}</strong></span>
                <span>Workaround Status: <strong>{ke.workaround_status}</strong></span>
              </div>
            </div>
          </SectionCard>

          {/* Section 10: Related Change Requests */}
          <SectionCard sectionNumber={10} title="Related Change Requests" icon={GitPullRequest} defaultOpen={false}>
            {ke.related_change_number ? (
              <div className="p-3 bg-slate-50 rounded-lg border border-slate-200 text-xs flex items-center justify-between">
                <div>
                  <span className="text-[11px] font-bold text-[#64748B] block">Change Request #</span>
                  <p className="font-mono font-bold text-[#111827] text-sm">{ke.related_change_number}</p>
                  <p className="text-[#64748B] text-[11px] mt-0.5">Permanent fix remediation change implementation</p>
                </div>
                <span className="px-2.5 py-1 rounded text-xs font-bold bg-blue-50 text-blue-700 border border-blue-200">
                  {ke.fix_status}
                </span>
              </div>
            ) : (
              <p className="text-xs text-slate-500 italic">No Change Request linked to this permanent fix yet.</p>
            )}
          </SectionCard>

          {/* Section 11: Activity & Audit History */}
          <SectionCard sectionNumber={11} title="Activity & Audit History" icon={History} defaultOpen={false}>
            <div className="space-y-2 text-xs">
              <div className="p-3 bg-slate-50 rounded-lg border border-slate-200 space-y-1">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-[#111827]">KEDB Created & Published</span>
                  <span className="text-[#64748B]">{ke.created_at ? formatISTShort(ke.created_at) : "—"}</span>
                </div>
                <p className="text-[#64748B]">Published by {ke.published_by_name || "Problem Manager"}</p>
              </div>

              {ke.updated_at && (
                <div className="p-3 bg-slate-50 rounded-lg border border-slate-200 space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-[#111827]">Last Updated</span>
                    <span className="text-[#64748B]">{formatISTShort(ke.updated_at)}</span>
                  </div>
                  <p className="text-[#64748B]">Metadata and diagnostic parameters refreshed.</p>
                </div>
              )}

              {ke.retirement_reason && (
                <div className="p-3 bg-red-50/60 rounded-lg border border-red-200 space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-red-900">Known Error Retired</span>
                    <span className="text-red-700">{ke.retired_at ? formatISTShort(ke.retired_at) : "—"}</span>
                  </div>
                  <p className="text-red-800">Retired by: {ke.retired_by_name || "Problem Manager"}</p>
                  <p className="text-red-900 font-medium">Reason: {ke.retirement_reason}</p>
                </div>
              )}
            </div>
          </SectionCard>

          {/* Section 12: Attachments & Evidence */}
          <SectionCard sectionNumber={12} title="Attachments & Technical Evidence" icon={Paperclip} defaultOpen={false}>
            {ke.attachments && ke.attachments.length > 0 ? (
              <div className="flex flex-wrap gap-2 text-xs">
                {ke.attachments.map((att: any, idx: number) => (
                  <div key={idx} className="p-2.5 bg-slate-50 border border-slate-200 rounded-lg flex items-center gap-2">
                    <Paperclip className="h-3.5 w-3.5 text-[#0B3D91]" />
                    <span className="font-medium text-slate-800">{typeof att === "string" ? att : att.filename || `Evidence #${idx + 1}`}</span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-slate-500 italic">No file attachments uploaded for this Known Error.</p>
            )}
          </SectionCard>
        </div>

        {/* Right Metadata Column (1/3 width) */}
        <div className="space-y-4">
          <div className="bg-white rounded-lg border border-[#E2E8F0] shadow-2xs p-4 space-y-3.5 text-xs">
            <h3 className="text-sm font-black text-[#111827] border-b border-[#E2E8F0] pb-2">Record Governance</h3>
            <div>
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#64748B] block mb-0.5">KEDB Lifecycle</span>
              <span className={`px-2.5 py-0.5 rounded text-xs font-bold border inline-block ${ke.status === "Active" ? "bg-emerald-50 text-emerald-700 border-emerald-200" : "bg-slate-100 text-slate-600 border-slate-200"}`}>
                {ke.status}
              </span>
            </div>
            <div>
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#64748B] block mb-0.5">Workaround Status</span>
              <span className={`px-2.5 py-0.5 rounded text-xs font-bold border inline-block ${WORKAROUND_STATUS_COLORS[ke.workaround_status] || ""}`}>
                {ke.workaround_status}
              </span>
            </div>
            <div>
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#64748B] block mb-0.5">Permanent Fix Status</span>
              <span className="font-bold text-[#111827] block mt-0.5">{ke.fix_status}</span>
            </div>
            {ke.customer_name && (
              <div>
                <span className="text-[11px] font-bold uppercase tracking-wider text-[#64748B] block mb-0.5">Customer Scope</span>
                <p className="font-medium text-[#111827]">{ke.customer_name}</p>
              </div>
            )}
            <div>
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#64748B] block mb-0.5">Workaround Applications</span>
              <p className="font-bold text-[#0B3D91] text-sm">{ke.workaround_executions_count ?? executions.length}</p>
            </div>
            <div>
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#64748B] block mb-0.5">Created Date</span>
              <p className="font-medium text-[#111827]">{ke.created_at ? formatISTShort(ke.created_at) : "—"}</p>
            </div>
            <div>
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#64748B] block mb-0.5">Last Updated</span>
              <p className="font-medium text-[#111827]">{ke.updated_at ? formatISTShort(ke.updated_at) : "—"}</p>
            </div>
          </div>

          {/* Quick Problem Box */}
          <div className="bg-white rounded-lg border border-[#E2E8F0] shadow-2xs p-4 space-y-2 text-xs">
            <h3 className="text-sm font-black text-[#111827] border-b border-[#E2E8F0] pb-2">Source Problem Record</h3>
            {ke.problem_number ? (
              <Link
                to={`/problems/${ke.problem_id}`}
                className="flex items-center gap-2.5 p-3 rounded-lg border border-[#E2E8F0] hover:border-[#1F6FEB] hover:bg-[#EBF2FF] transition group"
              >
                <Layers className="h-5 w-5 text-[#0B3D91] group-hover:scale-105 transition" />
                <div className="min-w-0 flex-1">
                  <p className="font-mono font-black text-[#0B3D91] text-sm">{ke.problem_number}</p>
                  {ke.problem_title && <p className="text-[#64748B] text-[11px] line-clamp-1">{ke.problem_title}</p>}
                </div>
                <ExternalLink className="h-3.5 w-3.5 text-[#1F6FEB] ml-auto shrink-0" />
              </Link>
            ) : (
              <p className="text-[#64748B]">—</p>
            )}
          </div>
        </div>
      </div>

      {/* Workaround Review Modal */}
      {showWorkaroundReviewModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white rounded-lg shadow-2xl border border-[#E2E8F0] w-full max-w-md p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-[#E2E8F0] pb-3">
              <h3 className="text-sm font-black text-[#111827] capitalize">{showWorkaroundReviewModal} Workaround</h3>
              <button type="button" onClick={() => setShowWorkaroundReviewModal(null)} className="text-slate-400 hover:text-slate-600 cursor-pointer"><X className="h-4 w-4" /></button>
            </div>
            {showWorkaroundReviewModal === "reject" && (
              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">Rejection Reason *</label>
                <textarea
                  value={rejectionReason}
                  onChange={(e) => setRejectionReason(e.target.value)}
                  className="w-full border border-[#E2E8F0] rounded-lg p-2.5 text-xs resize-none focus:ring-2 focus:ring-[#1F6FEB] focus:outline-none"
                  rows={3}
                  placeholder="Explain why this workaround is being rejected..."
                />
              </div>
            )}
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#E2E8F0]">
              <button type="button" onClick={() => setShowWorkaroundReviewModal(null)} className="px-3.5 py-1.5 text-xs font-bold text-[#64748B] hover:bg-slate-100 rounded-lg cursor-pointer">Cancel</button>
              <button
                type="button"
                onClick={() => handleWorkaroundReview(showWorkaroundReviewModal)}
                disabled={reviewWorkaroundMutation.isPending || (showWorkaroundReviewModal === "reject" && !rejectionReason.trim())}
                className="px-4 py-1.5 text-xs font-bold text-white bg-[#0B3D91] hover:bg-[#1F6FEB] rounded-lg shadow-2xs disabled:opacity-50 cursor-pointer"
              >
                {reviewWorkaroundMutation.isPending ? "Processing..." : `Confirm ${showWorkaroundReviewModal}`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Retire Modal */}
      {showRetireModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white rounded-lg shadow-2xl border border-[#E2E8F0] w-full max-w-md p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-[#E2E8F0] pb-3">
              <h3 className="text-sm font-black text-[#111827]">Retire Known Error</h3>
              <button type="button" onClick={() => setShowRetireModal(false)} className="text-slate-400 hover:text-slate-600 cursor-pointer"><X className="h-4 w-4" /></button>
            </div>
            <div className="p-3 bg-amber-50 rounded-lg border border-amber-200 text-amber-800 text-xs">
              <AlertTriangle className="h-3.5 w-3.5 inline mr-1" />
              Retiring a Known Error marks it as decommissioned. It will no longer appear in active KEDB searches. A mandatory reason is required.
            </div>
            <div>
              <label className="text-xs font-bold text-slate-700 block mb-1">Retirement Reason *</label>
              <textarea
                value={retireReason}
                onChange={(e) => setRetireReason(e.target.value)}
                className="w-full border border-[#E2E8F0] rounded-lg p-2.5 text-xs resize-none focus:ring-2 focus:ring-[#1F6FEB] focus:outline-none"
                rows={3}
                placeholder="e.g. Permanent fix verified and deployed, root cause eliminated..."
              />
            </div>
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#E2E8F0]">
              <button type="button" onClick={() => setShowRetireModal(false)} className="px-3.5 py-1.5 text-xs font-bold text-[#64748B] hover:bg-slate-100 rounded-lg cursor-pointer">Cancel</button>
              <button
                type="button"
                onClick={handleRetire}
                disabled={!retireReason.trim() || retireMutation.isPending}
                className="px-4 py-1.5 text-xs font-bold text-white bg-[#0B3D91] hover:bg-[#1F6FEB] rounded-lg shadow-2xs disabled:opacity-50 cursor-pointer"
              >
                {retireMutation.isPending ? "Retiring..." : "Confirm Retirement"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default KnownErrorDetailPage;
