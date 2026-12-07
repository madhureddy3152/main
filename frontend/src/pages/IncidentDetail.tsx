import React, { useState, useEffect, useRef, useMemo } from "react";
import { useParams, useNavigate, useLocation } from "react-router-dom";
import {
  useIncident, useWorkNotes, useAddWorkNote, useTicketComments, useAddTicketComment,
  useTicketAttachments, useUploadAttachment, useDeleteAttachment, useTicketTimeline,
  useDeleteIncident, useResumeTicket, useCloseTicket, useUpdateIncident,
  useAcknowledgeTicket, useReopenTicket
} from "../hooks/useIncidents";
import { useAssignmentGroups, useMyAssignmentGroups } from "../hooks/useAssignmentGroups";
import { useCategories } from "../hooks/useCategories";
import { formatIST, formatISTShort, parseUTC } from "../utils/dateUtils";
import { useAuthStore } from "../store/authStore";
import { resolveTenantHref, formatMspInternalCustomerLabel } from "../utils/tenantUtils";
import { api } from "../lib/api";
import { getUserTierInfo } from "../utils/roleUtils";
import { useAssignTicket } from "../hooks/useQueues";
import { useManagerDashboard } from "../hooks/useManagerDashboard";
import { AssignTicketModal } from "../components/AssignTicketModal";
import { EscalateModal } from "../components/EscalateModal";
import { RequestInfoModal } from "../components/RequestInfoModal";
import { PutOnHoldModal } from "../components/PutOnHoldModal";
import { TransferTicketModal } from "../components/TransferTicketModal";
import { ResolveTicketModal } from "../components/ResolveTicketModal";
import { CloseIncidentModal } from "../components/CloseIncidentModal";
import { InitialResponseSLABadge, ResolutionSLABadge, hasConfiguredSLATiers } from "../components/SLABadges";
import { TicketTimelineFeed } from "../components/timeline/TicketTimelineFeed";
import {
  CheckCircle2,
  UserCheck,
  Trash2,
  ShieldAlert,
  Clock,
  Lock,
  MessageSquare,
  Send,
  ArrowUpRight,
  RefreshCw,
  HelpCircle,
  PauseCircle,
  Play,
  XCircle,
  FileText,
  Paperclip,
  User as UserIcon,
  Building2,
  History,
  CheckCircle,
  AlertTriangle,
  Download,
  Image as ImageIcon,
  X,
  Save,
  GitPullRequest,
  Check,
  Mail,
  Layers,
  Link2,
  BookOpen,
  FileSearch,
  Wrench,
  AlertCircle,
  ExternalLink
} from "lucide-react";

export const SLACountdownBadge = React.memo(function SLACountdownBadge({ incident }: { incident: any }) {
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  if (!incident || !hasConfiguredSLATiers(incident) || !incident.resolution_sla_due) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-md bg-slate-100/90 px-2.5 py-1 text-[12px] font-bold text-slate-500 border border-slate-200 shadow-2xs whitespace-nowrap">
        None
      </span>
    );
  }

  const parsedDue = parseUTC(incident.resolution_sla_due);
  const dueMs = parsedDue ? parsedDue.getTime() : null;
  if (!dueMs) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-md bg-slate-100/90 px-2.5 py-1 text-[12px] font-bold text-slate-500 border border-slate-200 shadow-2xs whitespace-nowrap">
        None
      </span>
    );
  }

  const isEscalated = incident.status === "Pending MSP" || incident.waiting_for_msp === true || incident.is_escalated === true || Boolean(incident.escalated_at) || incident.status === "Escalated" || incident.status === "Escalated to MSP";
  const startRaw = incident.resolution_sla_start || (isEscalated ? incident.escalated_at : null) || incident.created_at;
  const parsedStart = parseUTC(startRaw);
  const startMs = parsedStart ? parsedStart.getTime() : Date.now();
  const isFinalState = incident.status === "Resolved" || incident.status === "Closed";
  const isPaused = incident.sla_paused || incident.status === "On Hold" || incident.status === "Waiting for Customer";

  let extraPausedSeconds = incident.total_paused_seconds || 0;
  if (isPaused && incident.sla_paused_at) {
    const parsedPausedAt = parseUTC(incident.sla_paused_at);
    const pausedMs = parsedPausedAt ? parsedPausedAt.getTime() : Date.now();
    const currentPausedDelta = Math.floor((now - pausedMs) / 1000);
    if (currentPausedDelta > 0) {
      extraPausedSeconds += currentPausedDelta;
    }
  }

  const parsedResolved = parseUTC(incident.resolved_at);
  const effectiveEndMs = isFinalState && parsedResolved
    ? parsedResolved.getTime()
    : now;

  const effectiveDueMs = dueMs + (extraPausedSeconds * 1000);
  const totalElapsedSeconds = Math.max(0, Math.floor((effectiveEndMs - startMs) / 1000) - extraPausedSeconds);
  const remainingSeconds = Math.floor((effectiveDueMs - effectiveEndMs) / 1000);

  if (isPaused) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-md bg-[#EEF6FD] px-2.5 py-1 text-[12px] font-bold text-[#1B45A8] border border-[#CFE3F6] shadow-2xs whitespace-nowrap">
        <Clock className="h-3.5 w-3.5 text-[#1B45A8] shrink-0" />
        SLA Paused ({incident.hold_reason || "Waiting"})
      </span>
    );
  }

  if (isFinalState) {
    if (remainingSeconds >= 0) {
      return (
        <span className="inline-flex items-center gap-1.5 rounded-md bg-green-50 px-2.5 py-1 text-[12px] font-bold text-green-800 border border-green-300 shadow-2xs whitespace-nowrap">
          <CheckCircle className="h-3.5 w-3.5 text-green-600 shrink-0" />
          SLA Met ({Math.floor(totalElapsedSeconds / 60)}m)
        </span>
      );
    } else {
      return (
        <span className="inline-flex items-center gap-1.5 rounded-md bg-red-50 px-2.5 py-1 text-[12px] font-bold text-red-800 border border-red-300 shadow-2xs whitespace-nowrap">
          <AlertTriangle className="h-3.5 w-3.5 text-red-600 shrink-0" />
          SLA Breached (+{Math.floor(Math.abs(remainingSeconds) / 60)}m)
        </span>
      );
    }
  }

  const isBreached = remainingSeconds < 0;
  const absRemaining = Math.abs(remainingSeconds);
  const hours = Math.floor(absRemaining / 3600);
  const mins = Math.floor((absRemaining % 3600) / 60);
  const secs = absRemaining % 60;
  const formattedTime = `${hours.toString().padStart(2, '0')}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;

  if (isBreached) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-md bg-red-600 px-2.5 py-1 text-[12px] font-extrabold text-white shadow-2xs animate-bounce whitespace-nowrap tabular-nums font-mono">
        <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
        SLA BREACHED (-{formattedTime})
      </span>
    );
  }

  return (
    <span className="inline-flex items-center gap-1.5 rounded-md bg-emerald-50 px-2.5 py-1 text-[12px] font-extrabold text-emerald-800 border border-emerald-300 shadow-2xs min-w-[88px] justify-center whitespace-nowrap tabular-nums font-mono">
      <Clock className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
      <span className="tabular-nums font-mono tracking-tight text-[12px]">{formattedTime}</span>
    </span>
  );
});

function formatWorkNoteContent(content: string): string {
  if (!content) return "";
  return content.replace(/Time Spent:\s*(\d+)\s*mins(?!\s*,)/g, (_, minsStr) => {
    const totalMinutes = parseInt(minsStr, 10);
    if (isNaN(totalMinutes)) return `Time Spent: ${minsStr} mins`;
    const h = Math.floor(totalMinutes / 60);
    const m = totalMinutes % 60;
    return `Time Spent: ${h} hours, ${m} mins, 0 seconds`;
  });
}

export function IncidentDetail() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const user = useAuthStore((s) => s.user);

  const tierInfo = getUserTierInfo(user);
  const { isL1Agent, isL2Engineer, isL3Engineer, isManager, isAdmin, isEndUser, isMspUser, isCustomerAdmin, isProblemManager, isProblemAgent } = tierInfo;
  const isStaff = !isEndUser;
  const canAccessProblems = false;
  const canCreateProblem = false;

  // Track origin queue across navigation and preserve on page refresh
  useEffect(() => {
    if (location.state?.from) {
      sessionStorage.setItem("incident_return_path", location.state.from);
    }
  }, [location.state?.from]);

  const handleCloseTab = () => {
    const returnPath = location.state?.from || sessionStorage.getItem("incident_return_path");
    if (returnPath) {
      sessionStorage.removeItem("incident_return_path");
      navigate(returnPath);
      return;
    }

    if (window.history.length > 1 && document.referrer && document.referrer.includes(window.location.host)) {
      navigate(-1);
      return;
    }

    // Role-based smart fallback when accessed directly
    if (isL1Agent || isL2Engineer || isL3Engineer || user?.role === "agent") {
      navigate("/my-queue");
    } else if (isManager) {
      navigate("/work-queue");
    } else {
      navigate("/incidents");
    }
  };

  // React Query Hooks
  const { data: incident, isLoading: isIncidentLoading, error: incidentError, refetch: refetchIncident } = useIncident(id!);
  const { data: workNotes } = useWorkNotes(id!, isStaff);
  const { data: comments } = useTicketComments(id!);
  const { data: attachments } = useTicketAttachments(id!);
  const { data: timeline, refetch: refetchTimeline } = useTicketTimeline(id!);
  const { data: allGroups } = useAssignmentGroups();
  const { data: myGroups = [] } = useMyAssignmentGroups();
  const { data: managerMetrics } = useManagerDashboard(isManager ? user?.id : undefined);
  const { data: dbCategories = [] } = useCategories();

  const sortedComments = useMemo(() => {
    if (!Array.isArray(comments)) return [];
    return [...comments].sort((a, b) => {
      const timeA = parseUTC(a.created_at)?.getTime() || 0;
      const timeB = parseUTC(b.created_at)?.getTime() || 0;
      return timeB - timeA;
    });
  }, [comments]);

  const sortedWorkNotes = useMemo(() => {
    if (!Array.isArray(workNotes)) return [];
    return [...workNotes].sort((a, b) => {
      const timeA = parseUTC(a.created_at)?.getTime() || 0;
      const timeB = parseUTC(b.created_at)?.getTime() || 0;
      return timeB - timeA;
    });
  }, [workNotes]);

  const addWorkNote = useAddWorkNote();
  const addComment = useAddTicketComment();
  const uploadAttachment = useUploadAttachment();
  const deleteAttachment = useDeleteAttachment();
  const deleteIncident = useDeleteIncident();
  const resumeTicket = useResumeTicket();
  const closeTicket = useCloseTicket();
  const updateIncident = useUpdateIncident();
  const acknowledgeTicket = useAcknowledgeTicket();
  const assignTicket = useAssignTicket();
  const reopenTicket = useReopenTicket();

  // Dialog State
  const [isAssignOpen, setIsAssignOpen] = useState(false);
  const [isRequestInfoOpen, setIsRequestInfoOpen] = useState(false);
  const [isHoldOpen, setIsHoldOpen] = useState(false);
  const [isTransferOpen, setIsTransferOpen] = useState(false);
  const [isEscalateOpen, setIsEscalateOpen] = useState(false);
  const [isResolveOpen, setIsResolveOpen] = useState(false);
  const [isCloseOpen, setIsCloseOpen] = useState(false);
  const [isReopenOpen, setIsReopenOpen] = useState(false);
  const [isActionsOpen, setIsActionsOpen] = useState(false);
  const [isCreateChangeModalOpen, setIsCreateChangeModalOpen] = useState(false);

  const actionsMenuRef = useRef<HTMLDivElement>(null);
  const loadedIncidentIdRef = useRef<string | null>(null);

  // Close actions dropdown when clicked outside
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (actionsMenuRef.current && !actionsMenuRef.current.contains(event.target as Node)) {
        setIsActionsOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  // Main workbench tabs: "details" | "activity" | "resolution"
  const [activeMainTab, setActiveMainTab] = useState<"details" | "activity" | "resolution" | "kedb">("details");

  // Reopen Form State
  const [reopenReason, setReopenReason] = useState("Issue still exists");
  const [reopenComment, setReopenComment] = useState("");

  // Sub-tabs for Communication
  const [activeCommTab, setActiveCommTab] = useState<"comments" | "work_notes" | "timeline">("comments");
  const [userTab, setUserTab] = useState<"requested_for" | "created_by">("requested_for");

  useEffect(() => {
    if (!isStaff && activeCommTab === "timeline") {
      setActiveCommTab("comments");
    }
  }, [isStaff, activeCommTab]);

  useEffect(() => {
    if (isEndUser && activeMainTab === "kedb") {
      setActiveMainTab("details");
    }
  }, [isEndUser, activeMainTab]);

  // Form Fields State (synchronized with incident)
  const [formTitle, setFormTitle] = useState("");
  const [formShortDescription, setFormShortDescription] = useState("");
  const [formDescription, setFormDescription] = useState("");
  const [formCaller, setFormCaller] = useState("");
  const [formCompany, setFormCompany] = useState("");
  const [formCategory, setFormCategory] = useState("");
  const [formSubcategory, setFormSubcategory] = useState("");
  const [formCI, setFormCI] = useState("Order fulfilment — checkout service");
  const [formImpact, setFormImpact] = useState("1 - High");
  const [formUrgency, setFormUrgency] = useState("1 - High");
  const [formPriority, setFormPriority] = useState("P1 - Critical");
  const [formAssignmentGroup, setFormAssignmentGroup] = useState("");

  // Resolution Form Fields
  const [resolutionSummary, setResolutionSummary] = useState("");
  const [resolutionCode, setResolutionCode] = useState("Solved - Permanently");
  const [rootCause, setRootCause] = useState("");

  const [isSaving, setIsSaving] = useState(false);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [saveSuccessMessage, setSaveSuccessMessage] = useState<string | null>(null);


  // Linked Change state
  const [newChangeNumber, setNewChangeNumber] = useState("CHG0004822");
  const [newChangeTitle, setNewChangeTitle] = useState("");
  const [newChangeType, setNewChangeType] = useState("Standard");


  // Helper to calculate Priority from Impact & Urgency
  const calculatePriority = (impactVal: string, urgencyVal: string) => {
    const isImpHigh = impactVal.includes("High") || impactVal.includes("1");
    const isImpMed = impactVal.includes("Medium") || impactVal.includes("2");
    const isImpLow = impactVal.includes("Low") || impactVal.includes("3");
    const isUrgHigh = urgencyVal.includes("High") || urgencyVal.includes("1");
    const isUrgMed = urgencyVal.includes("Medium") || urgencyVal.includes("2");
    const isUrgLow = urgencyVal.includes("Low") || urgencyVal.includes("3");

    if (isImpHigh && isUrgHigh) return "P1 - Critical";
    if ((isImpHigh && isUrgMed) || (isImpMed && isUrgHigh)) return "P2 - High";
    if ((isImpHigh && isUrgLow) || (isImpLow && isUrgHigh) || (isImpMed && isUrgMed)) return "P3 - Moderate";
    return "P4 - Low";
  };

  const handleImpactChange = (val: string) => {
    setFormImpact(val);
    const newPri = calculatePriority(val, formUrgency);
    setFormPriority(newPri);
    setHasUnsavedChanges(true);
  };

  const handleUrgencyChange = (val: string) => {
    setFormUrgency(val);
    const newPri = calculatePriority(formImpact, val);
    setFormPriority(newPri);
    setHasUnsavedChanges(true);
  };

  // Populate form fields on incident load
  useEffect(() => {
    if (incident) {
      const isNewTicket = loadedIncidentIdRef.current !== incident.id;
      if (!isNewTicket && hasUnsavedChanges) {
        // User has unsaved edits in progress (e.g. changed Impact, Urgency); do not overwrite with background refetches
        return;
      }
      loadedIncidentIdRef.current = incident.id;
      setFormTitle(incident.title || "");
      setFormShortDescription(incident.title || "");
      setFormDescription(incident.description || "");

      const callerCandidate = incident.requested_for_user?.full_name ||
        incident.requested_for_name ||
        incident.requester?.full_name ||
        incident.on_behalf_of_name ||
        incident.requester?.email ||
        "";
      setFormCaller(callerCandidate);

      const compCandidate = incident.customer_name ||
        incident.requester?.organization_name ||
        incident.requested_for_user?.organization_name ||
        incident.department ||
        "";
      setFormCompany(compCandidate);

      setFormCategory(incident.category || "");
      setFormSubcategory(incident.subcategory || "");
      setFormCI(incident.product_service || incident.asset_id || "");

      const rawImpact = incident.impact || "";
      const normalizedImpact = rawImpact ? (rawImpact.toLowerCase().includes("high") ? "1 - High" : rawImpact.toLowerCase().includes("medium") ? "2 - Medium" : rawImpact.toLowerCase().includes("low") ? "3 - Low" : rawImpact) : "2 - Medium";
      setFormImpact(normalizedImpact);

      const rawUrgency = incident.urgency || "";
      const normalizedUrgency = rawUrgency ? (rawUrgency.toLowerCase().includes("high") ? "1 - High" : rawUrgency.toLowerCase().includes("medium") ? "2 - Medium" : rawUrgency.toLowerCase().includes("low") ? "3 - Low" : rawUrgency) : "2 - Medium";
      setFormUrgency(normalizedUrgency);

      const rawPri = incident.priority || "";
      const normalizedPri = rawPri ? (
        (rawPri.toLowerCase().includes("critical") || rawPri.includes("1"))
          ? "P1 - Critical"
          : (rawPri.toLowerCase().includes("high") || rawPri.includes("2"))
            ? "P2 - High"
            : (rawPri.toLowerCase().includes("moderate") || rawPri.toLowerCase().includes("medium") || rawPri.includes("3"))
              ? "P3 - Moderate"
              : "P4 - Low"
      ) : calculatePriority(normalizedImpact, normalizedUrgency);
      setFormPriority(normalizedPri);

      setFormAssignmentGroup(incident.assigned_group || "");
      setResolutionSummary(incident.resolution_summary || "");
      setResolutionCode(incident.resolution_code || "Solved - Permanently");
      setRootCause(incident.root_cause || "");
      setNewChangeTitle(`Change fix for ${incident.ticket_number}: ${incident.title}`);
    }
  }, [incident]);

  const isExternalIntegrationIncident = Boolean(incident?.integration_id) || (Boolean(incident?.source) && incident?.source !== "ITSM");

  const isCreatedForOther = !isExternalIntegrationIncident && Boolean(
    incident?.on_behalf_of_name ||
    incident?.on_behalf_of_email ||
    (incident?.reported_for_type && incident.reported_for_type !== "myself") ||
    (incident?.requested_for_user_id && incident?.created_by_user_id && String(incident.requested_for_user_id) !== String(incident.created_by_user_id)) ||
    (incident?.requested_for_user && incident?.created_by_user && String(incident.requested_for_user.id) !== String(incident.created_by_user.id)) ||
    (incident?.requested_for_name && incident?.created_by_name && incident.requested_for_name !== incident.created_by_name) ||
    (incident?.requested_for_user?.email && incident?.created_by_user?.email && incident.requested_for_user.email !== incident.created_by_user.email)
  );

  const [newCommentText, setNewCommentText] = useState("");
  const [newWorkNoteText, setNewWorkNoteText] = useState("");
  const [commentFiles, setCommentFiles] = useState<File[]>([]);
  const [workNoteFiles, setWorkNoteFiles] = useState<File[]>([]);
  const [isPostingComment, setIsPostingComment] = useState(false);
  const [isPostingWorkNote, setIsPostingWorkNote] = useState(false);
  const [commentPostError, setCommentPostError] = useState<string | null>(null);
  const [workNotePostError, setWorkNotePostError] = useState<string | null>(null);

  const token = useAuthStore((state) => state.token);
  const [previewImage, setPreviewImage] = useState<{ id: string; url: string; filename: string } | null>(null);
  const API_BASE_URL = api.defaults.baseURL || import.meta.env.VITE_API_URL;

  const isImageFile = (filename: string) => {
    const ext = filename.split(".").pop()?.toLowerCase();
    return ["png", "jpg", "jpeg", "webp", "gif", "svg", "bmp"].includes(ext || "");
  };

  const formatFileSize = (bytes: number) => {
    if (!bytes) return "0 B";
    const k = 1024;
    const sizes = ["B", "KB", "MB", "GB"];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return `${parseFloat((bytes / Math.pow(k, i)).toFixed(1))} ${sizes[i]}`;
  };

  const cleanTimelineDescription = (desc?: string) => {
    if (!desc) return "";
    return desc
      .replace(/\s*\[Rule-ID:[^\]]+\]/gi, "")
      .replace(/\s*\[Rule Executed:[^\]]+\]/gi, "")
      .replace(/\s*\.\s*\./g, ".")
      .replace(/\s{2,}/g, " ")
      .trim();
  };

  const handleAttachmentClick = (att: { id: string; filename: string }) => {
    const viewUrl = `${API_BASE_URL}/incidents/${id}/attachments/${att.id}/view?token=${token}`;
    if (isImageFile(att.filename)) {
      setPreviewImage({ id: att.id, url: viewUrl, filename: att.filename });
    } else {
      window.open(viewUrl, "_blank");
    }
  };

  const handleDownload = (e: React.MouseEvent, att: { id: string; filename: string }) => {
    e.stopPropagation();
    const downloadUrl = `${API_BASE_URL}/incidents/${id}/attachments/${att.id}/download?token=${token}`;
    const link = document.createElement("a");
    link.href = downloadUrl;
    link.setAttribute("download", att.filename);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const attachmentInputRef = useRef<HTMLInputElement>(null);

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !id) return;
    try {
      await uploadAttachment.mutateAsync({ ticketId: id, file });
      if (attachmentInputRef.current) attachmentInputRef.current.value = "";
    } catch (err) {
      console.error("Failed to upload attachment:", err);
    }
  };

  const combinedGroups = useMemo(() => {
    const map = new Map<string, any>();
    (allGroups || []).forEach((g: any) => {
      if (g?.id) map.set(String(g.id), g);
    });
    (myGroups || []).forEach((g: any) => {
      if (g?.id && !map.has(String(g.id))) map.set(String(g.id), g);
    });
    return Array.from(map.values());
  }, [allGroups, myGroups]);

  const normGroupStr = (v?: string | null) => (v || "").trim().toLowerCase();

  const currentGroup = combinedGroups.find(
    (g: any) =>
      (incident?.assignment_group_id && String(g.id) === String(incident.assignment_group_id)) ||
      (formAssignmentGroup && normGroupStr(g.name) === normGroupStr(formAssignmentGroup)) ||
      (incident?.assigned_group && normGroupStr(g.name) === normGroupStr(incident.assigned_group))
  );

  const resolvedSupportLevel =
    incident?.support_level ||
    currentGroup?.support_level ||
    (formAssignmentGroup?.includes("L2")
      ? "Tier 2 (L2 Support)"
      : formAssignmentGroup?.includes("L3")
        ? "Tier 3 (L3 Support)"
        : "Tier 1 (L1 Support)");

  const isResolved = incident?.status === "Resolved";
  const isClosed = incident?.status === "Closed";
  const hasActivePIR = Boolean(
    incident?.investigation_requests &&
    incident.investigation_requests.some((pir: any) => {
      const s = (pir.status || "").toLowerCase();
      return !["rejected", "cancelled"].includes(s);
    })
  );
  const canRaisePIR = false;
  const isAssigned = Boolean(incident?.assigned_to_id || incident?.assigned_to_name || incident?.assigned_to);
  const isPaused = (incident?.status === "On Hold" || incident?.status === "Waiting for Customer") && !isResolved && !isClosed;

  // Ensure non-resolved tickets fall back to details tab if resolution was selected
  useEffect(() => {
    if (activeMainTab === "resolution" && !isResolved && !isClosed) {
      setActiveMainTab("details");
    }
  }, [isResolved, isClosed, activeMainTab]);

  // One-Way Escalation to MSP
  const isPendingMSP = Boolean(
    Boolean(incident?.customer_id) && (
      incident?.waiting_for_msp ||
      incident?.status === "Pending MSP" ||
      incident?.status === "Escalated to MSP" ||
      incident?.assigned_group === "Pending MSP" ||
      incident?.current_owner?.startsWith("MSP") ||
      incident?.support_team_available === false
    )
  );

  const isMspPortalUser = Boolean((isMspUser || !user?.customer_id || (isStaff && !incident?.customer_id)) && isStaff);
  const isCustomerPortalUser = !isMspPortalUser;
  const canManagePendingMSP = isMspPortalUser;

  const isAssignee = !!user?.id && user?.id === incident?.assigned_to_id;
  const isRequester = !!user?.id && (
    user?.id === incident?.created_by_user_id ||
    user?.id === (incident as any)?.created_by ||
    user?.id === incident?.requester_id ||
    user?.id === incident?.requested_for_user_id ||
    (!!user?.email && (user?.email === incident?.created_by_user?.email || user?.email === incident?.requester?.email))
  );

  const isBlockedFromMSP = Boolean(
    isPendingMSP &&
    isCustomerPortalUser &&
    !isCustomerAdmin &&
    !isAdmin &&
    !isMspUser &&
    !isRequester
  );

  const isCustomerReadOnly = isCustomerPortalUser && isPendingMSP && !isResolved && !isClosed;
  const isReadOnlyForUser = isCustomerReadOnly;

  const isManagerOrAdmin = isManager || isAdmin || isCustomerAdmin;
  const isGlobalAdmin = isAdmin || isCustomerAdmin || Boolean(user?.is_superuser);

  // Determine if the current user belongs to the ticket's assignment group
  // (checks direct group, /assignment-groups/my-groups GroupMember rows, group members list, unrouted/general pool, and managed teams)
  const genericPoolNames = ["general", "unassigned", "general queue", "available queue"];
  const ticketGroupNameNorm = normGroupStr(incident?.assigned_group);
  const currentGroupNameNorm = normGroupStr(currentGroup?.name);
  const userIdStr = user?.id ? String(user.id) : "";

  const isInMyGroups = Boolean(
    myGroups.some((g: any) =>
      (incident?.assignment_group_id && String(g.id) === String(incident.assignment_group_id)) ||
      (currentGroup?.id && String(g.id) === String(currentGroup.id)) ||
      (ticketGroupNameNorm && normGroupStr(g.name) === ticketGroupNameNorm)
    )
  );

  const isInCurrentGroupMembers = Boolean(
    userIdStr && currentGroup && (
      currentGroup.members?.some((m: any) => String(m?.user_id || m?.user?.id || "") === userIdStr) ||
      currentGroup.engineers?.some((u: any) => String(u?.id || "") === userIdStr) ||
      currentGroup.managers?.some((u: any) => String(u?.id || "") === userIdStr) ||
      currentGroup.team_leads?.some((u: any) => String(u?.id || "") === userIdStr)
    )
  );

  const isUserInTicketGroup = Boolean(
    isGlobalAdmin ||
    (!incident?.assignment_group_id && !incident?.assigned_group) ||
    genericPoolNames.includes(ticketGroupNameNorm) ||
    genericPoolNames.includes(currentGroupNameNorm) ||
    (isMspPortalUser && (
      ticketGroupNameNorm === "pending msp" ||
      normGroupStr(incident?.status) === "pending msp" ||
      !incident?.assignment_group_id ||
      (isPendingMSP && (!currentGroup || currentGroup.owner_type === "CUSTOMER"))
    )) ||
    isInMyGroups ||
    isInCurrentGroupMembers ||
    (user?.assignment_group_id && incident?.assignment_group_id && String(user.assignment_group_id) === String(incident.assignment_group_id)) ||
    (user?.group_name && ticketGroupNameNorm && normGroupStr(user.group_name) === ticketGroupNameNorm) ||
    (user?.assignment_group && ticketGroupNameNorm && normGroupStr(user.assignment_group) === ticketGroupNameNorm) ||
    (user?.assignment_group_id && currentGroup?.id && String(user.assignment_group_id) === String(currentGroup.id)) ||
    (currentGroupNameNorm && (
      (user?.group_name && normGroupStr(user.group_name) === currentGroupNameNorm) ||
      (user?.assignment_group && normGroupStr(user.assignment_group) === currentGroupNameNorm)
    )) ||
    (isManager && managerMetrics?.managed_teams?.some((t) =>
      (incident?.assignment_group_id && String(t.id) === String(incident.assignment_group_id)) ||
      (currentGroup?.id && String(t.id) === String(currentGroup.id)) ||
      (ticketGroupNameNorm && normGroupStr(t.name) === ticketGroupNameNorm)
    ))
  );

  // Option 1 Workflow Permissions:
  // - Agent 1 transfers incident to Group B.
  // - In Group B, only an agent or manager belonging to Group B can take ownership ("Assign to Me" / "Assign").
  // - Once ownership is taken, only the assignee, group manager, or admin can manage/transfer to Group C.
  const canManageTicket = Boolean(
    !isReadOnlyForUser &&
    (
      isGlobalAdmin ||
      isAssignee ||
      (!incident?.assignment_group_id && isStaff) ||
      (isUserInTicketGroup && (
        !isAssigned ||
        isManager
      ))
    )
  );
  const isTicketEditable = canManageTicket && !isResolved && !isClosed;

  // Only customer-side users can escalate to MSP:
  // - Customer Admin: always has option to escalate
  // - If internal support team is enabled and assigned: assigned agent or manager can escalate
  // - NEVER show for MSP-owned incidents or if internal support is disabled
  const canEscalateToMsp = Boolean(
    isCustomerPortalUser &&
    incident?.support_team_available !== false &&
    !isPendingMSP &&
    !incident?.waiting_for_msp &&
    !incident?.current_owner?.startsWith("MSP") &&
    !isResolved &&
    !isClosed &&
    (
      isCustomerAdmin ||
      (isAssigned && (isAssignee || isManager))
    )
  );

  // Save Incident Handler
  const handleSaveIncident = async () => {
    if (!id || !incident) return;
    setIsSaving(true);
    const targetGroupObj = allGroups?.find((g: any) => g.name === formAssignmentGroup || g.id === formAssignmentGroup);
    try {
      await updateIncident.mutateAsync({
        id,
        updates: {
          title: formShortDescription.trim() || formTitle.trim(),
          description: formDescription,
          category: formCategory,
          subcategory: formSubcategory,
          product_service: formCI,
          impact: formImpact,
          urgency: formUrgency,
          priority: formPriority,
          assigned_group: formAssignmentGroup,
          assignment_group_id: targetGroupObj?.id || incident.assignment_group_id,
          resolution_summary: resolutionSummary,
          resolution_code: resolutionCode,
          root_cause: rootCause
        }
      });
      setHasUnsavedChanges(false);
      setSaveSuccessMessage("Incident saved successfully!");
      setTimeout(() => setSaveSuccessMessage(null), 3000);
    } catch (err: any) {
      console.error("Failed to save incident:", err);
      const detail = err?.response?.data?.detail || err?.message || "Failed to save incident.";
      alert(detail);
    } finally {
      setIsSaving(false);
    }
  };

  // Redirect unauthorized
  useEffect(() => {
    const is403 = (incidentError as any)?.response?.status === 403;
    if (is403 || isBlockedFromMSP) {
      if (isStaff) {
        navigate("/available-queue", { replace: true });
      } else {
        navigate("/incidents", { replace: true });
      }
    }
  }, [incidentError, isBlockedFromMSP, isStaff, navigate]);

  if (isIncidentLoading) {
    return (
      <div className="py-24 text-center">
        <div className="inline-block h-8 w-8 animate-spin rounded-full border-4 border-solid border-blue-600 border-r-transparent" />
        <p className="mt-3 text-sm text-slate-500 font-medium">Loading incident workbench...</p>
      </div>
    );
  }

  if (isBlockedFromMSP || (incidentError as any)?.response?.status === 403) {
    return (
      <div className="py-24 text-center">
        <div className="inline-block h-8 w-8 animate-spin rounded-full border-4 border-solid border-blue-600 border-r-transparent" />
        <p className="mt-3 text-sm text-slate-500 font-medium">Redirecting to queue...</p>
      </div>
    );
  }

  if (incidentError || !incident) {
    return (
      <div className="py-20 text-center">
        <ShieldAlert className="h-12 w-12 text-red-500 mx-auto mb-3" />
        <h3 className="text-lg font-bold text-slate-900">Incident Not Found</h3>
        <p className="text-sm text-slate-500 mt-1 max-w-md mx-auto">
          The requested record may have been archived or removed.
        </p>
        <button
          onClick={handleCloseTab}
          className="mt-4 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 cursor-pointer shadow-sm"
        >
          Return to Queue
        </button>
      </div>
    );
  }

  const handleAssignToMe = () => {
    if (isManagerOrAdmin || !id || !user?.id) return;
    assignTicket.mutate({
      ticketId: id,
      assignment_group_id: incident?.assignment_group_id,
      assigned_to_id: user.id,
      notes: "Claimed by Agent",
    });
  };

  const handleResume = () => {
    resumeTicket.mutate(id!);
  };

  const handleClose = () => {
    if (window.confirm("Are you sure you want to close this incident?")) {
      closeTicket.mutate({ ticketId: id! });
    }
  };

  const handleDelete = () => {
    if (window.confirm("Are you sure you want to delete this incident?")) {
      deleteIncident.mutate(id!, {
        onSuccess: () => handleCloseTab(),
      });
    }
  };

  const MAX_FILE_SIZE = 2 * 1024 * 1024; // 2 MB

  const handleCommentFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files) {
      const selected = Array.from(e.target.files);
      const validFiles: File[] = [];
      for (const file of selected) {
        if (file.size > MAX_FILE_SIZE) {
          alert(`"${file.name}" exceeds the maximum allowed file size of 2 MB.`);
        } else {
          validFiles.push(file);
        }
      }
      if (validFiles.length > 0) {
        setCommentFiles((prev) => [...prev, ...validFiles]);
      }
    }
    e.target.value = "";
  };

  const handleRemoveCommentFile = (index: number) => {
    setCommentFiles((prev) => prev.filter((_, i) => i !== index));
  };

  const handleWorkNoteFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files) {
      const selected = Array.from(e.target.files);
      const validFiles: File[] = [];
      for (const file of selected) {
        if (file.size > MAX_FILE_SIZE) {
          alert(`"${file.name}" exceeds the maximum allowed file size of 2 MB.`);
        } else {
          validFiles.push(file);
        }
      }
      if (validFiles.length > 0) {
        setWorkNoteFiles((prev) => [...prev, ...validFiles]);
      }
    }
    e.target.value = "";
  };

  const handleRemoveWorkNoteFile = (index: number) => {
    setWorkNoteFiles((prev) => prev.filter((_, i) => i !== index));
  };

  const handlePostComment = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = newCommentText.trim();
    if (!text && commentFiles.length === 0) return;

    setIsPostingComment(true);
    setCommentPostError(null);
    try {
      const uploadedIds: string[] = [];
      for (const file of commentFiles) {
        const att = await uploadAttachment.mutateAsync({ ticketId: id!, file });
        if (att && att.id) {
          uploadedIds.push(att.id);
        }
      }

      await addComment.mutateAsync({
        ticketId: id!,
        content: text || (commentFiles.length > 0 ? `Attached ${commentFiles.length} file(s)` : ""),
        attachmentIds: uploadedIds
      });

      setNewCommentText("");
      setCommentFiles([]);
    } catch (err: any) {
      console.error("Failed to post comment with attachments:", err);
      const detail = err?.response?.data?.detail || err?.message || "Failed to post comment. Please try again.";
      setCommentPostError(typeof detail === "string" ? detail : JSON.stringify(detail));
    } finally {
      setIsPostingComment(false);
    }
  };

  const handlePostWorkNote = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = newWorkNoteText.trim();
    if (!text && workNoteFiles.length === 0) return;

    setIsPostingWorkNote(true);
    setWorkNotePostError(null);
    try {
      const uploadedIds: string[] = [];
      for (const file of workNoteFiles) {
        const att = await uploadAttachment.mutateAsync({ ticketId: id!, file });
        if (att && att.id) {
          uploadedIds.push(att.id);
        }
      }

      await addWorkNote.mutateAsync({
        ticketId: id!,
        content: text || (workNoteFiles.length > 0 ? `Attached ${workNoteFiles.length} file(s)` : ""),
        attachmentIds: uploadedIds
      });

      setNewWorkNoteText("");
      setWorkNoteFiles([]);
    } catch (err: any) {
      console.error("Failed to post work note with attachments:", err);
      const detail = err?.response?.data?.detail || err?.message || "Failed to post work note. Please try again.";
      setWorkNotePostError(typeof detail === "string" ? detail : JSON.stringify(detail));
    } finally {
      setIsPostingWorkNote(false);
    }
  };

  const handleDeleteAttachment = (e: React.MouseEvent, attachmentId: string) => {
    e.stopPropagation();
    if (window.confirm("Are you sure you want to delete this attachment?")) {
      deleteAttachment.mutate({ ticketId: id!, attachmentId });
    }
  };

  // Requester & Reporter details (100% accurate, no hardcoded dummy data)
  const requestedForName =
    incident.requested_for_user?.full_name ||
    incident.requested_for_name ||
    incident.on_behalf_of_name ||
    incident.requester?.full_name ||
    formCaller ||
    "Requester";

  const requestedForEmail =
    incident.requested_for_user?.email ||
    incident.on_behalf_of_email ||
    incident.requester?.email ||
    "";

  const requestedForPhone =
    incident.requested_for_user?.phone_number ||
    incident.on_behalf_of_phone ||
    incident.requester?.phone_number ||
    (incident.custom_fields && (
      incident.custom_fields["phono"] ||
      incident.custom_fields["phone"] ||
      incident.custom_fields["phone_number"] ||
      incident.custom_fields["mobile"] ||
      incident.custom_fields["contact_number"] ||
      incident.custom_fields["contact"]
    )) ||
    "";

  const requestedForDept =
    incident.requested_for_user?.department ||
    incident.department ||
    incident.requester?.department ||
    "";

  const requestedForSite =
    incident.requested_for_user?.site_name ||
    incident.requester?.site_name ||
    "";

  const requestedForOrg = formatMspInternalCustomerLabel(
    incident.customer_name ||
      incident.organization_name ||
      incident.requested_for_user?.organization_name ||
      incident.requester?.organization_name,
    user?.msp_name,
    "MSP (Internal)"
  );

  const raisedByName =
    incident.created_by_user?.full_name ||
    incident.created_by_name ||
    (incident.created_by_user?.email ? incident.created_by_user.email.split("@")[0] : "") ||
    "Staff Member";

  const raisedByEmail =
    incident.created_by_user?.email ||
    "";

  const raisedByRole =
    incident.created_by_user?.job_title ||
    incident.created_by_user?.department ||
    (incident.created_by_user?.role ? incident.created_by_user.role.toUpperCase() : "Staff");

  const phoneVal = requestedForPhone;

  return (
    <div className="w-full pb-8 -mt-1 space-y-2.5">
      {/* Toast alert on save */}
      {saveSuccessMessage && (
        <div className="fixed top-18 right-8 z-50 bg-emerald-600 text-white px-3.5 py-2 rounded-lg shadow-lg flex items-center gap-2 text-xs font-semibold animate-fade-in">
          <CheckCircle2 className="w-4 h-4" />
          <span>{saveSuccessMessage}</span>
        </div>
      )}

      {/* TOP TAB BAR (ServiceNow / ITIL Enterprise Workspace Tab Strip) */}
      <div className="flex items-center justify-between border-b border-slate-200 bg-[#EEF2F6] px-3 py-1 -mx-4 -mt-3">
        <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
          <div className="flex items-center gap-1.5 px-3 py-1 text-xs font-semibold text-slate-900 bg-white border border-slate-200 rounded-lg shadow-2xs shrink-0">
            <span>{incident.ticket_number}</span>
            <X
              className="w-3 h-3 text-slate-400 hover:text-slate-600 cursor-pointer"
              onClick={handleCloseTab}
              title="Close incident tab"
            />
          </div>
        </div>

        <div className="flex items-center gap-2 pr-1">
          {isStaff ? (
            <span className="inline-flex items-center gap-1 rounded-lg bg-[#EEF6FD] px-2 py-0.5 text-[10.5px] font-bold text-[#1B45A8] border border-[#CFE3F6] shadow-2xs">
              {tierInfo.tierLabel ? `${tierInfo.tierLabel} View` : "Staff View"}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2 py-0.5 text-[10.5px] font-bold text-slate-700 border border-slate-200 shadow-2xs">
              End User View
            </span>
          )}
        </div>
      </div>

      {/* MAIN INCIDENT WORKBENCH CARD */}
      <div className="bg-white rounded-lg border border-slate-200 shadow-xs p-3 sm:p-3.5 space-y-2">

        {/* HEADER: Title & Top Action Buttons */}
        <div className="space-y-2 pb-1.5 border-b border-slate-100">
          {/* Row 1: Title and Action Toolbar (Full width title prevents squishing/vertical breakage) */}
          <div className="flex flex-col gap-2.5">
            <div className="w-full min-w-0">
              <h1 className="text-base sm:text-lg font-bold text-slate-900 tracking-tight break-words leading-snug">
                {formTitle || incident.title}
              </h1>
            </div>

            {/* Action Buttons Toolbar: Lifecycle controlled */}
            <div className="flex items-center gap-1.5 flex-wrap">
              {isResolved ? (
                <>
                  {/* Reopen button */}
                  <button
                    type="button"
                    onClick={() => setIsReopenOpen(true)}
                    className="h-8 px-3.5 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded-lg transition shadow-2xs cursor-pointer flex items-center gap-1.5"
                    title="Reopen incident if the issue still persists"
                  >
                    <RefreshCw className="w-3.5 h-3.5 text-slate-500" />
                    <span>Reopen</span>
                  </button>

                  {/* Close Incident Button: ONLY visible and accessible to the person who raised the incident */}
                  {isRequester && (
                    <button
                      type="button"
                      onClick={() => setIsCloseOpen(true)}
                      className="h-8 px-3.5 text-xs font-bold text-white bg-[#1B45A8] hover:bg-[#153784] rounded-lg transition shadow-2xs cursor-pointer flex items-center gap-1.5 active:scale-95"
                      title="Confirm resolution and close this incident"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Close Incident</span>
                    </button>
                  )}
                </>
              ) : isClosed ? (
                <>
                  {/* When Closed: ONLY show Closed badge */}
                  <span className="h-8 px-3 text-xs font-semibold text-slate-500 bg-slate-100 border border-slate-200 rounded-lg flex items-center">
                    Closed
                  </span>
                </>
              ) : (
                /* Active Incident Actions (Not Resolved & Not Closed) */
                <>
                  {/* Save Button: Hidden when incident is escalated / read-only for customer */}
                  {canManageTicket && !isCustomerReadOnly && (
                    <button
                      type="button"
                      onClick={handleSaveIncident}
                      disabled={isSaving}
                      className={`h-8 px-3 text-xs font-semibold rounded-lg border transition shadow-2xs cursor-pointer flex items-center gap-1.5 ${hasUnsavedChanges
                        ? "bg-blue-50 text-blue-700 border-blue-300 hover:bg-blue-100"
                        : "bg-white text-slate-700 border-slate-300 hover:bg-slate-50"
                        } disabled:opacity-50`}
                    >
                      {isSaving ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                      <span>{isSaving ? "Saving..." : "Save"}</span>
                    </button>
                  )}

                  {/* Escalate to MSP Button (Customer side only: Admin, or assigned Agent / Manager) */}
                  {canEscalateToMsp && (
                    <button
                      type="button"
                      onClick={() => setIsEscalateOpen(true)}
                      className="h-8 px-3 text-xs font-semibold text-[#1B45A8] bg-[#EEF6FD] hover:bg-[#CFE3F6] border border-[#CFE3F6] rounded-lg transition shadow-2xs cursor-pointer flex items-center gap-1.5"
                      title="Escalate incident to MSP Support Team"
                    >
                      <ArrowUpRight className="w-3.5 h-3.5 text-[#1B45A8]" />
                      <span>Escalate to MSP</span>
                    </button>
                  )}

                  {/* UNASSIGNED ACTIONS: Acknowledge & Assign / Assign to Me */}
                  {canManageTicket && !isAssigned && (
                    <>
                      {/* Acknowledge Button */}
                      {!incident.acknowledged_at && isStaff && (
                        <button
                          type="button"
                          onClick={() => {
                            if (!id) return;
                            acknowledgeTicket.mutate(id);
                          }}
                          disabled={acknowledgeTicket.isPending}
                          className="h-8 px-3 text-xs font-semibold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 rounded-lg transition shadow-2xs cursor-pointer flex items-center gap-1.5 disabled:opacity-50"
                          title="Acknowledge incident to meet response SLA"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                          <span>{acknowledgeTicket.isPending ? "Acknowledging..." : "Acknowledge"}</span>
                        </button>
                      )}

                      {/* Assign to Me Button: Available to support agents belonging to the ticket's group (or unrouted tickets) only (not Managers or Admins) */}
                      {isStaff && !isManagerOrAdmin && !isGlobalAdmin && (isUserInTicketGroup || !incident.assignment_group_id) && (
                        <button
                          type="button"
                          onClick={() => {
                            if (!id || !user?.id) return;
                            assignTicket.mutate({
                              ticketId: id,
                              assignment_group_id: incident.assignment_group_id,
                              assigned_to_id: user.id,
                              notes: "Claimed by Agent",
                            });
                          }}
                          disabled={assignTicket.isPending}
                          className="h-8 px-3 text-xs font-semibold text-[#1B45A8] bg-[#EEF6FD] hover:bg-[#CFE3F6] border border-[#CFE3F6] rounded-lg transition shadow-2xs cursor-pointer flex items-center gap-1.5 disabled:opacity-50"
                          title="Assign this incident to myself"
                        >
                          <UserCheck className="w-3.5 h-3.5 text-[#1B45A8]" />
                          <span>{assignTicket.isPending ? "Assigning..." : "Assign to Me"}</span>
                        </button>
                      )}

                      {/* Assign Button: Available to Managers & Admins to open assignment dialog */}
                      {isManagerOrAdmin && (isGlobalAdmin || isUserInTicketGroup || !incident.assignment_group_id) && (
                        <button
                          type="button"
                          onClick={() => setIsAssignOpen(true)}
                          className="h-8 px-3 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded-lg transition shadow-2xs cursor-pointer flex items-center gap-1.5"
                          title="Assign incident to an engineer in your managed scope"
                        >
                          <UserCheck className="w-3.5 h-3.5 text-blue-600" />
                          <span>Assign</span>
                        </button>
                      )}
                    </>
                  )}

                  {/* ASSIGNED ACTIONS (Image 2): No reassign option, add Request Information (auto hold), Hold/Resume, Transfer, Resolve */}
                  {canManageTicket && isAssigned && (
                    <>
                      {/* Request Information Button */}
                      <button
                        type="button"
                        onClick={() => setIsRequestInfoOpen(true)}
                        className="h-8 px-3 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded-lg transition shadow-2xs cursor-pointer flex items-center gap-1.5"
                        title="Request more information from customer (automatically pauses SLA and holds ticket)"
                      >
                        <HelpCircle className="w-3.5 h-3.5 text-blue-600" />
                        <span>Request Info</span>
                      </button>

                      {/* Hold / Resume SLA Button */}
                      {isPaused ? (
                        <button
                          type="button"
                          onClick={handleResume}
                          className="h-8 px-3 text-xs font-semibold text-[#1B45A8] bg-[#EEF6FD] hover:bg-[#CFE3F6] border border-[#CFE3F6] rounded-lg transition shadow-2xs cursor-pointer flex items-center gap-1.5"
                          title="Resume SLA timer"
                        >
                          <Play className="w-3.5 h-3.5 text-[#1B45A8]" />
                          <span>Resume</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setIsHoldOpen(true)}
                          className="h-8 px-3 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded-lg transition shadow-2xs cursor-pointer flex items-center gap-1.5"
                          title="Put incident on hold"
                        >
                          <PauseCircle className="w-3.5 h-3.5 text-amber-600" />
                          <span>Hold</span>
                        </button>
                      )}

                      {/* Transfer Ticket Button */}
                      <button
                        type="button"
                        onClick={() => setIsTransferOpen(true)}
                        className="h-8 px-3 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded-lg transition shadow-2xs cursor-pointer flex items-center gap-1.5"
                        title="Transfer incident to another group or tier"
                      >
                        <RefreshCw className="w-3.5 h-3.5 text-teal-600" />
                        <span>Transfer</span>
                      </button>


                      {/* Resolve Primary Button */}
                      <button
                        type="button"
                        onClick={() => setIsResolveOpen(true)}
                        disabled={!canManageTicket}
                        className="h-8 px-3.5 text-xs font-bold text-white bg-[#1B45A8] hover:bg-[#153784] rounded-lg transition shadow-xs cursor-pointer flex items-center gap-1.5 disabled:opacity-50"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Resolve</span>
                      </button>
                    </>
                  )}
                </>
              )}
            </div>
          </div>

          {/* Row 2: Full-width Ticket Metadata Bar + SLA Badges on the right */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 bg-slate-50/80 -mx-3 sm:-mx-3.5 px-3 sm:px-3.5 py-1.5 border-y border-slate-100">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-extrabold text-slate-900 font-mono bg-white px-2 py-0.5 rounded-md border border-slate-200 shadow-2xs">
                {incident.ticket_number}
              </span>
              <span className="text-slate-300">•</span>

              {/* Priority with colored dot */}
              <span className="inline-flex items-center gap-1.5 font-semibold">
                <span className={`w-2 h-2 rounded-full shrink-0 ${formPriority.includes("Critical") || formPriority.includes("1") ? "bg-[#153784] ring-2 ring-[#CFE3F6]" :
                  formPriority.includes("High") || formPriority.includes("2") ? "bg-[#2356C7] ring-2 ring-[#CFE3F6]" :
                    formPriority.includes("Moderate") || formPriority.includes("Medium") || formPriority.includes("3") ? "bg-[#459BDF]" :
                      "bg-[#5CBFED]"
                  }`} />
                <span className={
                  formPriority.includes("Critical") || formPriority.includes("1") ? "text-[#153784] font-bold" :
                    formPriority.includes("High") || formPriority.includes("2") ? "text-[#2356C7] font-bold" :
                      formPriority.includes("Moderate") || formPriority.includes("Medium") || formPriority.includes("3") ? "text-[#1B45A8] font-bold" :
                        "text-[#2A262C] font-medium"
                }>
                  {formPriority}
                </span>
              </span>
              <span className="text-slate-300">•</span>

              {/* Status Badge */}
              <span className={`inline-flex items-center px-2 py-0.5 rounded-lg text-[10.5px] font-bold uppercase tracking-wider ${isClosed ? "bg-slate-100 text-slate-700 border border-slate-300" :
                isResolved ? "bg-emerald-50 text-emerald-800 border border-emerald-300" :
                  incident.status === "Waiting for Customer" ? "bg-blue-100 text-blue-800 border border-blue-300" :
                    incident.status === "On Hold" ? "bg-amber-50 text-amber-800 border border-amber-300" :
                      incident.status === "Escalated" ? "bg-[#EEF6FD] text-[#1B45A8] border border-[#CFE3F6]" :
                        "bg-blue-50 text-blue-700 border border-blue-200"
                }`}>
                {incident.status === "Pending MSP" ? (incident.assigned_to_id ? "In Progress" : "New") : (incident.status === "Open" || incident.status === "open" ? "New" : (incident.status === "New" && incident.acknowledged_at ? "Acknowledged" : incident.status))}
              </span>
              <span className="text-slate-300">•</span>

              {/* Category */}
              <span className="text-slate-600 font-medium">{formCategory || "General IT"}</span>
              <span className="text-slate-300">•</span>

              {/* Opened Date */}
              <span className="text-slate-500">
                Created {formatISTShort(incident.created_at)}
              </span>
            </div>

            {/* SLA Badges aligned cleanly on the right */}
            {isStaff && (
              <div className="flex items-center gap-1.5 shrink-0">
                <span className="text-[11px] font-semibold text-slate-400">SLAs:</span>
                <InitialResponseSLABadge incident={incident} />
                <ResolutionSLABadge incident={incident} />
              </div>
            )}
          </div>
        </div>


        {/* Read-Only Status Notice for Escalated MSP */}
        {isCustomerReadOnly && (
          <div className="rounded-md bg-[#EEF6FD] border border-[#CFE3F6] p-2 text-xs font-semibold text-[#1B45A8] flex items-center gap-2">
            <Lock className="w-3.5 h-3.5 text-[#1B45A8] shrink-0" />
            <span>Escalated to MSP Support Team — You have view-only access to this incident.</span>
          </div>
        )}

        {/* Resolved Status Notice with Requester Close Action */}
        {isResolved && (
          <div className="rounded-lg bg-emerald-50/90 border border-emerald-200 p-3 text-xs text-emerald-900 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-2xs">
            <div className="flex items-start gap-2.5">
              <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0 mt-0.5" />
              <div>
                <p className="font-bold text-emerald-950">Incident Resolved</p>
                <p className="text-emerald-700 mt-0.5">
                  {isRequester
                    ? "IT Support has resolved your issue. Please review the resolution details. If you are satisfied, confirm and close this incident."
                    : "This incident has been resolved by support and is awaiting requester closure or automatic archival."}
                </p>
              </div>
            </div>
            {isRequester && (
              <div className="flex items-center gap-2 shrink-0 self-start sm:self-center">
                <button
                  type="button"
                  onClick={() => setIsCloseOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#1B45A8] hover:bg-[#153784] text-white font-bold text-xs shadow-xs transition cursor-pointer active:scale-95"
                  title="Confirm and close incident"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>Confirm &amp; Close</span>
                </button>
              </div>
            )}
          </div>
        )}

        {/* SUB-NAVIGATION TABS (Details, Notes & Activity, Related Records, Resolution Information) */}
        <div className="flex items-center gap-1.5 border-b border-slate-200 pb-1 mt-1">
          <button
            type="button"
            onClick={() => setActiveMainTab("details")}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${activeMainTab === "details"
              ? "bg-[#EEF6FD] text-[#1B45A8] font-bold border border-[#CFE3F6]"
              : "text-slate-500 hover:text-slate-800 hover:bg-slate-50"
              }`}
          >
            Details
          </button>
          <button
            type="button"
            onClick={() => setActiveMainTab("activity")}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer flex items-center gap-1.5 ${activeMainTab === "activity"
              ? "bg-[#EEF6FD] text-[#1B45A8] font-bold border border-[#CFE3F6]"
              : "text-slate-500 hover:text-slate-800 hover:bg-slate-50"
              }`}
          >
            <span>Notes & Activity</span>
          </button>


          {(isResolved || isClosed) && (
            <button
              type="button"
              onClick={() => setActiveMainTab("resolution")}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${activeMainTab === "resolution"
                ? "bg-[#EEF6FD] text-[#1B45A8] font-bold border border-[#CFE3F6]"
                : "text-slate-500 hover:text-slate-800 hover:bg-slate-50"
                }`}
            >
              Resolution Information
            </button>
          )}
        </div>

        {/* WORKBENCH BODY: 2 Columns Grid (Left Form / Activity, Right Panels) */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 pt-0.5">

          {/* LEFT 2 COLUMNS (TAB CONTENT) */}
          <div className="lg:col-span-2 space-y-3 min-w-0">

            {/* TAB 1: DETAILS (Compact Enterprise Form) */}
            {activeMainTab === "details" && (
              <div className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-3.5 gap-y-2.5">
                  {/* Row 1: Category & Assignment group */}
                  <div className={isEndUser ? "sm:col-span-2" : ""}>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Category</label>
                    <select
                      value={formCategory}
                      onChange={(e) => { setFormCategory(e.target.value); setHasUnsavedChanges(true); }}
                      disabled={!isTicketEditable}
                      className="w-full h-8.5 rounded-lg border border-slate-300 px-2.5 py-1 text-xs text-slate-900 bg-white hover:border-slate-400 focus:border-blue-500 focus:ring-1 focus:ring-blue-500 shadow-2xs transition-colors cursor-pointer disabled:bg-slate-50 disabled:text-slate-700 disabled:cursor-not-allowed"
                    >
                      {!formCategory && <option value="">Select Category</option>}
                      {formCategory && !dbCategories.some(c => c.name.toLowerCase() === formCategory.toLowerCase()) && (
                        <option value={formCategory}>{formCategory}</option>
                      )}
                      {dbCategories.map((c) => (
                        <option key={c.id} value={c.name}>{c.name}</option>
                      ))}
                    </select>
                  </div>

                  {!isEndUser && (
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">Assignment group</label>
                      <input
                        type="text"
                        value={formAssignmentGroup || incident?.assigned_group || "Unassigned"}
                        readOnly
                        className="w-full h-8.5 rounded-lg border border-slate-300 px-2.5 py-1 text-xs text-slate-900 bg-slate-50 cursor-not-allowed select-text shadow-2xs transition-colors"
                      />
                    </div>
                  )}

                  {/* Row 2: Impact, Urgency, Priority (auto) - 3 columns across */}
                  <div className="sm:col-span-2 grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">Impact</label>
                      <select
                        value={formImpact}
                        onChange={(e) => handleImpactChange(e.target.value)}
                        disabled={!isTicketEditable}
                        className="w-full h-8.5 rounded-lg border border-slate-300 px-2.5 py-1 text-xs text-slate-900 bg-white hover:border-slate-400 focus:border-blue-500 focus:ring-1 focus:ring-blue-500 shadow-2xs transition-colors cursor-pointer disabled:bg-slate-50 disabled:text-slate-700 disabled:cursor-not-allowed"
                      >
                        <option value="1 - High">1 - High</option>
                        <option value="2 - Medium">2 - Medium</option>
                        <option value="3 - Low">3 - Low</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">Urgency</label>
                      <select
                        value={formUrgency}
                        onChange={(e) => handleUrgencyChange(e.target.value)}
                        disabled={!isTicketEditable}
                        className="w-full h-8.5 rounded-lg border border-slate-300 px-2.5 py-1 text-xs text-slate-900 bg-white hover:border-slate-400 focus:border-blue-500 focus:ring-1 focus:ring-blue-500 shadow-2xs transition-colors cursor-pointer disabled:bg-slate-50 disabled:text-slate-700 disabled:cursor-not-allowed"
                      >
                        <option value="1 - High">1 - High</option>
                        <option value="2 - Medium">2 - Medium</option>
                        <option value="3 - Low">3 - Low</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Priority <span className="text-slate-400 font-normal text-[11px]">(auto)</span>
                      </label>
                      <div className={`h-8.5 rounded-lg border px-2.5 py-1 text-xs font-bold flex items-center justify-between shadow-2xs ${formPriority.includes("Critical") || formPriority.includes("1")
                        ? "bg-[#EEF6FD] text-[#153784] border-[#CFE3F6]"
                        : formPriority.includes("High") || formPriority.includes("2")
                          ? "bg-[#EEF6FD] text-[#2356C7] border-[#CFE3F6]"
                          : formPriority.includes("Moderate") || formPriority.includes("Medium") || formPriority.includes("3")
                            ? "bg-[#EEF6FD] text-[#1B45A8] border-[#CFE3F6]"
                            : "bg-[#F7FAFD] text-slate-700 border-[#E3EAF1]"
                        }`}>
                        <div className="flex items-center gap-1.5">
                          <span className={`w-2 h-2 rounded-full shrink-0 ${formPriority.includes("Critical") || formPriority.includes("1") ? "bg-[#153784]" :
                            formPriority.includes("High") || formPriority.includes("2") ? "bg-[#2356C7]" :
                              formPriority.includes("Moderate") || formPriority.includes("Medium") || formPriority.includes("3") ? "bg-[#459BDF]" :
                                "bg-[#5CBFED]"
                            }`} />
                          <span>{formPriority}</span>
                        </div>
                        <span className="text-[10px] uppercase font-bold tracking-wider px-1.5 py-0.2 rounded bg-white/80 border border-slate-200/60 text-slate-500">
                          Auto
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Row 3: Title */}
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Title</label>
                    <input
                      type="text"
                      value={formShortDescription}
                      readOnly
                      className="w-full h-8.5 rounded-lg border border-slate-300 px-2.5 py-1 text-xs text-slate-900 bg-slate-50 cursor-not-allowed select-text shadow-2xs transition-colors"
                    />
                  </div>

                  {/* Row 4: Description */}
                  <div className="sm:col-span-2">
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-xs font-semibold text-slate-700">Description</label>
                      <span className="text-[11px] text-slate-400">Detailed issue context & troubleshooting history</span>
                    </div>
                    <textarea
                      rows={10}
                      value={formDescription}
                      readOnly
                      placeholder="Enter detailed description, symptoms, steps taken, or error messages..."
                      className="w-full rounded-lg border border-slate-300 p-3 text-xs text-slate-900 bg-slate-50 cursor-not-allowed shadow-2xs leading-relaxed overflow-y-auto max-h-[210px] resize-none transition-colors select-text"
                    />
                  </div>
                </div>

              </div>
            )}

            {/* TAB 2: NOTES & ACTIVITY (Customer Discussion, Internal Work Notes, Timeline) */}
            {activeMainTab === "activity" && (
              <div className="space-y-4">
                {/* Activity Sub-Tabs */}
                <div className="flex items-center gap-2 border-b border-slate-200 pb-2">
                  <button
                    type="button"
                    onClick={() => setActiveCommTab("comments")}
                    className={`px-3.5 py-1.5 text-xs rounded-lg transition cursor-pointer flex items-center gap-1.5 ${activeCommTab === "comments"
                      ? "bg-blue-600 text-white font-bold shadow-sm"
                      : "bg-white text-slate-700 hover:bg-slate-50 border border-slate-200 font-semibold"
                      }`}
                  >
                    <MessageSquare className="w-3.5 h-3.5" />
                    <span>Customer Discussion ( {comments?.length || 0} )</span>
                  </button>

                  {isStaff && (
                    <button
                      type="button"
                      onClick={() => setActiveCommTab("work_notes")}
                      className={`px-3.5 py-1.5 text-xs rounded-lg transition cursor-pointer flex items-center gap-1.5 ${activeCommTab === "work_notes"
                        ? "bg-blue-600 text-white font-bold shadow-sm"
                        : "bg-white text-slate-700 hover:bg-slate-50 border border-slate-200 font-semibold"
                        }`}
                    >
                      <Lock className="w-3.5 h-3.5" />
                      <span>Work Notes ( {workNotes?.length || 0} )</span>
                    </button>
                  )}

                  {isStaff && (
                    <button
                      type="button"
                      onClick={() => setActiveCommTab("timeline")}
                      className={`px-3.5 py-1.5 text-xs rounded-lg transition cursor-pointer flex items-center gap-1.5 ${activeCommTab === "timeline"
                        ? "bg-blue-600 text-white font-bold shadow-sm"
                        : "bg-white text-slate-700 hover:bg-slate-50 border border-slate-200 font-semibold"
                        }`}
                    >
                      <History className="w-3.5 h-3.5" />
                      <span>Timeline ( {Array.isArray(timeline) ? timeline.length : 0} )</span>
                    </button>
                  )}
                </div>

                {/* Communication Composer & Feed */}
                {activeCommTab === "comments" && (
                  <div className="space-y-4">
                    {!isClosed ? (
                      <form onSubmit={handlePostComment} className="bg-slate-50 p-4 rounded-lg border border-slate-200 space-y-3">
                        <textarea
                          rows={3}
                          value={newCommentText}
                          onChange={(e) => setNewCommentText(e.target.value)}
                          placeholder={!isStaff ? "Type your reply to the support engineer..." : "Write a customer-facing comment..."}
                          className="w-full rounded-lg border border-slate-300 p-3 text-xs text-slate-900 bg-white focus:border-[#1B45A8] focus:ring-1 focus:ring-[#1B45A8] shadow-2xs leading-relaxed"
                        />

                        {/* Staged files */}
                        {commentFiles.length > 0 && (
                          <div className="p-2.5 bg-blue-50 rounded-lg border border-blue-200 flex flex-wrap gap-2">
                            {commentFiles.map((file, idx) => (
                              <div key={idx} className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-white rounded-md text-xs font-semibold text-slate-800 border border-blue-200 shadow-2xs">
                                <Paperclip className="w-3.5 h-3.5 text-[#1B45A8]" />
                                <span className="truncate max-w-[150px]">{file.name}</span>
                                <button type="button" onClick={() => handleRemoveCommentFile(idx)} className="text-slate-400 hover:text-red-600">
                                  <X className="w-3 h-3" />
                                </button>
                              </div>
                            ))}
                          </div>
                        )}

                        <div className="flex items-center justify-between gap-3">
                          <span className="text-[11px] text-slate-500">
                            Visible to requester in self-service portal.
                          </span>
                          <div className="flex items-center gap-2">
                            <label className="inline-flex items-center gap-1.5 rounded-lg bg-white border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer shadow-2xs">
                              <Paperclip className="w-3.5 h-3.5 text-slate-500" />
                              <span>Attach</span>
                              <input type="file" multiple onChange={handleCommentFileSelect} className="hidden" />
                            </label>
                            <button
                              type="submit"
                              disabled={isPostingComment || (!newCommentText.trim() && commentFiles.length === 0)}
                              className="inline-flex items-center gap-1.5 rounded-lg bg-[#1B45A8] px-3.5 py-1.5 text-xs font-bold text-white shadow-2xs hover:bg-[#153784] disabled:opacity-50 cursor-pointer"
                            >
                              <Send className="w-3.5 h-3.5" />
                              <span>{isPostingComment ? "Posting..." : "Post Comment"}</span>
                            </button>
                          </div>
                        </div>
                        {commentPostError && (
                          <p className="text-xs text-red-600 font-medium">{commentPostError}</p>
                        )}
                      </form>
                    ) : (
                      <div className="p-3 bg-slate-100 rounded-lg border border-slate-200 text-xs text-slate-600">
                        This incident is <strong>Closed</strong>. Customer discussion is locked.
                      </div>
                    )}

                    {/* Comments Feed */}
                    <div className="space-y-3 max-h-[380px] overflow-y-auto pr-1">
                      {sortedComments?.length === 0 ? (
                        <p className="text-center py-8 text-xs text-slate-400">No public discussion yet.</p>
                      ) : (
                        sortedComments?.map((c) => (
                          <div key={c.id} className="p-3.5 rounded-lg border border-slate-200 bg-white shadow-2xs space-y-2">
                            <div className="flex items-center justify-between gap-2 text-xs">
                              <span className="font-bold text-slate-900 flex items-center gap-1.5">
                                <UserIcon className="w-3.5 h-3.5 text-blue-600" />
                                <span>{c.author_name || "User"}</span>
                                <span className="text-slate-400 font-normal">({(c.author_role || "user").toUpperCase()})</span>
                              </span>
                              <time className="text-slate-400 font-medium">{formatIST(c.created_at)}</time>
                            </div>
                            <p className="text-xs text-slate-800 whitespace-pre-wrap leading-relaxed break-words [overflow-wrap:anywhere]">{c.content}</p>

                            {/* Comment attachments */}
                            {c.attachments && c.attachments.length > 0 && (
                              <div className="pt-2 border-t border-slate-100 flex flex-wrap gap-2">
                                {c.attachments.map((att) => (
                                  <div
                                    key={att.id}
                                    onClick={() => handleAttachmentClick(att)}
                                    className="inline-flex items-center gap-1.5 px-2 py-1 bg-slate-50 hover:bg-slate-100 rounded-md text-xs font-semibold text-slate-700 border border-slate-200 cursor-pointer"
                                  >
                                    <Paperclip className="w-3 h-3 text-blue-600" />
                                    <span className="truncate max-w-[140px]">{att.filename}</span>
                                    <button
                                      type="button"
                                      onClick={(e) => handleDownload(e, att)}
                                      className="text-slate-400 hover:text-blue-600"
                                    >
                                      <Download className="w-3 h-3" />
                                    </button>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                )}

                {/* Work Notes Feed */}
                {activeCommTab === "work_notes" && isStaff && (
                  <div className="space-y-4">
                    {!isClosed ? (
                      <form onSubmit={handlePostWorkNote} className="bg-[#F8FAFC] p-4 rounded-lg border border-[#E3EAF1] space-y-3">
                        <textarea
                          rows={3}
                          value={newWorkNoteText}
                          onChange={(e) => setNewWorkNoteText(e.target.value)}
                          placeholder="Log internal technical work note or escalation notes (Confidential)..."
                          className="w-full rounded-lg border border-[#CFE3F6] p-3 text-xs text-slate-900 bg-white focus:border-[#1B45A8] focus:ring-1 focus:ring-[#1B45A8] shadow-2xs leading-relaxed"
                        />

                        {/* Staged files */}
                        {workNoteFiles.length > 0 && (
                          <div className="p-2.5 bg-[#EEF6FD] rounded-lg border border-[#CFE3F6] flex flex-wrap gap-2">
                            {workNoteFiles.map((file, idx) => (
                              <div key={idx} className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-white rounded-md text-xs font-semibold text-slate-800 border border-[#CFE3F6] shadow-2xs">
                                <Paperclip className="w-3.5 h-3.5 text-[#1B45A8]" />
                                <span className="truncate max-w-[150px]">{file.name}</span>
                                <button type="button" onClick={() => handleRemoveWorkNoteFile(idx)} className="text-slate-400 hover:text-red-600">
                                  <X className="w-3 h-3" />
                                </button>
                              </div>
                            ))}
                          </div>
                        )}

                        <div className="flex items-center justify-between gap-3">
                          <span className="text-[11px] text-[#69666D] font-medium flex items-center gap-1">
                            <Lock className="w-3.5 h-3.5 text-[#1B45A8]" />
                            <span>Confidential — Visible ONLY to IT staff</span>
                          </span>
                          <div className="flex items-center gap-2">
                            <label className="inline-flex items-center gap-1.5 rounded-lg bg-white border border-[#CFE3F6] px-3 py-1.5 text-xs font-semibold text-[#1B45A8] hover:bg-[#EEF6FD] cursor-pointer shadow-2xs">
                              <Paperclip className="w-3.5 h-3.5 text-[#1B45A8]" />
                              <span>Attach</span>
                              <input type="file" multiple onChange={handleWorkNoteFileSelect} className="hidden" />
                            </label>
                            <button
                              type="submit"
                              disabled={isPostingWorkNote || (!newWorkNoteText.trim() && workNoteFiles.length === 0)}
                              className="inline-flex items-center gap-1.5 rounded-lg bg-[#1B45A8] px-3.5 py-1.5 text-xs font-bold text-white shadow-2xs hover:bg-[#153784] disabled:opacity-50 cursor-pointer"
                            >
                              <Send className="w-3.5 h-3.5" />
                              <span>{isPostingWorkNote ? "Saving..." : "Save Work Note"}</span>
                            </button>
                          </div>
                        </div>
                        {workNotePostError && (
                          <p className="text-xs text-red-600 font-medium">{workNotePostError}</p>
                        )}
                      </form>
                    ) : (
                      <div className="p-3 bg-slate-100 rounded-lg border border-slate-200 text-xs text-slate-600">
                        This incident is <strong>Closed</strong>. Internal work notes locked.
                      </div>
                    )}

                    {/* Work Notes Feed Stream */}
                    <div className="space-y-3 max-h-[380px] overflow-y-auto pr-1">
                      {sortedWorkNotes?.length === 0 ? (
                        <p className="text-center py-8 text-xs text-slate-400">No internal work notes recorded yet.</p>
                      ) : (
                        sortedWorkNotes?.map((wn) => (
                          <div key={wn.id} className="p-3.5 rounded-lg border border-[#E3EAF1] bg-[#F8FAFC] space-y-2">
                            <div className="flex items-center justify-between gap-2 text-xs">
                              <span className="font-bold text-[#2A262C] flex items-center gap-1.5">
                                <Lock className="w-3.5 h-3.5 text-[#1B45A8]" />
                                <span>{wn.author_name || "Engineer"}</span>
                                <span className="text-[#69666D] font-normal">({(wn.author_role || "staff").toUpperCase()})</span>
                              </span>
                              <time className="text-slate-400 font-medium">{formatIST(wn.created_at)}</time>
                            </div>
                            <p className="text-xs text-slate-800 whitespace-pre-wrap leading-relaxed break-words [overflow-wrap:anywhere]">{formatWorkNoteContent(wn.content)}</p>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                )}

                {/* Timeline Stream */}
                {activeCommTab === "timeline" && isStaff && (
                  <div className="pt-2 min-w-0 overflow-hidden">
                    <TicketTimelineFeed timeline={timeline} />
                  </div>
                )}
              </div>
            )}



            {/* TAB 4: RESOLUTION INFORMATION (Visible when resolved or closed) */}
            {activeMainTab === "resolution" && (
              <div className="bg-white rounded-lg border border-slate-200 p-4 shadow-2xs space-y-4">
                <div className="flex items-center gap-2 pb-2.5 border-b border-slate-100">
                  <div className="p-1.5 rounded-lg bg-emerald-50 text-emerald-600">
                    <CheckCircle2 className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                      Resolution Information
                    </h3>
                    <p className="text-[11px] text-slate-500">
                      Details recorded upon incident resolution and verification
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div className="sm:col-span-2">
                    <span className="block text-xs font-semibold text-slate-600 mb-1">Resolution Summary</span>
                    <div className="p-3 bg-slate-50 rounded-lg border border-slate-200 text-xs text-slate-800 leading-relaxed min-h-[60px] whitespace-pre-wrap">
                      {incident.resolution_summary || resolutionSummary || "No resolution summary provided."}
                    </div>
                  </div>

                  <div>
                    <span className="block text-xs font-semibold text-slate-600 mb-1">Resolution Code</span>
                    <div className="p-2 bg-slate-50 rounded-lg border border-slate-200 text-xs font-semibold text-slate-800">
                      {incident.resolution_code || resolutionCode || "Solved - Permanently"}
                    </div>
                  </div>

                  <div>
                    <span className="block text-xs font-semibold text-slate-600 mb-1">Root Cause</span>
                    <div className="p-2 bg-slate-50 rounded-lg border border-slate-200 text-xs font-medium text-slate-800">
                      {incident.root_cause || rootCause || "Not specified"}
                    </div>
                  </div>

                  {incident.resolved_at && (
                    <div>
                      <span className="block text-xs font-semibold text-slate-600 mb-1">Resolved Date</span>
                      <div className="p-2 bg-slate-50 rounded-lg border border-slate-200 text-xs font-medium text-slate-800">
                        {formatIST(incident.resolved_at)}
                      </div>
                    </div>
                  )}

                  {(incident.resolved_by_name || incident.assigned_to_name) && (
                    <div>
                      <span className="block text-xs font-semibold text-slate-600 mb-1">Resolved By</span>
                      <div className="p-2 bg-slate-50 rounded-lg border border-slate-200 text-xs font-medium text-slate-800">
                        {incident.resolved_by_name || incident.assigned_to_name}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}

          </div>

          {/* RIGHT SIDEBAR (3 Cards matching Image 2: REQUESTER, SIMILAR & RELATED, SUGGESTED ARTICLE) */}
          <div className="space-y-2.5">

            {/* CARD 1: REQUESTER (Side-by-side tabs for Requested For and Raised By) */}
            <div className="bg-white rounded-lg border border-slate-200 shadow-2xs p-3 space-y-3">
              <div className="flex items-center justify-between pb-1.5 border-b border-slate-100">
                <div className="flex items-center gap-1.5">
                  <UserIcon className="w-3.5 h-3.5 text-slate-500" />
                  <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">
                    {isCreatedForOther ? "Requester & Reporter" : (isEndUser ? "End User Details" : "Requester")}
                  </span>
                </div>
                {isCreatedForOther && (
                  <span className="inline-flex items-center px-2 py-0.5 rounded-lg text-[10px] font-semibold bg-blue-50 text-blue-700 border border-blue-200">
                    Raised on Behalf
                  </span>
                )}
              </div>

              {/* Side-by-side Tabs when created on behalf of someone */}
              {isCreatedForOther && (
                <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg">
                  <button
                    type="button"
                    onClick={() => setUserTab("requested_for")}
                    className={`py-1.5 px-2 rounded-lg text-xs font-bold transition cursor-pointer text-center flex items-center justify-center gap-1.5 ${userTab === "requested_for"
                      ? "bg-white text-[#1B45A8] shadow-2xs border border-slate-200"
                      : "text-slate-600 hover:text-slate-900 hover:bg-slate-200/50"
                      }`}
                  >
                    <UserIcon className="w-3.5 h-3.5 text-[#1B45A8]" />
                    <span>Requested For</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setUserTab("created_by")}
                    className={`py-1.5 px-2 rounded-lg text-xs font-bold transition cursor-pointer text-center flex items-center justify-center gap-1.5 ${userTab === "created_by"
                      ? "bg-white text-[#1B45A8] shadow-2xs border border-slate-200"
                      : "text-slate-600 hover:text-slate-900 hover:bg-slate-200/50"
                      }`}
                  >
                    <UserCheck className="w-3.5 h-3.5 text-slate-600" />
                    <span>Raised By</span>
                  </button>
                </div>
              )}

              {/* Tab 1: Requested For Content */}
              {(!isCreatedForOther || userTab === "requested_for") && (
                <div className="space-y-1">
                  {isCreatedForOther && (
                    <div className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                      Requested For (For Whom)
                    </div>
                  )}
                  <div className="flex items-start gap-2.5 pt-0.5">
                    <div className="w-8 h-8 rounded-lg bg-[#1B45A8] text-white font-bold text-xs flex items-center justify-center shrink-0 shadow-2xs uppercase">
                      {(requestedForName || "U").slice(0, 2).toUpperCase()}
                    </div>
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="font-bold text-xs text-slate-900 truncate">
                        {requestedForName}
                      </div>
                      {requestedForEmail && (
                        <div className="text-[11px] text-slate-600 flex items-center gap-1.5 truncate">
                          <Mail className="w-4 h-4 text-slate-400 shrink-0" />
                          <span className="text-slate-600 truncate">
                            {requestedForEmail}
                          </span>
                        </div>
                      )}
                      {(requestedForDept || requestedForPhone || requestedForSite) && (
                        <div className="text-[11px] text-slate-500 flex items-center gap-1.5 flex-wrap">
                          {requestedForDept && <span>{requestedForDept}</span>}
                          {requestedForDept && (requestedForPhone || requestedForSite) && <span className="text-slate-300">•</span>}
                          {requestedForPhone && <span>{requestedForPhone}</span>}
                          {requestedForPhone && requestedForSite && <span className="text-slate-300">•</span>}
                          {requestedForSite && <span>{requestedForSite}</span>}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* Tab 2: Raised By Content */}
              {isCreatedForOther && userTab === "created_by" && (
                <div className="space-y-1">
                  <div className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                    Raised By (Who Raised)
                  </div>
                  <div className="flex items-start gap-2.5 pt-0.5">
                    <div className="w-8 h-8 rounded-lg bg-linear-to-br from-slate-600 to-slate-800 text-white font-bold text-xs flex items-center justify-center shrink-0 shadow-2xs uppercase">
                      {(raisedByName || "A").slice(0, 2).toUpperCase()}
                    </div>
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="font-bold text-xs text-slate-900 truncate">
                        {raisedByName}
                      </div>
                      {raisedByEmail && (
                        <div className="text-[11px] text-slate-600 flex items-center gap-1.5 truncate">
                          <Mail className="w-4 h-4 text-slate-400 shrink-0" />
                          <span className="text-slate-600 truncate">
                            {raisedByEmail}
                          </span>
                        </div>
                      )}
                      {raisedByRole && (
                        <div className="text-[11px] text-slate-500 flex items-center gap-1.5 truncate">
                          <span>{raisedByRole}</span>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* Organization */}
              {requestedForOrg && (
                <div className="pt-2 border-t border-slate-100 text-[11px] text-slate-600 flex items-center gap-1.5">
                  <Building2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <span className="font-medium text-slate-700 truncate">{requestedForOrg}</span>
                </div>
              )}
            </div>

            {/* CARD 2: ASSIGNMENT INFORMATION (Matching User Image 1) - Only for Support Staff & Admins, hidden for End Users */}
            {!isEndUser && (
              <div className="bg-white rounded-lg border border-slate-200/80 shadow-2xs p-4 space-y-3.5">
                <div className="flex items-center gap-2 pb-2.5 border-b border-slate-100">
                  <Layers className="w-5 h-5 text-[#1B45A8] shrink-0" />
                  <h3 className="text-[15px] font-semibold text-slate-900 tracking-tight">Assignment Information</h3>
                </div>

                <div className="space-y-3">
                  {/* Organization */}
                  <div>
                    <div className="flex items-center gap-1.5 text-xs font-medium text-[#1B45A8] mb-1.5">
                      <Building2 className="w-3.5 h-3.5 text-[#1B45A8] shrink-0" />
                      <span>Organization</span>
                    </div>
                    <div className="inline-block px-3 py-1.5 rounded-lg bg-[#EEF6FD] border border-[#CFE3F6] text-xs font-semibold text-[#1B45A8]">
                      {formatMspInternalCustomerLabel(
                        incident?.customer_name || incident?.organization_name,
                        user?.msp_name,
                        "MSP (Internal)"
                      )}
                    </div>
                  </div>

                  {/* Assignment Group */}
                  <div>
                    <div className="text-xs text-slate-500 font-medium">Assignment Group</div>
                    <div className="text-sm font-semibold text-slate-900 mt-0.5">
                      {formAssignmentGroup || incident?.assigned_group || "Unassigned"}
                    </div>
                  </div>

                  {/* Assigned Engineer */}
                  <div>
                    <div className="text-xs text-slate-500 font-medium">Assigned Engineer</div>
                    <div className="text-sm font-semibold text-slate-900 mt-0.5">
                      {incident?.assigned_to_name || "Unassigned"}
                    </div>
                  </div>

                  {/* Support Level */}
                  <div>
                    <div className="text-xs text-slate-500 font-medium">Support Level</div>
                    <div className="text-sm font-medium text-slate-800 mt-0.5">
                      {resolvedSupportLevel}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* CARD 3: INCIDENT ATTACHMENTS (Matching User Image 1) */}
            <div className="bg-white rounded-lg border border-slate-200/80 shadow-2xs p-4 space-y-3">
              <div className="flex items-center justify-between pb-2.5 border-b border-slate-100">
                <div className="flex items-center gap-2">
                  <Paperclip className="w-5 h-5 text-[#1B45A8] shrink-0" />
                  <h3 className="text-[15px] font-semibold text-slate-900 tracking-tight">Incident Attachments</h3>
                </div>
                <div className="flex items-center gap-2">
                  <span className="px-2.5 py-0.5 rounded-lg bg-[#EEF6FD] text-[#1B45A8] border border-[#CFE3F6] text-xs font-bold">
                    {Array.isArray(attachments) ? attachments.length : 0}
                  </span>
                  <input
                    ref={attachmentInputRef}
                    type="file"
                    className="hidden"
                    onChange={handleFileUpload}
                  />
                </div>
              </div>

              {/* Attachments List or Empty State */}
              {!Array.isArray(attachments) || attachments.length === 0 ? (
                <p className="text-xs text-slate-400 font-normal py-1">
                  No files attached to this incident yet.
                </p>
              ) : (
                <div className="space-y-1.5 max-h-48 overflow-y-auto scrollbar-thin">
                  {attachments.map((att) => {
                    const isImg = isImageFile(att.filename);
                    return (
                      <div
                        key={att.id}
                        onClick={() => handleAttachmentClick(att)}
                        className="flex items-center justify-between gap-2 p-2 rounded-lg border border-slate-100 bg-slate-50/70 hover:bg-slate-100 transition cursor-pointer text-xs"
                      >
                        <div className="flex items-center gap-2 min-w-0 flex-1">
                          {isImg ? (
                            <ImageIcon className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                          ) : (
                            <FileText className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                          )}
                          <span className="font-medium text-slate-800 truncate" title={att.filename}>
                            {att.filename}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {att.file_size ? (
                            <span className="text-[11px] text-slate-400 font-normal">
                              {formatFileSize(att.file_size)}
                            </span>
                          ) : null}
                          <button
                            type="button"
                            onClick={(e) => handleDownload(e, att)}
                            className="text-slate-400 hover:text-blue-600 p-0.5"
                            title="Download"
                          >
                            <Download className="w-3.5 h-3.5" />
                          </button>
                          {canManageTicket && (
                            <button
                              type="button"
                              onClick={async (e) => {
                                e.stopPropagation();
                                if (window.confirm(`Delete attachment "${att.filename}"?`)) {
                                  try {
                                    await deleteAttachment.mutateAsync({ ticketId: id!, attachmentId: att.id });
                                  } catch (err) {
                                    console.error("Failed to delete attachment:", err);
                                  }
                                }
                              }}
                              className="text-slate-400 hover:text-red-600 p-0.5"
                              title="Delete"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* MODAL: CREATE CHANGE REQUEST */}
      {isCreateChangeModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4">
          <div className="bg-white rounded-lg max-w-md w-full p-6 shadow-2xl border border-slate-200 space-y-4 animate-fade-in">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <GitPullRequest className="w-5 h-5 text-blue-600" />
                <h3 className="text-sm font-bold text-slate-900">Create Linked Change Request</h3>
              </div>
              <button
                type="button"
                onClick={() => setIsCreateChangeModalOpen(false)}
                className="text-slate-400 hover:text-slate-600"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  await addWorkNote.mutateAsync({
                    ticketId: id!,
                    content: `[LINKED CHANGE CREATED] Created ${newChangeNumber} (${newChangeType} Change): "${newChangeTitle}". Linked to resolve incident ${incident.ticket_number}.`
                  });
                  setIsCreateChangeModalOpen(false);
                  setSaveSuccessMessage(`Change Request ${newChangeNumber} linked successfully!`);
                  setTimeout(() => setSaveSuccessMessage(null), 3000);
                } catch {
                  setIsCreateChangeModalOpen(false);
                }
              }}
              className="space-y-3.5 text-xs"
            >
              <div>
                <label className="block text-slate-700 font-bold mb-1">Change Number</label>
                <input
                  type="text"
                  value={newChangeNumber}
                  onChange={(e) => setNewChangeNumber(e.target.value)}
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-slate-900 font-mono"
                  required
                />
              </div>

              <div>
                <label className="block text-slate-700 font-bold mb-1">Change Title</label>
                <input
                  type="text"
                  value={newChangeTitle}
                  onChange={(e) => setNewChangeTitle(e.target.value)}
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-slate-900"
                  required
                />
              </div>

              <div>
                <label className="block text-slate-700 font-bold mb-1">Change Type</label>
                <select
                  value={newChangeType}
                  onChange={(e) => setNewChangeType(e.target.value)}
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-slate-900 bg-white"
                >
                  <option value="Standard">Standard (Pre-approved)</option>
                  <option value="Normal">Normal (Requires CAB Approval)</option>
                  <option value="Emergency">Emergency (Immediate remediation)</option>
                </select>
              </div>

              <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsCreateChangeModalOpen(false)}
                  className="px-3.5 py-1.5 text-slate-600 hover:bg-slate-100 rounded-lg font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-bold shadow-xs cursor-pointer"
                >
                  Create & Link Change
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* REOPEN INCIDENT MODAL */}
      {isReopenOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4">
          <div className="bg-white rounded-lg max-w-md w-full p-6 shadow-2xl space-y-4 border border-slate-200">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-sm font-bold text-slate-900">Reopen Incident</h3>
              <button onClick={() => setIsReopenOpen(false)} className="text-slate-400 hover:text-slate-600">
                <X className="h-5 w-5" />
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                reopenTicket.mutate(
                  { ticketId: id!, reopen_reason: reopenReason, comment: reopenComment },
                  {
                    onSuccess: () => {
                      setIsReopenOpen(false);
                      setReopenComment("");
                    },
                  }
                );
              }}
              className="space-y-4 text-xs"
            >
              <div>
                <label className="block font-bold uppercase tracking-wider text-slate-700 mb-1">
                  Reopen Reason <span className="text-red-500">*</span>
                </label>
                <select
                  value={reopenReason}
                  onChange={(e) => setReopenReason(e.target.value)}
                  className="block w-full rounded-md border border-slate-300 px-3 py-2 text-xs font-bold text-slate-900 bg-white"
                >
                  <option value="Issue still exists">Issue still exists</option>
                  <option value="Solution didn't work">Solution didn't work</option>
                  <option value="Additional issue">Additional issue</option>
                  <option value="Other">Other</option>
                </select>
              </div>

              <div>
                <div className="flex justify-between items-center mb-1">
                  <label className="block font-bold uppercase tracking-wider text-slate-700">
                    Additional Details / Comment
                  </label>
                  <span className="text-[11px] font-semibold text-slate-400">{reopenComment.length}/200</span>
                </div>
                <textarea
                  rows={3}
                  maxLength={200}
                  value={reopenComment}
                  onChange={(e) => setReopenComment(e.target.value.slice(0, 200))}
                  placeholder="Explain why the issue was not resolved (max 200 chars)..."
                  className="block w-full rounded-md border border-slate-300 px-3.5 py-2 text-xs text-slate-900 break-words"
                />
              </div>

              <div className="pt-3 flex items-center justify-end gap-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsReopenOpen(false)}
                  className="rounded-md border border-slate-300 px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={reopenTicket.isPending}
                  className="rounded-md bg-[#1B45A8] px-5 py-2 text-xs font-bold text-white hover:bg-[#153784] disabled:opacity-50 cursor-pointer"
                >
                  {reopenTicket.isPending ? "Reopening..." : "Reopen Incident"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* IMAGE PREVIEW LIGHTBOX MODAL */}
      {previewImage && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-md p-4 animate-fade-in"
          onClick={() => setPreviewImage(null)}
        >
          <div
            className="relative max-w-4xl w-full bg-slate-900 rounded-lg overflow-hidden shadow-2xl border border-slate-800 flex flex-col max-h-[90vh]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-6 py-4 bg-slate-950/80 border-b border-slate-800">
              <div className="flex items-center gap-2 text-slate-200">
                <ImageIcon className="h-5 w-5 text-blue-400" />
                <span className="font-bold text-sm truncate max-w-md">{previewImage.filename}</span>
              </div>
              <div className="flex items-center gap-3">
                <a
                  href={previewImage.url.replace("/view?", "/download?")}
                  download={previewImage.filename}
                  className="inline-flex items-center gap-1.5 bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold px-3.5 py-2 rounded-lg transition shadow-md"
                >
                  <Download className="h-4 w-4" /> Download Image
                </a>
                <button
                  type="button"
                  onClick={(e) => {
                    handleDeleteAttachment(e, previewImage.id);
                    setPreviewImage(null);
                  }}
                  className="inline-flex items-center gap-1.5 bg-red-600/80 hover:bg-red-600 text-white text-xs font-bold px-3.5 py-2 rounded-lg transition shadow-md cursor-pointer"
                >
                  <Trash2 className="h-4 w-4" /> Delete
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewImage(null)}
                  className="p-2 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 transition cursor-pointer"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-auto p-6 flex items-center justify-center bg-slate-950/40 min-h-[300px]">
              <img
                src={previewImage.url}
                alt={previewImage.filename}
                className="max-w-full max-h-[70vh] object-contain rounded-lg shadow-xl border border-slate-800/60"
              />
            </div>
          </div>
        </div>
      )}

      {/* Operational Modals */}
      <AssignTicketModal
        isOpen={isAssignOpen}
        onClose={() => setIsAssignOpen(false)}
        ticketId={id!}
        ticketNumber={incident.ticket_number}
        title={incident.title}
        currentGroupId={incident.assignment_group_id}
        currentAssignedToId={incident.assigned_to_id}
        currentPriority={incident.priority}
      />

      <EscalateModal
        isOpen={isEscalateOpen}
        onClose={() => setIsEscalateOpen(false)}
        ticketId={id!}
        ticketNumber={incident.ticket_number}
        currentTitle={incident.title}
      />

      <RequestInfoModal
        isOpen={isRequestInfoOpen}
        onClose={() => setIsRequestInfoOpen(false)}
        ticketId={id!}
        ticketNumber={incident.ticket_number}
        title={incident.title}
      />

      <PutOnHoldModal
        isOpen={isHoldOpen}
        onClose={() => setIsHoldOpen(false)}
        ticketId={id!}
        ticketNumber={incident.ticket_number}
        title={incident.title}
      />

      <TransferTicketModal
        isOpen={isTransferOpen}
        onClose={() => setIsTransferOpen(false)}
        ticketId={id!}
        ticketNumber={incident.ticket_number}
        title={incident.title}
        currentGroup={incident.assigned_group}
        currentGroupId={incident.assignment_group_id}
        onSuccess={() => {
          setIsTransferOpen(false);
          if (!isGlobalAdmin) {
            navigate(resolveTenantHref("/team-queue"));
          }
        }}
      />

      <ResolveTicketModal
        isOpen={isResolveOpen}
        onClose={() => setIsResolveOpen(false)}
        ticketId={id!}
        ticketNumber={incident.ticket_number}
        title={incident.title}
        createdAt={incident.created_at}
        resolutionSlaStart={incident.resolution_sla_start}
      />

      <CloseIncidentModal
        isOpen={isCloseOpen}
        onClose={() => setIsCloseOpen(false)}
        ticketId={id!}
        ticketNumber={incident.ticket_number}
        title={incident.title}
      />

    </div>
  );
}
