import React, { useState, useEffect, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import {
  X,
  AlertCircle,
  Loader2,
  AlertTriangle,
  ExternalLink,
  UserCheck,
  Users,
  Calendar,
  Shield,
  ChevronRight,
  ArrowRight,
  ArrowLeft,
  CheckCircle2,
  Layers,
  FileText
} from "lucide-react";
import {
  useCreateProblem,
  checkIncidentProblemLinkApi,
  checkIncidentsBatchApi,
  type IncidentProblemLinkCheck,
} from "../../hooks/useProblems";
import { useAssignmentGroups, useGroupMembers } from "../../hooks/useAssignmentGroups";
import { useCustomers } from "../../hooks/useCustomers";
import { useCategories, useSubCategories } from "../../hooks/useCategories";
import { useUsers } from "../../hooks/useUsers";
import { useAuthStore } from "../../store/authStore";
import { resolveTenantHref } from "../../utils/tenantUtils";
import { FileUploadAttachment } from "../FileUploadAttachment";

interface CreateProblemModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess?: (problemId: string) => void;
  initialIncidentId?: string;
  initialIncidentNumber?: string;
  initialIncidentIds?: string[];
  initialIncidentNumbers?: string[];
  initialLinkedProblems?: Array<{
    id?: string;
    problem_id?: string;
    problem_number: string;
    title?: string;
    problem_title?: string;
    status?: string;
    problem_status?: string;
    priority?: string;
    problem_priority?: string;
  }>;
  initialTitle?: string;
  initialDescription?: string;
  initialCustomer?: string;
  initialCustomerId?: string;
  initialPriority?: string;
  initialImpact?: string;
  initialUrgency?: string;
  initialGroupId?: string;
}

const EMPTY_STRING_ARRAY: string[] = [];
const EMPTY_LINKED_PROBLEMS: any[] = [];

export function CreateProblemModal({
  isOpen,
  onClose,
  onSuccess,
  initialIncidentId,
  initialIncidentNumber,
  initialIncidentIds = EMPTY_STRING_ARRAY,
  initialIncidentNumbers = EMPTY_STRING_ARRAY,
  initialLinkedProblems = EMPTY_LINKED_PROBLEMS,
  initialTitle,
  initialDescription,
  initialCustomer,
  initialCustomerId,
  initialPriority,
  initialImpact,
  initialUrgency,
  initialGroupId,
}: CreateProblemModalProps) {
  const navigate = useNavigate();
  const { user } = useAuthStore();
  const isMspUser = !user?.customer_id;
  const prevOpenRef = React.useRef(false);

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [problemType, setProblemType] = useState<"Reactive" | "Proactive">("Reactive");
  const [source, setSource] = useState("Manual");
  const [category, setCategory] = useState("General IT");
  const [subcategory, setSubcategory] = useState("");
  const [priority, setPriority] = useState("P3 - Moderate");
  const [impact, setImpact] = useState("Medium");
  const [urgency, setUrgency] = useState("Medium");
  const [affectedService, setAffectedService] = useState("");
  const [configurationItem, setConfigurationItem] = useState("");
  const [customerId, setCustomerId] = useState<string>("");
  const [assignmentGroupId, setAssignmentGroupId] = useState<string>("");
  const [assignedToId, setAssignedToId] = useState<string>("");
  const [problemManagerId, setProblemManagerId] = useState<string>("");
  const [workMode, setWorkMode] = useState<"Individual Resolution" | "Delegated Resolution">("Individual Resolution");
  const [targetResolutionDate, setTargetResolutionDate] = useState<string>("");
  const [initialInvestigationNotes, setInitialInvestigationNotes] = useState("");
  const [workaround, setWorkaround] = useState("");
  const [attachmentFile, setAttachmentFile] = useState<File | null>(null);
  const [currentStep, setCurrentStep] = useState<1 | 2>(1);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Duplicate Prevention State
  const [existingProblem, setExistingProblem] = useState<IncidentProblemLinkCheck | null>(null);
  const [isCheckingLink, setIsCheckingLink] = useState(false);

  const createMutation = useCreateProblem();
  const { data: customers = [] } = useCustomers();
  const { data: groups = [] } = useAssignmentGroups(
    customerId ? { customer_id: customerId } : undefined
  );

  const problemGroups = useMemo(() => {
    const filtered = groups.filter((g) => g.module_type === "problem" || g.module_type === "both");
    return filtered.length > 0 ? filtered : groups;
  }, [groups]);
  const { data: categories = [] } = useCategories();
  const { data: usersData } = useUsers();

  const allUsers = (usersData as any)?.items || (Array.isArray(usersData) ? usersData : []);
  const problemManagers = allUsers.filter(
    (u: any) =>
      u.is_active &&
      (u.role?.toLowerCase().includes("problem_manager") ||
       u.role?.toLowerCase().includes("manager") ||
       u.role?.toLowerCase().includes("admin"))
  );

  // Find selected category object to fetch subcategories
  const selectedCatObj = categories.find((c) => c.name === category);
  const { data: subcategories = [] } = useSubCategories(selectedCatObj?.id);

  // Group members for Primary Technical Owner selection
  const { data: fetchedMembers = [] } = useGroupMembers(assignmentGroupId || undefined);

  const groupMembers = useMemo(() => {
    if (fetchedMembers && fetchedMembers.length > 0) {
      return fetchedMembers;
    }
    const selectedGroup = groups.find((g) => g.id === assignmentGroupId);
    if (selectedGroup?.members && selectedGroup.members.length > 0) {
      return selectedGroup.members;
    }
    if (selectedGroup?.engineers && selectedGroup.engineers.length > 0) {
      return selectedGroup.engineers;
    }
    return [];
  }, [fetchedMembers, groups, assignmentGroupId]);

  // Reset form & check for duplicate problem links ONLY when modal opens
  useEffect(() => {
    if (isOpen && !prevOpenRef.current) {
      setTitle(initialTitle || "");
      setDescription(initialDescription || "");
      setProblemType("Reactive");
      setSource(initialIncidentId ? "Related Incidents" : "Manual");
      setCategory("General IT");
      setSubcategory("");
      setPriority(initialPriority || "P3 - Moderate");
      setImpact(initialImpact || "Medium");
      setUrgency(initialUrgency || "Medium");
      setAffectedService("");
      setConfigurationItem("");
      setCustomerId(initialCustomerId || initialCustomer || user?.customer_id || "");
      setAssignmentGroupId(initialGroupId || "");
      setAssignedToId("");
      setWorkMode("Individual Resolution");
      setTargetResolutionDate("");
      if (user && (user.role?.toLowerCase().includes("problem_manager") || user.role?.toLowerCase().includes("manager"))) {
        setProblemManagerId(user.id);
      } else {
        setProblemManagerId("");
      }
      setInitialInvestigationNotes("");
      setWorkaround("");
      setCurrentStep(1);
      setErrorMsg(null);
      setExistingProblem(null);

      // 1. Check if linked problems were already passed directly
      if (initialLinkedProblems && initialLinkedProblems.length > 0) {
        const p = initialLinkedProblems[0];
        setExistingProblem({
          is_linked: true,
          problem_id: p.problem_id || p.id,
          problem_number: p.problem_number,
          problem_title: p.problem_title || p.title || "",
          problem_status: p.problem_status || p.status || "",
          problem_priority: p.problem_priority || p.priority || "",
          incident_number: initialIncidentNumber,
        });
      } else if (initialIncidentId) {
        // 2. Query check endpoint for single incident
        let cancelled = false;
        setIsCheckingLink(true);
        checkIncidentProblemLinkApi(initialIncidentId)
          .then((res) => {
            if (!cancelled && res && res.is_linked) {
              setExistingProblem(res);
            }
          })
          .catch(() => {})
          .finally(() => {
            if (!cancelled) setIsCheckingLink(false);
          });
      } else if (initialIncidentIds && initialIncidentIds.length > 0) {
        // 3. Query batch check endpoint if multiple incidents are selected
        let cancelled = false;
        setIsCheckingLink(true);
        checkIncidentsBatchApi(initialIncidentIds)
          .then((res) => {
            if (!cancelled && res && res.has_linked && res.linked_items.length > 0) {
              setExistingProblem(res.linked_items[0]);
            }
          })
          .catch(() => {})
          .finally(() => {
            if (!cancelled) setIsCheckingLink(false);
          });
      }
    }
    prevOpenRef.current = isOpen;
  }, [
    isOpen,
    initialTitle,
    initialDescription,
    initialCustomer,
    initialCustomerId,
    initialPriority,
    initialImpact,
    initialUrgency,
    initialGroupId,
    initialIncidentId,
    initialIncidentNumber,
  ]);

  if (!isOpen) return null;

  const handleNextStep = () => {
    setErrorMsg(null);
    const cleanTitle = title.trim();
    const cleanDesc = description.trim();

    if (!cleanTitle) {
      setErrorMsg("Problem Title is required before proceeding to Step 2.");
      return;
    }

    if (!cleanDesc) {
      setErrorMsg("Problem Description is required before proceeding to Step 2.");
      return;
    }

    setCurrentStep(2);
  };

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (currentStep === 1) {
      handleNextStep();
    } else {
      handleSubmit(e);
    }
  };

  const handleSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setErrorMsg(null);

    // Business Rule: Prevent Duplicate Problem Creation
    if (existingProblem) {
      setErrorMsg(
        `Incident ${existingProblem.incident_number || initialIncidentNumber || ""} is already linked to problem ${existingProblem.problem_number}. Duplicate problem creation is prohibited.`
      );
      return;
    }

    const cleanTitle = title.trim();
    const cleanDesc = description.trim();

    if (!cleanTitle) {
      setCurrentStep(1);
      setErrorMsg("Problem title is required.");
      return;
    }

    if (!cleanDesc) {
      setCurrentStep(1);
      setErrorMsg("Problem description is required.");
      return;
    }

    if (!assignmentGroupId) {
      setErrorMsg("Assignment Group is mandatory.");
      return;
    }

    if (!assignedToId) {
      setErrorMsg("Primary Technical Owner is mandatory.");
      return;
    }

    try {
      const payload: any = {
        title: cleanTitle,
        description: cleanDesc,
        problem_type: problemType,
        source: source,
        category,
        subcategory: subcategory || undefined,
        priority,
        impact,
        urgency,
        affected_service: affectedService.trim() || undefined,
        configuration_item: configurationItem.trim() || undefined,
        assignment_group_id: assignmentGroupId,
        assigned_to_id: assignedToId,
        primary_technical_owner_id: assignedToId,
        problem_manager_id: problemManagerId || undefined,
        work_mode: workMode,
        target_resolution_date: targetResolutionDate ? new Date(targetResolutionDate).toISOString() : undefined,
        initial_investigation_notes: (() => {
          let notes = initialInvestigationNotes.trim();
          if (attachmentFile) {
            const fileRef = `[Attached Document/Image: ${attachmentFile.name} (${(attachmentFile.size / 1024).toFixed(1)} KB)]`;
            notes = notes ? `${notes}\n${fileRef}` : fileRef;
          }
          return notes || undefined;
        })(),
        workaround: workaround.trim() || undefined,
        customer_id: customerId || undefined,
      };

      const allLinkedIds = Array.from(
        new Set([
          ...(initialIncidentId ? [initialIncidentId] : []),
          ...(initialIncidentIds || []),
        ])
      );
      if (allLinkedIds.length > 0) {
        payload.linked_incident_ids = allLinkedIds;
      }

      const res = await createMutation.mutateAsync(payload);
      onClose();
      if (onSuccess) {
        onSuccess(res.id);
      }
    } catch (err: any) {
      const detail = err.response?.data?.detail;
      if (typeof detail === "object" && (detail?.error_code === "INCIDENT_ALREADY_LINKED" || detail?.problem_id)) {
        setExistingProblem({
          is_linked: true,
          problem_id: detail.problem_id,
          problem_number: detail.problem_number,
          problem_title: detail.problem_title,
          problem_status: detail.problem_status,
          incident_number: detail.incident_number || initialIncidentNumber,
        });
        setErrorMsg(detail.message || "This incident is already linked to an existing problem.");
      } else {
        const msg = typeof detail === "string" ? detail : err.message || "Failed to create problem record.";
        setErrorMsg(msg);
      }
    }
  };

  const displayIncidentNumbers = Array.from(
    new Set([
      ...(initialIncidentNumber ? [initialIncidentNumber] : []),
      ...(initialIncidentNumbers || []),
    ])
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-150">
      <div className="bg-white rounded-lg shadow-2xl border border-slate-200 w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden animate-in zoom-in-95 duration-150">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 bg-slate-50/80">
          <div>
            <h3 className="text-base font-extrabold text-slate-900">Create Problem Record</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Identify, investigate, and document the underlying cause of recurring incidents.
              {displayIncidentNumbers.length > 0 && (
                <span className="font-semibold text-[#1B45A8] ml-1">
                  (Linking {displayIncidentNumbers.length} Incident{displayIncidentNumbers.length > 1 ? "s" : ""}: {displayIncidentNumbers.slice(0, 3).join(", ")}{displayIncidentNumbers.length > 3 ? ` +${displayIncidentNumbers.length - 3} more` : ""})
                </span>
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* 2-Step Wizard Navigation */}
        <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50/70 px-6 py-2.5 shrink-0">
          <div className="flex items-center gap-3 w-full max-w-md">
            {/* Step 1 Tab Button */}
            <button
              type="button"
              onClick={() => {
                setErrorMsg(null);
                setCurrentStep(1);
              }}
              className={`flex items-center gap-2.5 px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                currentStep === 1
                  ? "bg-white text-[#1B45A8] border border-[#1B45A8]/30 shadow-2xs"
                  : "text-slate-600 hover:text-slate-900 hover:bg-white/60"
              }`}
            >
              <span
                className={`w-5 h-5 rounded-full flex items-center justify-center text-[11px] font-black shrink-0 ${
                  currentStep === 1
                    ? "bg-[#1B45A8] text-white"
                    : title.trim() && description.trim()
                    ? "bg-emerald-600 text-white"
                    : "bg-slate-200 text-slate-700"
                }`}
              >
                {currentStep > 1 && title.trim() && description.trim() ? "✓" : "1"}
              </span>
              <div className="text-left leading-tight">
                <span className="block font-bold">1. Problem Information</span>
                <span className="text-[10px] text-slate-400 font-normal">Scope & defect details</span>
              </div>
            </button>

            <ChevronRight className="w-4 h-4 text-slate-300 shrink-0" />

            {/* Step 2 Tab Button */}
            <button
              type="button"
              onClick={() => {
                if (!title.trim()) {
                  setErrorMsg("Problem Title is required before proceeding to Step 2.");
                  return;
                }
                if (!description.trim()) {
                  setErrorMsg("Problem Description is required before proceeding to Step 2.");
                  return;
                }
                setErrorMsg(null);
                setCurrentStep(2);
              }}
              className={`flex items-center gap-2.5 px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                currentStep === 2
                  ? "bg-white text-[#1B45A8] border border-[#1B45A8]/30 shadow-2xs"
                  : "text-slate-600 hover:text-slate-900 hover:bg-white/60"
              }`}
            >
              <span
                className={`w-5 h-5 rounded-full flex items-center justify-center text-[11px] font-black shrink-0 ${
                  currentStep === 2
                    ? "bg-[#1B45A8] text-white"
                    : assignmentGroupId && assignedToId
                    ? "bg-emerald-600 text-white"
                    : "bg-slate-200 text-slate-700"
                }`}
              >
                2
              </span>
              <div className="text-left leading-tight">
                <span className="block font-bold">2. Ownership & Work Mode</span>
                <span className="text-[10px] text-slate-400 font-normal">Assignment & resolution mode</span>
              </div>
            </button>
          </div>

          <span className="text-[11px] font-bold text-slate-500 bg-white px-2.5 py-1 rounded-lg border border-slate-200 shadow-2xs">
            Step {currentStep} of 2
          </span>
        </div>

        {/* Form Body */}
        <form onSubmit={handleFormSubmit} className="flex-1 overflow-y-auto p-6 space-y-4">
          {/* Duplicate Prevention Alert Banner */}
          {existingProblem && (
            <div className="p-4 rounded-xl bg-amber-50 border border-amber-300 text-amber-950 shadow-xs space-y-3">
              <div className="flex items-start gap-3">
                <div className="p-2 bg-amber-100 rounded-lg text-amber-700 shrink-0">
                  <AlertTriangle className="h-5 w-5 text-amber-600" />
                </div>
                <div className="flex-1 space-y-1">
                  <div className="flex items-center gap-2">
                    <h4 className="text-xs font-bold text-amber-950 uppercase tracking-wide">
                      Prevent Duplicate Problem Creation
                    </h4>
                    <span className="px-1.5 py-0.2 rounded text-[10px] font-bold bg-amber-200 text-amber-900 border border-amber-300">
                      Already Linked
                    </span>
                  </div>
                  <p className="text-xs text-amber-900 leading-relaxed">
                    Incident <strong className="text-slate-900 font-semibold">{existingProblem.incident_number || initialIncidentNumber || "selected"}</strong> is already linked to an existing problem for this underlying issue. Creating a duplicate problem record is prohibited by business rules.
                  </p>
                </div>
              </div>

              {/* Problem Details Card */}
              <div className="p-3 bg-white rounded-lg border border-amber-200 shadow-2xs space-y-2 text-xs">
                <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2">
                  <span className="text-slate-500 font-medium">Existing Problem ID:</span>
                  <span className="font-mono font-extrabold text-[#1B45A8] text-xs">
                    {existingProblem.problem_number}
                  </span>
                </div>
                <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-2">
                  <span className="text-slate-500 font-medium shrink-0">Title:</span>
                  <span className="font-semibold text-slate-900 text-right truncate max-w-[340px]">
                    {existingProblem.problem_title}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500 font-medium">Status:</span>
                  <span className="inline-flex items-center px-2 py-0.5 rounded-lg text-[10px] font-bold bg-blue-100 text-blue-800 border border-blue-200">
                    {existingProblem.problem_status}
                  </span>
                </div>
              </div>

              {/* Open Existing Problem Button */}
              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    if (existingProblem.problem_id) {
                      navigate(resolveTenantHref(`/problems/${existingProblem.problem_id}`, user));
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-white bg-[#1B45A8] hover:bg-[#153784] rounded-lg transition shadow-xs cursor-pointer"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Open Existing Problem ({existingProblem.problem_number})</span>
                </button>
              </div>
            </div>
          )}

          {isCheckingLink && (
            <div className="flex items-center gap-2 p-2.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-600">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[#1B45A8]" />
              <span>Checking incident link status...</span>
            </div>
          )}

          {errorMsg && !existingProblem && (
            <div className="flex items-start gap-2.5 p-3 rounded-lg bg-red-50 border border-red-200 text-red-800 text-xs">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {currentStep === 1 ? (
            /* SECTION 1: Problem Information */
            <div className="space-y-4">
              <div className="border-b border-slate-200 pb-2 flex items-center justify-between">
                <div>
                  <h4 className="text-xs font-black uppercase text-slate-800 tracking-wider flex items-center gap-1.5">
                    <FileText className="w-3.5 h-3.5 text-[#1B45A8]" />
                    <span>Section 1 – Problem Information</span>
                  </h4>
                  <p className="text-[11px] text-slate-500 mt-0.5">Define defect symptoms, scope, and initial discovery details.</p>
                </div>
                <span className="text-[11px] font-bold px-2 py-0.5 rounded-lg bg-slate-100 text-slate-600 border border-slate-200">
                  Step 1 of 2
                </span>
              </div>

              {/* Title */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Problem Title <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  disabled={Boolean(existingProblem)}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Recurring Payroll Database Connection Timeouts"
                  className="w-full p-2.5 text-xs rounded-lg border border-slate-300 focus:outline-hidden focus:ring-2 focus:ring-[#1B45A8] font-medium disabled:bg-slate-100 disabled:cursor-not-allowed"
                />
              </div>

              {/* Description */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Description <span className="text-red-500">*</span>
                </label>
                <textarea
                  required
                  rows={3}
                  disabled={Boolean(existingProblem)}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Provide a comprehensive operational summary of the defect, symptoms, and impact..."
                  className="w-full p-2.5 text-xs rounded-lg border border-slate-300 focus:outline-hidden focus:ring-2 focus:ring-[#1B45A8] font-medium disabled:bg-slate-100 disabled:cursor-not-allowed"
                />
              </div>

              {/* Type & Priority Row */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Problem Type</label>
                  <select
                    value={problemType}
                    disabled={Boolean(existingProblem)}
                    onChange={(e) => setProblemType(e.target.value as "Reactive" | "Proactive")}
                    className="w-full p-2.5 text-xs rounded-lg border border-slate-300 focus:outline-hidden focus:ring-2 focus:ring-[#1B45A8] font-medium bg-white disabled:bg-slate-100 disabled:cursor-not-allowed"
                  >
                    <option value="Reactive">Reactive (Triggered by Incident/Outage)</option>
                    <option value="Proactive">Proactive (Trend Analysis/Monitoring)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Priority</label>
                  <select
                    value={priority}
                    disabled={Boolean(existingProblem)}
                    onChange={(e) => setPriority(e.target.value)}
                    className="w-full p-2.5 text-xs rounded-lg border border-slate-300 focus:outline-hidden focus:ring-2 focus:ring-[#1B45A8] font-medium bg-white disabled:bg-slate-100 disabled:cursor-not-allowed"
                  >
                    <option value="P1 - Critical">P1 - Critical</option>
                    <option value="P2 - High">P2 - High</option>
                    <option value="P3 - Moderate">P3 - Moderate</option>
                    <option value="P4 - Low">P4 - Low</option>
                  </select>
                </div>
              </div>

              {/* Category & Subcategory Row */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Category</label>
                  <select
                    value={category}
                    disabled={Boolean(existingProblem)}
                    onChange={(e) => {
                      setCategory(e.target.value);
                      setSubcategory("");
                    }}
                    className="w-full p-2.5 text-xs rounded-lg border border-slate-300 focus:outline-hidden focus:ring-2 focus:ring-[#1B45A8] font-medium bg-white disabled:bg-slate-100 disabled:cursor-not-allowed"
                  >
                    {categories.length > 0 ? (
                      categories.map((c) => (
                        <option key={c.id} value={c.name}>
                          {c.name}
                        </option>
                      ))
                    ) : (
                      <>
                        <option value="General IT">General IT</option>
                        <option value="Software">Software</option>
                        <option value="Hardware">Hardware</option>
                        <option value="Network">Network</option>
                        <option value="Database">Database</option>
                        <option value="Security">Security</option>
                      </>
                    )}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Subcategory</label>
                  <input
                    type="text"
                    disabled={Boolean(existingProblem)}
                    value={subcategory}
                    onChange={(e) => setSubcategory(e.target.value)}
                    placeholder="e.g. Database Connection Pool"
                    className="w-full p-2.5 text-xs rounded-lg border border-slate-300 focus:outline-hidden focus:ring-2 focus:ring-[#1B45A8] font-medium disabled:bg-slate-100 disabled:cursor-not-allowed"
                  />
                </div>
              </div>

              {/* Affected Service & Customer */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Affected Service</label>
                  <input
                    type="text"
                    disabled={Boolean(existingProblem)}
                    value={affectedService}
                    onChange={(e) => setAffectedService(e.target.value)}
                    placeholder="e.g. Core Banking API"
                    className="w-full p-2.5 text-xs rounded-lg border border-slate-300 focus:outline-hidden focus:ring-2 focus:ring-[#1B45A8] font-medium disabled:bg-slate-100 disabled:cursor-not-allowed"
                  />
                </div>

                {isMspUser && (
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Customer</label>
                    <select
                      value={customerId}
                      disabled={Boolean(existingProblem)}
                      onChange={(e) => {
                        setCustomerId(e.target.value);
                        setAssignmentGroupId("");
                        setAssignedToId("");
                      }}
                      className="w-full p-2.5 text-xs rounded-lg border border-slate-300 focus:outline-hidden focus:ring-2 focus:ring-[#1B45A8] font-medium bg-white disabled:bg-slate-100 disabled:cursor-not-allowed"
                    >
                      <option value="">MSP Internal (All Customers)</option>
                      {customers.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              {/* Initial Investigation Notes */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Initial Investigation Notes
                </label>
                <textarea
                  rows={2}
                  disabled={Boolean(existingProblem)}
                  value={initialInvestigationNotes}
                  onChange={(e) => setInitialInvestigationNotes(e.target.value)}
                  placeholder="Hypotheses, initial error logs, or observed recurrence patterns..."
                  className="w-full p-2.5 text-xs rounded-lg border border-slate-300 focus:outline-hidden focus:ring-2 focus:ring-[#1B45A8] font-medium disabled:bg-slate-100 disabled:cursor-not-allowed"
                />
              </div>

              {/* Attach Initial Evidence / Document / Screenshot (Max 2MB) */}
              <FileUploadAttachment
                selectedFile={attachmentFile}
                onFileSelect={setAttachmentFile}
                maxSizeBytes={2 * 1024 * 1024}
                label="Attach Initial Diagnostic Evidence or Diagram (Max 2MB)"
                disabled={Boolean(existingProblem) || createMutation.isPending}
              />

              {/* Workaround */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Known Workaround (If already discovered)
                </label>
                <textarea
                  rows={2}
                  disabled={Boolean(existingProblem)}
                  value={workaround}
                  onChange={(e) => setWorkaround(e.target.value)}
                  placeholder="Operational steps service desk agents can execute to restore service temporarily..."
                  className="w-full p-2.5 text-xs rounded-lg border border-slate-300 focus:outline-hidden focus:ring-2 focus:ring-[#1B45A8] font-medium disabled:bg-slate-100 disabled:cursor-not-allowed"
                />
              </div>
            </div>
          ) : (
            /* SECTION 2: Problem Ownership & Resolution Mode */
            <div className="space-y-4">
              {/* Context Summary Banner */}
              <div className="flex items-center justify-between p-3 rounded-lg bg-blue-50/70 border border-blue-200 text-xs">
                <div className="flex items-center gap-2 overflow-hidden">
                  <span className="font-bold text-blue-900 shrink-0">Problem:</span>
                  <span className="font-semibold text-slate-900 truncate max-w-[340px]">{title || "Untitled Problem"}</span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <span className="px-2 py-0.5 rounded-lg text-[10px] font-bold bg-white text-blue-900 border border-blue-200">
                    {priority}
                  </span>
                  <span className="px-2 py-0.5 rounded-lg text-[10px] font-medium bg-white text-slate-700 border border-slate-200">
                    {problemType}
                  </span>
                </div>
              </div>

              <div className="border-b border-slate-200 pb-2 flex items-center justify-between">
                <div>
                  <h4 className="text-xs font-black uppercase text-slate-800 tracking-wider flex items-center gap-1.5">
                    <Layers className="w-3.5 h-3.5 text-[#1B45A8]" />
                    <span>Section 2 – Problem Ownership & Execution Mode</span>
                  </h4>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Designate accountable governance, assignment hierarchy, and work orchestration mode.
                  </p>
                </div>
                <span className="text-[11px] font-bold px-2 py-0.5 rounded-lg bg-blue-100 text-[#1B45A8] border border-blue-200">
                  Step 2 of 2
                </span>
              </div>

              {/* Work Mode Selection Cards */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  Investigation Ownership Mode <span className="text-red-500">*</span>
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => setWorkMode("Individual Resolution")}
                    className={`p-3 rounded-lg border text-left transition cursor-pointer flex flex-col justify-between ${
                      workMode === "Individual Resolution"
                        ? "border-[#1B45A8] bg-blue-50/70 ring-1 ring-[#1B45A8]"
                        : "border-slate-200 bg-white hover:border-slate-300"
                    }`}
                  >
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                        <UserCheck className="w-4 h-4 text-[#1B45A8]" />
                        Individual Investigation
                      </span>
                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded-lg bg-blue-100 text-[#1B45A8]">
                        Single Owner
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-600 leading-normal">
                      One Primary Problem Agent conducts end-to-end investigation, logs RCA, suggests workarounds, and verifies fixes directly on this record.
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => setWorkMode("Delegated Resolution")}
                    className={`p-3 rounded-lg border text-left transition cursor-pointer flex flex-col justify-between ${
                      workMode === "Delegated Resolution"
                        ? "border-[#1B45A8] bg-blue-50/70 ring-1 ring-[#1B45A8]"
                        : "border-slate-200 bg-white hover:border-slate-300"
                    }`}
                  >
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                        <Users className="w-4 h-4 text-[#1B45A8]" />
                        Group Investigation
                      </span>
                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded-lg bg-indigo-100 text-indigo-800">
                        Collaborative
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-600 leading-normal">
                      Assignment group collaborates directly on this Problem record via work notes, hypotheses, and evidence with a Primary Problem Coordinator (no subtasks).
                    </p>
                  </button>
                </div>
              </div>

              {/* Problem Manager & Target Date */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1 flex items-center gap-1">
                    <Shield className="w-3.5 h-3.5 text-slate-500" />
                    Problem Manager
                  </label>
                  <select
                    value={problemManagerId}
                    disabled={Boolean(existingProblem)}
                    onChange={(e) => setProblemManagerId(e.target.value)}
                    className="w-full p-2.5 text-xs rounded-lg border border-slate-300 focus:outline-hidden focus:ring-2 focus:ring-[#1B45A8] font-medium bg-white disabled:bg-slate-100"
                  >
                    <option value="">Auto-Assign / Default Problem Manager</option>
                    {problemManagers.map((pm: any) => (
                      <option key={pm.id} value={pm.id}>
                        {pm.full_name || pm.email} ({pm.role})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1 flex items-center gap-1">
                    <Calendar className="w-3.5 h-3.5 text-slate-500" />
                    Target Resolution Date
                  </label>
                  <input
                    type="date"
                    value={targetResolutionDate}
                    onChange={(e) => setTargetResolutionDate(e.target.value)}
                    className="w-full p-2.5 text-xs rounded-lg border border-slate-300 focus:outline-hidden focus:ring-2 focus:ring-[#1B45A8] font-medium bg-white"
                  />
                </div>
              </div>

              {/* Assignment Group & Primary Technical Owner Row */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Assignment Group <span className="text-red-500">*</span>
                  </label>
                  <select
                    required
                    disabled={Boolean(existingProblem)}
                    value={assignmentGroupId}
                    onChange={(e) => {
                      setAssignmentGroupId(e.target.value);
                      setAssignedToId("");
                    }}
                    className="w-full p-2.5 text-xs rounded-lg border border-slate-300 focus:outline-hidden focus:ring-2 focus:ring-[#1B45A8] font-medium bg-white disabled:bg-slate-100 disabled:cursor-not-allowed"
                  >
                    <option value="">Select Problem Assignment Group...</option>
                    {problemGroups.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.name} {g.module_type === "problem" ? "(Problem Team)" : g.module_type === "both" ? "(Shared)" : ""}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Primary Technical Owner <span className="text-red-500">*</span>
                  </label>
                  <select
                    required
                    value={assignedToId}
                    disabled={Boolean(existingProblem) || !assignmentGroupId}
                    onChange={(e) => setAssignedToId(e.target.value)}
                    className="w-full p-2.5 text-xs rounded-lg border border-slate-300 focus:outline-hidden focus:ring-2 focus:ring-[#1B45A8] font-medium bg-white disabled:bg-slate-100 disabled:cursor-not-allowed"
                  >
                    <option value="">
                      {!assignmentGroupId ? "Select Assignment Group first..." : "Select Primary Technical Owner..."}
                    </option>
                    {groupMembers.map((m: any) => {
                      const u = m.user || m;
                      const userId = u.id || m.user_id || m.id;
                      if (!userId) return null;
                      const displayName = u.full_name || m.full_name || u.email || m.email || u.name || m.name || "Agent";
                      const roleStr = u.role || m.member_role ? ` (${u.role || m.member_role})` : "";
                      return (
                        <option key={userId} value={userId}>
                          {displayName}{roleStr}
                        </option>
                      );
                    })}
                  </select>
                </div>
              </div>
            </div>
          )}
        </form>

        {/* Footer */}
        <div className="flex items-center justify-between gap-3 px-6 py-3.5 border-t border-slate-200 bg-slate-50/80 shrink-0">
          <div>
            {existingProblem && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  if (existingProblem.problem_id) {
                    navigate(resolveTenantHref(`/problems/${existingProblem.problem_id}`, user));
                  }
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-[#1B45A8] hover:text-[#153784] hover:bg-blue-50 rounded-lg transition cursor-pointer"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>Open Existing Problem ({existingProblem.problem_number})</span>
              </button>
            )}

            {currentStep === 2 && !existingProblem && (
              <button
                type="button"
                onClick={() => {
                  setErrorMsg(null);
                  setCurrentStep(1);
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-slate-700 hover:text-slate-900 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg transition cursor-pointer shadow-2xs"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Back to Problem Info</span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-bold text-slate-600 hover:text-slate-800 hover:bg-slate-200/60 rounded-lg transition cursor-pointer"
            >
              Cancel
            </button>

            {currentStep === 1 ? (
              <button
                type="button"
                onClick={handleNextStep}
                disabled={Boolean(existingProblem)}
                className="flex items-center gap-1.5 px-4.5 py-2 text-xs font-bold text-white bg-[#1B45A8] hover:bg-[#153784] active:scale-98 rounded-lg shadow-sm transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <span>Next: Ownership & Work Mode</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            ) : (
              <button
                type="button"
                onClick={handleSubmit}
                disabled={createMutation.isPending || Boolean(existingProblem)}
                title={
                  existingProblem
                    ? "Cannot create duplicate problem: this incident is already linked to an existing problem."
                    : undefined
                }
                className={`flex items-center gap-1.5 px-4.5 py-2 text-xs font-bold text-white rounded-lg shadow-sm transition ${
                  existingProblem
                    ? "bg-slate-400 opacity-50 cursor-not-allowed"
                    : "bg-[#1B45A8] hover:bg-[#153784] active:scale-98 cursor-pointer disabled:opacity-50"
                }`}
              >
                {createMutation.isPending ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Creating Problem...</span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="h-4 w-4" />
                    <span>Create Problem</span>
                  </>
                )}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
