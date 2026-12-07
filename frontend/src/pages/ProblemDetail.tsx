import React, { useState, useMemo, useEffect, useRef } from "react";
import { useParams, useNavigate, useSearchParams } from "react-router-dom";
import {
  ArrowLeft,
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  Clock,
  Link2,
  Unlink,
  Edit3,
  Save,
  X,
  User,
  Users,
  ShieldAlert,
  Loader2,
  Check,
  ChevronRight,
  ChevronDown,
  History,
  FileText,
  AlertCircle,
  ExternalLink,
  PlusCircle,
  GitPullRequest,
  RotateCcw,
  Ban,
  Layers,
  GitMerge,
  CheckSquare,
  ShieldCheck,
  Shield,
  Trash2,
  MessageSquare,
  Send,
  Timer,
  UserCheck,
  Play,
  SendHorizontal,
  ClipboardCheck,
  AlertOctagon,
  ArrowRightLeft,
  ArrowRight,
  FileCheck2,
  ListChecks,
  CheckCircle,
  FileSearch,
  Wrench,
  Lock,
} from "lucide-react";
import {
  useProblem,
  useUpdateProblem,
  useUpdateProblemInvestigation,
  useUpdateProblemWorkaround,
  useResolveProblem,
  useCloseProblem,
  useReopenProblem,
  useCancelProblem,
  useUnlinkIncidentFromProblem,
  useUnlinkChildProblem,
  useProblemTimeline,
  useUpdateProblemChange,
  useAddProblemFinding,
  useResolveAllLinkedIncidents,
  useAddProblemWorkNote,
  useReviewRCA,
  useReviewKnownError,
  useUpdatePermanentFix,
  useProblemRelationships,
  useCreateProblemRelationship,
  useDeleteProblemRelationship,
  useTransferProblemOwnership,
  useTransferProblem,
  useEligibleReviewers,
  useSubmitProblemInvestigation,
  useReviewProblemInvestigation,
  useSubmitProblemRCA,
  useReviewProblemRCA,
  useSubmitProblemWorkaround,
  useReviewProblemWorkaround,
  useProblemApprovalHistory,
  type ProblemApprovalHistoryItem,
} from "../hooks/useProblems";
import { getUserTierInfo } from "../utils/roleUtils";
import { ProblemSLACard } from "../components/problem/ProblemSLACard";
import { useAssignmentGroups } from "../hooks/useAssignmentGroups";
import { useAuthStore } from "../store/authStore";
import { resolveTenantHref } from "../utils/tenantUtils";
import { LinkIncidentModal } from "../components/problem/LinkIncidentModal";
import { LinkChildProblemModal } from "../components/problem/LinkChildProblemModal";
import { VerifyProblemModal } from "../components/problem/VerifyProblemModal";
import { CreateKnownErrorModal } from "../components/problem/CreateKnownErrorModal";
import { FileUploadAttachment } from "../components/FileUploadAttachment";
import { api } from "../lib/api";

export const getPriorityBadge = (priority?: string) => {
  if (!priority) return "bg-slate-50 text-slate-600 border-slate-200 font-medium";
  const p = String(priority);
  if (p.includes("Critical") || p.includes("1")) {
    return "bg-rose-50 text-rose-700 border-rose-200 font-bold";
  }
  if (p.includes("High") || p.includes("2")) {
    return "bg-orange-50 text-orange-700 border-orange-200 font-bold";
  }
  if (p.includes("Moderate") || p.includes("3") || p.includes("Medium")) {
    return "bg-amber-50 text-amber-700 border-amber-200 font-semibold";
  }
  return "bg-slate-50 text-slate-600 border-slate-200 font-medium";
};

export const getStatusBadge = (status?: string) => {
  if (!status) return "bg-slate-100 text-slate-700 border-slate-300";
  switch (status) {
    case "New":
      return "bg-slate-100 text-slate-700 border-slate-300";
    case "Accepted":
      return "bg-sky-50 text-sky-700 border-sky-200";
    case "Assess":
      return "bg-blue-50 text-blue-700 border-blue-200";
    case "Investigation":
      return "bg-blue-50 text-blue-800 border-blue-200";
    case "Investigation Pending Approval":
      return "bg-[#EBF2FF] text-[#0B3D91] border border-[#BFDBFE]";
    case "Investigation Rework Required":
      return "bg-rose-50 text-rose-800 border-rose-200";
    case "RCA":
      return "bg-indigo-50 text-indigo-700 border-indigo-200";
    case "In Progress":
      return "bg-blue-50 text-blue-700 border-blue-200";
    case "RCA Pending Approval":
      return "bg-[#EBF2FF] text-[#0B3D91] border border-[#BFDBFE]";
    case "RCA Rework Required":
      return "bg-rose-50 text-rose-800 border-rose-200";
    case "Pending Review":
      return "bg-blue-50 text-blue-800 border-blue-200";
    case "Rework Required":
      return "bg-rose-50 text-rose-800 border-rose-200";
    case "Fix in Progress":
      return "bg-slate-100 text-slate-800 border-slate-300";
    case "Known Error":
      return "bg-[#EEF6FD] text-[#0B3D91] border border-[#BFDBFE]";
    case "Completed":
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

export function ProblemDetail() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { user } = useAuthStore();
  const tierInfo = getUserTierInfo(user);
  const isProblemManager = tierInfo.isProblemManager || tierInfo.isAdmin || tierInfo.isCustomerAdmin;

  // Safe priority & status badge helpers for internal closures
  const resolvePriorityBadge = (priority?: string) => getPriorityBadge(priority);
  const resolveStatusBadge = (status?: string) => getStatusBadge(status);

  const reviewRcaMutation = useReviewRCA();
  const reviewKnownErrorMutation = useReviewKnownError();

  const handleReviewRCA = async (action: "approve" | "reject", rejectionReason?: string) => {
    if (!id) return;
    try {
      await reviewRcaMutation.mutateAsync({
        problemId: id,
        action,
        rejection_reason: rejectionReason,
      });
      refetch();
    } catch (err: any) {
      alert(err.response?.data?.detail || "Failed to review RCA.");
    }
  };

  const handleReviewKnownError = async (action: "approve" | "reject", details?: string, reason?: string) => {
    if (!id) return;
    try {
      await reviewKnownErrorMutation.mutateAsync({
        problemId: id,
        action,
        known_error_details: details,
        rejection_reason: reason,
      });
      refetch();
    } catch (err: any) {
      alert(err.response?.data?.detail || "Failed to update Known Error status.");
    }
  };

  const { data: problem, isLoading, isError, refetch } = useProblem(id);
  const { data: timeline = [] } = useProblemTimeline(id);

  const updateMutation = useUpdateProblem();
  const investigationMutation = useUpdateProblemInvestigation();
  const workaroundMutation = useUpdateProblemWorkaround();
  const resolveMutation = useResolveProblem();
  const closeMutation = useCloseProblem();
  const reopenMutation = useReopenProblem();
  const cancelMutation = useCancelProblem();
  const unlinkMutation = useUnlinkIncidentFromProblem();
  const unlinkChildMutation = useUnlinkChildProblem();
  const changeMutation = useUpdateProblemChange();
  const findingMutation = useAddProblemFinding();
  const resolveAllMutation = useResolveAllLinkedIncidents();

  const linkedIncidents = problem?.linked_incidents || [];
  const linkedIncidentIds = useMemo(() => linkedIncidents.map((l) => l.incident_id), [linkedIncidents]);
  const activeLinkedIncidents = useMemo(() => {
    return linkedIncidents.filter((inc) => !["Resolved", "Closed", "Cancelled"].includes(inc.incident_status || ""));
  }, [linkedIncidents]);
  const activeLinkedCount = activeLinkedIncidents.length;

  // Active Tab
  const [searchParams] = useSearchParams();
  const validTabs = [
    "overview",
    "incidents",
    "relationships",
    "children",
    "investigation",
    "rca",
    "investigation_rca",
    "workaround",
    "work_notes",
    "knowledge",
    "sla",
    "activity",
  ];
  const requestedTab = searchParams.get("tab");
  const resolveInitialTab = (tab: string | null) => {
    if (tab === "rca") {
      return "rca";
    }
    if (tab === "investigation" || tab === "investigation_rca") {
      return "investigation";
    }
    return tab && validTabs.includes(tab) ? (tab as any) : "overview";
  };
  const [activeTab, setActiveTab] = useState<
    | "overview"
    | "incidents"
    | "relationships"
    | "children"
    | "investigation"
    | "rca"
    | "investigation_rca"
    | "workaround"
    | "work_notes"
    | "knowledge"
    | "sla"
    | "activity"
  >(resolveInitialTab(requestedTab));

  useEffect(() => {
    const tabParam = searchParams.get("tab");
    if (tabParam) {
      if (tabParam === "rca") {
        setActiveTab("rca");
      } else if (tabParam === "investigation" || tabParam === "investigation_rca") {
        setActiveTab("investigation");
      } else if (validTabs.includes(tabParam)) {
        setActiveTab(tabParam as any);
      }
    }
  }, [searchParams]);

  // Work Notes state
  const addWorkNoteMutation = useAddProblemWorkNote();
  const [newWorkNote, setNewWorkNote] = useState("");
  const [workNoteError, setWorkNoteError] = useState<string | null>(null);

  const handleAddWorkNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!id || !newWorkNote.trim()) return;
    setWorkNoteError(null);
    try {
      await addWorkNoteMutation.mutateAsync({
        problemId: id,
        content: newWorkNote.trim(),
      });
      setNewWorkNote("");
      refetch();
    } catch (err: any) {
      setWorkNoteError(err.response?.data?.detail || "Failed to add work note.");
    }
  };

  // Modals & Editing states
  const [isLinkModalOpen, setIsLinkModalOpen] = useState(false);
  const [isLinkChildModalOpen, setIsLinkChildModalOpen] = useState(false);
  const [isResolveModalOpen, setIsResolveModalOpen] = useState(false);
  const [isCloseModalOpen, setIsCloseModalOpen] = useState(false);
  const [isReopenModalOpen, setIsReopenModalOpen] = useState(false);
  const [isCancelModalOpen, setIsCancelModalOpen] = useState(false);
  const [isVerifyModalOpen, setIsVerifyModalOpen] = useState(false);
  const [isActionsMenuOpen, setIsActionsMenuOpen] = useState(false);
  const actionsMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (actionsMenuRef.current && !actionsMenuRef.current.contains(e.target as Node)) {
        setIsActionsMenuOpen(false);
      }
    };
    if (isActionsMenuOpen) {
      document.addEventListener("mousedown", handleOutsideClick);
    }
    return () => {
      document.removeEventListener("mousedown", handleOutsideClick);
    };
  }, [isActionsMenuOpen]);

  // Controlled Problem Relationships state
  const { data: relationships = [], refetch: refetchRelationships } = useProblemRelationships(id);
  const createRelationshipMutation = useCreateProblemRelationship();
  const deleteRelationshipMutation = useDeleteProblemRelationship();
  const [isLinkProblemRelModalOpen, setIsLinkProblemRelModalOpen] = useState(false);
  const [relTargetProblemId, setRelTargetProblemId] = useState("");
  const [relType, setRelType] = useState("Related");
  const [relReason, setRelReason] = useState("");
  const [relError, setRelError] = useState<string | null>(null);

  // Problem Transfer & Ownership state
  const transferOwnershipMutation = useTransferProblemOwnership();
  const transferProblemMutation = useTransferProblem();
  const { data: eligibleReviewers = [] } = useEligibleReviewers();
  const [isTransferOwnershipModalOpen, setIsTransferOwnershipModalOpen] = useState(false);
  const [transferTargetGroupId, setTransferTargetGroupId] = useState("");
  const [transferTargetAgentId, setTransferTargetAgentId] = useState("");
  const [newProblemManagerId, setNewProblemManagerId] = useState("");
  const [ownershipTransferReason, setOwnershipTransferReason] = useState("");
  const [ownershipTransferComments, setOwnershipTransferComments] = useState("");
  const [ownershipTransferError, setOwnershipTransferError] = useState<string | null>(null);

  // Unlink incident state
  const [unlinkTarget, setUnlinkTarget] = useState<{ id: string; ticket_number: string } | null>(null);
  const [unlinkReason, setUnlinkReason] = useState("");
  const [unlinkError, setUnlinkError] = useState<string | null>(null);

  // Unlink child problem state
  const [unlinkChildTarget, setUnlinkChildTarget] = useState<{ id: string; problem_number: string } | null>(null);
  const [unlinkChildReason, setUnlinkChildReason] = useState("");
  const [unlinkChildError, setUnlinkChildError] = useState<string | null>(null);

  // Changes state
  const [isEditingChange, setIsEditingChange] = useState(false);
  const [changeNumber, setChangeNumber] = useState("");
  const [changeTitle, setChangeTitle] = useState("");
  const [changeStatus, setChangeStatus] = useState("Draft");

  // Incremental finding state
  const [newFindingText, setNewFindingText] = useState("");

  // Investigation editing
  const [isEditingInvestigation, setIsEditingInvestigation] = useState(false);
  const [suspectedCause, setSuspectedCause] = useState("");
  const [rootCause, setRootCause] = useState("");
  const [contributingFactors, setContributingFactors] = useState("");
  const [evidenceReferences, setEvidenceReferences] = useState("");
  const [investigationFindings, setInvestigationFindings] = useState("");

  // Mandatory Approval Lifecycle Mutations & State
  const submitInvestigationMutation = useSubmitProblemInvestigation();
  const reviewInvestigationMutation = useReviewProblemInvestigation();
  const submitRcaMutation = useSubmitProblemRCA();
  const reviewRcaStageMutation = useReviewProblemRCA();
  const submitWorkaroundMutation = useSubmitProblemWorkaround();
  const reviewWorkaroundMutation = useReviewProblemWorkaround();
  const { data: approvalHistory = [], refetch: refetchApprovalHistory } = useProblemApprovalHistory(id);

  // Investigation form state
  const [investigationSummary, setInvestigationSummary] = useState("");
  const [technicalFindings, setTechnicalFindings] = useState("");
  const [investigationEvidence, setInvestigationEvidence] = useState("");
  const [investigationAgentComments, setInvestigationAgentComments] = useState("");
  const [investigationChecklist, setInvestigationChecklist] = useState<Record<string, boolean>>({
    logs_inspected: false,
    affected_ci_verified: false,
    symptoms_pattern_identified: false,
    diagnostic_evidence_collected: false,
    linked_incidents_reviewed: false,
  });
  const [investigationFile, setInvestigationFile] = useState<File | null>(null);

  // RCA form state
  const [rcaTitle, setRcaTitle] = useState("");
  const [rcaDescription, setRcaDescription] = useState("");
  const [technicalExplanation, setTechnicalExplanation] = useState("");
  const [whyOccurred, setWhyOccurred] = useState("");
  const [rcaContributingFactors, setRcaContributingFactors] = useState("");
  const [rcaCorrectiveActions, setRcaCorrectiveActions] = useState("");
  const [rcaPreventiveActions, setRcaPreventiveActions] = useState("");
  const [rcaPermanentFixRecommendation, setRcaPermanentFixRecommendation] = useState("");
  const [rcaEvidence, setRcaEvidence] = useState("");
  const [rcaCategory, setRcaCategory] = useState("Application");
  const [rcaFile, setRcaFile] = useState<File | null>(null);
  const [isSavingInvestigationRca, setIsSavingInvestigationRca] = useState(false);

  // Workaround extra state
  const [workaroundTitle, setWorkaroundTitle] = useState("");
  const [workaroundPrerequisites, setWorkaroundPrerequisites] = useState("");
  const [workaroundRisks, setWorkaroundRisks] = useState("");
  const [workaroundValidationEvidence, setWorkaroundValidationEvidence] = useState("");
  const [workaroundFile, setWorkaroundFile] = useState<File | null>(null);

  // Review Modals State
  const [isReviewInvestigationModalOpen, setIsReviewInvestigationModalOpen] = useState(false);
  const [investigationReviewAction, setInvestigationReviewAction] = useState<"approve" | "rework">("approve");
  const [investigationReviewComments, setInvestigationReviewComments] = useState("");
  const [investigationRejectionReason, setInvestigationRejectionReason] = useState("");

  const [isReviewRCAModalOpen, setIsReviewRCAModalOpen] = useState(false);
  const [rcaReviewAction, setRcaReviewAction] = useState<"approve" | "rework">("approve");
  const [rcaReviewComments, setRcaReviewComments] = useState("");
  const [rcaRejectionReason, setRcaRejectionReason] = useState("");

  const [isReviewWorkaroundModalOpen, setIsReviewWorkaroundModalOpen] = useState(false);
  const [workaroundReviewAction, setWorkaroundReviewAction] = useState<"approve" | "publish" | "reject" | "withdraw">("approve");
  const [workaroundReviewComments, setWorkaroundReviewComments] = useState("");
  const [workaroundRejectionReason, setWorkaroundRejectionReason] = useState("");

  useEffect(() => {
    if (problem) {
      setInvestigationSummary(problem.investigation_summary || "");
      setTechnicalFindings(problem.technical_findings || problem.investigation_findings || "");
      setInvestigationEvidence(problem.investigation_evidence || problem.evidence_references || "");
      setInvestigationAgentComments(problem.investigation_agent_comments || "");
      if (problem.investigation_checklist) {
        setInvestigationChecklist(problem.investigation_checklist as any);
      }

      setRcaTitle(problem.rca_title || problem.title || "");
      setRcaDescription(problem.rca_description || problem.root_cause || "");
      setTechnicalExplanation(problem.technical_explanation || "");
      setWhyOccurred(problem.why_occurred || "");
      setRcaContributingFactors(problem.contributing_factors || "");
      setRcaCorrectiveActions(problem.corrective_actions || "");
      setRcaPreventiveActions(problem.preventive_actions || "");
      setRcaPermanentFixRecommendation(problem.permanent_fix_recommendation || problem.permanent_fix_description || "");
      setRcaEvidence(problem.rca_evidence || problem.evidence_references || "");
      setRcaCategory(problem.rca_category || problem.category || "Application");

      setWorkaroundTitle(problem.workaround_title || "");
      setWorkaroundInstructions(problem.workaround_instructions || problem.workaround || "");
      setWorkaroundPrerequisites(problem.workaround_prerequisites || "");
      setWorkaroundRisks(problem.workaround_risks || "");
      setWorkaroundValidationEvidence(problem.workaround_validation_evidence || "");
      setWorkaroundStatus(problem.workaround_status || "Draft");
    }
  }, [problem]);

  // Workaround editing
  const [isEditingWorkaround, setIsEditingWorkaround] = useState(false);
  const [workaroundAvailable, setWorkaroundAvailable] = useState(false);
  const [workaroundText, setWorkaroundText] = useState("");
  const [workaroundInstructions, setWorkaroundInstructions] = useState("");
  const [workaroundStatus, setWorkaroundStatus] = useState("Draft");
  const [isKnownError, setIsKnownError] = useState(false);
  const [knownErrorDetails, setKnownErrorDetails] = useState("");

  // Resolve modal state
  const [resolutionCode, setResolutionCode] = useState("Solved Permanently");
  const [permanentFixDesc, setPermanentFixDesc] = useState("");
  const [resolutionNotes, setResolutionNotes] = useState("");
  const [verificationResult, setVerificationResult] = useState("");
  const [relatedChangeNumber, setRelatedChangeNumber] = useState("");
  const [resolveError, setResolveError] = useState<string | null>(null);
  const [resolveLinkedIncidents, setResolveLinkedIncidents] = useState(true);

  // Close modal state
  const [closureReason, setClosureReason] = useState("Root Cause Eliminated");
  const [closureNotes, setClosureNotes] = useState("");
  const [closeError, setCloseError] = useState<string | null>(null);

  // Reopen modal state
  const [reopenReason, setReopenReason] = useState("");
  const [reopenError, setReopenError] = useState<string | null>(null);

  // Cancel modal state
  const [cancellationReason, setCancellationReason] = useState("");
  const [cancelError, setCancelError] = useState<string | null>(null);

  // KEDB creation modal state
  const [isCreateKEDBOpen, setIsCreateKEDBOpen] = useState(false);

  // Assignment edit state
  const [isEditingAssignment, setIsEditingAssignment] = useState(false);
  const [selectedGroupId, setSelectedGroupId] = useState("");
  const [selectedAgentId, setSelectedAgentId] = useState("");

  const { data: groups = [] } = useAssignmentGroups(
    problem?.customer_id ? { customer_id: problem.customer_id } : undefined
  );
  const selectedGroup = groups.find((g) => g.id === selectedGroupId);
  const groupMembers = selectedGroup?.members || [];
  const problemGroups = groups.filter(
    (g) => !g.module_type || g.module_type === "problem" || g.module_type === "both"
  );
  const targetTransferGroup = groups.find((g) => g.id === transferTargetGroupId);
  const targetTransferGroupMembers = targetTransferGroup?.members || [];

  if (isLoading) {
    return (
      <div className="flex-1 flex items-center justify-center p-12 bg-[#F5F7FA]">
        <div className="text-center">
          <Loader2 className="h-8 w-8 animate-spin mx-auto text-[#1B45A8] mb-3" />
          <p className="text-xs font-bold text-slate-700">Loading problem record...</p>
        </div>
      </div>
    );
  }

  if (isError || !problem) {
    return (
      <div className="flex-1 flex items-center justify-center p-12 bg-[#F5F7FA]">
        <div className="text-center max-w-md bg-white p-6 rounded-lg border border-red-200 shadow-sm">
          <ShieldAlert className="h-10 w-10 text-red-500 mx-auto mb-2" />
          <h2 className="text-base font-extrabold text-slate-900">Problem Not Found</h2>
          <p className="text-xs text-slate-500 mt-1 mb-4">
            The problem record you requested does not exist or you lack authorization to view it.
          </p>
          <button
            type="button"
            onClick={() => navigate(resolveTenantHref("/problems", user))}
            className="px-4 py-2 text-xs font-bold text-white bg-[#1B45A8] rounded-lg hover:bg-[#153784] transition cursor-pointer"
          >
            &larr; Back to Problems
          </button>
        </div>
      </div>
    );
  }

  const startEditInvestigation = () => {
    setSuspectedCause(problem.suspected_cause || "");
    setRootCause(problem.root_cause || "");
    setContributingFactors(problem.contributing_factors || "");
    setEvidenceReferences(problem.evidence_references || "");
    setInvestigationFindings(problem.investigation_findings || "");
    setIsEditingInvestigation(true);
  };

  const handleInvestigationSubmit = async (saveAsDraft: boolean) => {
    if (!id) return;
    try {
      await submitInvestigationMutation.mutateAsync({
        problemId: id,
        data: {
          investigation_summary: investigationSummary.trim(),
          technical_findings: technicalFindings.trim(),
          investigation_evidence: investigationEvidence.trim() || undefined,
          investigation_checklist: investigationChecklist,
          investigation_agent_comments: investigationAgentComments.trim() || undefined,
          save_as_draft: saveAsDraft,
        },
      });
      refetch();
      refetchApprovalHistory();
      if (!saveAsDraft) {
        alert("Investigation findings saved successfully.");
      } else {
        alert("Investigation draft saved.");
      }
    } catch (err: any) {
      alert(err.response?.data?.detail || "Failed to submit investigation.");
    }
  };

  const handleInvestigationReview = async () => {
    if (!id) return;
    if (investigationReviewAction === "rework" && !investigationRejectionReason.trim()) {
      alert("A mandatory rejection / rework reason is required.");
      return;
    }
    try {
      await reviewInvestigationMutation.mutateAsync({
        problemId: id,
        data: {
          action: investigationReviewAction,
          review_comments: investigationReviewComments.trim() || undefined,
          rejection_reason: investigationReviewAction === "rework" ? investigationRejectionReason.trim() : undefined,
        },
      });
      setIsReviewInvestigationModalOpen(false);
      setInvestigationRejectionReason("");
      setInvestigationReviewComments("");
      refetch();
      refetchApprovalHistory();
      if (investigationReviewAction === "approve") {
        setActiveTab("rca");
      }
    } catch (err: any) {
      alert(err.response?.data?.detail || "Failed to review investigation.");
    }
  };

  const handleRcaSubmit = async (saveAsDraft: boolean) => {
    if (!id) return;
    try {
      await submitRcaMutation.mutateAsync({
        problemId: id,
        data: {
          rca_title: rcaTitle.trim(),
          rca_description: rcaDescription.trim(),
          technical_explanation: technicalExplanation.trim(),
          why_occurred: whyOccurred.trim(),
          contributing_factors: rcaContributingFactors.trim() || undefined,
          corrective_actions: rcaCorrectiveActions.trim() || undefined,
          preventive_actions: rcaPreventiveActions.trim() || undefined,
          permanent_fix_recommendation: rcaPermanentFixRecommendation.trim() || undefined,
          rca_evidence: rcaEvidence.trim() || undefined,
          rca_category: rcaCategory || undefined,
          save_as_draft: saveAsDraft,
        },
      });
      refetch();
      refetchApprovalHistory();
      if (!saveAsDraft) {
        alert("Root Cause Analysis (RCA) confirmed successfully. Problem progressed to Fix in Progress.");
      } else {
        alert("RCA draft saved.");
      }
    } catch (err: any) {
      alert(err.response?.data?.detail || "Failed to submit RCA.");
    }
  };

  const handleSaveInvestigationAndRca = async () => {
    if (!id) return;
    try {
      setIsSavingInvestigationRca(true);
      // 1. Submit investigation findings
      await submitInvestigationMutation.mutateAsync({
        problemId: id,
        data: {
          investigation_summary: investigationSummary.trim() || undefined,
          technical_findings: technicalFindings.trim() || undefined,
          investigation_evidence: investigationEvidence.trim() || undefined,
          investigation_checklist: investigationChecklist,
          investigation_agent_comments: investigationAgentComments.trim() || undefined,
          save_as_draft: false,
        },
      });

      // 2. Submit RCA findings if provided
      if (rcaTitle.trim() || rcaDescription.trim() || technicalExplanation.trim() || whyOccurred.trim()) {
        await submitRcaMutation.mutateAsync({
          problemId: id,
          data: {
            rca_title: rcaTitle.trim() || problem.title || "Root Cause Analysis",
            rca_description: rcaDescription.trim() || technicalFindings.trim() || "Confirmed root cause",
            technical_explanation: technicalExplanation.trim() || technicalFindings.trim() || "Technical explanation documented",
            why_occurred: whyOccurred.trim() || "Causal chain documented",
            contributing_factors: rcaContributingFactors.trim() || undefined,
            corrective_actions: rcaCorrectiveActions.trim() || undefined,
            preventive_actions: rcaPreventiveActions.trim() || undefined,
            permanent_fix_recommendation: rcaPermanentFixRecommendation.trim() || undefined,
            rca_evidence: rcaEvidence.trim() || undefined,
            rca_category: rcaCategory || undefined,
            save_as_draft: false,
          },
        });
      }
      refetch();
      alert("Investigation findings & Root Cause Analysis saved successfully.");
    } catch (err: any) {
      alert(err.response?.data?.detail || "Failed to save Investigation & RCA.");
    } finally {
      setIsSavingInvestigationRca(false);
    }
  };

  const handleProceedToFix = async () => {
    if (!id) return;
    try {
      await updateStatusMutation.mutateAsync({
        id,
        data: { status: "Fix in Progress" },
      });
      refetch();
      alert("Problem moved to Fix in Progress.");
    } catch (err: any) {
      alert(err.response?.data?.detail || "Failed to move problem to Fix in Progress.");
    }
  };

  const handleRcaReviewStage = async () => {
    if (!id) return;
    if (rcaReviewAction === "rework" && !rcaRejectionReason.trim()) {
      alert("A mandatory rejection / rework reason is required.");
      return;
    }
    try {
      await reviewRcaStageMutation.mutateAsync({
        problemId: id,
        data: {
          action: rcaReviewAction,
          review_comments: rcaReviewComments.trim() || undefined,
          rejection_reason: rcaReviewAction === "rework" ? rcaRejectionReason.trim() : undefined,
        },
      });
      setIsReviewRCAModalOpen(false);
      setRcaRejectionReason("");
      setRcaReviewComments("");
      refetch();
      refetchApprovalHistory();
    } catch (err: any) {
      alert(err.response?.data?.detail || "Failed to review RCA.");
    }
  };

  const handleWorkaroundSubmit = async (saveAsDraft: boolean) => {
    if (!id) return;
    try {
      await submitWorkaroundMutation.mutateAsync({
        problemId: id,
        data: {
          workaround_title: workaroundTitle.trim() || undefined,
          workaround_instructions: workaroundInstructions.trim(),
          workaround_prerequisites: workaroundPrerequisites.trim() || undefined,
          workaround_risks: workaroundRisks.trim() || undefined,
          workaround_validation_evidence: workaroundValidationEvidence.trim() || undefined,
          save_as_draft: saveAsDraft,
        },
      });
      refetch();
      refetchApprovalHistory();
      if (!saveAsDraft) {
        alert("Workaround submitted for Problem Manager approval.");
      } else {
        alert("Workaround draft saved.");
      }
    } catch (err: any) {
      alert(err.response?.data?.detail || "Failed to submit workaround.");
    }
  };

  const handleWorkaroundReviewAction = async () => {
    if (!id) return;
    if (workaroundReviewAction === "reject" && !workaroundRejectionReason.trim()) {
      alert("A mandatory rejection reason is required.");
      return;
    }
    try {
      await reviewWorkaroundMutation.mutateAsync({
        problemId: id,
        data: {
          action: workaroundReviewAction,
          review_comments: workaroundReviewComments.trim() || undefined,
          rejection_reason: workaroundReviewAction === "reject" ? workaroundRejectionReason.trim() : undefined,
        },
      });
      setIsReviewWorkaroundModalOpen(false);
      setWorkaroundRejectionReason("");
      setWorkaroundReviewComments("");
      refetch();
      refetchApprovalHistory();
    } catch (err: any) {
      alert(err.response?.data?.detail || "Failed to review workaround.");
    }
  };

  const handleSaveInvestigation = async () => {
    if (!id) return;
    try {
      await investigationMutation.mutateAsync({
        id,
        data: {
          suspected_cause: suspectedCause.trim() || undefined,
          root_cause: rootCause.trim() || undefined,
          contributing_factors: contributingFactors.trim() || undefined,
          evidence_references: evidenceReferences.trim() || undefined,
          investigation_findings: investigationFindings.trim() || undefined,
        },
      });
      setIsEditingInvestigation(false);
    } catch (err: any) {
      alert(err.response?.data?.detail || "Failed to save investigation findings.");
    }
  };

  const startEditWorkaround = () => {
    setWorkaroundAvailable(Boolean(problem.workaround_available || problem.workaround));
    setWorkaroundText(problem.workaround || "");
    setWorkaroundInstructions(problem.workaround_instructions || problem.workaround || "");
    setWorkaroundStatus(problem.workaround_status || "Draft");
    setIsKnownError(Boolean(problem.is_known_error || problem.status === "Known Error"));
    setKnownErrorDetails(problem.known_error_details || "");
    setIsEditingWorkaround(true);
  };

  const handleSaveWorkaround = async () => {
    if (!id) return;
    try {
      await workaroundMutation.mutateAsync({
        id,
        data: {
          workaround_available: workaroundAvailable,
          workaround: workaroundText.trim() || undefined,
          workaround_instructions: workaroundInstructions.trim() || undefined,
          workaround_status: workaroundStatus,
          is_known_error: isKnownError,
          known_error_details: knownErrorDetails.trim() || undefined,
        },
      });
      setIsEditingWorkaround(false);
    } catch (err: any) {
      alert(err.response?.data?.detail || "Failed to save workaround details.");
    }
  };

  const startEditChange = () => {
    setChangeNumber(problem?.related_change_number || "");
    setChangeTitle(problem?.related_change_title || "");
    setChangeStatus(problem?.related_change_status || "Approved");
    setIsEditingChange(true);
  };

  const handleSaveChange = async () => {
    if (!id) return;
    try {
      await changeMutation.mutateAsync({
        id,
        data: {
          related_change_number: changeNumber.trim() || undefined,
          related_change_title: changeTitle.trim() || undefined,
          related_change_status: changeStatus,
        },
      });
      setIsEditingChange(false);
    } catch (err: any) {
      alert(err.response?.data?.detail || "Failed to update change reference.");
    }
  };

  const handleAddFinding = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!id || !newFindingText.trim()) return;
    try {
      await findingMutation.mutateAsync({
        id,
        finding: newFindingText.trim(),
      });
      setNewFindingText("");
    } catch (err: any) {
      alert(err.response?.data?.detail || "Failed to log finding.");
    }
  };

  const handleUnlinkSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!unlinkTarget || !id) return;
    setUnlinkError(null);
    try {
      await unlinkMutation.mutateAsync({
        problemId: id,
        incidentId: unlinkTarget.id,
        reason: unlinkReason.trim() || undefined,
      });
      setUnlinkTarget(null);
      setUnlinkReason("");
    } catch (err: any) {
      setUnlinkError(err.response?.data?.detail || "Failed to unlink incident.");
    }
  };

  const handleUnlinkChildSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!unlinkChildTarget || !id) return;
    setUnlinkChildError(null);
    const reason = unlinkChildReason.trim();
    if (!reason || reason.length < 3) {
      setUnlinkChildError("A valid reason (minimum 3 characters) is required to unlink a child problem.");
      return;
    }
    try {
      await unlinkChildMutation.mutateAsync({
        parentId: id,
        childId: unlinkChildTarget.id,
        reason,
      });
      setUnlinkChildTarget(null);
      setUnlinkChildReason("");
      refetch();
    } catch (err: any) {
      setUnlinkChildError(err.response?.data?.detail || "Failed to unlink child problem.");
    }
  };

  const handleStatusChange = async (newStatus: string) => {
    if (!id) return;
    try {
      await updateMutation.mutateAsync({
        id,
        data: { status: newStatus },
      });
    } catch (err: any) {
      alert(err.response?.data?.detail || `Failed to transition status to ${newStatus}.`);
    }
  };

  const handleResolveSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!id) return;
    setResolveError(null);

    const fix = permanentFixDesc.trim();
    if (!fix) {
      setResolveError("Permanent fix / resolution details are required.");
      return;
    }

    try {
      await resolveMutation.mutateAsync({
        id,
        data: {
          permanent_resolution: fix,
          permanent_fix_description: fix,
          resolution_code: resolutionCode,
          resolution_notes: resolutionNotes.trim() || undefined,
          verification_result: verificationResult.trim() || undefined,
          related_change_number: relatedChangeNumber.trim() || undefined,
          resolve_linked_incidents: resolveLinkedIncidents,
        },
      });
      setIsResolveModalOpen(false);
    } catch (err: any) {
      const msg = err.response?.data?.detail || "Failed to resolve problem.";
      setResolveError(typeof msg === "string" ? msg : JSON.stringify(msg));
    }
  };

  const handleCloseSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!id) return;
    setCloseError(null);

    const notes = closureNotes.trim();
    if (!notes) {
      setCloseError("Closure notes are mandatory to close a problem.");
      return;
    }

    try {
      await closeMutation.mutateAsync({
        id,
        closure_reason: closureReason,
        closure_notes: notes,
      });
      setIsCloseModalOpen(false);
    } catch (err: any) {
      const msg = err.response?.data?.detail || "Failed to close problem.";
      setCloseError(typeof msg === "string" ? msg : JSON.stringify(msg));
    }
  };

  const handleReopenSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!id) return;
    setReopenError(null);

    const reason = reopenReason.trim();
    if (!reason) {
      setReopenError("Reopen reason is mandatory.");
      return;
    }

    try {
      await reopenMutation.mutateAsync({
        id,
        reopen_reason: reason,
      });
      setIsReopenModalOpen(false);
    } catch (err: any) {
      const msg = err.response?.data?.detail || "Failed to reopen problem.";
      setReopenError(typeof msg === "string" ? msg : JSON.stringify(msg));
    }
  };

  const handleCancelSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!id) return;
    setCancelError(null);

    const reason = cancellationReason.trim();
    if (!reason) {
      setCancelError("Cancellation reason is mandatory.");
      return;
    }

    try {
      await cancelMutation.mutateAsync({
        id,
        cancellation_reason: reason,
      });
      setIsCancelModalOpen(false);
    } catch (err: any) {
      const msg = err.response?.data?.detail || "Failed to cancel problem.";
      setCancelError(typeof msg === "string" ? msg : JSON.stringify(msg));
    }
  };

  const handleCreateRelationshipSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!id || !relTargetProblemId || !relReason.trim()) {
      setRelError("Target problem and a specific reason are mandatory.");
      return;
    }
    setRelError(null);
    try {
      await createRelationshipMutation.mutateAsync({
        problemId: id,
        data: {
          target_problem_id: relTargetProblemId,
          relationship_type: relType,
          reason: relReason.trim(),
        },
      });
      setIsLinkProblemRelModalOpen(false);
      setRelTargetProblemId("");
      setRelReason("");
      refetchRelationships();
      refetch();
    } catch (err: any) {
      setRelError(err?.response?.data?.detail || "Failed to link problem relationship.");
    }
  };

  const handleDeleteRelationship = async (relId: string) => {
    if (!id || !confirm("Are you sure you want to remove this problem relationship?")) return;
    try {
      await deleteRelationshipMutation.mutateAsync({ problemId: id, relationshipId: relId });
      refetchRelationships();
      refetch();
    } catch (err: any) {
      alert(err?.response?.data?.detail || "Failed to delete relationship.");
    }
  };

  const handleTransferOwnershipSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!id || !ownershipTransferReason.trim()) {
      setOwnershipTransferError("Mandatory transfer reason is required.");
      return;
    }
    setOwnershipTransferError(null);
    try {
      if (transferTargetGroupId && transferTargetGroupId !== problem.assignment_group_id) {
        // Cross-Group Transfer
        await transferProblemMutation.mutateAsync({
          problemId: id,
          data: {
            new_assignment_group_id: transferTargetGroupId,
            new_assigned_to_id: transferTargetAgentId || undefined,
            new_problem_manager_id: newProblemManagerId || undefined,
            transfer_reason: ownershipTransferReason.trim(),
            comments: ownershipTransferComments.trim() || undefined,
          },
        });
      } else if (newProblemManagerId) {
        // Manager Transfer within group
        await transferOwnershipMutation.mutateAsync({
          problemId: id,
          data: {
            new_problem_manager_id: newProblemManagerId,
            transfer_reason: ownershipTransferReason.trim(),
            comments: ownershipTransferComments.trim() || undefined,
          },
        });
      } else {
        setOwnershipTransferError("Please select a target group or problem manager.");
        return;
      }
      setIsTransferOwnershipModalOpen(false);
      setNewProblemManagerId("");
      setTransferTargetGroupId("");
      setTransferTargetAgentId("");
      setOwnershipTransferReason("");
      setOwnershipTransferComments("");
      refetch();
    } catch (err: any) {
      setOwnershipTransferError(err?.response?.data?.detail || "Failed to execute problem transfer.");
    }
  };

  const handleSaveAssignment = async () => {
    if (!id) return;
    try {
      await updateMutation.mutateAsync({
        id,
        data: {
          assignment_group_id: selectedGroupId || undefined,
          assigned_to_id: selectedAgentId || undefined,
        },
      });
      setIsEditingAssignment(false);
    } catch (err: any) {
      alert(err.response?.data?.detail || "Failed to reassign problem.");
    }
  };

  const handleResolveAllIncidents = async () => {
    if (!id) return;
    try {
      await resolveAllMutation.mutateAsync(id);
      refetch();
    } catch (err: any) {
      alert(err.response?.data?.detail || "Failed to resolve all linked incidents.");
    }
  };

  const formatDate = (dateStr?: string) => {
    if (!dateStr) return "—";
    try {
      const d = new Date(dateStr);
      return `${d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })} at ${d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: true })}`;
    } catch {
      return dateStr;
    }
  };

  const isClosed = problem.status === "Closed";
  const isCancelled = problem.status === "Cancelled";
  const isResolved = problem.status === "Resolved";

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-[#F5F7FA] overflow-y-auto p-4 lg:p-6 space-y-4">
      {/* 1. Header Toolbar & Breadcrumb */}
      <div className="bg-white p-3 sm:px-4 sm:py-3 rounded-lg border border-slate-200 shadow-2xs flex flex-col md:flex-row md:items-center justify-between gap-3">
        {/* Left: Breadcrumbs & Identification Badge */}
        <div className="flex items-center gap-2 sm:gap-2.5 shrink-0 min-w-fit">
          <button
            type="button"
            onClick={() => {
              if (problem?.status === "Closed") {
                navigate(resolveTenantHref("/problems/closed", user));
              } else {
                navigate(resolveTenantHref("/problems", user));
              }
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-bold text-slate-700 hover:bg-slate-50 hover:text-[#0B3D91] transition shadow-2xs cursor-pointer shrink-0 whitespace-nowrap"
          >
            <ArrowLeft className="h-4 w-4 text-slate-500 shrink-0" />
            <span>{problem?.status === "Closed" ? "Back to Closed Problems" : "Back to Problems"}</span>
          </button>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <span className="font-mono text-xs sm:text-sm font-black text-[#0B3D91] bg-[#EEF6FD] px-2.5 py-1 rounded-md border border-[#CFE3F6] shrink-0 whitespace-nowrap tracking-wide select-all">
              {problem.problem_number}
            </span>
            <span className="px-2 py-0.5 rounded-md text-[11px] font-bold bg-slate-100 text-slate-700 border border-slate-200 shrink-0 whitespace-nowrap">
              {problem.problem_type}
            </span>
            {problem.is_known_error && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold bg-[#EBF2FF] text-[#0B3D91] border border-[#BFDBFE] shrink-0 whitespace-nowrap">
                <BookOpen className="h-3 w-3 text-[#0B3D91] shrink-0" /> Known Error
              </span>
            )}
            {problem.is_parent && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold bg-slate-100 text-slate-800 border border-slate-300 shrink-0 whitespace-nowrap">
                <Layers className="h-3 w-3 text-[#0B3D91] shrink-0" /> Parent Problem
              </span>
            )}
          </div>
        </div>

        {/* Right: Lifecycle Action Buttons */}
        <div className="flex items-center gap-2 flex-wrap md:flex-nowrap justify-end shrink-0">
          {!isClosed && !isCancelled && (
            <>
              {problem.status === "New" && (
                <button
                  type="button"
                  onClick={() => handleStatusChange("Assess")}
                  className="px-3.5 py-1.5 text-xs font-bold text-white bg-[#1F6FEB] hover:bg-[#0B3D91] rounded-lg transition shadow-2xs cursor-pointer whitespace-nowrap shrink-0"
                >
                  Move to Assess
                </button>
              )}

              {problem.status === "Assess" && (
                <button
                  type="button"
                  onClick={() => handleStatusChange("In Progress")}
                  className="px-3.5 py-1.5 text-xs font-bold text-white bg-[#1F6FEB] hover:bg-[#0B3D91] rounded-lg transition shadow-2xs cursor-pointer whitespace-nowrap shrink-0"
                >
                  Start Investigation
                </button>
              )}

              {["In Progress", "RCA", "Fix in Progress"].includes(problem.status) && !isResolved && (
                <button
                  type="button"
                  onClick={() => {
                    setPermanentFixDesc(problem.permanent_fix_description || problem.permanent_resolution || "");
                    setResolutionNotes(problem.resolution_notes || "");
                    setRelatedChangeNumber(problem.related_change_number || "");
                    setVerificationResult(problem.verification_result || "");
                    setIsResolveModalOpen(true);
                  }}
                  className="px-3.5 py-1.5 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition shadow-2xs cursor-pointer whitespace-nowrap shrink-0 flex items-center gap-1.5"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>Resolve Problem</span>
                </button>
              )}

              {isResolved && (
                <button
                  type="button"
                  onClick={() => {
                    setClosureReason("Root Cause Eliminated");
                    setClosureNotes("");
                    setIsCloseModalOpen(true);
                  }}
                  className="px-3.5 py-1.5 text-xs font-bold text-white bg-[#0B3D91] hover:bg-[#153784] rounded-lg transition shadow-2xs cursor-pointer whitespace-nowrap shrink-0 flex items-center gap-1.5"
                >
                  <CheckSquare className="h-3.5 w-3.5" />
                  <span>Close Problem</span>
                </button>
              )}

              {!problem.is_known_error && (
                <button
                  type="button"
                  onClick={() => setIsCreateKEDBOpen(true)}
                  className="px-3 py-1.5 text-xs font-bold text-[#0B3D91] bg-[#EBF2FF] border border-[#BFDBFE] rounded-lg hover:bg-[#D8E6FF] transition shadow-2xs cursor-pointer whitespace-nowrap shrink-0 flex items-center gap-1.5"
                  title="Document diagnosed root cause and workaround in central KEDB"
                >
                  <BookOpen className="h-3.5 w-3.5 text-[#0B3D91]" />
                  <span>Mark Known Error</span>
                </button>
              )}

              {(tierInfo.isProblemManager || tierInfo.isAdmin || tierInfo.isCustomerAdmin) && (
                <button
                  type="button"
                  onClick={() => {
                    setTransferTargetGroupId(problem.assignment_group_id || "");
                    setTransferTargetAgentId(problem.assigned_to_id || "");
                    setNewProblemManagerId(problem.problem_manager_id || "");
                    setOwnershipTransferReason("");
                    setOwnershipTransferComments("");
                    setOwnershipTransferError(null);
                    setIsTransferOwnershipModalOpen(true);
                  }}
                  className="px-3 py-1.5 text-xs font-bold text-[#0B3D91] bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition shadow-2xs cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                  title="Transfer Problem to another group or manager with ownership governance"
                >
                  <ArrowRightLeft className="w-3.5 h-3.5 text-[#0B3D91]" />
                  <span>Transfer Problem</span>
                </button>
              )}

              {/* More Actions Dropdown Menu */}
              <div className="relative" ref={actionsMenuRef}>
                <button
                  type="button"
                  onClick={() => setIsActionsMenuOpen(!isActionsMenuOpen)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-bold text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded-lg shadow-2xs transition cursor-pointer whitespace-nowrap shrink-0"
                  title="Additional problem lifecycle actions"
                >
                  <span>More</span>
                  <ChevronDown className={`w-3.5 h-3.5 text-slate-500 transition-transform ${isActionsMenuOpen ? "rotate-180" : ""}`} />
                </button>

                {isActionsMenuOpen && (
                  <div className="absolute right-0 mt-1.5 w-48 rounded-lg bg-white shadow-xl border border-slate-200 py-1 z-40 animate-in fade-in duration-100">
                    {!isResolved && !["In Progress", "RCA", "Fix in Progress"].includes(problem.status) && (
                      <button
                        type="button"
                        onClick={() => {
                          setIsActionsMenuOpen(false);
                          setPermanentFixDesc(problem.permanent_fix_description || problem.permanent_resolution || "");
                          setResolutionNotes(problem.resolution_notes || "");
                          setRelatedChangeNumber(problem.related_change_number || "");
                          setVerificationResult(problem.verification_result || "");
                          setIsResolveModalOpen(true);
                        }}
                        className="w-full text-left px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 hover:text-emerald-700 flex items-center gap-2 cursor-pointer"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                        <span>Resolve Problem</span>
                      </button>
                    )}

                    {!isResolved && (
                      <button
                        type="button"
                        onClick={() => {
                          setIsActionsMenuOpen(false);
                          setClosureReason("Root Cause Eliminated");
                          setClosureNotes("");
                          setIsCloseModalOpen(true);
                        }}
                        className="w-full text-left px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 hover:text-[#0B3D91] flex items-center gap-2 cursor-pointer"
                      >
                        <CheckSquare className="w-3.5 h-3.5 text-[#0B3D91]" />
                        <span>Close Problem</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        setIsActionsMenuOpen(false);
                        setCancellationReason("");
                        setIsCancelModalOpen(true);
                      }}
                      className="w-full text-left px-3.5 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-50 flex items-center gap-2 cursor-pointer"
                    >
                      <Ban className="w-3.5 h-3.5 text-rose-600" />
                      <span>Cancel Problem</span>
                    </button>
                  </div>
                )}
              </div>
            </>
          )}

          {(isClosed || isCancelled || isResolved) && (
            <>
              {(isClosed || isResolved) && activeLinkedCount > 0 && (
                <button
                  type="button"
                  onClick={handleResolveAllIncidents}
                  disabled={resolveAllMutation.isPending}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition shadow-2xs cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>{resolveAllMutation.isPending ? "Resolving..." : `Resolve Linked Incidents (${activeLinkedCount})`}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setReopenReason("");
                  setIsReopenModalOpen(true);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition shadow-2xs cursor-pointer whitespace-nowrap shrink-0"
              >
                <RotateCcw className="h-3.5 w-3.5 text-slate-500" />
                <span>Reopen Problem</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Parent Problem Resolved — Local Verification Required Banner */}
      {problem.parent_id && problem.verification_status === "Pending" && (
        <div className="bg-amber-50 border-2 border-amber-300 rounded-lg p-4 shadow-xs flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs text-amber-950">
          <div className="flex items-start gap-3">
            <div className="p-2 rounded-lg bg-amber-200/60 text-amber-900 shrink-0 mt-0.5">
              <ShieldCheck className="h-5 w-5 text-amber-800" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-extrabold text-sm text-amber-950">
                  Parent Problem Resolved — Local Verification Required
                </span>
                <span className="px-2 py-0.5 rounded-lg text-[10px] font-extrabold bg-amber-200 text-amber-900 border border-amber-300">
                  Verification Pending
                </span>
              </div>
              <p className="text-xs text-amber-800 mt-1">
                Parent problem <span className="font-mono font-bold">{problem.parent_number}</span> has been resolved. Please verify whether the fix eliminates the incident symptoms in this customer environment before resolving this child record.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setIsVerifyModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-amber-700 hover:bg-amber-800 rounded-lg shadow-2xs transition shrink-0 cursor-pointer"
          >
            <ShieldCheck className="h-4 w-4" />
            <span>Verify Fix in This Environment</span>
          </button>
        </div>
      )}

      {/* Parent Problem Reference Banner */}
      {problem.parent_number && (
        <div className="bg-blue-50 border border-blue-200 rounded-lg p-3.5 shadow-2xs flex items-center justify-between text-xs text-blue-900">
          <div className="flex items-center gap-2.5">
            <Layers className="h-4 w-4 text-[#1B45A8] shrink-0" />
            <div>
              <span>This problem is correlated as a child problem under Parent Problem </span>
              <button
                type="button"
                onClick={() => navigate(resolveTenantHref(`/problems/${problem.parent_id}`, user))}
                className="font-mono font-bold text-[#1B45A8] hover:underline"
              >
                {problem.parent_number} {problem.parent_title ? `(${problem.parent_title})` : ""}
              </button>
              <p className="text-[11px] text-blue-700 mt-0.5">
                Technical remediation and shared root cause are managed on the parent record.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => navigate(resolveTenantHref(`/problems/${problem.parent_id}`, user))}
            className="inline-flex items-center gap-1 px-3 py-1 text-xs font-bold text-[#1B45A8] bg-white border border-blue-300 rounded-lg hover:bg-blue-50 transition cursor-pointer"
          >
            View Parent
          </button>
        </div>
      )}

      {/* Duplicate Merged Banner */}
      {problem.duplicate_of_number && (
        <div className="bg-slate-100 border border-slate-300 rounded-lg p-3.5 shadow-2xs flex items-center justify-between text-xs text-slate-800">
          <div className="flex items-center gap-2.5">
            <GitMerge className="h-4 w-4 text-slate-600 shrink-0" />
            <div>
              <span>This problem was closed as a duplicate and merged into Master Problem </span>
              <button
                type="button"
                onClick={() => navigate(resolveTenantHref(`/problems/${problem.duplicate_of_id}`, user))}
                className="font-mono font-bold text-[#1B45A8] hover:underline"
              >
                {problem.duplicate_of_number} {problem.duplicate_of_title ? `(${problem.duplicate_of_title})` : ""}
              </button>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Merged by {problem.merged_by_name || "Agent"} on {formatDate(problem.merged_at)}.
                {problem.merged_reason ? ` Reason: ${problem.merged_reason}` : ""}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => navigate(resolveTenantHref(`/problems/${problem.duplicate_of_id}`, user))}
            className="inline-flex items-center gap-1 px-3 py-1 text-xs font-bold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition cursor-pointer"
          >
            View Master Problem
          </button>
        </div>
      )}

      {/* 2. Top Banner Card */}
      <div className="bg-white rounded-lg border border-slate-200 p-4 sm:p-5 shadow-2xs space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <div className="space-y-1 flex-1">
            <h1 className="text-lg sm:text-xl font-extrabold text-slate-900 leading-snug">
              {problem.title}
            </h1>
            <p className="text-xs text-slate-600 font-normal leading-relaxed">
              {problem.description}
            </p>
          </div>

          <div className="flex sm:flex-col items-end gap-1.5 shrink-0">
            <span
              className={`inline-flex items-center px-3 py-1 rounded-lg text-xs font-extrabold border ${
                problem.status === "Resolved"
                  ? "bg-emerald-50 text-emerald-700 border-emerald-300"
                  : problem.status === "Closed"
                  ? "bg-slate-100 text-slate-600 border-slate-300"
                  : problem.status === "Cancelled"
                  ? "bg-rose-50 text-rose-700 border-rose-200"
                  : "bg-blue-50 text-blue-700 border-blue-300"
              }`}
            >
              {problem.status}
            </span>
            <span className="text-[11px] text-slate-400 font-medium">
              Priority: <span className="font-bold text-slate-700">{problem.priority}</span>
            </span>
          </div>
        </div>

        {/* Meta Pills Strip */}
        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100 text-xs text-slate-600">
          <span className="font-semibold text-slate-800">
            Category: <span className="font-bold text-[#1B45A8]">{problem.category}</span>
          </span>
          <span className="text-slate-300">•</span>
          <span>
            Group:{" "}
            <span className="font-semibold text-slate-900">
              {problem.assignment_group_name || problem.assigned_group || "Unassigned"}
            </span>
          </span>
          <span className="text-slate-300">•</span>
          <span>
            Owner:{" "}
            <span className="font-semibold text-slate-900">
              {problem.assigned_to_name || "Unassigned"}
            </span>
          </span>
          <span className="text-slate-300">•</span>
          <span>
            Customer:{" "}
            <span className="font-semibold text-slate-900">
              {!problem.customer_name || problem.customer_name === "nan" ? "MSP Internal" : problem.customer_name}
            </span>
          </span>
          {problem.affected_service && (
            <>
              <span className="text-slate-300">•</span>
              <span>
                Service: <span className="font-semibold text-slate-900">{problem.affected_service}</span>
              </span>
            </>
          )}
        </div>
      </div>

      {/* Active linked incidents resolution reminder banner */}
      {(problem.status === "Resolved" || problem.status === "Closed") && activeLinkedCount > 0 && (
        <div className="bg-amber-50 border border-amber-200 rounded-lg p-3.5 flex flex-wrap items-center justify-between gap-3 animate-in fade-in">
          <div className="flex items-center gap-2.5">
            <AlertTriangle className="h-5 w-5 text-amber-600 shrink-0" />
            <div>
              <p className="text-xs font-bold text-amber-900">
                This problem is {problem.status}, but {activeLinkedCount} linked incident{activeLinkedCount > 1 ? "s are" : " is"} still active.
              </p>
              <p className="text-[11px] text-amber-700 mt-0.5">
                Click "Resolve All Linked Incidents" to update their status to Resolved and notify the requesters.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleResolveAllIncidents}
            disabled={resolveAllMutation.isPending}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition shadow-2xs cursor-pointer disabled:opacity-50 shrink-0"
          >
            <CheckCircle2 className="h-4 w-4" />
            {resolveAllMutation.isPending ? "Resolving..." : `Resolve All Linked Incidents (${activeLinkedCount})`}
          </button>
        </div>
      )}

      {/* 2. ITIL Problem Management Lifecycle Stepper */}
      <div className="bg-white px-4 py-3 rounded-lg border border-slate-200 shadow-2xs">
        <div className="flex items-center justify-between gap-1 overflow-x-auto scrollbar-none py-1">
          {[
            { id: "New", label: "New", desc: "Logged" },
            { id: "Assess", label: "Assess", desc: "Triage" },
            { id: "Investigation", label: "Investigation", desc: "Diagnosis" },
            { id: "RCA", label: "RCA", desc: "Root Cause" },
            { id: "Fix in Progress", label: "Fix in Progress", desc: "Engineering" },
            { id: "Resolved", label: "Resolved", desc: "Verified" },
            { id: "Closed", label: "Closed", desc: "Complete" },
          ].map((stage, idx) => {
            const currentIdx = (() => {
              switch (problem.status) {
                case "New": return 0;
                case "Assess": return 1;
                case "Investigation":
                case "Under Investigation":
                case "Investigation Pending Approval":
                case "Investigation Rework Required": return 2;
                case "RCA":
                case "RCA Pending Approval":
                case "RCA Rework Required": return 3;
                case "Fix in Progress":
                case "In Progress": return 4;
                case "Resolved": return 5;
                case "Closed": return 6;
                default: return 0;
              }
            })();

            const isPassed = idx < currentIdx;
            const isCurrent = idx === currentIdx;

            return (
              <React.Fragment key={stage.id}>
                {idx > 0 && (
                  <div className={`h-0.5 min-w-[14px] flex-1 transition-colors ${
                    isPassed ? "bg-[#0B3D91]" : "bg-slate-200"
                  }`} />
                )}
                <div className="flex flex-col items-center shrink-0 min-w-[76px] text-center">
                  <div className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-black transition-all ${
                    isPassed
                      ? "bg-[#0B3D91] text-white shadow-2xs"
                      : isCurrent
                      ? "bg-[#1F6FEB] text-white ring-4 ring-blue-100 shadow-xs"
                      : "bg-slate-100 text-slate-400 border border-slate-200"
                  }`}>
                    {isPassed ? (
                      <Check className="w-3.5 h-3.5 stroke-[3]" />
                    ) : (
                      idx + 1
                    )}
                  </div>
                  <span className={`text-[11px] mt-1.5 font-bold whitespace-nowrap ${
                    isCurrent ? "text-[#0B3D91]" : isPassed ? "text-slate-800" : "text-slate-400"
                  }`}>
                    {stage.label}
                  </span>
                  <span className="text-[9.5px] font-medium text-slate-400 whitespace-nowrap">
                    {stage.desc}
                  </span>
                </div>
              </React.Fragment>
            );
          })}
        </div>
      </div>

      {/* 3. Navigation Tabs */}
      <div className="flex items-center gap-1 border-b border-slate-200 bg-white px-2 py-1.5 rounded-lg shadow-2xs overflow-x-auto scrollbar-thin">
        <button
          type="button"
          onClick={() => setActiveTab("overview")}
          className={`shrink-0 whitespace-nowrap px-3 py-1.5 text-xs font-bold rounded-md transition cursor-pointer ${
            activeTab === "overview"
              ? "bg-[#1B45A8] text-white shadow-2xs"
              : "text-slate-600 hover:bg-slate-100"
          }`}
        >
          Overview
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("incidents")}
          className={`shrink-0 whitespace-nowrap flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-md transition cursor-pointer ${
            activeTab === "incidents"
              ? "bg-[#1B45A8] text-white shadow-2xs"
              : "text-slate-600 hover:bg-slate-100"
          }`}
        >
          <span>Related Incidents</span>
          <span className={`px-1.5 py-0.2 rounded-lg text-[10px] font-mono shrink-0 whitespace-nowrap ${activeTab === "incidents" ? "bg-white/20 text-white" : "bg-slate-200 text-slate-700"}`}>
            {linkedIncidents.length}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("relationships")}
          className={`shrink-0 whitespace-nowrap flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-md transition cursor-pointer ${
            activeTab === "relationships"
              ? "bg-[#1B45A8] text-white shadow-2xs"
              : "text-slate-600 hover:bg-slate-100"
          }`}
        >
          <GitMerge className="h-3.5 w-3.5 shrink-0" />
          <span>Relationships</span>
          {(Boolean(problem.parent_id) || Boolean(problem.is_parent) || Boolean(problem.duplicate_of_id) || Boolean(problem.related_change_number)) && (
            <span className={`w-2 h-2 rounded-full shrink-0 ${activeTab === "relationships" ? "bg-white" : "bg-blue-600"}`} />
          )}
        </button>

        {problem.is_parent && (
          <button
            type="button"
            onClick={() => setActiveTab("children")}
            className={`shrink-0 whitespace-nowrap flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-md transition cursor-pointer ${
              activeTab === "children"
                ? "bg-[#1B45A8] text-white shadow-2xs"
                : "text-slate-600 hover:bg-slate-100"
            }`}
          >
            <Layers className="h-3.5 w-3.5 shrink-0" />
            <span>Child Problems</span>
            <span
              className={`px-1.5 py-0.2 rounded-lg text-[10px] font-mono shrink-0 whitespace-nowrap ${
                activeTab === "children"
                  ? "bg-white/20 text-white"
                  : "bg-blue-100 text-[#0B3D91]"
              }`}
            >
              {problem.child_problems?.length || problem.child_problems_count || 0}
            </span>
          </button>
        )}

        <button
          type="button"
          onClick={() => setActiveTab("investigation")}
          className={`shrink-0 whitespace-nowrap flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-md transition cursor-pointer ${
            activeTab === "investigation" || activeTab === "investigation_rca"
              ? "bg-[#1B45A8] text-white shadow-2xs"
              : "text-slate-600 hover:bg-slate-100"
          }`}
        >
          <FileSearch className="h-3.5 w-3.5 shrink-0" />
          <span>1. Investigation</span>
          {(problem.investigation_findings || problem.investigation_summary) && (
            <span className={`px-1.5 py-0.2 rounded text-[10px] font-bold shrink-0 ${
              activeTab === "investigation" || activeTab === "investigation_rca" ? "bg-white/20 text-white" : "bg-blue-100 text-[#0B3D91]"
            }`}>
              Documented
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("rca")}
          className={`shrink-0 whitespace-nowrap flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-md transition cursor-pointer ${
            activeTab === "rca"
              ? "bg-[#1B45A8] text-white shadow-2xs"
              : "text-slate-600 hover:bg-slate-100"
          }`}
        >
          <FileCheck2 className="h-3.5 w-3.5 shrink-0" />
          <span>2. RCA</span>
          {problem.root_cause && (
            <span className={`px-1.5 py-0.2 rounded text-[10px] font-bold shrink-0 ${
              activeTab === "rca" ? "bg-white/20 text-white" : "bg-emerald-100 text-emerald-800"
            }`}>
              Cause Identified
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("workaround")}
          className={`shrink-0 whitespace-nowrap flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-md transition cursor-pointer ${
            activeTab === "workaround"
              ? "bg-[#1B45A8] text-white shadow-2xs"
              : "text-slate-600 hover:bg-slate-100"
          }`}
        >
          <span>Workaround</span>
          {problem.workaround_status && (
            <span className={`px-1.5 py-0.2 rounded text-[10px] font-bold shrink-0 ${
              problem.workaround_status === "Published" || problem.workaround_status === "Approved"
                ? activeTab === "workaround" ? "bg-white/20 text-white" : "bg-emerald-100 text-emerald-800"
                : problem.workaround_status === "Pending Approval"
                ? activeTab === "workaround" ? "bg-white/20 text-white" : "bg-blue-100 text-[#0B3D91]"
                : activeTab === "workaround" ? "bg-white/20 text-white" : "bg-slate-200 text-slate-700"
            }`}>
              {problem.workaround_status}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("work_notes")}
          className={`shrink-0 whitespace-nowrap flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-md transition cursor-pointer ${
            activeTab === "work_notes"
              ? "bg-[#1B45A8] text-white shadow-2xs"
              : "text-slate-600 hover:bg-slate-100"
          }`}
        >
          <MessageSquare className="h-3.5 w-3.5 shrink-0" />
          <span>Work Notes</span>
          <span
            className={`px-1.5 py-0.2 rounded-lg text-[10px] font-mono shrink-0 whitespace-nowrap ${
              activeTab === "work_notes"
                ? "bg-white/20 text-white"
                : "bg-blue-100 text-[#1B45A8]"
            }`}
          >
            {problem.work_notes?.length || 0}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("sla")}
          className={`shrink-0 whitespace-nowrap flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-md transition cursor-pointer ${
            activeTab === "sla"
              ? "bg-[#1B45A8] text-white shadow-2xs"
              : "text-slate-600 hover:bg-slate-100"
          }`}
        >
          <Timer className="h-3.5 w-3.5 shrink-0" />
          <span>SLA</span>
          {problem.sla && (
            <span
              className={`px-1.5 py-0.2 rounded-lg text-[10px] font-mono shrink-0 whitespace-nowrap ${
                activeTab === "sla"
                  ? "bg-white/20 text-white"
                  : problem.sla.resolution?.is_completed
                  ? "bg-emerald-100 text-emerald-800"
                  : problem.sla.resolution?.is_breached
                  ? "bg-rose-100 text-rose-800"
                  : "bg-blue-100 text-[#1B45A8]"
              }`}
            >
              {problem.sla.resolution?.is_completed ? "Met" : problem.sla.resolution?.is_breached ? "Breached" : "Active"}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("activity")}
          className={`shrink-0 whitespace-nowrap flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-md transition cursor-pointer ${
            activeTab === "activity"
              ? "bg-[#1B45A8] text-white shadow-2xs"
              : "text-slate-600 hover:bg-slate-100"
          }`}
        >
          <span>Activity</span>
          <span className={`px-1.5 py-0.2 rounded-lg text-[10px] font-mono shrink-0 whitespace-nowrap ${activeTab === "activity" ? "bg-white/20 text-white" : "bg-slate-200 text-slate-700"}`}>
            {timeline.length}
          </span>
        </button>
      </div>

      {/* 4. Tab Contents */}
      {/* ── TAB 1: OVERVIEW ── */}
      {activeTab === "overview" && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div className="lg:col-span-2 space-y-4">
            <div className="bg-white rounded-lg border border-slate-200 p-5 shadow-2xs space-y-4">
              <h2 className="text-xs font-extrabold text-slate-500 uppercase tracking-wider">
                Problem Description & Details
              </h2>
              <div className="text-xs text-slate-800 leading-relaxed whitespace-pre-wrap bg-slate-50 p-4 rounded-lg border border-slate-200">
                {problem.description}
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 pt-2 text-xs">
                <div>
                  <span className="text-slate-400 block text-[11px]">Problem Type</span>
                  <span className="font-bold text-slate-900">{problem.problem_type}</span>
                </div>
                <div>
                  <span className="text-slate-400 block text-[11px]">Source</span>
                  <span className="font-bold text-slate-900">{problem.source}</span>
                </div>
                <div>
                  <span className="text-slate-400 block text-[11px]">Category</span>
                  <span className="font-bold text-slate-900">{problem.category}</span>
                </div>
                <div>
                  <span className="text-slate-400 block text-[11px]">Subcategory</span>
                  <span className="font-bold text-slate-900">{problem.subcategory || "None"}</span>
                </div>
                <div>
                  <span className="text-slate-400 block text-[11px]">Impact</span>
                  <span className="font-bold text-slate-900">{problem.impact}</span>
                </div>
                <div>
                  <span className="text-slate-400 block text-[11px]">Urgency</span>
                  <span className="font-bold text-slate-900">{problem.urgency}</span>
                </div>
              </div>
            </div>

            {/* Quick Status of Investigation & Workaround */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="bg-white rounded-lg border border-slate-200 p-4 shadow-2xs space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-extrabold text-slate-600">Root Cause Status</span>
                  <span className={`text-[10.5px] font-bold px-2 py-0.5 rounded-lg ${problem.root_cause ? "bg-emerald-50 text-emerald-700 border border-emerald-200" : "bg-amber-50 text-amber-700 border border-amber-200"}`}>
                    {problem.root_cause ? "Confirmed" : "Investigating"}
                  </span>
                </div>
                <p className="text-xs text-slate-600 line-clamp-3">
                  {problem.root_cause || problem.suspected_cause || "No root cause confirmed yet."}
                </p>
              </div>

              <div className="bg-white rounded-lg border border-slate-200 p-4 shadow-2xs space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-extrabold text-slate-600">Workaround Status</span>
                  <span className={`text-[10.5px] font-bold px-2 py-0.5 rounded-lg ${problem.workaround_available ? "bg-emerald-50 text-emerald-700 border border-emerald-200" : "bg-slate-100 text-slate-600 border border-slate-200"}`}>
                    {problem.workaround_available ? "Available" : "None"}
                  </span>
                </div>
                <p className="text-xs text-slate-600 line-clamp-3">
                  {problem.workaround || "No workaround documented."}
                </p>
              </div>
            </div>

            {/* Core Problem Analysis & Work Notes Section */}
            <div className="bg-white rounded-lg border border-slate-200 p-5 shadow-2xs space-y-5">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div>
                  <h2 className="text-xs font-extrabold text-slate-700 uppercase tracking-wider">
                    Problem Analysis & Work Notes
                  </h2>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    Standard investigation fields and multi-agent append-only staff journal
                  </p>
                </div>
              </div>

              {/* 1. Investigation Notes */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-800">1. Investigation Notes</span>
                  <button
                    type="button"
                    onClick={() => {
                      startEditInvestigation();
                      setActiveTab("investigation");
                    }}
                    className="text-[11px] font-bold text-[#1B45A8] hover:underline cursor-pointer"
                  >
                    Edit Investigation
                  </button>
                </div>
                <div className="p-3 bg-slate-50 rounded-lg border border-slate-200 text-xs text-slate-700 whitespace-pre-wrap">
                  {problem.investigation_findings || problem.suspected_cause || "No investigation notes logged yet. Use the Investigation tab to log findings."}
                </div>
              </div>

              {/* 2. Root Cause Analysis (RCA) */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-800">2. Root Cause Analysis (RCA)</span>
                  <div className="flex items-center gap-2">
                    <span className={`text-[10px] font-bold px-2 py-0.5 rounded-lg ${problem.root_cause ? "bg-emerald-50 text-emerald-700 border border-emerald-200" : "bg-amber-50 text-amber-700 border border-amber-200"}`}>
                      {problem.root_cause ? "Root Cause Confirmed" : "Under RCA Investigation"}
                    </span>
                    <button
                      type="button"
                      onClick={() => setActiveTab("rca")}
                      className="text-[11px] font-bold text-[#1B45A8] hover:underline cursor-pointer"
                    >
                      {problem.root_cause ? "View / Edit RCA" : "Perform RCA"}
                    </button>
                  </div>
                </div>
                <div className="p-3 bg-slate-50 rounded-lg border border-slate-200 text-xs text-slate-700 whitespace-pre-wrap">
                  {problem.root_cause || "Root cause analysis has not yet been documented. Document the underlying defect during the RCA stage."}
                </div>
              </div>

              {/* 3. Workaround */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-800">3. Workaround</span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        startEditWorkaround();
                        setActiveTab("workaround");
                      }}
                      className="text-[11px] font-bold text-[#1B45A8] hover:underline cursor-pointer"
                    >
                      Edit Workaround
                    </button>
                  </div>
                </div>
                <div className="p-3 bg-slate-50 rounded-lg border border-slate-200 text-xs text-slate-700 whitespace-pre-wrap">
                  {problem.workaround || problem.workaround_instructions || "No workaround documented."}
                </div>
              </div>

              {/* 4. Resolution Notes */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-800">4. Resolution Notes</span>
                  <span className={`text-[10px] font-bold px-2 py-0.5 rounded-lg ${problem.permanent_fix_description || problem.permanent_resolution ? "bg-emerald-50 text-emerald-700 border border-emerald-200" : "bg-slate-100 text-slate-600 border border-slate-200"}`}>
                    {problem.permanent_fix_description || problem.permanent_resolution ? "Permanent Fix Documented" : "Resolution Pending"}
                  </span>
                </div>
                <div className="p-3 bg-slate-50 rounded-lg border border-slate-200 text-xs text-slate-700 whitespace-pre-wrap">
                  {problem.permanent_fix_description || problem.permanent_resolution || problem.resolution_notes || "Problem not yet resolved. Permanent fix details will be documented upon resolution."}
                </div>
                {problem.resolution_code && (
                  <p className="text-[11px] text-slate-500">
                    Resolution Code: <strong className="text-slate-800">{problem.resolution_code}</strong>
                    {problem.resolved_by_name && ` by ${problem.resolved_by_name}`}
                    {problem.resolved_at && ` on ${formatDate(problem.resolved_at)}`}
                  </p>
                )}
              </div>

              {/* 5. Work Notes (Append-only journal) */}
              <div className="space-y-3 pt-3 border-t border-slate-100">
                <div className="flex items-center justify-between">
                  <div>
                    <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                      <MessageSquare className="w-3.5 h-3.5 text-[#1B45A8]" />
                      5. Work Notes (Staff Journal — Append-Only)
                    </span>
                    <p className="text-[10.5px] text-slate-400">
                      Multiple authorized agents can append entries. Each note permanently records author and timestamp.
                    </p>
                  </div>
                  <span className="text-[11px] font-mono text-slate-500">
                    {problem.work_notes?.length || 0} note(s)
                  </span>
                </div>

                {/* Add Work Note Input */}
                <form onSubmit={handleAddWorkNote} className="space-y-2 bg-slate-50 p-3 rounded-lg border border-slate-200">
                  <textarea
                    rows={2}
                    value={newWorkNote}
                    onChange={(e) => setNewWorkNote(e.target.value)}
                    placeholder="Type technical work notes, updates, call summaries, or debug logs..."
                    className="w-full text-xs rounded-lg border border-slate-300 p-2.5 focus:outline-hidden focus:ring-2 focus:ring-[#1B45A8] bg-white"
                  />
                  {workNoteError && (
                    <p className="text-xs text-rose-600 font-medium">{workNoteError}</p>
                  )}
                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={addWorkNoteMutation.isPending || !newWorkNote.trim()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-white bg-[#1B45A8] hover:bg-[#153784] rounded-lg transition disabled:opacity-50 cursor-pointer"
                    >
                      {addWorkNoteMutation.isPending ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          Posting...
                        </>
                      ) : (
                        <>
                          <Send className="w-3.5 h-3.5" />
                          Add Work Note
                        </>
                      )}
                    </button>
                  </div>
                </form>

                {/* Work Notes Feed */}
                <div className="space-y-2.5 max-h-[380px] overflow-y-auto pr-1">
                  {problem.work_notes && problem.work_notes.length > 0 ? (
                    problem.work_notes.map((wn) => (
                      <div key={wn.id} className="p-3 rounded-lg border border-slate-200 bg-white shadow-2xs space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <div className="flex items-center gap-2">
                            <div className="w-5 h-5 rounded-full bg-blue-100 text-[#1B45A8] font-bold text-[10px] flex items-center justify-center">
                              {(wn.author_name || "A").charAt(0).toUpperCase()}
                            </div>
                            <span className="font-bold text-slate-900">{wn.author_name || wn.author_email || "Agent"}</span>
                            {wn.author_role && (
                              <span className="text-[10px] px-1.5 py-0.2 rounded-sm bg-slate-100 text-slate-600 font-medium">
                                {wn.author_role}
                              </span>
                            )}
                          </div>
                          <span className="text-[10.5px] text-slate-400 font-mono">
                            {formatDate(wn.created_at)}
                          </span>
                        </div>
                        <p className="text-xs text-slate-700 whitespace-pre-wrap pl-7">
                          {wn.content}
                        </p>
                      </div>
                    ))
                  ) : (
                    <div className="text-center py-4 text-slate-400 bg-slate-50/50 rounded-lg border border-dashed border-slate-200 text-xs">
                      No work notes recorded yet.
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Right Column: Ownership & Metadata */}
          <div className="space-y-4">
            <div className="bg-white rounded-lg border border-slate-200 p-4 shadow-2xs space-y-3 text-xs">
              <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                <span className="font-bold text-slate-900">Assignment & Scope</span>
                {isProblemManager && !isClosed && !isCancelled && (
                  !isEditingAssignment ? (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedGroupId(problem.assignment_group_id || "");
                        setSelectedAgentId(problem.assigned_to_id || "");
                        setIsEditingAssignment(true);
                      }}
                      className="text-[11px] font-bold text-[#1B45A8] hover:underline"
                    >
                      Edit
                    </button>
                  ) : (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={handleSaveAssignment}
                        className="text-[11px] font-bold text-emerald-600 hover:underline"
                      >
                        Save
                      </button>
                      <button
                        type="button"
                        onClick={() => setIsEditingAssignment(false)}
                        className="text-[11px] font-bold text-slate-400 hover:text-slate-600"
                      >
                        Cancel
                      </button>
                    </div>
                  )
                )}
              </div>

              {!isEditingAssignment ? (
                <div className="space-y-2.5">
                  <div>
                    <span className="text-slate-400 block text-[11px]">Work Mode</span>
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10.5px] font-bold mt-0.5 bg-blue-50 text-[#1B45A8] border border-blue-200">
                      {problem.work_mode === "Delegated Resolution" ? (
                        <>
                          <Users className="w-3 h-3" />
                          <span>Delegated Resolution (Multi-Agent)</span>
                        </>
                      ) : (
                        <>
                          <UserCheck className="w-3 h-3" />
                          <span>Individual Resolution (Single Owner)</span>
                        </>
                      )}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400 block text-[11px]">Problem Manager</span>
                    <span className="font-bold text-slate-900">
                      {problem.problem_manager_name || "Unassigned"}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400 block text-[11px]">Assignment Group</span>
                    <span className="font-bold text-slate-900">
                      {problem.assignment_group_name || problem.assigned_group || "Unassigned"}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400 block text-[11px]">Primary Technical Owner</span>
                    <span className="font-bold text-slate-900">
                      {problem.primary_technical_owner_name || problem.assigned_to_name || "Unassigned"}
                    </span>
                  </div>
                  {problem.target_resolution_date && (
                    <div>
                      <span className="text-slate-400 block text-[11px]">Target Resolution Date</span>
                      <span className="font-bold text-slate-900 font-mono text-[11px]">
                        {formatDate(problem.target_resolution_date)}
                      </span>
                    </div>
                  )}
                  <div>
                    <span className="text-slate-400 block text-[11px]">Customer Scope</span>
                    <span className="font-bold text-slate-900">
                      {!problem.customer_name || problem.customer_name === "nan" ? "MSP Internal (All Customers)" : problem.customer_name}
                    </span>
                  </div>
                </div>
              ) : (
                <div className="space-y-2.5">
                  <div>
                    <label className="text-slate-400 block text-[11px] mb-0.5">Group</label>
                    <select
                      value={selectedGroupId}
                      onChange={(e) => {
                        setSelectedGroupId(e.target.value);
                        setSelectedAgentId("");
                      }}
                      className="w-full text-xs p-1.5 rounded border border-slate-300"
                    >
                      <option value="">None</option>
                      {groups.map((g: any) => (
                        <option key={g.id} value={g.id}>
                          {g.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="text-slate-400 block text-[11px] mb-0.5">Owner</label>
                    <select
                      value={selectedAgentId}
                      onChange={(e) => setSelectedAgentId(e.target.value)}
                      disabled={!selectedGroupId}
                      className="w-full text-xs p-1.5 rounded border border-slate-300 disabled:bg-slate-50"
                    >
                      <option value="">Unassigned</option>
                      {groupMembers.map((m: any) => (
                        <option key={m.user_id || m.id} value={m.user_id || m.id}>
                          {m.user?.full_name || m.user?.email || m.name || m.email}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              )}
            </div>

            <div className="bg-white rounded-lg border border-slate-200 p-4 shadow-2xs space-y-2.5 text-xs">
              <span className="font-bold text-slate-900 block border-b border-slate-100 pb-2">
                Timestamps & Auditing
              </span>
              <div>
                <span className="text-slate-400 block text-[11px]">Created At</span>
                <span className="font-medium text-slate-800">{formatDate(problem.created_at)}</span>
              </div>
              {problem.resolved_at && (
                <div>
                  <span className="text-slate-400 block text-[11px]">Resolved At</span>
                  <span className="font-medium text-slate-800">{formatDate(problem.resolved_at)}</span>
                </div>
              )}
              {problem.closed_at && (
                <div>
                  <span className="text-slate-400 block text-[11px]">Closed At</span>
                  <span className="font-medium text-slate-800">{formatDate(problem.closed_at)}</span>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ── TAB 2: RELATED INCIDENTS ── */}
      {activeTab === "incidents" && (
        <div className="bg-white rounded-lg border border-slate-200 shadow-2xs overflow-hidden space-y-4 p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-extrabold text-slate-900">Linked Incident Records</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Incidents caused by or exhibiting the symptoms of this underlying problem.
              </p>
            </div>
            <div className="flex items-center gap-2">
              {activeLinkedCount > 0 && (
                <button
                  type="button"
                  onClick={handleResolveAllIncidents}
                  disabled={resolveAllMutation.isPending}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition shadow-2xs cursor-pointer disabled:opacity-50"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  {resolveAllMutation.isPending ? "Resolving..." : `Resolve All Active Incidents (${activeLinkedCount})`}
                </button>
              )}
              {!isClosed && !isCancelled && (
                <button
                  type="button"
                  onClick={() => setIsLinkModalOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-white bg-[#1B45A8] hover:bg-[#153784] rounded-lg transition shadow-2xs cursor-pointer"
                >
                  <Link2 className="h-4 w-4" /> Link Incident
                </button>
              )}
            </div>
          </div>

          <div className="overflow-x-auto border border-slate-200 rounded-lg">
            <table className="w-full text-left divide-y divide-slate-200 text-xs">
              <thead className="bg-slate-100 text-[11px] font-extrabold uppercase text-slate-600">
                <tr>
                  <th className="py-2.5 px-3 text-left whitespace-nowrap min-w-[105px]">Incident Number</th>
                  <th className="py-2.5 px-3 text-left whitespace-nowrap min-w-[200px] max-w-[320px]">Title</th>
                  <th className="py-2.5 px-3 text-center whitespace-nowrap min-w-[95px]">Priority</th>
                  <th className="py-2.5 px-3 text-center whitespace-nowrap min-w-[95px]">Status</th>
                  <th className="py-2.5 px-3 text-left whitespace-nowrap min-w-[120px]">Assigned Owner</th>
                  <th className="py-2.5 px-3 text-center whitespace-nowrap min-w-[110px]">Created At</th>
                  <th className="py-2.5 px-3 text-center whitespace-nowrap min-w-[80px]">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {linkedIncidents.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-slate-500">
                      No incidents linked yet. Click "Link Incident" to associate recurring tickets.
                    </td>
                  </tr>
                ) : (
                  linkedIncidents.map((link) => (
                    <tr key={link.id} className="hover:bg-slate-50 transition">
                      <td className="py-2 px-3 font-mono font-bold text-[#1B45A8] whitespace-nowrap align-middle">
                        <button
                          type="button"
                          onClick={() => navigate(resolveTenantHref(`/incidents/${link.incident_id}`, user), { state: { from: resolveTenantHref(`/problems/${id}`, user) } })}
                          className="hover:underline flex items-center gap-1 cursor-pointer"
                        >
                          <span>{link.incident_number || link.incident_id}</span>
                          <ExternalLink className="h-3 w-3 text-slate-400" />
                        </button>
                      </td>
                      <td className="py-2 px-3 font-medium text-slate-800 min-w-[200px] max-w-[320px] whitespace-nowrap align-middle" title={link.incident_title}>
                        <div className="truncate font-medium text-slate-800 max-w-[300px]" title={link.incident_title}>
                          {link.incident_title || "—"}
                        </div>
                      </td>
                      <td className="py-2 px-3 text-center whitespace-nowrap align-middle">
                        <span className="px-2 py-0.5 rounded-lg text-[10px] font-bold bg-slate-100 text-slate-700">
                          {link.incident_priority || "—"}
                        </span>
                      </td>
                      <td className="py-2 px-3 text-center whitespace-nowrap align-middle">
                        <span className="px-2 py-0.5 rounded-lg text-[10px] font-bold bg-blue-50 text-blue-700 border border-blue-200">
                          {link.incident_status || "—"}
                        </span>
                      </td>
                      <td className="py-2 px-3 text-slate-700 whitespace-nowrap align-middle truncate max-w-[150px]">
                        {link.incident_assigned_to || "Unassigned"}
                      </td>
                      <td className="py-2 px-3 text-center text-slate-500 whitespace-nowrap align-middle">
                        {formatDate(link.incident_created_at)}
                      </td>
                      <td className="py-2 px-3 text-center whitespace-nowrap align-middle">
                        {!isClosed && !isCancelled && (
                          <button
                            type="button"
                            onClick={() => {
                              setUnlinkTarget({
                                id: link.incident_id,
                                ticket_number: link.incident_number || link.incident_id,
                              });
                              setUnlinkReason("");
                              setUnlinkError(null);
                            }}
                            className="text-rose-600 hover:text-rose-800 text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                            title="Unlink this incident with audit reason"
                          >
                            <Unlink className="h-3.5 w-3.5" /> Unlink
                          </button>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ── TAB: UNIFIED RELATIONSHIPS ── */}
      {activeTab === "relationships" && (
        <div className="space-y-4">
          {/* 1. Parent Problem Relationship */}
          <div className="bg-white rounded-lg border border-slate-200 p-5 shadow-2xs space-y-3">
            <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
              <Layers className="h-4 w-4 text-[#1B45A8]" />
              Parent Problem Hierarchy
            </h3>
            {problem.parent_id ? (
              <div className="p-4 rounded-lg bg-blue-50/70 border border-blue-200 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-bold text-sm text-[#1B45A8]">
                      {problem.parent_number || "Parent Problem"}
                    </span>
                    {problem.parent_title && (
                      <span className="font-extrabold text-slate-900">
                        — {problem.parent_title}
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-3 mt-1.5 text-slate-600">
                    <span>
                      <strong>Local Verification:</strong>{" "}
                      <span className={`px-2 py-0.5 rounded text-[10px] font-bold border ${
                        problem.verification_status === "Verified"
                          ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                          : problem.verification_status === "Failed"
                          ? "bg-rose-50 text-rose-700 border-rose-200"
                          : problem.verification_status === "Pending"
                          ? "bg-amber-100 text-amber-900 border-amber-300"
                          : "bg-slate-100 text-slate-600 border-slate-200"
                      }`}>
                        {problem.verification_status || "Not Required"}
                      </span>
                    </span>
                    {problem.verified_by_name && (
                      <span>Verified by: {problem.verified_by_name} on {formatDate(problem.verified_at)}</span>
                    )}
                  </div>
                  {problem.verification_notes && (
                    <p className="mt-1.5 text-[11px] text-slate-700 italic bg-white p-2 rounded border border-blue-100">
                      <strong>Verification Notes:</strong> {problem.verification_notes}
                    </p>
                  )}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {problem.verification_status === "Pending" && (
                    <button
                      type="button"
                      onClick={() => setIsVerifyModalOpen(true)}
                      className="px-3 py-1.5 text-xs font-bold text-white bg-amber-700 hover:bg-amber-800 rounded-lg shadow-2xs transition cursor-pointer"
                    >
                      Verify Fix in Environment
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => navigate(resolveTenantHref(`/problems/${problem.parent_id}`, user))}
                    className="px-3 py-1.5 text-xs font-bold text-[#1B45A8] bg-white border border-blue-300 rounded-lg hover:bg-blue-50 transition cursor-pointer"
                  >
                    View Parent Record
                  </button>
                </div>
              </div>
            ) : problem.is_parent ? (
              <div className="p-4 rounded-lg bg-[#EEF6FD] border border-[#CFE3F6] text-xs text-[#0B3D91] flex items-center justify-between">
                <div>
                  <span className="font-extrabold text-[#0B3D91]">This problem is a Parent Problem Record</span>
                  <p className="text-[11px] text-slate-600 mt-0.5">
                    Coordinating {problem.child_problems?.length || problem.child_problems_count || 0} correlated customer child problem(s).
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setIsLinkChildModalOpen(true)}
                  className="px-3 py-1.5 text-xs font-bold text-white bg-[#1B45A8] hover:bg-[#153784] rounded-lg transition shadow-2xs cursor-pointer"
                >
                  + Link Another Child
                </button>
              </div>
            ) : (
              <p className="text-xs text-slate-500 italic p-3 bg-slate-50 rounded-lg border border-slate-100">
                This problem is not linked to any parent problem.
              </p>
            )}
          </div>

          {/* 2. Correlated Child Problems (if parent or has children) */}
          {(problem.is_parent || (problem.child_problems && problem.child_problems.length > 0)) && (
            <div className="bg-white rounded-lg border border-slate-200 p-5 shadow-2xs space-y-3">
              <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                <div>
                  <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                    <Layers className="h-4 w-4 text-[#1B45A8]" />
                    Correlated Child Problems ({problem.child_problems?.length || 0})
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Customer-scoped problems inheriting remediation from this parent record.
                  </p>
                </div>
                {!isClosed && !isCancelled && (
                  <button
                    type="button"
                    onClick={() => setIsLinkChildModalOpen(true)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-white bg-[#1B45A8] hover:bg-[#153784] rounded-lg transition shadow-2xs cursor-pointer"
                  >
                    <PlusCircle className="h-3.5 w-3.5" /> Link Child Problem
                  </button>
                )}
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/80 text-[11px] font-extrabold uppercase text-slate-600">
                      <th className="py-2.5 px-3">Problem #</th>
                      <th className="py-2.5 px-3">Title</th>
                      <th className="py-2.5 px-3">Customer</th>
                      <th className="py-2.5 px-3 text-center">Priority</th>
                      <th className="py-2.5 px-3 text-center">Status</th>
                      <th className="py-2.5 px-3">Assigned Group</th>
                      <th className="py-2.5 px-3">Assigned Owner</th>
                      <th className="py-2.5 px-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {(problem.child_problems || []).map((c) => (
                      <tr key={c.id} className="hover:bg-slate-50 transition">
                        <td className="py-2.5 px-3 font-mono font-bold text-[#1B45A8]">
                          <button
                            type="button"
                            onClick={() => navigate(resolveTenantHref(`/problems/${c.id}`, user))}
                            className="hover:underline font-mono font-bold text-[#1B45A8]"
                          >
                            {c.problem_number}
                          </button>
                        </td>
                        <td className="py-2.5 px-3 font-semibold text-slate-900 max-w-xs truncate">{c.title}</td>
                        <td className="py-2.5 px-3 text-slate-600">{!c.customer_name || c.customer_name.toLowerCase() === "nan" ? "MSP Internal" : c.customer_name}</td>
                        <td className="py-2.5 px-3 text-center">
                          <span className={`px-2 py-0.5 rounded text-[10px] font-bold border ${resolvePriorityBadge(c.priority)}`}>
                            {c.priority}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-center">
                          <span className={`px-2 py-0.5 rounded text-[10px] font-bold border ${resolveStatusBadge(c.status)}`}>
                            {c.status}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-slate-600">{c.assignment_group_name || "Unassigned"}</td>
                        <td className="py-2.5 px-3 text-slate-600">{c.assigned_to_name || "Unassigned"}</td>
                        <td className="py-2.5 px-3 text-right">
                          <button
                            type="button"
                            onClick={() => {
                              setUnlinkChildTarget({ id: c.id, problem_number: c.problem_number });
                              setUnlinkChildReason("");
                              setUnlinkChildError(null);
                            }}
                            className="text-rose-600 hover:text-rose-800 font-bold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Unlink className="h-3.5 w-3.5" /> Unlink
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* 3. Duplicate Merged Relationships */}
          <div className="bg-white rounded-lg border border-slate-200 p-5 shadow-2xs space-y-3">
            <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
              <GitMerge className="h-4 w-4 text-[#1B45A8]" />
              Duplicate Problem Correlation
            </h3>
            {problem.duplicate_of_id ? (
              <div className="p-4 rounded-lg bg-slate-100 border border-slate-300 text-xs text-slate-800 flex items-center justify-between">
                <div>
                  <span className="font-extrabold text-slate-900">
                    Merged into Master Problem:{" "}
                    <button
                      type="button"
                      onClick={() => navigate(resolveTenantHref(`/problems/${problem.duplicate_of_id}`, user))}
                      className="font-mono text-[#1B45A8] hover:underline"
                    >
                      {problem.duplicate_of_number} {problem.duplicate_of_title ? `(${problem.duplicate_of_title})` : ""}
                    </button>
                  </span>
                  <p className="text-[11px] text-slate-500 mt-1">
                    Merged by {problem.merged_by_name || "Agent"} on {formatDate(problem.merged_at)}.
                    {problem.merged_reason ? ` Reason: ${problem.merged_reason}` : ""}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => navigate(resolveTenantHref(`/problems/${problem.duplicate_of_id}`, user))}
                  className="px-3 py-1.5 text-xs font-bold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition cursor-pointer"
                >
                  View Master Problem
                </button>
              </div>
            ) : (
              <p className="text-xs text-slate-500 italic p-3 bg-slate-50 rounded-lg border border-slate-100">
                This problem is not merged into any duplicate master record.
              </p>
            )}
          </div>


          {/* 5. Controlled Problem Relationships (Peer Links) */}
          <div className="bg-white rounded-lg border border-slate-200 p-5 shadow-2xs space-y-3">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100">
              <div>
                <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                  <Link2 className="h-4 w-4 text-[#1B45A8]" />
                  Controlled Problem Relationships ({relationships.length})
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Controlled problem peer relationships: Duplicate, Related, and Parent/Child without destructive merging.
                </p>
              </div>
              {!isClosed && !isCancelled && (
                <button
                  type="button"
                  onClick={() => {
                    setRelTargetProblemId("");
                    setRelReason("");
                    setRelType("Related");
                    setRelError(null);
                    setIsLinkProblemRelModalOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-white bg-[#1B45A8] hover:bg-[#153784] rounded-lg transition shadow-2xs cursor-pointer"
                >
                  <PlusCircle className="h-3.5 w-3.5" /> Link Existing Problem
                </button>
              )}
            </div>

            {relationships.length === 0 ? (
              <p className="text-xs text-slate-500 italic p-3 bg-slate-50 rounded-lg border border-slate-100">
                No peer problem relationships linked to this record.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/80 text-[11px] font-extrabold uppercase text-slate-600">
                      <th className="py-2 px-3">Relationship</th>
                      <th className="py-2 px-3">Linked Problem</th>
                      <th className="py-2 px-3">Status</th>
                      <th className="py-2 px-3">Reason / Justification</th>
                      <th className="py-2 px-3">Linked By</th>
                      <th className="py-2 px-3">Date</th>
                      <th className="py-2 px-3 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {relationships.map((rel: any) => {
                      const isOutgoing = rel.source_problem_id === problem.id;
                      const displayNum = isOutgoing ? rel.target_problem_number : (rel.source_problem_number || "Related");
                      const displayTitle = isOutgoing ? rel.target_problem_title : rel.source_problem_title;
                      const displayStatus = isOutgoing ? rel.target_problem_status : rel.source_problem_status;
                      const targetId = isOutgoing ? rel.target_problem_id : rel.source_problem_id;

                      return (
                        <tr key={rel.id} className="hover:bg-slate-50 transition">
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <span className={`px-2 py-0.5 rounded text-[10.5px] font-bold border ${
                              rel.relationship_type === "Duplicate"
                                ? "bg-rose-50 text-rose-700 border-rose-200"
                                : rel.relationship_type === "Parent" || rel.relationship_type === "Child"
                                ? "bg-[#EEF6FD] text-[#0B3D91] border-[#CFE3F6]"
                                : "bg-blue-50 text-[#0B3D91] border-blue-200"
                            }`}>
                              {rel.relationship_type}
                            </span>
                          </td>
                          <td className="py-2.5 px-3">
                            <button
                              type="button"
                              onClick={() => navigate(resolveTenantHref(`/problems/${targetId}`, user))}
                              className="font-mono font-bold text-[#1B45A8] hover:underline"
                            >
                              {displayNum || targetId}
                            </button>
                            {displayTitle && (
                              <p className="text-slate-700 font-medium truncate max-w-xs">{displayTitle}</p>
                            )}
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-slate-100 text-slate-700 border border-slate-200">
                              {displayStatus || "Active"}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-slate-700 max-w-sm">
                            {rel.reason}
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap text-slate-600">
                            {rel.created_by_name || "Problem Manager"}
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap text-slate-500 font-mono text-[11px]">
                            {formatDate(rel.created_at)}
                          </td>
                          <td className="py-2.5 px-3 text-right whitespace-nowrap">
                            {!isClosed && !isCancelled && (
                              <button
                                type="button"
                                onClick={() => handleDeleteRelationship(rel.id)}
                                className="text-rose-600 hover:text-rose-800 p-1 rounded hover:bg-rose-50 transition cursor-pointer"
                                title="Unlink relationship"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* 6. Problem Transfer & Ownership History */}
          {((problem.transfer_history && problem.transfer_history.length > 0) || (problem.problem_manager_ownership_history && problem.problem_manager_ownership_history.length > 0)) && (
            <div className="bg-white rounded-lg border border-slate-200 p-5 shadow-2xs space-y-3">
              <div className="pb-2 border-b border-slate-100">
                <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                  <ArrowRightLeft className="h-4 w-4 text-[#0B3D91]" />
                  Problem Transfer & Ownership History ({((problem.transfer_history?.length || 0) + (problem.problem_manager_ownership_history?.length || 0))})
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Chronological audit of cross-group problem transfers and Problem Manager handovers.
                </p>
              </div>

              <div className="space-y-2">
                {problem.transfer_history?.map((th: any, idx: number) => (
                  <div key={`th-${idx}`} className="p-3 bg-[#EEF6FD]/70 border border-[#1F6FEB]/30 rounded-lg text-xs space-y-1.5">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-bold text-[#0B3D91] bg-white px-2 py-0.5 rounded border border-[#CFE3F6]">
                          Group: {th.previous_group_name || "Unassigned"} &rarr; {th.new_group_name}
                        </span>
                        {th.new_assigned_to_name && (
                          <span className="text-slate-600 font-medium">
                            (Owner: {th.previous_assigned_to_name || "Unassigned"} &rarr; {th.new_assigned_to_name})
                          </span>
                        )}
                      </div>
                      <span className="text-slate-500 font-mono text-[11px]">
                        {formatDate(th.transferred_at)}
                      </span>
                    </div>
                    {th.transfer_reason && <p className="text-slate-800"><strong>Reason:</strong> {th.transfer_reason}</p>}
                    {th.comments && <p className="text-slate-600 italic">Notes: {th.comments}</p>}
                    <p className="text-[10.5px] text-slate-400">Authorized & Transferred by: {th.transferred_by_name || "Manager"}</p>
                  </div>
                ))}

                {problem.problem_manager_ownership_history?.map((h: any, idx: number) => (
                  <div key={`pm-${idx}`} className="p-3 bg-slate-50 border border-slate-200 rounded-lg text-xs space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-slate-700">
                        Manager: {h.previous_problem_manager_name || h.previous_manager_name || "Initial"} &rarr; {h.new_problem_manager_name || h.new_manager_name || h.new_problem_manager_id}
                      </span>
                      <span className="text-slate-500 font-mono text-[11px]">
                        {formatDate(h.transferred_at || h.timestamp)}
                      </span>
                    </div>
                    {h.reason && <p className="text-slate-700"><strong>Reason:</strong> {h.reason}</p>}
                    {h.comments && <p className="text-slate-600 italic">Comments: {h.comments}</p>}
                    <p className="text-[10.5px] text-slate-400">Transferred by: {h.transferred_by_name || "Manager"}</p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ── TAB: CHILD PROBLEMS (FOR PARENT PROBLEM) ── */}
      {activeTab === "children" && (
        <div className="bg-white rounded-lg border border-slate-200 p-5 shadow-2xs space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-200">
            <div>
              <h2 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                <Layers className="h-4 w-4 text-[#1B45A8]" />
                Correlated Child Problems ({problem.child_problems?.length || 0})
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Underlying customer-specific problems linked to this parent technical issue.
                {problem.auto_resolve_children
                  ? " Auto-resolution on parent resolution is ENABLED for records that do not require separate customer verification."
                  : " Manual environment verification is required prior to resolving child records."}
              </p>
            </div>
            {!isClosed && !isCancelled && (
              <button
                type="button"
                onClick={() => setIsLinkChildModalOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold text-white bg-[#1B45A8] hover:bg-[#163888] transition shadow-2xs cursor-pointer"
              >
                <Link2 className="h-3.5 w-3.5" />
                Link Child Problems
              </button>
            )}
          </div>

          {/* Child Problems Table */}
          <div className="border border-slate-200 rounded-lg overflow-x-auto">
            <table className="w-full text-left text-xs divide-y divide-slate-200">
              <thead className="bg-slate-50 text-[11px] font-extrabold uppercase text-slate-600">
                <tr>
                  <th className="py-2.5 px-4">Problem ID</th>
                  <th className="py-2.5 px-3">Title</th>
                  <th className="py-2.5 px-3 text-center">Status</th>
                  <th className="py-2.5 px-3 text-center">Priority</th>
                  <th className="py-2.5 px-3">Customer</th>
                  <th className="py-2.5 px-3">Assigned Owner</th>
                  <th className="py-2.5 px-3 text-center">Created Date</th>
                  {!isClosed && !isCancelled && (
                    <th className="py-2.5 px-4 text-center">Action</th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {(!problem.child_problems || problem.child_problems.length === 0) ? (
                  <tr>
                    <td colSpan={8} className="py-8 text-center text-slate-400">
                      No child problems currently linked to this parent. Click &quot;Link Child Problems&quot; to correlate existing issues.
                    </td>
                  </tr>
                ) : (
                  problem.child_problems.map((child) => (
                    <tr key={child.id} className="hover:bg-slate-50/80 transition">
                      <td className="py-2.5 px-4 font-mono font-bold text-[#1B45A8]">
                        <button
                          type="button"
                          onClick={() => navigate(resolveTenantHref(`/problems/${child.id}`, user))}
                          className="hover:underline cursor-pointer"
                        >
                          {child.problem_number}
                        </button>
                      </td>
                      <td className="py-2.5 px-3 font-medium text-slate-900 max-w-[280px] truncate" title={child.title}>
                        {child.title}
                      </td>
                      <td className="py-2.5 px-3 text-center">
                        <span className="px-2 py-0.5 rounded-lg text-[10px] font-bold bg-slate-100 text-slate-700">
                          {child.status}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-center">
                        <span className="px-2 py-0.5 rounded-lg text-[10px] font-bold bg-slate-50 text-slate-700 border border-slate-200">
                          {child.priority}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-slate-700">
                        {!child.customer_name || child.customer_name.toLowerCase() === "nan" ? "MSP Internal" : child.customer_name}
                      </td>
                      <td className="py-2.5 px-3 text-slate-700">
                        {child.assigned_to_name || "Unassigned"}
                      </td>
                      <td className="py-2.5 px-3 text-center text-slate-500 text-[11px]">
                        {formatDate(child.created_at)}
                      </td>
                      {!isClosed && !isCancelled && (
                        <td className="py-2.5 px-4 text-center">
                          <button
                            type="button"
                            onClick={() => {
                              setUnlinkChildTarget({ id: child.id, problem_number: child.problem_number });
                              setUnlinkChildReason("");
                              setUnlinkChildError(null);
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-bold text-rose-600 hover:text-rose-800 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-md transition cursor-pointer"
                          >
                            <Unlink className="h-3 w-3" /> Unlink
                          </button>
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ── TAB: 1. INVESTIGATION FINDINGS (SIDE-BY-SIDE TAB) ── */}
      {(activeTab === "investigation" || activeTab === "investigation_rca") && (
        <div className="bg-white rounded-lg border border-slate-200 p-5 shadow-2xs space-y-5">
          {/* Sub-tab Navigation (Side-by-Side Switcher) */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setActiveTab("investigation")}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-lg transition cursor-pointer bg-[#0B3D91] text-white shadow-2xs"
              >
                <FileSearch className="h-3.5 w-3.5" />
                <span>1. Investigation Findings</span>
                {(problem.investigation_findings || problem.investigation_summary) && (
                  <span className="px-1.5 py-0.2 rounded text-[10px] font-bold bg-white/20 text-white">
                    ✓
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => setActiveTab("rca")}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-lg transition cursor-pointer bg-slate-100 text-slate-700 hover:bg-slate-200"
              >
                <FileCheck2 className="h-3.5 w-3.5" />
                <span>2. Root Cause Analysis (RCA)</span>
                {problem.root_cause && (
                  <span className="px-1.5 py-0.2 rounded text-[10px] font-bold bg-emerald-100 text-emerald-800">
                    ✓
                  </span>
                )}
              </button>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setActiveTab("rca")}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-[#0B3D91] bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-lg shadow-2xs transition cursor-pointer"
              >
                <span>Proceed to 2. RCA</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Header Banner */}
          <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-50 p-3 rounded-lg border border-slate-200">
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-xs font-black text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                  <ListChecks className="h-4 w-4 text-[#0B3D91]" />
                  <span>1. Technical Investigation Findings</span>
                </h3>
                {(problem.investigation_findings || problem.investigation_summary) && (
                  <span className="px-2 py-0.5 rounded text-[10.5px] font-bold bg-blue-100 text-[#0B3D91] border border-blue-200 inline-flex items-center gap-1">
                    <Check className="w-3 h-3" /> Findings Documented
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Inspect logs, verify affected configuration items, diagnose symptoms, and log technical findings.
              </p>
            </div>
            <span className="px-2 py-0.5 rounded text-[10.5px] font-bold bg-white text-slate-700 border border-slate-200 shadow-2xs">
              Status: {problem.status}
            </span>
          </div>

          {/* Simplified 3-item Investigation Checklist */}
          <div className="bg-slate-50 p-3.5 rounded-lg border border-slate-200 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-800">
                Investigation Checklist (3 Verification Steps)
              </span>
              <span className="text-[11px] text-slate-500 font-medium">
                {[investigationChecklist["logs_inspected"], investigationChecklist["affected_ci_verified"], investigationChecklist["symptoms_pattern_identified"]].filter(Boolean).length} / 3 verified
              </span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2 text-xs">
              {[
                { key: "logs_inspected", label: "Application, server, database, or network logs inspected" },
                { key: "affected_ci_verified", label: "Affected services & Configuration Items (CIs) verified" },
                { key: "symptoms_pattern_identified", label: "Technical symptoms, error codes, and patterns identified" },
              ].map(({ key, label }) => {
                const isChecked = !!investigationChecklist[key];
                const isLocked = isClosed || isCancelled;
                return (
                  <label
                    key={key}
                    className={`flex items-start gap-2 p-2 rounded-lg border text-xs cursor-pointer transition ${
                      isChecked
                        ? "bg-blue-50/50 border-[#0B3D91]/30 text-slate-900 font-semibold"
                        : "bg-white border-slate-200 text-slate-600 hover:bg-slate-50"
                    }`}
                  >
                    <input
                      type="checkbox"
                      disabled={isLocked}
                      checked={isChecked}
                      onChange={(e) => {
                        if (isLocked) return;
                        setInvestigationChecklist((prev) => ({ ...prev, [key]: e.target.checked }));
                      }}
                      className="mt-0.5 rounded text-[#0B3D91] focus:ring-[#0B3D91]"
                    />
                    <span>{label}</span>
                  </label>
                );
              })}
            </div>
          </div>

          {/* Investigation Inputs */}
          <div className="space-y-3 text-xs">
            <div>
              <label className="block font-bold text-slate-800 mb-1">
                Investigation Summary <span className="text-red-500">*</span>
              </label>
              <textarea
                rows={2}
                disabled={isClosed || isCancelled}
                value={investigationSummary}
                onChange={(e) => setInvestigationSummary(e.target.value)}
                placeholder="High-level overview of symptoms, failure scope, and initial diagnosis..."
                className="w-full p-2.5 rounded-lg border border-slate-300 font-medium text-xs text-slate-800 bg-white disabled:bg-slate-50 focus:outline-hidden focus:border-[#0B3D91]"
              />
            </div>

            <div>
              <label className="block font-bold text-slate-800 mb-1">
                Technical Findings <span className="text-red-500">*</span>{" "}
                <span className="text-[11px] font-normal text-slate-500">
                  (Merged diagnostic evidence, error logs, stack traces, and investigation notes)
                </span>
              </label>
              <textarea
                rows={3}
                disabled={isClosed || isCancelled}
                value={technicalFindings}
                onChange={(e) => setTechnicalFindings(e.target.value)}
                placeholder="Document technical diagnosis, stack traces, error codes, log evidence, and investigation notes..."
                className="w-full p-2.5 rounded-lg border border-slate-300 font-medium text-xs text-slate-800 bg-white disabled:bg-slate-50 focus:outline-hidden focus:border-[#0B3D91]"
              />
            </div>

            {/* Single Optional Investigation Evidence Attachment */}
            <FileUploadAttachment
              selectedFile={investigationFile}
              onFileSelect={(file) => {
                setInvestigationFile(file);
                if (file) {
                  const ref = `[Attached Diagnostic Evidence: ${file.name}]`;
                  setInvestigationEvidence((prev) => prev ? `${prev}\n${ref}` : ref);
                }
              }}
              maxSizeBytes={2 * 1024 * 1024}
              label="Attach Diagnostic Evidence (Document or Image, Max 2MB)"
              disabled={isClosed || isCancelled}
            />
          </div>

          {/* Investigation Actions Footer */}
          {!isClosed && !isCancelled && (
            <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100">
              <span className="text-[11px] text-[#64748B]">
                Document technical investigation findings and diagnostic evidence.
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={submitInvestigationMutation.isPending}
                  onClick={() => handleInvestigationSubmit(true)}
                  className="px-3.5 py-1.5 text-xs font-bold text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded-lg shadow-2xs transition cursor-pointer disabled:opacity-50"
                >
                  Save Draft
                </button>
                <button
                  type="button"
                  disabled={submitInvestigationMutation.isPending || !investigationSummary.trim() || !technicalFindings.trim()}
                  onClick={() => handleInvestigationSubmit(false)}
                  className="px-4 py-1.5 text-xs font-bold text-white bg-[#0B3D91] hover:bg-[#1F6FEB] rounded-lg shadow-2xs transition cursor-pointer disabled:opacity-50 flex items-center gap-1.5"
                >
                  <CheckCircle className="h-3.5 w-3.5" />
                  <span>{submitInvestigationMutation.isPending ? "Saving..." : "Save Investigation Findings"}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab("rca")}
                  className="px-3.5 py-1.5 text-xs font-bold text-[#0B3D91] bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-lg shadow-2xs transition cursor-pointer flex items-center gap-1.5"
                >
                  <span>Proceed to 2. RCA</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ── TAB: 2. ROOT CAUSE ANALYSIS (RCA) (SIDE-BY-SIDE TAB) ── */}
      {activeTab === "rca" && (
        <div className="bg-white rounded-lg border border-slate-200 p-5 shadow-2xs space-y-5">
          {/* Sub-tab Navigation (Side-by-Side Switcher) */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setActiveTab("investigation")}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-lg transition cursor-pointer bg-slate-100 text-slate-700 hover:bg-slate-200"
              >
                <FileSearch className="h-3.5 w-3.5" />
                <span>1. Investigation Findings</span>
                {(problem.investigation_findings || problem.investigation_summary) && (
                  <span className="px-1.5 py-0.2 rounded text-[10px] font-bold bg-blue-100 text-[#0B3D91]">
                    ✓
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => setActiveTab("rca")}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-lg transition cursor-pointer bg-[#0B3D91] text-white shadow-2xs"
              >
                <FileCheck2 className="h-3.5 w-3.5" />
                <span>2. Root Cause Analysis (RCA)</span>
                {problem.root_cause && (
                  <span className="px-1.5 py-0.2 rounded text-[10px] font-bold bg-white/20 text-white">
                    ✓
                  </span>
                )}
              </button>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={() => setActiveTab("investigation")}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-slate-700 bg-slate-100 hover:bg-slate-200 border border-slate-300 rounded-lg shadow-2xs transition cursor-pointer"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>Back to 1. Investigation</span>
              </button>

              {(problem.root_cause || problem.rca_description) && !problem.is_known_error && (
                <button
                  type="button"
                  onClick={() => setIsCreateKEDBOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-[#0B3D91] bg-[#EEF2F6] hover:bg-[#D0D7DE] border border-[#BFDBFE] rounded-lg shadow-2xs transition cursor-pointer"
                >
                  <BookOpen className="h-3.5 w-3.5" />
                  <span>Publish to Known Error DB</span>
                </button>
              )}

              {(problem.root_cause || problem.rca_description) && !isClosed && !isCancelled && problem.status !== "Fix in Progress" && problem.status !== "Resolved" && problem.status !== "Closed" && (
                <button
                  type="button"
                  onClick={handleProceedToFix}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg shadow-2xs transition cursor-pointer"
                >
                  <Wrench className="h-3.5 w-3.5" />
                  <span>Move to Fix in Progress</span>
                </button>
              )}
            </div>
          </div>

          {/* Header Banner */}
          <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-50 p-3 rounded-lg border border-slate-200">
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-xs font-black text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                  <FileCheck2 className="h-4 w-4 text-[#0B3D91]" />
                  <span>2. Root Cause Analysis (RCA)</span>
                </h3>
                {(problem.root_cause || problem.rca_title || problem.rca_description) && (
                  <span className="px-2 py-0.5 rounded text-[10.5px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 inline-flex items-center gap-1">
                    <Check className="w-3 h-3" /> Root Cause Confirmed
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Confirm underlying technical failure mechanism, 5-Whys causal analysis, permanent resolution plan, and preventive measures.
              </p>
            </div>
            <span className="px-2 py-0.5 rounded text-[10.5px] font-bold bg-white text-slate-700 border border-slate-200 shadow-2xs">
              Status: {problem.status}
            </span>
          </div>

          {/* Investigation Findings Reference Card */}
          {(problem.investigation_findings || problem.investigation_summary || investigationSummary || technicalFindings) && (
            <div className="bg-blue-50/50 p-3 rounded-lg border border-blue-200/60 text-xs">
              <div className="flex items-center justify-between mb-1">
                <span className="font-bold text-[#0B3D91] flex items-center gap-1.5">
                  <ListChecks className="w-3.5 h-3.5 text-[#0B3D91]" />
                  Investigation Findings Context
                </span>
                <button
                  type="button"
                  onClick={() => setActiveTab("investigation")}
                  className="text-[11px] font-bold text-[#0B3D91] hover:underline cursor-pointer"
                >
                  View / Edit Investigation
                </button>
              </div>
              <p className="text-slate-700 font-medium line-clamp-2">
                {investigationSummary || problem.investigation_summary || technicalFindings || problem.investigation_findings}
              </p>
            </div>
          )}

          {/* RCA Form Inputs */}
          <div className="space-y-3.5 text-xs">
            {/* Top Row: Root Cause Title (read-only auto-Problem Title) + RCA Category */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div className="md:col-span-2">
                <label className="block font-bold text-slate-800 mb-1">
                  Root Cause Title <span className="text-[10px] text-slate-400 font-normal">(Auto-assigned from Problem)</span>
                </label>
                <div className="p-2.5 bg-slate-50 rounded-lg border border-slate-200 font-medium text-xs text-slate-800 truncate" title={problem.title}>
                  {problem.title || "Root Cause Analysis"}
                </div>
              </div>
              <div>
                <label className="block font-bold text-slate-800 mb-1">
                  RCA Category <span className="text-red-500">*</span>
                </label>
                <select
                  disabled={isClosed || isCancelled}
                  value={rcaCategory}
                  onChange={(e) => setRcaCategory(e.target.value)}
                  className="w-full p-2.5 rounded-lg border border-slate-300 font-medium text-xs text-slate-800 bg-white disabled:bg-slate-50 focus:outline-hidden focus:border-[#0B3D91]"
                >
                  <option value="Application">Application</option>
                  <option value="Infrastructure">Infrastructure</option>
                  <option value="Database">Database</option>
                  <option value="Network">Network</option>
                  <option value="Configuration">Configuration</option>
                  <option value="Vendor/3rd Party">Vendor / 3rd Party</option>
                  <option value="Process/Procedure">Process / Human Factor</option>
                  <option value="Security">Security</option>
                </select>
              </div>
            </div>

            {/* Confirmed Root Cause Description */}
            <div>
              <label className="block font-bold text-slate-800 mb-1">
                Confirmed Root Cause Description <span className="text-red-500">*</span>{" "}
                <span className="text-[11px] font-normal text-slate-500">
                  (Merged technical failure mechanism and contributing factors)
                </span>
              </label>
              <textarea
                rows={3}
                disabled={isClosed || isCancelled}
                value={rcaDescription}
                onChange={(e) => setRcaDescription(e.target.value)}
                placeholder="Clear description of the confirmed root cause, technical failure mechanism, and contributing factors..."
                className="w-full p-2.5 rounded-lg border border-slate-300 font-medium text-xs text-slate-800 bg-white disabled:bg-slate-50 focus:outline-hidden focus:border-[#0B3D91]"
              />
            </div>

            {/* Optional 5 Whys Causal Sequence */}
            <div>
              <label className="block font-bold text-slate-800 mb-1">
                5 Whys Analysis <span className="text-[11px] font-normal text-slate-400">(Optional)</span>
              </label>
              <textarea
                rows={2}
                disabled={isClosed || isCancelled}
                value={whyOccurred}
                onChange={(e) => setWhyOccurred(e.target.value)}
                placeholder="1. Why did the issue occur? -> 2. Why... (optional sequence of causal events)..."
                className="w-full p-2.5 rounded-lg border border-slate-300 font-medium text-xs text-slate-800 bg-white disabled:bg-slate-50 focus:outline-hidden focus:border-[#0B3D91]"
              />
            </div>

            {/* Permanent Resolution Plan & Preventive Action (2 cols) */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className="block font-bold text-slate-800 mb-1">
                  Permanent Resolution Plan <span className="text-red-500">*</span>
                </label>
                <textarea
                  rows={2}
                  disabled={isClosed || isCancelled}
                  value={rcaPermanentFixRecommendation}
                  onChange={(e) => setRcaPermanentFixRecommendation(e.target.value)}
                  placeholder="Proposed permanent engineering fix, schema migration, bug fix, or patch..."
                  className="w-full p-2.5 rounded-lg border border-slate-300 font-medium text-xs text-slate-800 bg-white disabled:bg-slate-50 focus:outline-hidden focus:border-[#0B3D91]"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-800 mb-1">
                  Preventive Action <span className="text-[11px] font-normal text-slate-400">(Optional)</span>
                </label>
                <textarea
                  rows={2}
                  disabled={isClosed || isCancelled}
                  value={rcaPreventiveActions}
                  onChange={(e) => setRcaPreventiveActions(e.target.value)}
                  placeholder="Long-term safeguards, alerting rules, linting, or automated tests..."
                  className="w-full p-2.5 rounded-lg border border-slate-300 font-medium text-xs text-slate-800 bg-white disabled:bg-slate-50 focus:outline-hidden focus:border-[#0B3D91]"
                />
              </div>
            </div>

            {/* Common Evidence Attachment component */}
            <FileUploadAttachment
              selectedFile={rcaFile}
              onFileSelect={(file) => {
                setRcaFile(file);
                if (file) {
                  const ref = `[Attached RCA Evidence: ${file.name}]`;
                  setRcaEvidence((prev) => prev ? `${prev}\n${ref}` : ref);
                }
              }}
              maxSizeBytes={2 * 1024 * 1024}
              label="Attach RCA Evidence Document or Image (Max 2MB)"
              disabled={isClosed || isCancelled}
            />

            {/* RCA Actions Footer */}
            {!isClosed && !isCancelled && (
              <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100">
                <span className="text-[11px] text-[#64748B]">
                  Confirm root cause analysis and permanent resolution plan to progress to Fix in Progress.
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setActiveTab("investigation")}
                    className="px-3.5 py-1.5 text-xs font-bold text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded-lg shadow-2xs transition cursor-pointer flex items-center gap-1.5"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                    <span>Back to 1. Investigation</span>
                  </button>
                  <button
                    type="button"
                    disabled={submitRcaMutation.isPending}
                    onClick={() => handleRcaSubmit(true)}
                    className="px-3.5 py-1.5 text-xs font-bold text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded-lg shadow-2xs transition cursor-pointer disabled:opacity-50"
                  >
                    Save Draft
                  </button>
                  <button
                    type="button"
                    disabled={submitRcaMutation.isPending || !rcaDescription.trim() || !rcaPermanentFixRecommendation.trim()}
                    onClick={() => handleRcaSubmit(false)}
                    className="px-4 py-1.5 text-xs font-bold text-white bg-[#0B3D91] hover:bg-[#1F6FEB] rounded-lg shadow-2xs transition cursor-pointer disabled:opacity-50 flex items-center gap-1.5"
                  >
                    <FileCheck2 className="h-3.5 w-3.5" />
                    <span>{submitRcaMutation.isPending ? "Confirming..." : "Confirm Root Cause & Move to Fix"}</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ── TAB 4: WORKAROUND MANAGEMENT ── */}
      {activeTab === "workaround" && (
        <div className="bg-white rounded-lg border border-slate-200 p-5 shadow-2xs space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
            <div>
              <div className="flex items-center gap-2.5">
                <h3 className="text-sm font-extrabold text-slate-900">
                  Workaround Management & Governance
                </h3>
                <span className={`px-2.5 py-0.5 rounded text-[11px] font-bold border ${
                  problem.workaround_status === "Approved" || problem.workaround_status === "Published"
                    ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                    : problem.workaround_status === "Pending Approval"
                    ? "bg-amber-50 text-amber-800 border-amber-200"
                    : problem.workaround_status === "Rejected"
                    ? "bg-rose-50 text-rose-800 border-rose-200"
                    : "bg-slate-100 text-slate-700 border-slate-200"
                }`}>
                  {problem.workaround_status || "Draft"}
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                Workaround can be identified and governed independently of RCA approval to expedite Incident mitigation.
              </p>
            </div>

            <div className="flex items-center gap-2">
              {/* Problem Manager Governance Action */}
              {isProblemManager && !isClosed && !isCancelled && (
                <button
                  type="button"
                  onClick={() => {
                    setWorkaroundReviewAction("approve");
                    setWorkaroundRejectionReason("");
                    setWorkaroundReviewComments("");
                    setIsReviewWorkaroundModalOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-white bg-[#0B3D91] hover:bg-[#082a66] rounded-lg shadow-2xs transition cursor-pointer"
                >
                  <FileCheck2 className="h-4 w-4" /> Manager Review
                </button>
              )}
            </div>
          </div>

          {/* Rejection Banner */}
          {problem.workaround_status === "Rejected" && problem.workaround_rejection_reason && (
            <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-900">
              <strong>Workaround Rejection Reason:</strong> {problem.workaround_rejection_reason}
            </div>
          )}

          {/* Workaround Governance Status Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-slate-50 p-3 rounded-lg border border-slate-200 text-xs">
            <div>
              <span className="text-slate-400 block text-[11px]">Workaround Status</span>
              <span className="font-bold text-slate-900">{problem.workaround_status || "Draft"}</span>
            </div>
            <div>
              <span className="text-slate-400 block text-[11px]">Submitted By</span>
              <span className="font-bold text-slate-900">{problem.workaround_submitted_by_name || "Not Submitted"}</span>
            </div>
            <div>
              <span className="text-slate-400 block text-[11px]">Reviewed By</span>
              <span className="font-bold text-slate-900">{problem.workaround_reviewed_by_name || "Pending Review"}</span>
            </div>
            <div>
              <span className="text-slate-400 block text-[11px]">Published Date</span>
              <span className="font-bold text-slate-900">{formatDate(problem.workaround_published_at || problem.workaround_reviewed_at)}</span>
            </div>
          </div>

          {/* Workaround Form */}
          <div className="space-y-4 text-xs">
            <div>
              <label className="block font-bold text-slate-800 mb-1">Workaround Title</label>
              <input
                type="text"
                disabled={isClosed || isCancelled}
                value={workaroundTitle}
                onChange={(e) => setWorkaroundTitle(e.target.value)}
                placeholder="Brief workaround summary..."
                className="w-full p-2.5 rounded-lg border border-slate-300 font-medium text-xs text-slate-800 bg-white disabled:bg-slate-50 focus:outline-hidden focus:border-[#0B3D91]"
              />
            </div>

            <div>
              <label className="block font-bold text-slate-800 mb-1">
                Operational Step-by-Step Instructions <span className="text-red-500">*</span>
              </label>
              <textarea
                rows={4}
                disabled={isClosed || isCancelled}
                value={workaroundInstructions}
                onChange={(e) => setWorkaroundInstructions(e.target.value)}
                placeholder="1. Log in to target server...&#10;2. Execute command...&#10;3. Verify health status..."
                className="w-full p-2.5 rounded-lg border border-slate-300 font-mono text-[11.5px] text-slate-800 bg-white disabled:bg-slate-50 focus:outline-hidden focus:border-[#0B3D91]"
              />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div>
                <label className="block font-bold text-slate-800 mb-1">Prerequisites & Dependencies</label>
                <textarea
                  rows={2}
                  disabled={isClosed || isCancelled}
                  value={workaroundPrerequisites}
                  onChange={(e) => setWorkaroundPrerequisites(e.target.value)}
                  placeholder="Required permissions, maintenance window..."
                  className="w-full p-2 rounded-lg border border-slate-300 font-medium text-xs bg-white disabled:bg-slate-50"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-800 mb-1">Operational Risks & Side Effects</label>
                <textarea
                  rows={2}
                  disabled={isClosed || isCancelled}
                  value={workaroundRisks}
                  onChange={(e) => setWorkaroundRisks(e.target.value)}
                  placeholder="Potential performance degradation, data staleness..."
                  className="w-full p-2 rounded-lg border border-slate-300 font-medium text-xs bg-white disabled:bg-slate-50"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-800 mb-1">Validation Evidence</label>
                <textarea
                  rows={2}
                  disabled={isClosed || isCancelled}
                  value={workaroundValidationEvidence}
                  onChange={(e) => setWorkaroundValidationEvidence(e.target.value)}
                  placeholder="Proof that the workaround successfully restored service..."
                  className="w-full p-2 rounded-lg border border-slate-300 font-medium text-xs bg-white disabled:bg-slate-50"
                />
              </div>

              {/* Workaround File Attachment (Max 2MB) */}
              <FileUploadAttachment
                selectedFile={workaroundFile}
                onFileSelect={(file) => {
                  setWorkaroundFile(file);
                  if (file) {
                    const ref = `[Attached Document/Image: ${file.name} (${(file.size / 1024).toFixed(1)} KB)]`;
                    setWorkaroundValidationEvidence((prev) => (prev ? `${prev}\n${ref}` : ref));
                  }
                }}
                maxSizeBytes={2 * 1024 * 1024}
                label="Attach Document or Image (Workaround Script / Diagram / Proof - Max 2MB)"
                disabled={isClosed || isCancelled}
              />
            </div>

            {/* Actions for Agent */}
            {!isClosed && !isCancelled && (
              <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  disabled={submitWorkaroundMutation.isPending}
                  onClick={() => handleWorkaroundSubmit(true)}
                  className="px-4 py-2 text-xs font-bold text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded-lg shadow-2xs transition cursor-pointer disabled:opacity-50"
                >
                  Save Draft
                </button>
                <button
                  type="button"
                  disabled={submitWorkaroundMutation.isPending || !workaroundInstructions.trim()}
                  onClick={() => handleWorkaroundSubmit(false)}
                  className="px-4 py-2 text-xs font-bold text-white bg-[#0B3D91] hover:bg-[#082a66] rounded-lg shadow-2xs transition cursor-pointer disabled:opacity-50 flex items-center gap-1.5"
                >
                  <FileCheck2 className="h-4 w-4" />
                  {submitWorkaroundMutation.isPending ? "Submitting..." : "Submit Workaround for Approval"}
                </button>
              </div>
            )}
          </div>
        </div>
      )}


      {/* ── TAB: WORK NOTES JOURNAL ── */}
      {activeTab === "work_notes" && (
        <div className="bg-white rounded-lg border border-slate-200 p-5 shadow-2xs space-y-4">
          <div className="flex items-center justify-between border-b border-slate-200 pb-3">
            <div>
              <h2 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                <MessageSquare className="h-4 w-4 text-[#1B45A8]" />
                Problem Work Notes Journal ({problem.work_notes?.length || 0})
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Append-only internal notes for problem investigation, technical collaboration, and audit trail.
              </p>
            </div>
          </div>

          <form onSubmit={handleAddWorkNote} className="space-y-2 bg-slate-50 p-4 rounded-lg border border-slate-200">
            <label className="block text-xs font-bold text-slate-800">
              Append Work Note
            </label>
            <textarea
              rows={3}
              value={newWorkNote}
              onChange={(e) => setNewWorkNote(e.target.value)}
              placeholder="Record investigation progress, vendor communications, debug session results..."
              className="w-full text-xs rounded-lg border border-slate-300 p-2.5 focus:outline-hidden focus:ring-2 focus:ring-[#1B45A8] bg-white"
            />
            {workNoteError && (
              <p className="text-xs text-rose-600 font-medium">{workNoteError}</p>
            )}
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={addWorkNoteMutation.isPending || !newWorkNote.trim()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-[#1B45A8] hover:bg-[#153784] rounded-lg transition disabled:opacity-50 cursor-pointer shadow-2xs"
              >
                {addWorkNoteMutation.isPending ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    Posting...
                  </>
                ) : (
                  <>
                    <Send className="w-3.5 h-3.5" />
                    Post Work Note
                  </>
                )}
              </button>
            </div>
          </form>

          <div className="space-y-3">
            {problem.work_notes && problem.work_notes.length > 0 ? (
              problem.work_notes.map((wn) => (
                <div key={wn.id} className="p-4 rounded-lg border border-slate-200 bg-white shadow-2xs space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <div className="flex items-center gap-2">
                      <div className="w-7 h-7 rounded-full bg-blue-100 text-[#1B45A8] font-bold text-xs flex items-center justify-center">
                        {(wn.author_name || "A").charAt(0).toUpperCase()}
                      </div>
                      <span className="font-bold text-slate-900">{wn.author_name || wn.author_email || "Agent"}</span>
                      {wn.author_role && (
                        <span className="text-[10px] px-2 py-0.5 rounded-sm bg-slate-100 text-slate-700 font-medium">
                          {wn.author_role}
                        </span>
                      )}
                    </div>
                    <span className="text-xs text-slate-400 font-mono">
                      {formatDate(wn.created_at)}
                    </span>
                  </div>
                  <p className="text-xs text-slate-700 whitespace-pre-wrap pl-9 leading-relaxed">
                    {wn.content}
                  </p>
                </div>
              ))
            ) : (
              <div className="text-center py-10 text-slate-400 bg-slate-50/50 rounded-lg border border-dashed border-slate-200 text-xs">
                No work notes recorded yet. Post the first entry above.
              </div>
            )}
          </div>
        </div>
      )}

      {/* ── TAB: PROBLEM SLA COMPLIANCE ── */}
      {activeTab === "sla" && (
        <div className="space-y-4">
          <ProblemSLACard
            problem={problem}
            canManage={!user?.customer_id || user?.role?.includes("manager") || user?.role?.includes("agent")}
            onRefresh={() => refetch()}
          />
        </div>
      )}

      {/* ── TAB 6: ACTIVITY TIMELINE ── */}
      {activeTab === "activity" && (
        <div className="bg-white rounded-lg border border-slate-200 p-5 shadow-2xs space-y-4">
          <div>
            <h3 className="text-sm font-extrabold text-slate-900">Problem Activity Audit History</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Immutable audit log of all status transitions, assignment updates, RCA edits, and linked incidents.
            </p>
          </div>

          <div className="space-y-3 pt-2">
            {timeline.length === 0 ? (
              <p className="text-xs text-slate-400 py-6 text-center">No activity recorded yet.</p>
            ) : (
              timeline.map((entry) => (
                <div
                  key={entry.id}
                  className="flex items-start gap-3 p-3 rounded-lg border border-slate-100 bg-slate-50/70 text-xs"
                >
                  <div className="h-6 w-6 rounded-full bg-[#EEF6FD] text-[#1B45A8] flex items-center justify-center font-bold text-[11px] shrink-0 mt-0.5">
                    {entry.action_type.charAt(0).toUpperCase()}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-slate-900">{entry.actor_name || "System"}</span>
                      <span className="text-[11px] text-slate-400">{formatDate(entry.created_at)}</span>
                    </div>
                    <p className="text-slate-700 mt-0.5 font-medium">{entry.description}</p>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* ── MODALS ── */}
      {/* 1. Link Incident Modal */}
      <LinkIncidentModal
        isOpen={isLinkModalOpen}
        onClose={() => setIsLinkModalOpen(false)}
        problemId={problem.id}
        problemNumber={problem.problem_number}
        customerId={problem.customer_id}
        alreadyLinkedIds={linkedIncidentIds}
      />

      {/* 2. Resolve Problem Modal */}
      {isResolveModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white rounded-lg shadow-2xl border border-slate-200 w-full max-w-lg p-5 space-y-4 animate-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-sm font-extrabold text-slate-900">Resolve Problem Record</h3>
              <button
                type="button"
                onClick={() => setIsResolveModalOpen(false)}
                className="text-slate-400 hover:text-slate-600"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {resolveError && (
              <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700">
                {resolveError}
              </div>
            )}

            <form onSubmit={handleResolveSubmit} className="space-y-3.5 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Resolution Code <span className="text-red-500">*</span>
                </label>
                <select
                  value={resolutionCode}
                  onChange={(e) => setResolutionCode(e.target.value)}
                  className="w-full p-2 rounded-lg border border-slate-300 font-bold bg-white"
                >
                  <option value="Solved Permanently">Solved Permanently</option>
                  <option value="Workaround Applied">Workaround Applied</option>
                  <option value="Vendor Fix Applied">Vendor Fix Applied</option>
                  <option value="Hardware Replaced">Hardware Replaced</option>
                  <option value="Configuration Changed">Configuration Changed</option>
                </select>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Permanent Resolution / Fix Details <span className="text-red-500">*</span>
                </label>
                <textarea
                  required
                  rows={3}
                  value={permanentFixDesc}
                  onChange={(e) => setPermanentFixDesc(e.target.value)}
                  placeholder="Detail the permanent fix implemented..."
                  className="w-full p-2.5 rounded-lg border border-slate-300 font-medium"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Related Change Request #</label>
                <input
                  type="text"
                  value={relatedChangeNumber}
                  onChange={(e) => setRelatedChangeNumber(e.target.value)}
                  placeholder="e.g. CHG0004822"
                  className="w-full p-2 rounded-lg border border-slate-300 font-mono"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Verification Result</label>
                <input
                  type="text"
                  value={verificationResult}
                  onChange={(e) => setVerificationResult(e.target.value)}
                  placeholder="e.g. Tested in staging and prod; no errors observed"
                  className="w-full p-2 rounded-lg border border-slate-300 font-medium"
                />
              </div>

              <div className="flex items-center gap-2 pt-1 pb-1">
                <input
                  type="checkbox"
                  id="resolveLinkedIncidents"
                  checked={resolveLinkedIncidents}
                  onChange={(e) => setResolveLinkedIncidents(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-[#1B45A8] focus:ring-[#1B45A8] cursor-pointer"
                />
                <label htmlFor="resolveLinkedIncidents" className="text-xs font-bold text-slate-800 cursor-pointer select-none">
                  Also resolve all linked active incidents and notify requesters
                </label>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsResolveModalOpen(false)}
                  className="px-3 py-1.5 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={resolveMutation.isPending}
                  className="px-4 py-1.5 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg shadow-2xs cursor-pointer"
                >
                  {resolveMutation.isPending ? "Resolving..." : "Confirm Resolution"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 3. Close Problem Modal */}
      {isCloseModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white rounded-lg shadow-2xl border border-slate-200 w-full max-w-md p-5 space-y-4 animate-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-sm font-extrabold text-slate-900">Close Problem Record</h3>
              <button
                type="button"
                onClick={() => setIsCloseModalOpen(false)}
                className="text-slate-400 hover:text-slate-600"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {closeError && (
              <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700">
                {closeError}
              </div>
            )}

            <form onSubmit={handleCloseSubmit} className="space-y-3.5 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Closure Reason <span className="text-red-500">*</span>
                </label>
                <select
                  value={closureReason}
                  onChange={(e) => setClosureReason(e.target.value)}
                  className="w-full p-2 rounded-lg border border-slate-300 font-bold bg-white"
                >
                  <option value="Root Cause Eliminated">Root Cause Eliminated</option>
                  <option value="Known Error Documented">Known Error Documented</option>
                  <option value="Duplicate Problem">Duplicate Problem</option>
                  <option value="No Further Action Required">No Further Action Required</option>
                  <option value="Risk Accepted">Risk Accepted</option>
                </select>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Closure Notes <span className="text-red-500">*</span>
                </label>
                <textarea
                  required
                  rows={3}
                  value={closureNotes}
                  onChange={(e) => setClosureNotes(e.target.value)}
                  placeholder="Explain closure outcome..."
                  className="w-full p-2.5 rounded-lg border border-slate-300 font-medium"
                />
              </div>

              {activeLinkedCount > 0 && (
                <div className="bg-emerald-50 border border-emerald-200 rounded-lg p-2.5 flex items-center gap-2 text-emerald-800 text-[11px] font-semibold">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                  <span>Closing this problem will automatically mark all {activeLinkedCount} active linked incident(s) as Resolved and notify requesters.</span>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsCloseModalOpen(false)}
                  className="px-3 py-1.5 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={closeMutation.isPending}
                  className="px-4 py-1.5 text-xs font-bold text-white bg-[#1B45A8] hover:bg-[#153784] rounded-lg shadow-2xs cursor-pointer"
                >
                  {closeMutation.isPending ? "Closing..." : "Permanently Close"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 4. Reopen Problem Modal */}
      {isReopenModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white rounded-lg shadow-2xl border border-slate-200 w-full max-w-md p-5 space-y-4 animate-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-sm font-extrabold text-slate-900">Reopen Problem Record</h3>
              <button
                type="button"
                onClick={() => setIsReopenModalOpen(false)}
                className="text-slate-400 hover:text-slate-600"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {reopenError && (
              <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700">
                {reopenError}
              </div>
            )}

            <form onSubmit={handleReopenSubmit} className="space-y-3.5 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Reopen Reason <span className="text-red-500">*</span>
                </label>
                <textarea
                  required
                  rows={3}
                  value={reopenReason}
                  onChange={(e) => setReopenReason(e.target.value)}
                  placeholder="Explain why this problem is being reopened for investigation..."
                  className="w-full p-2.5 rounded-lg border border-slate-300 font-medium"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsReopenModalOpen(false)}
                  className="px-3 py-1.5 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={reopenMutation.isPending}
                  className="px-4 py-1.5 text-xs font-bold text-white bg-[#1B45A8] hover:bg-[#153784] rounded-lg shadow-2xs cursor-pointer"
                >
                  {reopenMutation.isPending ? "Reopening..." : "Reopen for Investigation"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 5. Cancel Problem Modal */}
      {isCancelModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white rounded-lg shadow-2xl border border-slate-200 w-full max-w-md p-5 space-y-4 animate-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-sm font-extrabold text-slate-900">Cancel Problem Record</h3>
              <button
                type="button"
                onClick={() => setIsCancelModalOpen(false)}
                className="text-slate-400 hover:text-slate-600"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {cancelError && (
              <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700">
                {cancelError}
              </div>
            )}

            <form onSubmit={handleCancelSubmit} className="space-y-3.5 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Cancellation Reason <span className="text-red-500">*</span>
                </label>
                <textarea
                  required
                  rows={3}
                  value={cancellationReason}
                  onChange={(e) => setCancellationReason(e.target.value)}
                  placeholder="Explain why this problem is being cancelled..."
                  className="w-full p-2.5 rounded-lg border border-slate-300 font-medium"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsCancelModalOpen(false)}
                  className="px-3 py-1.5 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={cancelMutation.isPending}
                  className="px-4 py-1.5 text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 rounded-lg shadow-2xs cursor-pointer"
                >
                  {cancelMutation.isPending ? "Cancelling..." : "Confirm Cancellation"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 6. Unlink Incident Reason Modal */}
      {unlinkTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white rounded-lg shadow-2xl border border-slate-200 w-full max-w-md p-5 space-y-4 animate-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-sm font-extrabold text-slate-900">Unlink Incident Record</h3>
              <button
                type="button"
                onClick={() => {
                  setUnlinkTarget(null);
                  setUnlinkReason("");
                  setUnlinkError(null);
                }}
                className="text-slate-400 hover:text-slate-600"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <p className="text-xs text-slate-600">
              You are removing incident{" "}
              <span className="font-mono font-bold text-[#1B45A8]">
                {unlinkTarget.ticket_number}
              </span>{" "}
              from this problem. The incident ticket, its SLA, and assignment will remain completely intact.
            </p>

            {unlinkError && (
              <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700">
                {unlinkError}
              </div>
            )}

            <form onSubmit={handleUnlinkSubmit} className="space-y-3.5 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Reason for Unlinking <span className="text-red-500">*</span>
                </label>
                <textarea
                  required
                  rows={3}
                  value={unlinkReason}
                  onChange={(e) => setUnlinkReason(e.target.value)}
                  placeholder="e.g. Determined that incident symptoms are unrelated to this problem record..."
                  className="w-full p-2.5 rounded-lg border border-slate-300 font-medium"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => {
                    setUnlinkTarget(null);
                    setUnlinkReason("");
                    setUnlinkError(null);
                  }}
                  className="px-3 py-1.5 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={unlinkMutation.isPending}
                  className="px-4 py-1.5 text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 rounded-lg shadow-2xs cursor-pointer"
                >
                  {unlinkMutation.isPending ? "Unlinking..." : "Confirm Unlink"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 7. Unlink Child Problem Reason Modal */}
      {unlinkChildTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white rounded-lg shadow-2xl border border-slate-200 w-full max-w-md p-5 space-y-4 animate-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-sm font-extrabold text-slate-900">Unlink Child Problem</h3>
              <button
                type="button"
                onClick={() => {
                  setUnlinkChildTarget(null);
                  setUnlinkChildReason("");
                  setUnlinkChildError(null);
                }}
                className="text-slate-400 hover:text-slate-600"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <p className="text-xs text-slate-600">
              You are unlinking child problem{" "}
              <span className="font-mono font-bold text-[#1B45A8]">
                {unlinkChildTarget.problem_number}
              </span>{" "}
              from this parent problem. The child problem&apos;s incidents, history, and status will remain intact.
            </p>

            {unlinkChildError && (
              <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700">
                {unlinkChildError}
              </div>
            )}

            <form onSubmit={handleUnlinkChildSubmit} className="space-y-3.5 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Reason for Unlinking <span className="text-red-500">*</span>
                </label>
                <textarea
                  required
                  rows={3}
                  value={unlinkChildReason}
                  onChange={(e) => setUnlinkChildReason(e.target.value)}
                  placeholder="Detail why this problem is no longer correlated with this parent issue..."
                  className="w-full p-2.5 rounded-lg border border-slate-300 font-medium"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => {
                    setUnlinkChildTarget(null);
                    setUnlinkChildReason("");
                    setUnlinkChildError(null);
                  }}
                  className="px-3 py-1.5 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={unlinkChildMutation.isPending}
                  className="px-4 py-1.5 text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 rounded-lg shadow-2xs cursor-pointer"
                >
                  {unlinkChildMutation.isPending ? "Unlinking..." : "Confirm Unlink"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 8. Link Child Problem Modal */}
      {problem && isLinkChildModalOpen && (
        <LinkChildProblemModal
          isOpen={isLinkChildModalOpen}
          onClose={() => setIsLinkChildModalOpen(false)}
          parentProblem={problem}
          onSuccess={() => refetch()}
        />
      )}

      {/* Verify Problem Modal */}
      {problem && isVerifyModalOpen && (
        <VerifyProblemModal
          isOpen={isVerifyModalOpen}
          onClose={() => setIsVerifyModalOpen(false)}
          problemId={problem.id}
          problemNumber={problem.problem_number}
          parentNumber={problem.parent_problem?.problem_number}
          onSuccess={() => refetch()}
        />
      )}

      {/* Controlled Problem Relationship Modal */}
      {isLinkProblemRelModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white rounded-lg shadow-2xl border border-slate-200 w-full max-w-md p-5 space-y-4 animate-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-1.5">
                <Link2 className="w-4 h-4 text-[#1B45A8]" />
                Link Controlled Problem Relationship
              </h3>
              <button
                type="button"
                onClick={() => {
                  setIsLinkProblemRelModalOpen(false);
                  setRelError(null);
                }}
                className="text-slate-400 hover:text-slate-600"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {relError && (
              <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700">
                {relError}
              </div>
            )}

            <form onSubmit={handleCreateRelationshipSubmit} className="space-y-3.5 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Target Problem <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  placeholder="Enter Target Problem ID or UUID..."
                  value={relTargetProblemId}
                  onChange={(e) => setRelTargetProblemId(e.target.value)}
                  className="w-full p-2.5 rounded-lg border border-slate-300 font-medium"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Relationship Type <span className="text-red-500">*</span>
                </label>
                <select
                  value={relType}
                  onChange={(e) => setRelType(e.target.value)}
                  className="w-full p-2.5 rounded-lg border border-slate-300 font-bold bg-white"
                >
                  <option value="Related">Related Problem</option>
                  <option value="Duplicate">Same Underlying Issue / Duplicate</option>
                  <option value="Parent">Parent Problem</option>
                  <option value="Child">Child Problem</option>
                </select>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Reason / Technical Justification <span className="text-red-500">*</span>
                </label>
                <textarea
                  required
                  rows={3}
                  value={relReason}
                  onChange={(e) => setRelReason(e.target.value)}
                  placeholder="Explain the correlation or underlying dependency between these two problems..."
                  className="w-full p-2.5 rounded-lg border border-slate-300 font-medium"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsLinkProblemRelModalOpen(false)}
                  className="px-3 py-1.5 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={createRelationshipMutation.isPending}
                  className="px-4 py-1.5 text-xs font-bold text-white bg-[#1B45A8] hover:bg-[#153784] rounded-lg shadow-2xs cursor-pointer"
                >
                  {createRelationshipMutation.isPending ? "Linking..." : "Create Link"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Transfer Problem (Group & Ownership) Modal */}
      {isTransferOwnershipModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white rounded-lg shadow-2xl border border-slate-200 w-full max-w-lg p-5 space-y-4 animate-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-1.5">
                <ArrowRightLeft className="w-4 h-4 text-[#0B3D91]" />
                Transfer Problem (Group & Ownership)
              </h3>
              <button
                type="button"
                onClick={() => {
                  setIsTransferOwnershipModalOpen(false);
                  setOwnershipTransferError(null);
                }}
                className="text-slate-400 hover:text-slate-600"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <p className="text-xs text-slate-600">
              Transfer <span className="font-mono font-bold text-[#1B45A8]">{problem.problem_number}</span> to another Problem Assignment Group or assign a new accountable Problem Manager. All investigation notes, RCA, workarounds, tasks, and audit logs are strictly preserved.
            </p>

            {ownershipTransferError && (
              <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700">
                {ownershipTransferError}
              </div>
            )}

            <form onSubmit={handleTransferOwnershipSubmit} className="space-y-3.5 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Target Problem Assignment Group
                </label>
                <select
                  value={transferTargetGroupId}
                  onChange={(e) => {
                    const newGrpId = e.target.value;
                    setTransferTargetGroupId(newGrpId);
                    setTransferTargetAgentId("");
                    const matchGrp = groups.find((g) => g.id === newGrpId);
                    if (matchGrp?.managers?.[0]?.id) {
                      setNewProblemManagerId(matchGrp.managers[0].id);
                    }
                  }}
                  className="w-full p-2.5 rounded-lg border border-slate-300 font-bold bg-white text-xs"
                >
                  <option value="">-- Keep Current Group ({problem.assignment_group_name || "Unassigned"}) --</option>
                  {problemGroups.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name} ({g.support_level || "L2"} - Problem Team)
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Accountable Problem Manager
                </label>
                <select
                  value={newProblemManagerId}
                  onChange={(e) => setNewProblemManagerId(e.target.value)}
                  className="w-full p-2.5 rounded-lg border border-slate-300 font-bold bg-white text-xs"
                >
                  <option value="">-- Keep Current Manager ({problem.problem_manager_name || "Unassigned"}) --</option>
                  {eligibleReviewers.map((rev: any) => (
                    <option key={rev.id} value={rev.id}>
                      {rev.full_name || rev.email} ({rev.role})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Assigned Problem Agent (Optional)
                </label>
                <select
                  value={transferTargetAgentId}
                  onChange={(e) => setTransferTargetAgentId(e.target.value)}
                  className="w-full p-2.5 rounded-lg border border-slate-300 font-bold bg-white text-xs"
                >
                  <option value="">-- Unassigned (Available in Group Queue) --</option>
                  {targetTransferGroupMembers.map((m: any) => {
                    const u = m.user;
                    if (!u) return null;
                    return (
                      <option key={u.id} value={u.id}>
                        {u.full_name || u.email} ({m.member_role || "Engineer"})
                      </option>
                    );
                  })}
                </select>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Reason for Transfer <span className="text-red-500">*</span>
                </label>
                <textarea
                  required
                  rows={2}
                  value={ownershipTransferReason}
                  onChange={(e) => setOwnershipTransferReason(e.target.value)}
                  placeholder="e.g. Requires specialized deep-dive investigation from database reliability team..."
                  className="w-full p-2.5 rounded-lg border border-slate-300 font-medium"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Handover Notes / Comments (Optional)
                </label>
                <textarea
                  rows={2}
                  value={ownershipTransferComments}
                  onChange={(e) => setOwnershipTransferComments(e.target.value)}
                  placeholder="Optional context, symptoms observed, or priority guidance..."
                  className="w-full p-2.5 rounded-lg border border-slate-300 font-medium"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsTransferOwnershipModalOpen(false)}
                  className="px-3 py-1.5 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={transferProblemMutation.isPending || transferOwnershipMutation.isPending}
                  className="px-4 py-1.5 text-xs font-bold text-white bg-[#1F6FEB] hover:bg-[#0B3D91] rounded-lg shadow-2xs cursor-pointer transition disabled:opacity-50"
                >
                  {transferProblemMutation.isPending || transferOwnershipMutation.isPending ? "Transferring..." : "Confirm Transfer"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── Problem Manager Investigation Review Modal ── */}
      {false && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-2xs p-4">
          <div className="bg-white rounded-xl shadow-xl border border-slate-200 w-full max-w-lg overflow-hidden animate-in fade-in duration-150">
            <div className="p-4 border-b border-slate-100 flex items-center justify-between bg-[#F8FAFC]">
              <div className="flex items-center gap-2">
                <FileCheck2 className="h-5 w-5 text-[#0B3D91]" />
                <h3 className="font-extrabold text-slate-900 text-sm">
                  Review Problem Investigation - {problem.problem_number}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsReviewInvestigationModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleInvestigationReview();
              }}
              className="p-5 space-y-4 text-xs"
            >
              <div>
                <label className="block font-bold text-slate-800 mb-1.5">
                  Review Decision <span className="text-red-500">*</span>
                </label>
                <div className="grid grid-cols-2 gap-3">
                  <label
                    className={`flex items-center gap-2 p-3 rounded-lg border cursor-pointer select-none transition ${
                      investigationReviewAction === "approve"
                        ? "bg-emerald-50 border-emerald-300 text-emerald-900 font-bold"
                        : "bg-white border-slate-200 text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    <input
                      type="radio"
                      name="investigation_action"
                      value="approve"
                      checked={investigationReviewAction === "approve"}
                      onChange={() => setInvestigationReviewAction("approve")}
                      className="text-emerald-600 focus:ring-emerald-500"
                    />
                    <span>Approve Investigation</span>
                  </label>

                  <label
                    className={`flex items-center gap-2 p-3 rounded-lg border cursor-pointer select-none transition ${
                      investigationReviewAction === "rework"
                        ? "bg-rose-50 border-rose-300 text-rose-900 font-bold"
                        : "bg-white border-slate-200 text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    <input
                      type="radio"
                      name="investigation_action"
                      value="rework"
                      checked={investigationReviewAction === "rework"}
                      onChange={() => setInvestigationReviewAction("rework")}
                      className="text-rose-600 focus:ring-rose-500"
                    />
                    <span>Return for Rework</span>
                  </label>
                </div>
              </div>

              {investigationReviewAction === "rework" && (
                <div>
                  <label className="block font-bold text-rose-800 mb-1">
                    Mandatory Rejection / Rework Reason <span className="text-red-500">*</span>
                  </label>
                  <textarea
                    required
                    rows={3}
                    value={investigationRejectionReason}
                    onChange={(e) => setInvestigationRejectionReason(e.target.value)}
                    placeholder="Specify the technical evidence or checklist items requiring further investigation..."
                    className="w-full p-2.5 rounded-lg border border-rose-300 font-medium bg-rose-50/30 text-rose-950 focus:outline-hidden focus:border-rose-500 text-xs"
                  />
                </div>
              )}

              <div>
                <label className="block font-bold text-slate-800 mb-1">
                  Manager Review Comments (Optional)
                </label>
                <textarea
                  rows={2}
                  value={investigationReviewComments}
                  onChange={(e) => setInvestigationReviewComments(e.target.value)}
                  placeholder="Additional guidance or technical direction for the assigned Problem Agent..."
                  className="w-full p-2.5 rounded-lg border border-slate-300 font-medium text-slate-800 focus:outline-hidden focus:border-[#0B3D91] text-xs"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsReviewInvestigationModalOpen(false)}
                  className="px-3.5 py-1.5 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={reviewInvestigationMutation.isPending || (investigationReviewAction === "rework" && !investigationRejectionReason.trim())}
                  className={`px-4 py-1.5 text-xs font-bold text-white rounded-lg shadow-2xs cursor-pointer transition disabled:opacity-50 ${
                    investigationReviewAction === "approve"
                      ? "bg-emerald-600 hover:bg-emerald-700"
                      : "bg-rose-600 hover:bg-rose-700"
                  }`}
                >
                  {reviewInvestigationMutation.isPending ? "Submitting..." : investigationReviewAction === "approve" ? "Confirm Approval" : "Return for Rework"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── Problem Manager RCA Review Modal ── */}
      {false && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-2xs p-4">
          <div className="bg-white rounded-xl shadow-xl border border-slate-200 w-full max-w-lg overflow-hidden animate-in fade-in duration-150">
            <div className="p-4 border-b border-slate-100 flex items-center justify-between bg-[#F8FAFC]">
              <div className="flex items-center gap-2">
                <FileCheck2 className="h-5 w-5 text-[#0B3D91]" />
                <h3 className="font-extrabold text-slate-900 text-sm">
                  Review Root Cause Analysis - {problem.problem_number}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsReviewRCAModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleRcaReviewStage();
              }}
              className="p-5 space-y-4 text-xs"
            >
              <div>
                <label className="block font-bold text-slate-800 mb-1.5">
                  RCA Sign-Off Decision <span className="text-red-500">*</span>
                </label>
                <div className="grid grid-cols-2 gap-3">
                  <label
                    className={`flex items-center gap-2 p-3 rounded-lg border cursor-pointer select-none transition ${
                      rcaReviewAction === "approve"
                        ? "bg-emerald-50 border-emerald-300 text-emerald-900 font-bold"
                        : "bg-white border-slate-200 text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    <input
                      type="radio"
                      name="rca_action"
                      value="approve"
                      checked={rcaReviewAction === "approve"}
                      onChange={() => setRcaReviewAction("approve")}
                      className="text-emerald-600 focus:ring-emerald-500"
                    />
                    <span>Approve RCA</span>
                  </label>

                  <label
                    className={`flex items-center gap-2 p-3 rounded-lg border cursor-pointer select-none transition ${
                      rcaReviewAction === "rework"
                        ? "bg-rose-50 border-rose-300 text-rose-900 font-bold"
                        : "bg-white border-slate-200 text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    <input
                      type="radio"
                      name="rca_action"
                      value="rework"
                      checked={rcaReviewAction === "rework"}
                      onChange={() => setRcaReviewAction("rework")}
                      className="text-rose-600 focus:ring-rose-500"
                    />
                    <span>Return for Rework</span>
                  </label>
                </div>
              </div>

              {rcaReviewAction === "rework" && (
                <div>
                  <label className="block font-bold text-rose-800 mb-1">
                    Mandatory Rejection / Rework Reason <span className="text-red-500">*</span>
                  </label>
                  <textarea
                    required
                    rows={3}
                    value={rcaRejectionReason}
                    onChange={(e) => setRcaRejectionReason(e.target.value)}
                    placeholder="Specify why the root cause hypothesis is insufficient or unconfirmed..."
                    className="w-full p-2.5 rounded-lg border border-rose-300 font-medium bg-rose-50/30 text-rose-950 focus:outline-hidden focus:border-rose-500 text-xs"
                  />
                </div>
              )}

              <div>
                <label className="block font-bold text-slate-800 mb-1">
                  Manager Review Comments (Optional)
                </label>
                <textarea
                  rows={2}
                  value={rcaReviewComments}
                  onChange={(e) => setRcaReviewComments(e.target.value)}
                  placeholder="Notes for the engineering team or permanent fix owner..."
                  className="w-full p-2.5 rounded-lg border border-slate-300 font-medium text-slate-800 focus:outline-hidden focus:border-[#0B3D91] text-xs"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsReviewRCAModalOpen(false)}
                  className="px-3.5 py-1.5 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={reviewRcaStageMutation.isPending || (rcaReviewAction === "rework" && !rcaRejectionReason.trim())}
                  className={`px-4 py-1.5 text-xs font-bold text-white rounded-lg shadow-2xs cursor-pointer transition disabled:opacity-50 ${
                    rcaReviewAction === "approve"
                      ? "bg-emerald-600 hover:bg-emerald-700"
                      : "bg-rose-600 hover:bg-rose-700"
                  }`}
                >
                  {reviewRcaStageMutation.isPending ? "Submitting..." : rcaReviewAction === "approve" ? "Confirm RCA Approval" : "Return for Rework"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── Problem Manager Workaround Governance Modal ── */}
      {isReviewWorkaroundModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-2xs p-4">
          <div className="bg-white rounded-xl shadow-xl border border-slate-200 w-full max-w-lg overflow-hidden animate-in fade-in duration-150">
            <div className="p-4 border-b border-slate-100 flex items-center justify-between bg-[#F8FAFC]">
              <div className="flex items-center gap-2">
                <FileCheck2 className="h-5 w-5 text-[#0B3D91]" />
                <h3 className="font-extrabold text-slate-900 text-sm">
                  Workaround Governance - {problem.problem_number}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsReviewWorkaroundModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleWorkaroundReviewAction();
              }}
              className="p-5 space-y-4 text-xs"
            >
              <div>
                <label className="block font-bold text-slate-800 mb-1.5">
                  Governance Action <span className="text-red-500">*</span>
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {[
                    { val: "approve", label: "Approve Workaround", cls: "text-emerald-800 bg-emerald-50 border-emerald-300" },
                    { val: "publish", label: "Publish Operational", cls: "text-[#0B3D91] bg-[#EEF6FD] border-[#CFE3F6]" },
                    { val: "reject", label: "Reject / Rework", cls: "text-rose-800 bg-rose-50 border-rose-300" },
                    { val: "withdraw", label: "Withdraw Workaround", cls: "text-slate-800 bg-slate-100 border-slate-300" },
                  ].map(({ val, label, cls }) => (
                    <label
                      key={val}
                      className={`flex items-center gap-2 p-2.5 rounded-lg border cursor-pointer select-none transition ${
                        workaroundReviewAction === val
                          ? `${cls} font-bold`
                          : "bg-white border-slate-200 text-slate-700 hover:bg-slate-50"
                      }`}
                    >
                      <input
                        type="radio"
                        name="workaround_action"
                        value={val}
                        checked={workaroundReviewAction === val}
                        onChange={() => setWorkaroundReviewAction(val as any)}
                        className="text-[#0B3D91] focus:ring-[#0B3D91]"
                      />
                      <span>{label}</span>
                    </label>
                  ))}
                </div>
              </div>

              {workaroundReviewAction === "reject" && (
                <div>
                  <label className="block font-bold text-rose-800 mb-1">
                    Mandatory Rejection Reason <span className="text-red-500">*</span>
                  </label>
                  <textarea
                    required
                    rows={3}
                    value={workaroundRejectionReason}
                    onChange={(e) => setWorkaroundRejectionReason(e.target.value)}
                    placeholder="Specify why the workaround cannot be approved or published..."
                    className="w-full p-2.5 rounded-lg border border-rose-300 font-medium bg-rose-50/30 text-rose-950 focus:outline-hidden focus:border-rose-500 text-xs"
                  />
                </div>
              )}

              <div>
                <label className="block font-bold text-slate-800 mb-1">
                  Manager Review Comments (Optional)
                </label>
                <textarea
                  rows={2}
                  value={workaroundReviewComments}
                  onChange={(e) => setWorkaroundReviewComments(e.target.value)}
                  placeholder="Operational notes or validation instructions..."
                  className="w-full p-2.5 rounded-lg border border-slate-300 font-medium text-slate-800 focus:outline-hidden focus:border-[#0B3D91] text-xs"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsReviewWorkaroundModalOpen(false)}
                  className="px-3.5 py-1.5 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={reviewWorkaroundMutation.isPending || (workaroundReviewAction === "reject" && !workaroundRejectionReason.trim())}
                  className="px-4 py-1.5 text-xs font-bold text-white bg-[#0B3D91] hover:bg-[#082a66] rounded-lg shadow-2xs cursor-pointer transition disabled:opacity-50"
                >
                  {reviewWorkaroundMutation.isPending ? "Executing..." : "Confirm Action"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* KEDB Publication Modal */}
      {isCreateKEDBOpen && (
        <CreateKnownErrorModal
          isOpen={isCreateKEDBOpen}
          onClose={() => setIsCreateKEDBOpen(false)}
          problem={problem}
        />
      )}
    </div>
  );
}
