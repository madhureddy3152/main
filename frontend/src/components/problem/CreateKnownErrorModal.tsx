import React, { useState, useEffect, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import {
  X, BookOpen, AlertCircle, CheckCircle2, Loader2,
  AlertTriangle, Wrench, Shield, Check
} from "lucide-react";
import { useCreateKnownError, useProblems, type Problem } from "../../hooks/useProblems";
import { useAuthStore } from "../../store/authStore";
import { resolveTenantHref } from "../../utils/tenantUtils";

interface CreateKnownErrorModalProps {
  isOpen: boolean;
  onClose: () => void;
  problem?: Problem | null;
}

export function CreateKnownErrorModal({
  isOpen,
  onClose,
  problem,
}: CreateKnownErrorModalProps) {
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const createMutation = useCreateKnownError();
  const { data: problemsData } = useProblems({ page: 1, size: 200 });
  const allProblems = useMemo(() => {
    if (Array.isArray(problemsData)) return problemsData;
    return problemsData?.items || [];
  }, [problemsData]);

  // If no problem provided, track selected problem from dropdown
  const [selectedProblemId, setSelectedProblemId] = useState<string>("");

  const eligibleProblems = useMemo(() => {
    return allProblems.filter((p) =>
      Boolean(p.root_cause?.trim() || p.rca_status === "Approved")
    );
  }, [allProblems]);

  const activeProblem = useMemo(() => {
    if (problem) return problem;
    return allProblems.find((p) => p.id === selectedProblemId) || null;
  }, [problem, allProblems, selectedProblemId]);

  // Form states pre-populated from problem
  const [title, setTitle] = useState("");
  const [symptoms, setSymptoms] = useState("");
  const [errorMessages, setErrorMessages] = useState("");
  const [rootCause, setRootCause] = useState("");
  const [technicalDiagnosis, setTechnicalDiagnosis] = useState("");
  const [evidenceReferences, setEvidenceReferences] = useState("");
  const [category, setCategory] = useState("");
  const [subcategory, setSubcategory] = useState("");
  const [affectedService, setAffectedService] = useState("");
  const [configurationItem, setConfigurationItem] = useState("");
  const [priority, setPriority] = useState("P3 - Moderate");

  // Workaround
  const [workaroundAvailable, setWorkaroundAvailable] = useState(false);
  const [workaroundStatus, setWorkaroundStatus] = useState("Approved");
  const [workaroundInstructions, setWorkaroundInstructions] = useState("");
  const [workaroundPrerequisites, setWorkaroundPrerequisites] = useState("");
  const [workaroundRisks, setWorkaroundRisks] = useState("");
  const [workaroundVerification, setWorkaroundVerification] = useState("");

  // Permanent Fix
  const [permanentFixDesc, setPermanentFixDesc] = useState("");
  const [fixStatus, setFixStatus] = useState("Not Started");
  const [targetDate, setTargetDate] = useState("");

  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Re-sync when activeProblem changes
  useEffect(() => {
    if (activeProblem) {
      setTitle(activeProblem.title || "");
      setSymptoms(activeProblem.description || activeProblem.suspected_cause || "");
      setRootCause(activeProblem.root_cause || "");
      setTechnicalDiagnosis(activeProblem.investigation_findings || "");
      setEvidenceReferences(activeProblem.evidence_references || "");
      setCategory(activeProblem.category || "");
      setSubcategory(activeProblem.subcategory || "");
      setAffectedService(activeProblem.affected_service || "");
      setConfigurationItem(activeProblem.configuration_item || "");
      setPriority(activeProblem.priority || "P3 - Moderate");
      setWorkaroundAvailable(Boolean(activeProblem.workaround || activeProblem.workaround_instructions));
      setWorkaroundStatus(activeProblem.workaround_status || "Approved");
      setWorkaroundInstructions(activeProblem.workaround_instructions || activeProblem.workaround || "");
      setPermanentFixDesc(activeProblem.permanent_fix_description || activeProblem.permanent_resolution || "");
      setFixStatus(activeProblem.fix_status || "Not Started");
    }
  }, [activeProblem]);

  if (!isOpen) return null;

  // Validation checks
  const hasRootCause = Boolean((rootCause || activeProblem?.root_cause)?.trim());
  const hasEvidence = Boolean(
    (evidenceReferences || activeProblem?.evidence_references || technicalDiagnosis || activeProblem?.investigation_findings)?.trim()
  );

  const canSubmit = Boolean(activeProblem) && hasRootCause && hasEvidence && Boolean(title.trim());

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!activeProblem) {
      setError("Please select a problem with diagnosed root cause.");
      return;
    }

    if (!canSubmit) {
      setError("Please satisfy all KEDB publication requirements before publishing.");
      return;
    }

    try {
      const res = await createMutation.mutateAsync({
        problemId: activeProblem.id,
        data: {
          title: title.trim(),
          symptoms: symptoms.trim() || undefined,
          error_messages: errorMessages.trim() || undefined,
          root_cause: rootCause.trim(),
          technical_diagnosis: technicalDiagnosis.trim() || undefined,
          evidence_references: evidenceReferences.trim() || undefined,
          category: category || undefined,
          subcategory: subcategory || undefined,
          affected_service: affectedService || undefined,
          configuration_item: configurationItem || undefined,
          priority: priority || undefined,
          workaround_status: workaroundAvailable ? workaroundStatus : "None",
          workaround_instructions: workaroundAvailable ? workaroundInstructions.trim() || undefined : undefined,
          workaround_prerequisites: workaroundAvailable ? workaroundPrerequisites.trim() || undefined : undefined,
          workaround_risks: workaroundAvailable ? workaroundRisks.trim() || undefined : undefined,
          workaround_verification_steps: workaroundAvailable ? workaroundVerification.trim() || undefined : undefined,
          permanent_fix_description: permanentFixDesc.trim() || undefined,
          fix_status: fixStatus,
          target_date: targetDate ? new Date(targetDate).toISOString() : undefined,
        },
      });

      setSuccess(`Known Error published successfully (${res.kedb_number || "KEDB"})!`);
      setTimeout(() => {
        setSuccess(null);
        onClose();
        if (res.id) {
          navigate(resolveTenantHref(`/problems/known-errors/${res.id}`, user));
        }
      }, 1500);
    } catch (err: any) {
      const msg = err.response?.data?.detail || "Failed to publish Known Error.";
      setError(typeof msg === "string" ? msg : JSON.stringify(msg));
    }
  };

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="relative w-full max-w-3xl bg-white rounded-xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#E2E8F0] bg-[#F8FAFC]">
          <div className="flex items-center gap-2.5">
            <div className="p-2 bg-[#EBF2FF] text-[#0B3D91] rounded-lg shrink-0">
              <BookOpen className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-black text-[#111827]">
                Publish as Known Error (KEDB)
              </h3>
              <p className="text-xs text-[#64748B]">
                {activeProblem ? (
                  <>
                    Publish diagnosed Problem <span className="font-mono font-bold text-[#0B3D91]">{activeProblem.problem_number}</span> to the central Known Error Database.
                  </>
                ) : (
                  "Publish a diagnosed Problem to the central Known Error Database."
                )}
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

        {/* Validation Checklist Banner */}
        <div className="px-6 py-3 bg-[#F1F5F9] border-b border-[#E2E8F0] text-xs">
          <span className="font-bold text-[#111827] block mb-1.5">KEDB Publication Readiness:</span>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div className={`flex items-center gap-1.5 ${hasRootCause ? "text-emerald-700 font-bold" : "text-red-700 font-medium"}`}>
              {hasRootCause ? <Check className="w-4 h-4 shrink-0 text-emerald-600" /> : <X className="w-4 h-4 shrink-0 text-red-600" />}
              <span>Root Cause Documented</span>
            </div>
            <div className={`flex items-center gap-1.5 ${hasEvidence ? "text-emerald-700 font-bold" : "text-red-700 font-medium"}`}>
              {hasEvidence ? <Check className="w-4 h-4 shrink-0 text-emerald-600" /> : <X className="w-4 h-4 shrink-0 text-red-600" />}
              <span>Technical Evidence Present</span>
            </div>
          </div>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-4">
          {error && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs font-medium text-red-700 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 text-red-600" />
              <span>{error}</span>
            </div>
          )}

          {success && (
            <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs font-bold text-emerald-800 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
              <span>{success}</span>
            </div>
          )}

          {/* Section 0: Problem Selection (if opened globally) */}
          {!problem && (
            <div className="bg-[#EBF2FF] p-4 rounded-xl border border-[#BFDBFE] space-y-2">
              <label className="block text-xs font-bold text-[#0B3D91]">
                Select Source Problem with Diagnosed Root Cause *
              </label>
              <select
                value={selectedProblemId}
                onChange={(e) => setSelectedProblemId(e.target.value)}
                className="w-full text-xs p-2.5 bg-white border border-[#CBD5E1] rounded-lg font-medium text-[#111827] focus:ring-2 focus:ring-[#0B3D91] focus:outline-none"
              >
                <option value="">-- Choose a Problem --</option>
                {eligibleProblems.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.problem_number} - {p.title} (RCA: {p.rca_status || "Pending"})
                  </option>
                ))}
              </select>
              <p className="text-[11px] text-[#64748B]">
                Selecting a problem pre-populates the root cause, symptoms, evidence, and workaround instructions.
              </p>
            </div>
          )}

          {/* Section 1: Title & Reference */}
          <div className="space-y-3">
            <h4 className="text-xs font-bold text-[#111827] uppercase tracking-wider border-b border-[#E2E8F0] pb-1">
              1. Title & Classification
            </h4>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Known Error Title *
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                required
                className="w-full text-xs px-3 py-2 border border-[#E2E8F0] rounded-lg bg-white font-medium text-slate-900 focus:ring-2 focus:ring-[#1F6FEB] focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Category</label>
                <input
                  type="text"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="w-full text-xs px-3 py-1.5 border border-[#E2E8F0] rounded-lg bg-white"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Subcategory</label>
                <input
                  type="text"
                  value={subcategory}
                  onChange={(e) => setSubcategory(e.target.value)}
                  className="w-full text-xs px-3 py-1.5 border border-[#E2E8F0] rounded-lg bg-white"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Affected Service</label>
                <input
                  type="text"
                  value={affectedService}
                  onChange={(e) => setAffectedService(e.target.value)}
                  className="w-full text-xs px-3 py-1.5 border border-[#E2E8F0] rounded-lg bg-white"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Configuration Item</label>
                <input
                  type="text"
                  value={configurationItem}
                  onChange={(e) => setConfigurationItem(e.target.value)}
                  className="w-full text-xs px-3 py-1.5 border border-[#E2E8F0] rounded-lg bg-white"
                />
              </div>
            </div>
          </div>

          {/* Section 2: Symptoms & Diagnosis */}
          <div className="space-y-3 pt-2">
            <h4 className="text-xs font-bold text-[#111827] uppercase tracking-wider border-b border-[#E2E8F0] pb-1">
              2. Symptoms, Error Messages & Root Cause
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Symptoms</label>
                <textarea
                  rows={2}
                  value={symptoms}
                  onChange={(e) => setSymptoms(e.target.value)}
                  className="w-full text-xs p-2.5 border border-[#E2E8F0] rounded-lg resize-none"
                  placeholder="Observable symptoms experienced by users or systems..."
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Error Messages</label>
                <textarea
                  rows={2}
                  value={errorMessages}
                  onChange={(e) => setErrorMessages(e.target.value)}
                  className="w-full text-xs p-2.5 border border-[#E2E8F0] rounded-lg font-mono text-[11px] resize-none"
                  placeholder="Exact stack traces, HTTP status codes or error messages..."
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Confirmed Root Cause *
              </label>
              <textarea
                rows={2}
                value={rootCause}
                onChange={(e) => setRootCause(e.target.value)}
                required
                className="w-full text-xs p-2.5 border border-[#E2E8F0] rounded-lg font-medium resize-none bg-slate-50"
                placeholder="Confirmed technical root cause diagnosed during RCA..."
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Technical Diagnosis</label>
                <textarea
                  rows={2}
                  value={technicalDiagnosis}
                  onChange={(e) => setTechnicalDiagnosis(e.target.value)}
                  className="w-full text-xs p-2.5 border border-[#E2E8F0] rounded-lg resize-none"
                  placeholder="Technical findings from logs, metrics, code review..."
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Evidence References</label>
                <textarea
                  rows={2}
                  value={evidenceReferences}
                  onChange={(e) => setEvidenceReferences(e.target.value)}
                  className="w-full text-xs p-2.5 border border-[#E2E8F0] rounded-lg resize-none"
                  placeholder="Log IDs, ticket links, monitoring dashboard links..."
                />
              </div>
            </div>
          </div>

          {/* Section 3: Workaround Governance */}
          <div className="space-y-3 pt-2">
            <h4 className="text-xs font-bold text-[#111827] uppercase tracking-wider border-b border-[#E2E8F0] pb-1">
              3. Service Desk Workaround Governance
            </h4>
            <div className="flex items-center gap-6">
              <label className="flex items-center gap-2 cursor-pointer font-bold text-xs text-slate-800">
                <input
                  type="checkbox"
                  checked={workaroundAvailable}
                  onChange={(e) => setWorkaroundAvailable(e.target.checked)}
                  className="rounded text-[#0B3D91]"
                />
                <span>Operational Workaround Available</span>
              </label>

              {workaroundAvailable && (
                <div className="flex items-center gap-2 text-xs">
                  <span className="font-bold text-slate-700">Workaround Status:</span>
                  <select
                    value={workaroundStatus}
                    onChange={(e) => setWorkaroundStatus(e.target.value)}
                    className="p-1.5 rounded border border-[#E2E8F0] text-xs font-bold"
                  >
                    <option value="Approved">Approved (Operational)</option>
                    <option value="Pending Approval">Pending Approval</option>
                    <option value="Draft">Draft</option>
                  </select>
                </div>
              )}
            </div>

            {workaroundAvailable && (
              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-bold text-emerald-800 mb-1">
                    Step-by-Step Workaround Instructions
                  </label>
                  <textarea
                    rows={3}
                    value={workaroundInstructions}
                    onChange={(e) => setWorkaroundInstructions(e.target.value)}
                    placeholder="Step-by-step instructions for Incident Agents to restore service..."
                    className="w-full p-2.5 rounded-lg border border-emerald-300 font-mono text-[11px] bg-emerald-50/40"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">Prerequisites</label>
                    <input
                      type="text"
                      value={workaroundPrerequisites}
                      onChange={(e) => setWorkaroundPrerequisites(e.target.value)}
                      placeholder="e.g. Sudo access, maintenance window..."
                      className="w-full text-xs px-2.5 py-1.5 border border-[#E2E8F0] rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">Risks</label>
                    <input
                      type="text"
                      value={workaroundRisks}
                      onChange={(e) => setWorkaroundRisks(e.target.value)}
                      placeholder="e.g. Cache cleared, momentary restart..."
                      className="w-full text-xs px-2.5 py-1.5 border border-[#E2E8F0] rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">Verification Steps</label>
                    <input
                      type="text"
                      value={workaroundVerification}
                      onChange={(e) => setWorkaroundVerification(e.target.value)}
                      placeholder="e.g. Check /health endpoint..."
                      className="w-full text-xs px-2.5 py-1.5 border border-[#E2E8F0] rounded-lg"
                    />
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Section 4: Permanent Fix Details */}
          <div className="space-y-3 pt-2">
            <h4 className="text-xs font-bold text-[#111827] uppercase tracking-wider border-b border-[#E2E8F0] pb-1">
              4. Permanent Fix Lifecycle
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Permanent Fix Description</label>
                <textarea
                  rows={2}
                  value={permanentFixDesc}
                  onChange={(e) => setPermanentFixDesc(e.target.value)}
                  placeholder="Engineering code change, hardware replacement or schema fix..."
                  className="w-full text-xs p-2.5 border border-[#E2E8F0] rounded-lg resize-none"
                />
              </div>
              <div className="space-y-2">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Fix Status</label>
                  <select
                    value={fixStatus}
                    onChange={(e) => setFixStatus(e.target.value)}
                    className="w-full text-xs p-2 border border-[#E2E8F0] rounded-lg font-medium"
                  >
                    <option value="Not Started">Not Started</option>
                    <option value="Planned">Planned</option>
                    <option value="In Progress">In Progress</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Target Date</label>
                  <input
                    type="date"
                    value={targetDate}
                    onChange={(e) => setTargetDate(e.target.value)}
                    className="w-full text-xs px-3 py-1.5 border border-[#E2E8F0] rounded-lg"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Action buttons */}
          <div className="flex items-center justify-between pt-4 border-t border-[#E2E8F0]">
            <span className="text-[11px] text-[#64748B]">
              A unique KEDB identifier (e.g. KEDB000001) will be generated.
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-lg cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={!canSubmit || createMutation.isPending}
                className="px-5 py-2 text-xs font-bold text-white bg-[#0B3D91] hover:bg-[#1F6FEB] rounded-lg shadow-2xs disabled:opacity-50 cursor-pointer flex items-center gap-1.5"
              >
                {createMutation.isPending ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Publishing...</span>
                  </>
                ) : (
                  <>
                    <BookOpen className="w-3.5 h-3.5" />
                    <span>Confirm & Publish KEDB</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}

export default CreateKnownErrorModal;

