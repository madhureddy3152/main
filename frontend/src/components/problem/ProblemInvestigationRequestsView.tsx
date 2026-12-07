import React, { useState, useMemo } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  FileSearch,
  CheckCircle2,
  XCircle,
  AlertCircle,
  Clock,
  Link2,
  ChevronRight,
  User,
  Check,
  X,
  Search,
  Filter,
  Loader2,
  Layers,
  ArrowRight,
  ShieldCheck,
  ExternalLink,
  Ticket,
  Building2,
  Calendar,
  AlertTriangle,
  ArrowRightLeft,
  PauseCircle,
  PlayCircle,
  History,
  CheckSquare,
  HelpCircle,
  Sparkles,
  PlusCircle,
  ListChecks,
} from "lucide-react";
import {
  useProblemInvestigationRequests,
  useReviewInvestigationRequest,
  useTransferInvestigationRequest,
  useProvideInvestigationRequestInfo,
  useEligibleReviewers,
  useProblems,
  useBulkCreateProblemFromPIRs,
  useBulkLinkPIRsToProblem,
  type ProblemInvestigationRequest,
} from "../../hooks/useProblems";
import { useAssignmentGroups } from "../../hooks/useAssignmentGroups";
import { useAuthStore } from "../../store/authStore";
import { resolveTenantHref } from "../../utils/tenantUtils";
import { getUserTierInfo } from "../../utils/roleUtils";
import { formatISTShort } from "../../utils/dateUtils";
import { FileUploadAttachment } from "../FileUploadAttachment";

const ASSESSMENT_FACTORS = [
  {
    id: "recurring_pattern",
    label: "1. Recurring Incident Pattern",
    questions: [
      "Are similar incidents occurring repeatedly?",
      "Are multiple incidents related to the same symptoms or issue?",
    ],
  },
  {
    id: "business_impact",
    label: "2. Business / Service Impact",
    questions: [
      "Is the issue affecting business operations?",
      "Is there significant service disruption or customer impact?",
    ],
  },
  {
    id: "troubleshooting_evidence",
    label: "3. Troubleshooting Evidence",
    questions: [
      "Have initial troubleshooting steps been performed?",
      "Are logs, error messages or diagnostic findings available?",
    ],
  },
  {
    id: "root_cause_unknown",
    label: "4. Root Cause Unknown",
    questions: [
      "Has the underlying root cause not yet been identified?",
      "Is further technical investigation required?",
    ],
  },
  {
    id: "recurrence_risk",
    label: "5. Future Recurrence Risk",
    questions: [
      "Is there a possibility that this issue will occur again?",
      "Could it affect additional users, services or infrastructure?",
    ],
  },
];

export function ProblemInvestigationRequestsView() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { user } = useAuthStore();
  const tierInfo = getUserTierInfo(user);
  const isManagerOrAdmin =
    tierInfo.isProblemManager ||
    tierInfo.isAdmin ||
    tierInfo.isCustomerAdmin ||
    tierInfo.isManager;

  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [queueScope, setQueueScope] = useState<"all" | "my" | "team">("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedRequest, setSelectedRequest] = useState<ProblemInvestigationRequest | null>(null);
  const [modalTab, setModalTab] = useState<"details" | "checklist" | "decision" | "history">("details");

  // Review decision states
  const [reviewAction, setReviewAction] = useState<"approve" | "reject" | "request_info" | "link_existing" | "transfer">("approve");
  const [rejectionReason, setRejectionReason] = useState("");
  const [moreInfoNotes, setMoreInfoNotes] = useState("");
  const [linkedProblemId, setLinkedProblemId] = useState("");
  const [relationshipType, setRelationshipType] = useState("Duplicate");
  const [linkingJustification, setLinkingJustification] = useState("");
  const [problemType, setProblemType] = useState<"Reactive" | "Proactive">("Reactive");
  const [assignmentGroupId, setAssignmentGroupId] = useState("");
  const [assignedToId, setAssignedToId] = useState("");
  const [newReviewerId, setNewReviewerId] = useState("");
  const [transferReason, setTransferReason] = useState("");
  const [additionalComments, setAdditionalComments] = useState("");

  // Submitter Provide Additional Info state
  const [additionalInfoText, setAdditionalInfoText] = useState("");
  const [supportingEvidenceText, setSupportingEvidenceText] = useState("");
  const [infoFile, setInfoFile] = useState<File | null>(null);

  // Assessment checklist state
  const [assessmentResponses, setAssessmentResponses] = useState<Record<string, { status: string; notes: string }>>({});
  const [exceptionJustification, setExceptionJustification] = useState("");

  // Queries & Mutations
  const { data: requests = [], isLoading, refetch } = useProblemInvestigationRequests(
    statusFilter === "all" ? undefined : statusFilter,
    queueScope === "all" ? undefined : queueScope
  );
  const { data: eligibleReviewers = [] } = useEligibleReviewers();
  const { data: assignmentGroups = [] } = useAssignmentGroups();
  const { data: problemsData } = useProblems({ page_size: 100 });
  const reviewMutation = useReviewInvestigationRequest();
  const transferMutation = useTransferInvestigationRequest();
  const provideInfoMutation = useProvideInvestigationRequestInfo();
  const bulkCreateMutation = useBulkCreateProblemFromPIRs();
  const bulkLinkMutation = useBulkLinkPIRsToProblem();

  // Multi-selection states
  const [selectedPIRIds, setSelectedPIRIds] = useState<string[]>([]);
  const [isBulkCreateModalOpen, setIsBulkCreateModalOpen] = useState(false);
  const [isBulkLinkModalOpen, setIsBulkLinkModalOpen] = useState(false);

  // Bulk Create state
  const [bulkTitle, setBulkTitle] = useState("");
  const [bulkDescription, setBulkDescription] = useState("");
  const [bulkCategory, setBulkCategory] = useState("Application");
  const [bulkPriority, setBulkPriority] = useState("P3 - Moderate");
  const [bulkImpact, setBulkImpact] = useState("P3 - Moderate");
  const [bulkUrgency, setBulkUrgency] = useState("P3 - Moderate");
  const [bulkAffectedService, setBulkAffectedService] = useState("");
  const [bulkAssignmentGroupId, setBulkAssignmentGroupId] = useState("");
  const [bulkAssignedToId, setBulkAssignedToId] = useState("");
  const [bulkProblemType, setBulkProblemType] = useState<"Reactive" | "Proactive">("Reactive");
  const [bulkError, setBulkError] = useState<string | null>(null);

  // Bulk Link state
  const [bulkTargetProblemId, setBulkTargetProblemId] = useState("");
  const [bulkRelationshipType, setBulkRelationshipType] = useState("Duplicate / Same Underlying Issue");
  const [bulkLinkingJustification, setBulkLinkingJustification] = useState("");
  const [bulkLinkError, setBulkLinkError] = useState<string | null>(null);

  // Filter Problem Assignment Groups (module_type === "problem")
  const problemGroups = useMemo(() => {
    return (assignmentGroups || []).filter((g: any) => {
      const mod = (g.module_type || "incident").toLowerCase();
      return mod === "problem" || mod === "both";
    });
  }, [assignmentGroups]);

  const activeGroup = useMemo(() => {
    return problemGroups.find((g: any) => g.id === assignmentGroupId);
  }, [problemGroups, assignmentGroupId]);

  const availableEngineers = useMemo(() => {
    if (!activeGroup) return [];
    return activeGroup.members || [];
  }, [activeGroup]);

  const bulkActiveGroup = useMemo(() => {
    return problemGroups.find((g: any) => g.id === bulkAssignmentGroupId);
  }, [problemGroups, bulkAssignmentGroupId]);

  const bulkAvailableEngineers = useMemo(() => {
    if (!bulkActiveGroup) return [];
    return bulkActiveGroup.members || [];
  }, [bulkActiveGroup]);

  const selectedPIRs = useMemo(() => {
    return requests.filter((r) => selectedPIRIds.includes(r.id));
  }, [requests, selectedPIRIds]);

  const handleToggleSelect = (id: string) => {
    setSelectedPIRIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleClearSelection = () => {
    setSelectedPIRIds([]);
  };

  const handleOpenBulkCreate = () => {
    if (selectedPIRs.length === 0) return;
    const first = selectedPIRs[0];
    setBulkTitle(`Consolidated Problem: ${first.title || "Recurring Incident Issue"}`);
    
    // Combine descriptions
    const combinedDesc = selectedPIRs.map((p) => 
      `--- ${p.request_number} [Incident: ${p.source_incident_number || "N/A"}] ---\nTitle: ${p.title}\nDescription: ${p.description || "No description provided."}`
    ).join("\n\n");
    setBulkDescription(combinedDesc);
    setBulkCategory(first.category || "Application");
    setBulkPriority(first.priority || "P3 - Moderate");
    setBulkImpact(first.impact || "P3 - Moderate");
    setBulkUrgency(first.urgency || "P3 - Moderate");
    setBulkAffectedService(first.affected_service || "");
    setBulkAssignmentGroupId("");
    setBulkAssignedToId("");
    setBulkProblemType("Reactive");
    setBulkError(null);
    setIsBulkCreateModalOpen(true);
  };

  const handleOpenBulkLink = () => {
    if (selectedPIRs.length === 0) return;
    setBulkTargetProblemId("");
    setBulkRelationshipType("Duplicate / Same Underlying Issue");
    setBulkLinkingJustification("");
    setBulkLinkError(null);
    setIsBulkLinkModalOpen(true);
  };

  const handleBulkCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedPIRIds.length === 0) return;
    if (!bulkTitle.trim()) {
      setBulkError("Problem title is required.");
      return;
    }
    if (!bulkDescription.trim()) {
      setBulkError("Problem description is required.");
      return;
    }

    try {
      const res = await bulkCreateMutation.mutateAsync({
        pir_ids: selectedPIRIds,
        title: bulkTitle.trim(),
        description: bulkDescription.trim(),
        category: bulkCategory.trim() || undefined,
        priority: bulkPriority,
        impact: bulkImpact,
        urgency: bulkUrgency,
        affected_service: bulkAffectedService.trim() || undefined,
        assignment_group_id: bulkAssignmentGroupId || undefined,
        assigned_to_id: bulkAssignedToId || undefined,
        problem_type: bulkProblemType,
      });

      alert(res.message);
      setIsBulkCreateModalOpen(false);
      setSelectedPIRIds([]);
      refetch();
    } catch (err: any) {
      setBulkError(err?.response?.data?.detail || "Failed to create problem from selected PIRs.");
    }
  };

  const handleBulkLinkSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedPIRIds.length === 0) return;
    if (!bulkTargetProblemId) {
      setBulkLinkError("Please select a target Problem to link to.");
      return;
    }
    if (!bulkLinkingJustification.trim()) {
      setBulkLinkError("A linking justification is mandatory.");
      return;
    }

    try {
      const res = await bulkLinkMutation.mutateAsync({
        pir_ids: selectedPIRIds,
        target_problem_id: bulkTargetProblemId,
        relationship_type: bulkRelationshipType,
        linking_justification: bulkLinkingJustification.trim(),
      });

      alert(res.message);
      setIsBulkLinkModalOpen(false);
      setSelectedPIRIds([]);
      refetch();
    } catch (err: any) {
      setBulkLinkError(err?.response?.data?.detail || "Failed to link selected PIRs to target problem.");
    }
  };

  // Handle open request
  const handleOpenRequest = (req: ProblemInvestigationRequest) => {
    setSelectedRequest(req);
    setModalTab("details");
    setReviewAction("approve");
    setRejectionReason("");
    setMoreInfoNotes("");
    setLinkedProblemId("");
    setRelationshipType("Duplicate");
    setLinkingJustification("");
    setProblemType("Reactive");
    setAssignmentGroupId("");
    setAssignedToId("");
    setNewReviewerId("");
    setTransferReason("");
    setAdditionalComments("");
    setAdditionalInfoText("");
    setSupportingEvidenceText("");
    setExceptionJustification(req.exception_justification || "");

    // Pre-populate existing assessment if available
    if (req.assessment && typeof req.assessment === "object") {
      setAssessmentResponses(req.assessment as any);
      if ((req.assessment as any).manager_comments) {
        setAdditionalComments((req.assessment as any).manager_comments);
      }
    } else {
      const init: Record<string, { status: string; notes: string }> = {};
      ASSESSMENT_FACTORS.forEach((f) => {
        init[f.id] = { status: "Yes", notes: "" };
      });
      setAssessmentResponses(init);
    }
  };

  // Potential Duplicate Problem Detection for Selected Request (Requirement 7)
  const potentialDuplicates = useMemo(() => {
    if (!selectedRequest) return [];
    const problems = problemsData?.items || [];
    const pirCustId = selectedRequest.customer_id;
    const pirCategory = (selectedRequest.category || "").toLowerCase().trim();
    const pirService = (selectedRequest.affected_service || "").toLowerCase().trim();

    const pirText = `${selectedRequest.title || ""} ${selectedRequest.description || ""}`.toLowerCase();
    const pirWords = new Set(
      pirText.match(/\b[a-z0-9]{3,}\b/g)?.filter((w) =>
        !["this", "that", "with", "from", "have", "were", "what", "when", "your", "issue", "problem", "error", "request", "investigation"].includes(w)
      ) || []
    );

    const matches: { problem: any; reasons: string[] }[] = [];

    problems.forEach((p: any) => {
      if (p.status === "Closed" || p.id === selectedRequest.linked_problem_id) return;
      if (pirCustId && p.customer_id && p.customer_id !== pirCustId) return;

      const reasons: string[] = [];
      const pCat = (p.category || "").toLowerCase().trim();
      const pSvc = (p.affected_service || "").toLowerCase().trim();

      if (pirCategory && pCat && pirCategory === pCat) {
        reasons.push(`Matching Category: ${p.category}`);
      }

      if (pirService && pSvc && (pirService.includes(pSvc) || pSvc.includes(pirService))) {
        reasons.push(`Matching Service / CI: ${p.affected_service}`);
      }

      const pText = `${p.title || ""} ${p.description || ""}`.toLowerCase();
      const pWords = new Set(
        pText.match(/\b[a-z0-9]{3,}\b/g)?.filter((w) =>
          !["this", "that", "with", "from", "have", "were", "what", "when", "your", "issue", "problem", "error", "request", "investigation"].includes(w)
        ) || []
      );

      const intersection = [...pirWords].filter((w) => pWords.has(w));
      if (intersection.length >= 2) {
        reasons.push(`Shared Symptoms: ${intersection.slice(0, 3).join(", ")}`);
      }

      if (reasons.length > 0) {
        matches.push({ problem: p, reasons });
      }
    });

    matches.sort((a, b) => b.reasons.length - a.reasons.length);
    return matches.slice(0, 5);
  }, [selectedRequest, problemsData]);

  const [isSavingAssessment, setIsSavingAssessment] = useState(false);
  const [assessmentSaveNotice, setAssessmentSaveNotice] = useState<string | null>(null);

  const handleSaveAssessmentOnly = async () => {
    if (!selectedRequest) return;
    setIsSavingAssessment(true);
    setAssessmentSaveNotice(null);
    try {
      await reviewMutation.mutateAsync({
        id: selectedRequest.id,
        review: {
          action: "save_assessment",
          assessment: assessmentResponses,
          additional_comments: additionalComments.trim() || undefined,
        },
      });
      setAssessmentSaveNotice("5-Factor Assessment checklist saved successfully!");
      setTimeout(() => setAssessmentSaveNotice(null), 3000);
      refetch();
    } catch (err: any) {
      alert(err?.response?.data?.detail || "Failed to save assessment.");
    } finally {
      setIsSavingAssessment(false);
    }
  };

  const handleAssessmentChange = (factorId: string, status: string) => {
    setAssessmentResponses((prev) => ({
      ...prev,
      [factorId]: { ...prev[factorId], status },
    }));
  };

  const handleAssessmentNotesChange = (factorId: string, notes: string) => {
    setAssessmentResponses((prev) => ({
      ...prev,
      [factorId]: { ...prev[factorId], notes },
    }));
  };

  // Submit Review Decision
  const handleReviewSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedRequest) return;

    if (reviewAction === "reject" && !rejectionReason.trim()) {
      alert("A rejection reason is mandatory when rejecting a PIR.");
      return;
    }
    if (reviewAction === "request_info" && !moreInfoNotes.trim()) {
      alert("Specific questions/notes are mandatory when requesting more info.");
      return;
    }
    if (reviewAction === "link_existing") {
      if (!linkedProblemId) {
        alert("Please select an existing problem to link to.");
        return;
      }
      if (!linkingJustification.trim()) {
        alert("A linking justification is mandatory when linking a PIR to an existing problem.");
        return;
      }
    }
    if (reviewAction === "transfer") {
      if (!newReviewerId) {
        alert("Please select a target Problem Manager to transfer to.");
        return;
      }
      if (!transferReason.trim()) {
        alert("A transfer reason is mandatory.");
        return;
      }
    }

    try {
      if (reviewAction === "transfer") {
        await transferMutation.mutateAsync({
          id: selectedRequest.id,
          data: {
            new_reviewer_id: newReviewerId,
            transfer_reason: transferReason.trim(),
            additional_comments: additionalComments.trim() || undefined,
          },
        });
      } else {
        await reviewMutation.mutateAsync({
          id: selectedRequest.id,
          review: {
            action: reviewAction,
            rejection_reason: reviewAction === "reject" ? rejectionReason.trim() : undefined,
            more_info_notes: reviewAction === "request_info" ? moreInfoNotes.trim() : undefined,
            linked_problem_id: reviewAction === "link_existing" ? linkedProblemId : undefined,
            relationship_type: reviewAction === "link_existing" ? relationshipType : undefined,
            linking_justification: reviewAction === "link_existing" ? linkingJustification.trim() : undefined,
            problem_type: reviewAction === "approve" ? problemType : undefined,
            assignment_group_id: reviewAction === "approve" ? (assignmentGroupId || undefined) : undefined,
            assigned_to_id: reviewAction === "approve" ? (assignedToId || undefined) : undefined,
            assessment: assessmentResponses,
            additional_comments: additionalComments.trim() || undefined,
          },
        });
      }
      setSelectedRequest(null);
      refetch();
    } catch (err: any) {
      alert(err?.response?.data?.detail || "Failed to process investigation request.");
    }
  };

  // Submitter Provide More Info Submission
  const handleProvideInfoSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedRequest || !additionalInfoText.trim()) return;

    try {
      let evidence = supportingEvidenceText.trim();
      if (infoFile) {
        const fileRef = `[Attached Document/Image: ${infoFile.name} (${(infoFile.size / 1024).toFixed(1)} KB)]`;
        evidence = evidence ? `${evidence}\n${fileRef}` : fileRef;
      }

      await provideInfoMutation.mutateAsync({
        id: selectedRequest.id,
        data: {
          additional_info: additionalInfoText.trim(),
          supporting_evidence: evidence || undefined,
        },
      });
      alert("Additional information submitted successfully. Reviewer has been notified.");
      setSelectedRequest(null);
      setInfoFile(null);
      refetch();
    } catch (err: any) {
      alert(err?.response?.data?.detail || "Failed to provide additional information.");
    }
  };

  // Active review requests count (excluding terminal Approved and Rejected)
  const activeRequestsCount = useMemo(() => {
    return requests.filter((r) => {
      const s = (r.status || "").toLowerCase();
      return !["approved", "linked to existing problem", "rejected"].includes(s);
    }).length;
  }, [requests]);

  // Filter requests - Show only PIRs under review (exclude Approved and Rejected)
  const filteredRequests = useMemo(() => {
    return requests.filter((r) => {
      const statusLower = (r.status || "").toLowerCase();
      // Exclude terminal states: approved (problem created) and rejected (returned to incident agent)
      if (statusLower === "approved" || statusLower === "linked to existing problem" || statusLower === "rejected") {
        return false;
      }

      if (statusFilter !== "all" && statusLower !== statusFilter.toLowerCase()) {
        return false;
      }

      const matchSearch =
        !searchQuery.trim() ||
        r.request_number.toLowerCase().includes(searchQuery.toLowerCase()) ||
        r.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
        (r.source_incident_number && r.source_incident_number.toLowerCase().includes(searchQuery.toLowerCase())) ||
        (r.assigned_reviewer_name && r.assigned_reviewer_name.toLowerCase().includes(searchQuery.toLowerCase())) ||
        (r.customer_name && r.customer_name.toLowerCase().includes(searchQuery.toLowerCase()));

      return matchSearch;
    });
  }, [requests, statusFilter, searchQuery]);

  const handleToggleSelectAll = () => {
    if (selectedPIRIds.length === filteredRequests.length && filteredRequests.length > 0) {
      setSelectedPIRIds([]);
    } else {
      setSelectedPIRIds(filteredRequests.map((r) => r.id));
    }
  };

  return (
    <div className="space-y-4 max-w-[1600px] mx-auto w-full">
      {/* 1. Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white p-4.5 rounded-lg border border-[#E2E8F0] shadow-2xs">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl sm:text-2xl font-black text-[#111827] tracking-tight">
              Problem Investigation Requests (PIR)
            </h1>
            <span className="px-2.5 py-0.5 text-xs font-bold bg-[#EEF6FD] text-[#0B3D91] rounded-lg border border-[#CFE3F6]">
              {filteredRequests.length} Total
            </span>
          </div>
          <p className="text-xs text-[#64748B] mt-0.5">
            Exclusively for active investigation requests awaiting Problem Manager review. Approved requests create formal Problem records, and rejected requests return to the originating Incident Agent.
          </p>
        </div>
      </div>

      {/* 2. Filters & Search Toolbar */}
      <div className="bg-white p-3.5 rounded-lg border border-[#E2E8F0] shadow-2xs space-y-3">
        {/* Queue Scope Tabs */}
        <div className="flex items-center gap-1.5 border-b border-slate-100 pb-2.5">
          <button
            type="button"
            onClick={() => setQueueScope("all")}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
              queueScope === "all"
                ? "bg-[#1B45A8] text-white shadow-2xs"
                : "text-slate-600 hover:bg-slate-100"
            }`}
          >
            All Requests ({activeRequestsCount})
          </button>
          <button
            type="button"
            onClick={() => setQueueScope("my")}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
              queueScope === "my"
                ? "bg-[#1B45A8] text-white shadow-2xs"
                : "text-slate-600 hover:bg-slate-100"
            }`}
          >
            My Assigned Reviews
          </button>
          <button
            type="button"
            onClick={() => setQueueScope("team")}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
              queueScope === "team"
                ? "bg-[#1B45A8] text-white shadow-2xs"
                : "text-slate-600 hover:bg-slate-100"
            }`}
          >
            Problem Team Queue
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative flex-1 min-w-[240px] max-w-sm">
            <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
            <input
              type="text"
              placeholder="Search request #, title, incident, reviewer, group..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-3 py-1.5 text-xs rounded-lg border border-slate-300 focus:outline-hidden focus:border-[#1B45A8]"
            />
          </div>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-2.5 py-1.5 text-xs font-bold text-slate-700 border border-slate-300 rounded-lg bg-white focus:outline-hidden focus:border-[#1B45A8] cursor-pointer"
          >
            <option value="all">All Active Reviews</option>
            <option value="Pending Review">Pending Review</option>
            <option value="Under Review">Under Review</option>
            <option value="More Information Required">More Information Required</option>
            <option value="Resubmitted">Resubmitted</option>
          </select>
        </div>
      </div>

      {/* 2.5 Bulk Action Toolbar */}
      {selectedPIRIds.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 bg-[#EEF6FD] border border-[#BFDBFE] rounded-lg shadow-2xs">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex items-center justify-center px-2 py-0.5 rounded-lg text-xs font-black bg-[#0B3D91] text-white">
              {selectedPIRIds.length}
            </span>
            <span className="text-xs font-bold text-[#0B3D91]">
              PIR Request{selectedPIRIds.length > 1 ? "s" : ""} Selected
            </span>
            <span className="text-slate-300">|</span>
            <span className="text-xs text-slate-600">
              {selectedPIRs.filter((p) => p.source_incident_number).length} Source Incidents
            </span>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {isManagerOrAdmin && (
              <>
                <button
                  type="button"
                  onClick={handleOpenBulkCreate}
                  className="px-3 py-1.5 text-xs font-bold text-white bg-[#0B3D91] hover:bg-[#082a66] rounded-lg shadow-2xs transition inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <PlusCircle className="w-3.5 h-3.5" />
                  <span>Create Problem from Selected ({selectedPIRIds.length})</span>
                </button>

                <button
                  type="button"
                  onClick={handleOpenBulkLink}
                  className="px-3 py-1.5 text-xs font-bold text-white bg-[#1F6FEB] hover:bg-[#0B3D91] rounded-lg shadow-2xs transition inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Link2 className="w-3.5 h-3.5" />
                  <span>Link to Existing Problem ({selectedPIRIds.length})</span>
                </button>
              </>
            )}

            <button
              type="button"
              onClick={handleClearSelection}
              className="px-2.5 py-1.5 text-xs font-bold text-slate-600 hover:text-slate-900 hover:bg-white rounded-lg border border-slate-200 transition cursor-pointer"
            >
              Clear Selection
            </button>
          </div>
        </div>
      )}

      {/* 3. Requests Table */}
      <div className="border border-slate-300 shadow-xs rounded-lg bg-white overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1200px] divide-y divide-gray-300 text-left border-collapse">
            <thead className="bg-slate-100 text-[12px] font-extrabold uppercase text-slate-600">
              <tr>
                <th className="py-2.5 px-3 w-10 text-center whitespace-nowrap">
                  <input
                    type="checkbox"
                    checked={filteredRequests.length > 0 && selectedPIRIds.length === filteredRequests.length}
                    onChange={handleToggleSelectAll}
                    className="rounded border-slate-300 text-[#0B3D91] focus:ring-[#1F6FEB] cursor-pointer"
                    title="Select All PIRs"
                  />
                </th>
                <th className="py-2.5 px-3 whitespace-nowrap">PIR ID</th>
                <th className="py-2.5 px-3 whitespace-nowrap">Incident ID</th>
                <th className="py-2.5 px-3 min-w-[220px]">Incident Title</th>
                <th className="py-2.5 px-3 whitespace-nowrap">Incident Priority</th>
                <th className="py-2.5 px-3 whitespace-nowrap">Raised By</th>
                <th className="py-2.5 px-3 whitespace-nowrap">Target Problem Group</th>
                <th className="py-2.5 px-3 whitespace-nowrap">Customer</th>
                <th className="py-2.5 px-3 whitespace-nowrap">Assigned Reviewer</th>
                <th className="py-2.5 px-3 whitespace-nowrap">Submitted Date</th>
                <th className="py-2.5 px-3 whitespace-nowrap">PIR Status</th>
                <th className="py-2.5 px-3 text-right whitespace-nowrap">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-xs">
              {isLoading ? (
                <tr>
                  <td colSpan={12} className="py-8 text-center text-slate-400">
                    <Loader2 className="w-5 h-5 animate-spin mx-auto mb-2 text-[#1B45A8]" />
                    Loading investigation requests...
                  </td>
                </tr>
              ) : filteredRequests.length === 0 ? (
                <tr>
                  <td colSpan={12} className="py-8 text-center text-slate-400">
                    No problem investigation requests found matching criteria.
                  </td>
                </tr>
              ) : (
                filteredRequests.map((req) => {
                  const isPending = req.status === "Submitted" || req.status === "Pending Review" || req.status === "Under Review" || req.status === "More Information Required" || req.status === "Resubmitted";
                  const isApproved = req.status === "Approved" || req.status === "Linked to Existing Problem";
                  const isRejected = req.status === "Rejected";

                  return (
                    <tr key={req.id} className={`hover:bg-slate-50/80 transition ${selectedPIRIds.includes(req.id) ? "bg-blue-50/40" : ""}`}>
                      {/* Checkbox */}
                      <td className="py-3 px-3 w-10 text-center whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                        <input
                          type="checkbox"
                          checked={selectedPIRIds.includes(req.id)}
                          onChange={() => handleToggleSelect(req.id)}
                          className="rounded border-slate-300 text-[#0B3D91] focus:ring-[#1F6FEB] cursor-pointer"
                        />
                      </td>

                      {/* 1. PIR ID */}
                      <td className="py-3 px-3 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => handleOpenRequest(req)}
                          className="font-bold text-[#1B45A8] hover:underline cursor-pointer"
                        >
                          {req.request_number}
                        </button>
                      </td>

                      {/* 2. Incident ID */}
                      <td className="py-3 px-3 whitespace-nowrap">
                        {req.source_incident_number ? (
                          <span
                            onClick={() => navigate(`/incidents/${req.source_incident_id}`)}
                            className="inline-flex items-center gap-1 text-[#1B45A8] hover:underline font-semibold cursor-pointer"
                          >
                            <Ticket className="w-3 h-3" />
                            {req.source_incident_number}
                          </span>
                        ) : (
                          <span className="text-slate-400 italic">None</span>
                        )}
                      </td>

                      {/* 3. Incident Title */}
                      <td className="py-3 px-3">
                        <p className="font-semibold text-slate-900 line-clamp-1">{req.title}</p>
                      </td>

                      {/* 4. Incident Priority */}
                      <td className="py-3 px-3 whitespace-nowrap">
                        <span className={`px-2 py-0.5 rounded text-[10.5px] font-bold border ${
                          req.priority?.includes("Critical") || req.priority?.includes("1")
                            ? "bg-rose-50 text-rose-700 border-rose-200"
                            : req.priority?.includes("High") || req.priority?.includes("2")
                            ? "bg-orange-50 text-orange-700 border-orange-200"
                            : "bg-amber-50 text-amber-700 border-amber-200"
                        }`}>
                          {req.priority || "Moderate"}
                        </span>
                      </td>

                      {/* 5. Raised By */}
                      <td className="py-3 px-3 whitespace-nowrap">
                        <span className="font-medium text-slate-800">{req.submitted_by_name || "Unknown"}</span>
                      </td>

                      {/* 6. Target Problem Group */}
                      <td className="py-3 px-3 whitespace-nowrap">
                        {req.target_assignment_group_name ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10.5px] font-bold bg-[#EEF6FD] text-[#0B3D91] border border-[#CFE3F6]">
                            {req.target_assignment_group_name}
                          </span>
                        ) : (
                          <span className="text-slate-400 italic text-[11px]">Unassigned Queue</span>
                        )}
                      </td>

                      {/* 7. Customer */}
                      <td className="py-3 px-3 whitespace-nowrap font-medium text-slate-700">
                        {req.customer_name || "MSP Internal"}
                      </td>

                      {/* 8. Assigned Reviewer */}
                      <td className="py-3 px-3 whitespace-nowrap">
                        {req.assigned_reviewer_name ? (
                          <div className="flex items-center gap-1.5">
                            <div className="w-5 h-5 rounded-full bg-blue-100 text-[#1B45A8] flex items-center justify-center font-bold text-[10px]">
                              {req.assigned_reviewer_name.charAt(0).toUpperCase()}
                            </div>
                            <span className="font-medium text-slate-800">{req.assigned_reviewer_name}</span>
                          </div>
                        ) : (
                          <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200">
                            Unassigned Queue
                          </span>
                        )}
                      </td>

                      {/* 9. Submitted Date */}
                      <td className="py-3 px-3 whitespace-nowrap text-slate-600 text-[11px]">
                        {formatISTShort(req.created_at)}
                      </td>

                      {/* 10. PIR Status */}
                      <td className="py-3 px-3 whitespace-nowrap">
                        <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10.5px] font-bold border ${
                          isApproved
                            ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                            : isRejected
                            ? "bg-rose-50 text-rose-700 border-rose-200"
                            : req.status === "More Information Required"
                            ? "bg-amber-50 text-amber-700 border-amber-200"
                            : req.status === "Resubmitted"
                            ? "bg-sky-50 text-sky-700 border-sky-200"
                            : "bg-blue-50 text-blue-700 border-blue-200"
                        }`}>
                          {isApproved && <CheckCircle2 className="w-3 h-3" />}
                          {isRejected && <XCircle className="w-3 h-3" />}
                          {req.status}
                        </span>
                      </td>

                      {/* 11. Action */}
                      <td className="py-3 px-3 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => handleOpenRequest(req)}
                          className="px-3 py-1 bg-[#EEF6FD] text-[#0B3D91] hover:bg-[#CFE3F6] rounded text-[11px] font-bold border border-[#CFE3F6] transition cursor-pointer"
                        >
                          {isPending && isManagerOrAdmin ? "Review PIR" : "View"}
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* 4. Tabbed Investigation Request Detail & Governance Modal */}
      {selectedRequest && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-4xl w-full max-h-[92vh] shadow-2xl flex flex-col overflow-hidden border border-slate-200">
            {/* Modal Header */}
            <div className="px-6 py-4 border-b border-slate-100 bg-slate-50/80 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-3">
                <div className="p-2 bg-blue-100 text-[#0B3D91] rounded-lg">
                  <FileSearch className="h-5 w-5" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="font-black text-slate-900 text-base">
                      {selectedRequest.request_number}: {selectedRequest.title}
                    </h3>
                    <span className="px-2 py-0.5 rounded text-[10.5px] font-bold bg-blue-50 text-blue-700 border border-blue-200">
                      {selectedRequest.status}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Customer: <span className="font-semibold text-slate-700">{selectedRequest.customer_name || "MSP Internal"}</span> • Assigned Reviewer: <span className="font-semibold text-slate-700">{selectedRequest.assigned_reviewer_name || "Unassigned Queue"}</span>
                  </p>
                </div>
              </div>
              <button
                onClick={() => setSelectedRequest(null)}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Modal Tab Switcher */}
            <div className="flex items-center gap-2 border-b border-slate-200 px-6 bg-slate-50/50 shrink-0">
              <button
                type="button"
                onClick={() => setModalTab("details")}
                className={`py-2.5 px-3 text-xs font-bold border-b-2 transition cursor-pointer ${
                  modalTab === "details"
                    ? "border-[#1B45A8] text-[#1B45A8]"
                    : "border-transparent text-slate-500 hover:text-slate-800"
                }`}
              >
                1. Request Details
              </button>
              <button
                type="button"
                onClick={() => setModalTab("checklist")}
                className={`py-2.5 px-3 text-xs font-bold border-b-2 transition cursor-pointer flex items-center gap-1.5 ${
                  modalTab === "checklist"
                    ? "border-[#1B45A8] text-[#1B45A8]"
                    : "border-transparent text-slate-500 hover:text-slate-800"
                }`}
              >
                <CheckSquare className="w-3.5 h-3.5" />
                2. Assessment Checklist (5 Factors)
              </button>
              {isManagerOrAdmin && (
                <button
                  type="button"
                  onClick={() => setModalTab("decision")}
                  className={`py-2.5 px-3 text-xs font-bold border-b-2 transition cursor-pointer flex items-center gap-1.5 ${
                    modalTab === "decision"
                      ? "border-[#1B45A8] text-[#1B45A8]"
                      : "border-transparent text-slate-500 hover:text-slate-800"
                  }`}
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  3. Review Decision
                </button>
              )}
              <button
                type="button"
                onClick={() => setModalTab("history")}
                className={`py-2.5 px-3 text-xs font-bold border-b-2 transition cursor-pointer flex items-center gap-1.5 ${
                  modalTab === "history"
                    ? "border-[#1B45A8] text-[#1B45A8]"
                    : "border-transparent text-slate-500 hover:text-slate-800"
                }`}
              >
                <History className="w-3.5 h-3.5" />
                4. Audit & Ownership History
              </button>
            </div>

            {/* Modal Body */}
            <div className="flex-1 overflow-y-auto p-6 text-xs text-slate-700 space-y-4">
              {/* TAB 1: Request Details */}
              {modalTab === "details" && (
                <div className="space-y-4">
                  {/* SLA Status Banner */}
                  <div className={`p-3 rounded-lg border flex items-center justify-between ${
                    selectedRequest.sla_paused
                      ? "bg-amber-50 border-amber-200 text-amber-900"
                      : "bg-blue-50 border-blue-200 text-[#0B3D91]"
                  }`}>
                    <div className="flex items-center gap-2">
                      {selectedRequest.sla_paused ? (
                        <PauseCircle className="w-4 h-4 text-amber-600 shrink-0" />
                      ) : (
                        <Clock className="w-4 h-4 text-[#1B45A8] shrink-0" />
                      )}
                      <div>
                        <span className="font-bold text-xs">
                          {selectedRequest.sla_paused
                            ? "Review SLA Paused — More Information Requested"
                            : "Review SLA Active (24-Hour Review Target)"}
                        </span>
                        <p className="text-[11px] opacity-80 mt-0.5">
                          {selectedRequest.sla_due_date ? `SLA Due Date: ${formatISTShort(selectedRequest.sla_due_date)}` : "Target SLA: Within 24 hours of submission"}
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Linked Problem Banner (if approved / linked) */}
                  {selectedRequest.linked_problem_id && (
                    <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                        <div>
                          <span className="font-bold text-emerald-900">
                            Linked to Problem: {selectedRequest.linked_problem_number || selectedRequest.linked_problem_id}
                          </span>
                          {selectedRequest.relationship_type && (
                            <span className="ml-2 px-1.5 py-0.5 text-[10px] font-bold bg-white text-emerald-800 rounded border border-emerald-300">
                              {selectedRequest.relationship_type}
                            </span>
                          )}
                          {selectedRequest.linking_justification && (
                            <p className="text-[11px] text-emerald-700 mt-0.5">
                              Justification: {selectedRequest.linking_justification}
                            </p>
                          )}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => navigate(resolveTenantHref(`/problems/${selectedRequest.linked_problem_id}`, user))}
                        className="px-2.5 py-1 bg-white text-emerald-800 hover:bg-emerald-100 rounded text-xs font-bold border border-emerald-300 transition cursor-pointer"
                      >
                        Open Problem Record &rarr;
                      </button>
                    </div>
                  )}

                  {/* Metadata Grid */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-slate-50 p-3.5 rounded-lg border border-slate-200">
                    <div>
                      <p className="text-[11px] font-bold text-slate-400 uppercase">Priority</p>
                      <p className="font-bold text-slate-900 mt-0.5">{selectedRequest.priority}</p>
                    </div>
                    <div>
                      <p className="text-[11px] font-bold text-slate-400 uppercase">Customer</p>
                      <p className="font-bold text-slate-900 mt-0.5">{selectedRequest.customer_name || "MSP Internal"}</p>
                    </div>
                    <div>
                      <p className="text-[11px] font-bold text-slate-400 uppercase">Submitted By</p>
                      <p className="font-bold text-slate-900 mt-0.5">{selectedRequest.submitted_by_name || "Unknown"}</p>
                    </div>
                    <div>
                      <p className="text-[11px] font-bold text-slate-400 uppercase">Source Incident</p>
                      <p className="font-bold text-[#1B45A8] mt-0.5">
                        {selectedRequest.source_incident_number || "None"}
                      </p>
                    </div>
                  </div>

                  {/* Justification & Investigation Notes */}
                  <div className="space-y-3">
                    <div>
                      <h4 className="font-bold text-slate-900 text-xs mb-1">Escalation Justification</h4>
                      <div className="p-3 bg-slate-50 rounded-lg border border-slate-200 whitespace-pre-wrap text-slate-700">
                        {selectedRequest.justification}
                      </div>
                    </div>

                    {selectedRequest.investigation_notes && (
                      <div>
                        <h4 className="font-bold text-slate-900 text-xs mb-1">Technical Investigation Notes</h4>
                        <div className="p-3 bg-slate-50 rounded-lg border border-slate-200 whitespace-pre-wrap text-slate-700 font-mono text-[11.5px]">
                          {selectedRequest.investigation_notes}
                        </div>
                      </div>
                    )}

                    {selectedRequest.supporting_evidence && (
                      <div>
                        <h4 className="font-bold text-slate-900 text-xs mb-1">Supporting Evidence / Logs</h4>
                        <div className="p-3 bg-slate-50 rounded-lg border border-slate-200 whitespace-pre-wrap text-slate-700 font-mono text-[11.5px]">
                          {selectedRequest.supporting_evidence}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Form for Submitter to Provide Additional Information (when More Info Requested) */}
                  {selectedRequest.status === "More Information Required" && (
                    <div className="p-4 bg-amber-50/70 border border-amber-200 rounded-lg space-y-3">
                      <div className="flex items-center gap-2 text-amber-900 font-bold">
                        <AlertTriangle className="w-4 h-4 text-amber-600" />
                        <span>Problem Manager Questions:</span>
                      </div>
                      <p className="text-amber-800 text-[11.5px] italic bg-white p-2.5 rounded border border-amber-200">
                        {selectedRequest.more_info_notes || "More details requested on incident recurrence."}
                      </p>

                      <form onSubmit={handleProvideInfoSubmit} className="space-y-3 pt-2">
                        <div>
                          <label className="block font-bold text-slate-800 mb-1">
                            Provide Additional Findings & Information *
                          </label>
                          <textarea
                            rows={3}
                            required
                            placeholder="Enter the requested technical details or log traces..."
                            value={additionalInfoText}
                            onChange={(e) => setAdditionalInfoText(e.target.value)}
                            className="w-full p-2.5 border border-slate-300 rounded-lg text-xs font-sans focus:border-[#1B45A8]"
                          />
                        </div>
                        <div>
                          <label className="block font-bold text-slate-800 mb-1">
                            Additional Log Traces / Evidence (Optional)
                          </label>
                          <textarea
                            rows={2}
                            placeholder="Paste updated stack traces or metrics..."
                            value={supportingEvidenceText}
                            onChange={(e) => setSupportingEvidenceText(e.target.value)}
                            className="w-full p-2.5 border border-slate-300 rounded-lg text-xs font-mono focus:border-[#1B45A8]"
                          />
                        </div>
                        <FileUploadAttachment
                          selectedFile={infoFile}
                          onFileSelect={setInfoFile}
                          maxSizeBytes={2 * 1024 * 1024}
                          label="Attach Additional Document or Image"
                          disabled={provideInfoMutation.isPending}
                        />
                        <div className="flex justify-end">
                          <button
                            type="submit"
                            disabled={provideInfoMutation.isPending}
                            className="px-4 py-2 bg-[#1B45A8] hover:bg-[#163888] text-white rounded-lg font-bold text-xs cursor-pointer shadow-xs"
                          >
                            {provideInfoMutation.isPending ? "Submitting..." : "Submit Response & Resume SLA"}
                          </button>
                        </div>
                      </form>
                    </div>
                  )}
                </div>
              )}

              {/* TAB 2: Assessment Checklist (5 Factors) */}
              {modalTab === "checklist" && (
                <div className="space-y-3.5">
                  <div className="p-3 bg-blue-50 border border-blue-200 rounded-lg text-xs text-[#0B3D91] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2">
                    <div>
                      <span className="font-bold">Structured 5-Factor Problem Investigation Assessment:</span>
                      <p className="mt-0.5 opacity-80">
                        Standardized criteria to evaluate whether a dedicated Problem record and root cause analysis is justified.
                      </p>
                    </div>
                    {isManagerOrAdmin && (
                      <button
                        type="button"
                        onClick={handleSaveAssessmentOnly}
                        disabled={isSavingAssessment}
                        className="px-3 py-1.5 bg-[#0B3D91] hover:bg-[#1F6FEB] text-white text-xs font-bold rounded shadow-xs cursor-pointer transition shrink-0"
                      >
                        {isSavingAssessment ? "Saving..." : "Save Assessment"}
                      </button>
                    )}
                  </div>

                  {assessmentSaveNotice && (
                    <div className="p-2.5 bg-emerald-50 border border-emerald-200 rounded-lg text-xs font-semibold text-emerald-800 flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                      {assessmentSaveNotice}
                    </div>
                  )}

                  <div className="space-y-2.5">
                    {ASSESSMENT_FACTORS.map((factor) => {
                      const currentResp = assessmentResponses[factor.id] || { status: "Yes", notes: "" };

                      return (
                        <div key={factor.id} className="p-3 bg-white rounded-lg border border-slate-200 space-y-2">
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div className="flex-1 min-w-[240px]">
                              <p className="font-bold text-slate-900 text-xs">{factor.label}</p>
                              <ul className="mt-1 space-y-0.5 text-[11px] text-slate-600 list-disc list-inside">
                                {factor.questions.map((q, qIdx) => (
                                  <li key={qIdx}>{q}</li>
                                ))}
                              </ul>
                            </div>

                            {/* Response Buttons */}
                            <div className="flex items-center gap-1 shrink-0">
                              {["Yes", "Partially", "No", "N/A"].map((opt) => (
                                <button
                                  key={opt}
                                  type="button"
                                  onClick={() => handleAssessmentChange(factor.id, opt)}
                                  className={`px-2.5 py-1 text-[11px] font-bold rounded border transition cursor-pointer ${
                                    currentResp.status === opt
                                      ? opt === "Yes"
                                        ? "bg-emerald-600 text-white border-emerald-600"
                                        : opt === "No"
                                        ? "bg-rose-600 text-white border-rose-600"
                                        : "bg-[#1B45A8] text-white border-[#1B45A8]"
                                      : "bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100"
                                  }`}
                                >
                                  {opt}
                                </button>
                              ))}
                            </div>
                          </div>

                          <input
                            type="text"
                            placeholder="Optional factor evaluation notes..."
                            value={currentResp.notes || ""}
                            onChange={(e) => handleAssessmentNotesChange(factor.id, e.target.value)}
                            className="w-full px-2.5 py-1 border border-slate-200 rounded text-[11.5px] text-slate-700 bg-slate-50/50"
                          />
                        </div>
                      );
                    })}
                  </div>

                  <div className="p-3 bg-slate-50 rounded-lg border border-slate-200 space-y-1.5">
                    <label className="block font-bold text-slate-800 text-xs">
                      Manager Assessment Comments / Summary (Optional)
                    </label>
                    <textarea
                      rows={2}
                      value={additionalComments}
                      onChange={(e) => setAdditionalComments(e.target.value)}
                      placeholder="Add overall manager assessment observations..."
                      className="w-full p-2 border border-slate-200 rounded text-xs bg-white text-slate-800"
                    />
                  </div>
                </div>
              )}

              {/* TAB 3: Review Decision */}
              {modalTab === "decision" && (
                <form onSubmit={handleReviewSubmit} className="space-y-4">
                  {/* Duplicate Problem Detection (Requirement 7) */}
                  {potentialDuplicates.length > 0 && (
                    <div className="p-3.5 bg-amber-50/80 border border-amber-200 rounded-lg space-y-2">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2 text-amber-900 font-bold text-xs">
                          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                          <span>Potential Duplicate Problems Detected ({potentialDuplicates.length})</span>
                        </div>
                        <span className="text-[10px] text-amber-700 bg-amber-100 px-2 py-0.5 rounded font-semibold">
                          Review before creating new Problem
                        </span>
                      </div>
                      <p className="text-[11px] text-amber-800">
                        Matching active problem records found based on category, affected service, or common symptoms. You can link this PIR to an existing problem instead of creating a duplicate:
                      </p>
                      <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                        {potentialDuplicates.map(({ problem: p, reasons }) => (
                          <div
                            key={p.id}
                            className="p-2.5 bg-white rounded border border-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                          >
                            <div className="space-y-0.5">
                              <div className="flex items-center gap-2">
                                <span className="font-bold text-[#0B3D91]">{p.problem_number}: {p.title}</span>
                                <span className="px-1.5 py-0.2 rounded text-[10px] font-semibold bg-slate-100 text-slate-700">
                                  {p.status}
                                </span>
                              </div>
                              <div className="flex flex-wrap gap-1 mt-0.5">
                                {reasons.map((r, rIdx) => (
                                  <span key={rIdx} className="text-[10px] bg-amber-50 text-amber-800 border border-amber-200 px-1.5 py-0.5 rounded">
                                    {r}
                                  </span>
                                ))}
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                setReviewAction("link_existing");
                                setLinkedProblemId(p.id);
                                setRelationshipType("Duplicate");
                                setLinkingJustification(`Potential duplicate matched on: ${reasons.join(", ")}`);
                              }}
                              className="px-2.5 py-1 bg-[#EEF6FD] hover:bg-[#CFE3F6] text-[#0B3D91] border border-[#CFE3F6] rounded text-[11px] font-bold cursor-pointer transition shrink-0"
                            >
                              Link to This Problem
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Action Selector */}
                  <div>
                    <label className="block font-bold text-slate-800 text-xs mb-2">Select Review Action</label>
                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                      <button
                        type="button"
                        onClick={() => setReviewAction("approve")}
                        className={`p-2.5 rounded-lg border text-xs font-bold flex flex-col items-center gap-1 transition cursor-pointer ${
                          reviewAction === "approve"
                            ? "bg-emerald-50 text-emerald-800 border-emerald-400 ring-2 ring-emerald-500/20"
                            : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
                        }`}
                      >
                        <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                        <span>Approve & Create</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setReviewAction("link_existing")}
                        className={`p-2.5 rounded-lg border text-xs font-bold flex flex-col items-center gap-1 transition cursor-pointer ${
                          reviewAction === "link_existing"
                            ? "bg-blue-50 text-[#0B3D91] border-[#1F6FEB] ring-2 ring-blue-500/20"
                            : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
                        }`}
                      >
                        <Link2 className="w-4 h-4 text-[#1B45A8]" />
                        <span>Link to Existing</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setReviewAction("transfer")}
                        className={`p-2.5 rounded-lg border text-xs font-bold flex flex-col items-center gap-1 transition cursor-pointer ${
                          reviewAction === "transfer"
                            ? "bg-blue-50 text-[#0B3D91] border-blue-400 ring-2 ring-blue-500/20"
                            : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
                        }`}
                      >
                        <ArrowRightLeft className="w-4 h-4 text-[#0B3D91]" />
                        <span>Transfer Review</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setReviewAction("request_info")}
                        className={`p-2.5 rounded-lg border text-xs font-bold flex flex-col items-center gap-1 transition cursor-pointer ${
                          reviewAction === "request_info"
                            ? "bg-amber-50 text-amber-800 border-amber-400 ring-2 ring-amber-500/20"
                            : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
                        }`}
                      >
                        <HelpCircle className="w-4 h-4 text-amber-600" />
                        <span>Request Info</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setReviewAction("reject")}
                        className={`p-2.5 rounded-lg border text-xs font-bold flex flex-col items-center gap-1 transition cursor-pointer ${
                          reviewAction === "reject"
                            ? "bg-rose-50 text-rose-800 border-rose-400 ring-2 ring-rose-500/20"
                            : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
                        }`}
                      >
                        <XCircle className="w-4 h-4 text-rose-600" />
                        <span>Reject</span>
                      </button>
                    </div>
                  </div>

                  {/* Conditional Action Details */}
                  {reviewAction === "approve" && (
                    <div className="p-4 bg-slate-50 rounded-lg border border-slate-200 space-y-3">
                      <h4 className="font-bold text-slate-900 text-xs">Problem Creation Parameters</h4>
                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="block font-bold text-slate-700 mb-1">Problem Type *</label>
                          <select
                            value={problemType}
                            onChange={(e) => setProblemType(e.target.value as any)}
                            className="w-full p-2 border border-slate-300 rounded text-xs bg-white font-semibold"
                          >
                            <option value="Reactive">Reactive Problem</option>
                            <option value="Proactive">Proactive Problem</option>
                          </select>
                        </div>

                        <div>
                          <label className="block font-bold text-slate-700 mb-1">Problem Assignment Group</label>
                          <select
                            value={assignmentGroupId}
                            onChange={(e) => {
                              setAssignmentGroupId(e.target.value);
                              setAssignedToId("");
                            }}
                            className="w-full p-2 border border-slate-300 rounded text-xs bg-white font-semibold"
                          >
                            <option value="">-- Unassigned (Problem Pool) --</option>
                            {problemGroups.map((g: any) => (
                              <option key={g.id} value={g.id}>
                                {g.name}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>

                      {assignmentGroupId && availableEngineers.length > 0 && (
                        <div>
                          <label className="block font-bold text-slate-700 mb-1">Primary Problem Agent</label>
                          <select
                            value={assignedToId}
                            onChange={(e) => setAssignedToId(e.target.value)}
                            className="w-full p-2 border border-slate-300 rounded text-xs bg-white font-semibold"
                          >
                            <option value="">-- Select Primary Investigator --</option>
                            {availableEngineers.map((m: any) => {
                              const u = m.user || m;
                              return (
                                <option key={u.id} value={u.id}>
                                  {u.full_name || u.email}
                                </option>
                              );
                            })}
                          </select>
                        </div>
                      )}
                    </div>
                  )}

                  {reviewAction === "link_existing" && (
                    <div className="p-4 bg-blue-50/60 rounded-lg border border-blue-200 space-y-3">
                      <h4 className="font-bold text-blue-900 text-xs">Link to Existing Problem Record</h4>
                      <p className="text-[11px] text-blue-800">
                        Links this investigation request to an existing open Problem record owned by you or another Problem Manager. Original ownership of the target Problem is preserved.
                      </p>

                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="block font-bold text-slate-800 mb-1">Select Target Problem *</label>
                          <select
                            required
                            value={linkedProblemId}
                            onChange={(e) => setLinkedProblemId(e.target.value)}
                            className="w-full p-2 border border-slate-300 rounded text-xs bg-white font-semibold"
                          >
                            <option value="">-- Select Active Problem --</option>
                            {(problemsData?.items || []).map((p: any) => (
                              <option key={p.id} value={p.id}>
                                {p.problem_number}: {p.title} ({p.status})
                              </option>
                            ))}
                          </select>
                        </div>

                        <div>
                          <label className="block font-bold text-slate-800 mb-1">Relationship Type *</label>
                          <select
                            value={relationshipType}
                            onChange={(e) => setRelationshipType(e.target.value)}
                            className="w-full p-2 border border-slate-300 rounded text-xs bg-white font-semibold"
                          >
                            <option value="Duplicate">Same Underlying Issue / Duplicate</option>
                            <option value="Related">Related Problem</option>
                            <option value="Parent">Parent Problem</option>
                            <option value="Child">Child Problem</option>
                          </select>
                        </div>
                      </div>

                      <div>
                        <label className="block font-bold text-slate-800 mb-1">Linking Justification *</label>
                        <textarea
                          rows={2}
                          required
                          value={linkingJustification}
                          onChange={(e) => setLinkingJustification(e.target.value)}
                          placeholder="Explain why this request maps to the selected Problem record..."
                          className="w-full p-2.5 border border-slate-300 rounded text-xs bg-white"
                        />
                      </div>
                    </div>
                  )}

                  {reviewAction === "transfer" && (
                    <div className="p-4 bg-[#EEF6FD] rounded-lg border border-[#CFE3F6] space-y-3">
                      <h4 className="font-bold text-[#0B3D91] text-xs">Transfer Review Ownership</h4>
                      <p className="text-[11px] text-slate-700">
                        Transfer PIR review authority to another authorized Problem Manager. Review SLA timeline is preserved.
                      </p>

                      <div>
                        <label className="block font-bold text-slate-800 mb-1">Target Problem Manager *</label>
                        <select
                          required
                          value={newReviewerId}
                          onChange={(e) => setNewReviewerId(e.target.value)}
                          className="w-full p-2 border border-slate-300 rounded text-xs bg-white font-semibold"
                        >
                          <option value="">-- Select Eligible Problem Manager --</option>
                          {eligibleReviewers.map((rev) => (
                            <option key={rev.id} value={rev.id}>
                              {rev.full_name || rev.email} ({rev.role})
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="block font-bold text-slate-800 mb-1">Transfer Reason *</label>
                        <textarea
                          rows={2}
                          required
                          value={transferReason}
                          onChange={(e) => setTransferReason(e.target.value)}
                          placeholder="e.g., Domain expertise in Database infrastructure required for review."
                          className="w-full p-2.5 border border-slate-300 rounded text-xs bg-white"
                        />
                      </div>
                    </div>
                  )}

                  {reviewAction === "request_info" && (
                    <div className="p-4 bg-amber-50/60 rounded-lg border border-amber-200 space-y-2">
                      <label className="block font-bold text-amber-900 text-xs">
                        Information Required from Submitter *
                      </label>
                      <p className="text-[11px] text-amber-800">
                        This action pauses the 24-hour review SLA until the submitter provides the requested technical details.
                      </p>
                      <textarea
                        rows={3}
                        required
                        value={moreInfoNotes}
                        onChange={(e) => setMoreInfoNotes(e.target.value)}
                        placeholder="Detail specific questions, logs, or triage findings required..."
                        className="w-full p-2.5 border border-amber-300 rounded text-xs bg-white"
                      />
                    </div>
                  )}

                  {reviewAction === "reject" && (
                    <div className="p-4 bg-rose-50/60 rounded-lg border border-rose-200 space-y-2">
                      <label className="block font-bold text-rose-900 text-xs">
                        Mandatory Rejection Reason *
                      </label>
                      <p className="text-[11px] text-rose-800">
                        Explain why this investigation request does not warrant Problem investigation.
                      </p>
                      <textarea
                        rows={3}
                        required
                        value={rejectionReason}
                        onChange={(e) => setRejectionReason(e.target.value)}
                        placeholder="Provide clear rationale for rejection..."
                        className="w-full p-2.5 border border-rose-300 rounded text-xs bg-white"
                      />
                    </div>
                  )}

                  <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                    <button
                      type="button"
                      onClick={() => setSelectedRequest(null)}
                      className="px-4 py-2 border border-slate-300 rounded-lg font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={reviewMutation.isPending || transferMutation.isPending}
                      className="px-5 py-2 bg-[#1B45A8] hover:bg-[#163888] text-white rounded-lg font-bold cursor-pointer shadow-xs"
                    >
                      {reviewMutation.isPending || transferMutation.isPending ? "Processing..." : "Confirm Decision"}
                    </button>
                  </div>
                </form>
              )}

              {/* TAB 4: Audit & History */}
              {modalTab === "history" && (
                <div className="space-y-4">
                  <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
                    <span className="font-bold text-slate-900">Review & Ownership History</span>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Immutable chronological audit log of reviewer assignments, review decisions, assessments, and transfers.
                    </p>
                  </div>

                  {/* Saved 5-Factor Assessment Card */}
                  {selectedRequest.assessment && Object.keys(selectedRequest.assessment).length > 0 && (
                    <div className="space-y-2">
                      <h4 className="font-bold text-slate-800 text-xs flex items-center gap-1.5">
                        <CheckSquare className="w-3.5 h-3.5 text-[#0B3D91]" />
                        Completed 5-Factor Assessment Results
                      </h4>
                      <div className="p-3 bg-white border border-slate-200 rounded-lg space-y-2">
                        {ASSESSMENT_FACTORS.map((factor) => {
                          const item = (selectedRequest.assessment as any)[factor.id];
                          if (!item) return null;
                          const st = typeof item === "string" ? item : item.status;
                          const notes = typeof item === "object" ? item.notes : "";
                          const badgeClass =
                            st === "Yes"
                              ? "bg-emerald-50 text-emerald-700 border-emerald-300"
                              : st === "No"
                              ? "bg-rose-50 text-rose-700 border-rose-300"
                              : "bg-blue-50 text-blue-700 border-blue-300";
                          return (
                            <div key={factor.id} className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-xs py-1 border-b border-slate-100 last:border-b-0">
                              <div>
                                <span className="font-semibold text-slate-800">{factor.label}</span>
                                {notes && <p className="text-[11px] text-slate-500 italic mt-0.5">{notes}</p>}
                              </div>
                              <span className={`px-2 py-0.5 rounded text-[10.5px] font-bold border shrink-0 ${badgeClass}`}>
                                {st}
                              </span>
                            </div>
                          );
                        })}
                        {(selectedRequest.assessment as any).manager_comments && (
                          <div className="pt-2 border-t border-slate-100">
                            <span className="font-bold text-slate-700 text-[11px]">Manager Comments:</span>
                            <p className="text-slate-600 text-xs mt-0.5 whitespace-pre-wrap">
                              {(selectedRequest.assessment as any).manager_comments}
                            </p>
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Transfer History */}
                  {selectedRequest.transfer_history && selectedRequest.transfer_history.length > 0 && (
                    <div className="space-y-2">
                      <h4 className="font-bold text-slate-800 text-xs flex items-center gap-1.5">
                        <ArrowRightLeft className="w-3.5 h-3.5 text-[#0B3D91]" />
                        PIR Review Transfer History
                      </h4>
                      <div className="space-y-2">
                        {selectedRequest.transfer_history.map((t: any, idx: number) => (
                          <div key={idx} className="p-3 bg-[#EEF6FD]/60 border border-[#CFE3F6] rounded-lg text-xs space-y-1">
                            <div className="flex items-center justify-between">
                              <span className="font-bold text-[#0B3D91]">
                                Transferred to: {t.to_user_name || t.new_reviewer_id}
                              </span>
                              <span className="text-slate-500 text-[11px]">{formatISTShort(t.transferred_at || t.timestamp)}</span>
                            </div>
                            <p className="text-slate-600 text-[11.5px]">Reason: {t.reason}</p>
                            <p className="text-[11px] text-slate-400">By: {t.from_user_name || "Problem Manager"}</p>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Review History */}
                  {selectedRequest.review_history && selectedRequest.review_history.length > 0 ? (
                    <div className="space-y-2">
                      <h4 className="font-bold text-slate-800 text-xs flex items-center gap-1.5">
                        <History className="w-3.5 h-3.5 text-blue-600" />
                        PIR Lifecycle Actions
                      </h4>
                      <div className="space-y-2">
                        {selectedRequest.review_history.map((h: any, idx: number) => (
                          <div key={idx} className="p-3 bg-white border border-slate-200 rounded-lg text-xs space-y-1">
                            <div className="flex items-center justify-between">
                              <span className="font-bold text-slate-900 capitalize">
                                Action: {h.action?.replace("_", " ")}
                              </span>
                              <span className="text-slate-500 text-[11px]">{formatISTShort(h.timestamp)}</span>
                            </div>
                            {h.comments && <p className="text-slate-600 text-[11.5px]">Notes: {h.comments}</p>}
                            {h.rejection_reason && <p className="text-rose-700 text-[11.5px]">Reason: {h.rejection_reason}</p>}
                            <p className="text-[11px] text-slate-400">Actor: {h.user_name || "System"}</p>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <p className="text-slate-400 italic text-center py-4">No prior review history recorded.</p>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 4. Modal: Bulk Create Problem from Selected PIRs */}
      {isBulkCreateModalOpen && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="relative w-full max-w-3xl bg-white rounded-xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[90vh]">
            {/* Header */}
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 bg-[#EEF6FD]">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-lg bg-[#0B3D91] text-white flex items-center justify-center shrink-0">
                  <PlusCircle className="w-5 h-5 text-white" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    Create Consolidated Problem from Selected PIRs
                  </h3>
                  <p className="text-xs text-slate-500">
                    Approves {selectedPIRs.length} PIR requests and links all their source incidents to a single new Problem record.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsBulkCreateModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 p-1.5 rounded-lg hover:bg-slate-100 transition cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleBulkCreateSubmit} className="flex-1 overflow-y-auto p-6 space-y-4">
              {bulkError && (
                <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg text-xs font-medium text-rose-700 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
                  <span>{bulkError}</span>
                </div>
              )}

              {/* Selected PIR Pills */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  Selected PIR Requests & Source Incidents ({selectedPIRs.length})
                </label>
                <div className="flex flex-wrap gap-2 p-3 bg-slate-50 border border-slate-200 rounded-lg max-h-32 overflow-y-auto">
                  {selectedPIRs.map((pir) => (
                    <span
                      key={pir.id}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold bg-white border border-slate-300 text-slate-800 shadow-2xs"
                    >
                      <span className="font-mono text-[#0B3D91] font-bold">{pir.request_number}</span>
                      {pir.source_incident_number && (
                        <span className="text-[10.5px] text-slate-500">
                          ({pir.source_incident_number})
                        </span>
                      )}
                    </span>
                  ))}
                </div>
              </div>

              {/* Problem Title */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  New Problem Title <span className="text-rose-600">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={bulkTitle}
                  onChange={(e) => setBulkTitle(e.target.value)}
                  placeholder="Consolidated problem title..."
                  className="w-full text-xs px-3 py-2 border border-slate-300 rounded-lg font-medium text-slate-900 focus:outline-hidden focus:border-[#0B3D91]"
                />
              </div>

              {/* Classification Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Category</label>
                  <input
                    type="text"
                    value={bulkCategory}
                    onChange={(e) => setBulkCategory(e.target.value)}
                    className="w-full text-xs px-3 py-2 border border-slate-300 rounded-lg font-medium"
                    placeholder="e.g. Application, Database"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Priority</label>
                  <select
                    value={bulkPriority}
                    onChange={(e) => setBulkPriority(e.target.value)}
                    className="w-full text-xs px-2.5 py-2 border border-slate-300 rounded-lg bg-white font-medium"
                  >
                    <option value="P1 - Critical">P1 - Critical</option>
                    <option value="P2 - High">P2 - High</option>
                    <option value="P3 - Moderate">P3 - Moderate</option>
                    <option value="P4 - Low">P4 - Low</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Problem Type</label>
                  <select
                    value={bulkProblemType}
                    onChange={(e) => setBulkProblemType(e.target.value as any)}
                    className="w-full text-xs px-2.5 py-2 border border-slate-300 rounded-lg bg-white font-medium"
                  >
                    <option value="Reactive">Reactive</option>
                    <option value="Proactive">Proactive</option>
                  </select>
                </div>
              </div>

              {/* Affected Service */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Affected Service</label>
                <input
                  type="text"
                  value={bulkAffectedService}
                  onChange={(e) => setBulkAffectedService(e.target.value)}
                  placeholder="e.g. Core Banking API, Auth Gateway"
                  className="w-full text-xs px-3 py-2 border border-slate-300 rounded-lg font-medium"
                />
              </div>

              {/* Assignment Group & Engineer */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Problem Assignment Group
                  </label>
                  <select
                    value={bulkAssignmentGroupId}
                    onChange={(e) => {
                      setBulkAssignmentGroupId(e.target.value);
                      setBulkAssignedToId("");
                    }}
                    className="w-full text-xs px-2.5 py-2 border border-slate-300 rounded-lg bg-white font-medium"
                  >
                    <option value="">-- Unassigned Group --</option>
                    {problemGroups.map((g: any) => (
                      <option key={g.id} value={g.id}>
                        {g.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Assigned Problem Agent
                  </label>
                  <select
                    value={bulkAssignedToId}
                    onChange={(e) => setBulkAssignedToId(e.target.value)}
                    disabled={!bulkAssignmentGroupId}
                    className="w-full text-xs px-2.5 py-2 border border-slate-300 rounded-lg bg-white font-medium disabled:bg-slate-50 disabled:text-slate-400"
                  >
                    <option value="">-- Unassigned Engineer --</option>
                    {bulkAvailableEngineers.map((eng: any) => (
                      <option key={eng.user_id || eng.id} value={eng.user_id || eng.id}>
                        {eng.user_name || eng.email}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Consolidated Description */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Consolidated Problem Description <span className="text-rose-600">*</span>
                </label>
                <textarea
                  rows={4}
                  required
                  value={bulkDescription}
                  onChange={(e) => setBulkDescription(e.target.value)}
                  className="w-full text-xs px-3 py-2 border border-slate-300 rounded-lg font-mono text-[11px] focus:outline-hidden focus:border-[#0B3D91]"
                />
              </div>

              {/* Footer */}
              <div className="flex items-center justify-end gap-2.5 pt-4 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setIsBulkCreateModalOpen(false)}
                  className="px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100 rounded-lg transition cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={bulkCreateMutation.isPending}
                  className="px-5 py-2 text-xs font-bold text-white bg-[#0B3D91] hover:bg-[#082a66] rounded-lg transition shadow-xs cursor-pointer flex items-center gap-1.5 disabled:opacity-50"
                >
                  {bulkCreateMutation.isPending ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Creating Problem...</span>
                    </>
                  ) : (
                    <span>Create Problem & Approve ({selectedPIRs.length}) PIRs</span>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 5. Modal: Bulk Link Selected PIRs to Existing Problem */}
      {isBulkLinkModalOpen && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="relative w-full max-w-2xl bg-white rounded-xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[90vh]">
            {/* Header */}
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 bg-[#EEF6FD]">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-lg bg-[#1F6FEB] text-white flex items-center justify-center shrink-0">
                  <Link2 className="w-5 h-5 text-white" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    Link Selected PIRs to Existing Problem
                  </h3>
                  <p className="text-xs text-slate-500">
                    Links all source incidents of the {selectedPIRs.length} selected PIRs to an active Problem record.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsBulkLinkModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 p-1.5 rounded-lg hover:bg-slate-100 transition cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleBulkLinkSubmit} className="flex-1 overflow-y-auto p-6 space-y-4">
              {bulkLinkError && (
                <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg text-xs font-medium text-rose-700 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
                  <span>{bulkLinkError}</span>
                </div>
              )}

              {/* Selected PIR Pills */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  Selected PIR Requests ({selectedPIRs.length})
                </label>
                <div className="flex flex-wrap gap-2 p-3 bg-slate-50 border border-slate-200 rounded-lg max-h-32 overflow-y-auto">
                  {selectedPIRs.map((pir) => (
                    <span
                      key={pir.id}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold bg-white border border-slate-300 text-slate-800 shadow-2xs"
                    >
                      <span className="font-mono text-[#0B3D91] font-bold">{pir.request_number}</span>
                      {pir.source_incident_number && (
                        <span className="text-[10.5px] text-slate-500">
                          ({pir.source_incident_number})
                        </span>
                      )}
                    </span>
                  ))}
                </div>
              </div>

              {/* Target Problem */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Target Active Problem <span className="text-rose-600">*</span>
                </label>
                <select
                  required
                  value={bulkTargetProblemId}
                  onChange={(e) => setBulkTargetProblemId(e.target.value)}
                  className="w-full text-xs px-2.5 py-2 border border-slate-300 rounded-lg bg-white font-medium focus:outline-hidden focus:border-[#1F6FEB]"
                >
                  <option value="">-- Select Target Problem --</option>
                  {(problemsData?.items || []).map((p: any) => (
                    <option key={p.id} value={p.id}>
                      {p.problem_number} — {p.title} ({p.status} | {p.priority})
                    </option>
                  ))}
                </select>
              </div>

              {/* Relationship Type */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Relationship Type
                </label>
                <select
                  value={bulkRelationshipType}
                  onChange={(e) => setBulkRelationshipType(e.target.value)}
                  className="w-full text-xs px-2.5 py-2 border border-slate-300 rounded-lg bg-white font-medium"
                >
                  <option value="Duplicate / Same Underlying Issue">Duplicate / Same Underlying Issue</option>
                  <option value="Related Problem">Related Problem</option>
                  <option value="Parent/Child Relationship">Parent/Child Relationship</option>
                </select>
              </div>

              {/* Linking Justification */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Mandatory Linking Justification <span className="text-rose-600">*</span>
                </label>
                <textarea
                  rows={3}
                  required
                  value={bulkLinkingJustification}
                  onChange={(e) => setBulkLinkingJustification(e.target.value)}
                  placeholder="Explain why these selected PIRs correlate with or duplicate the target problem..."
                  className="w-full text-xs px-3 py-2 border border-slate-300 rounded-lg text-xs focus:outline-hidden focus:border-[#1F6FEB]"
                />
              </div>

              {/* Footer */}
              <div className="flex items-center justify-end gap-2.5 pt-4 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setIsBulkLinkModalOpen(false)}
                  className="px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100 rounded-lg transition cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={bulkLinkMutation.isPending}
                  className="px-5 py-2 text-xs font-bold text-white bg-[#1F6FEB] hover:bg-[#0B3D91] rounded-lg transition shadow-xs cursor-pointer flex items-center gap-1.5 disabled:opacity-50"
                >
                  {bulkLinkMutation.isPending ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Linking Incidents...</span>
                    </>
                  ) : (
                    <span>Link ({selectedPIRs.length}) PIRs to Problem</span>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
