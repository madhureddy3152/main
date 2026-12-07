import React, { useState } from "react";
import { X, AlertCircle, FileSearch, CheckCircle2, Loader2, Info, Building2, User, Layers, AlertTriangle } from "lucide-react";
import { useCreateInvestigationRequest, useProvideInvestigationRequestInfo } from "../../hooks/useProblems";
import { useUploadAttachment } from "../../hooks/useIncidents";
import { useAuthStore } from "../../store/authStore";
import { FileUploadAttachment } from "../FileUploadAttachment";

interface RaisePIRModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess?: () => void;
  incident: {
    id: string;
    ticket_number: string;
    title: string;
    description: string;
    category?: string;
    subcategory?: string;
    priority?: string;
    impact?: string;
    urgency?: string;
    customer_id?: string;
    customer_name?: string;
    affected_service?: string;
  };
  existingPIR?: any;
}

export function RaisePIRModal({ isOpen, onClose, onSuccess, incident, existingPIR }: RaisePIRModalProps) {
  const user = useAuthStore((s) => s.user);
  const createMutation = useCreateInvestigationRequest();
  const provideInfoMutation = useProvideInvestigationRequestInfo();
  const uploadAttachmentMutation = useUploadAttachment();

  const isResubmitMode = Boolean(existingPIR && existingPIR.status === "More Information Required");

  // Additional fields required from Incident Agent
  const [reasonForInvestigation, setReasonForInvestigation] = useState(
    isResubmitMode ? "" : (incident.description || "")
  );
  const [supportingEvidence, setSupportingEvidence] = useState("");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!reasonForInvestigation.trim()) {
      setError(
        isResubmitMode
          ? "Please provide the requested clarification or additional information."
          : "Reason for Investigation is mandatory."
      );
      return;
    }

    try {
      setIsUploading(true);
      let finalEvidence = supportingEvidence.trim();

      // If document or image is attached, upload directly to source incident
      if (selectedFile) {
        try {
          await uploadAttachmentMutation.mutateAsync({
            ticketId: incident.id,
            file: selectedFile,
          });
          const fileRef = `[Attached Document/Image: ${selectedFile.name} (${(selectedFile.size / 1024).toFixed(1)} KB)]`;
          finalEvidence = finalEvidence ? `${finalEvidence}\n${fileRef}` : fileRef;
        } catch (uploadErr: any) {
          console.warn("Attachment upload warning:", uploadErr);
          const fileRef = `[Attached File: ${selectedFile.name} (${(selectedFile.size / 1024).toFixed(1)} KB)]`;
          finalEvidence = finalEvidence ? `${finalEvidence}\n${fileRef}` : fileRef;
        }
      }

      if (isResubmitMode && existingPIR) {
        await provideInfoMutation.mutateAsync({
          id: existingPIR.id,
          data: {
            additional_info: reasonForInvestigation.trim(),
            supporting_evidence: finalEvidence || undefined,
          },
        });
        setSuccess(`Information submitted and PIR ${existingPIR.request_number} resubmitted successfully!`);
      } else {
        const res = await createMutation.mutateAsync({
          title: `Investigation Request: ${incident.title}`,
          description: reasonForInvestigation.trim(),
          category: incident.category || "General IT",
          subcategory: incident.subcategory || undefined,
          affected_service: incident.affected_service || undefined,
          impact: incident.impact || "P3 - Moderate",
          urgency: incident.urgency || "P3 - Moderate",
          priority: incident.priority || "P3 - Moderate",
          supporting_evidence: finalEvidence || undefined,
          source_incident_id: incident.id,
          customer_id: incident.customer_id,
          customer_name: incident.customer_name,
        });
        setSuccess(`Problem Investigation Request ${res.request_number} raised successfully (Status: Pending Review)!`);
      }

      if (onSuccess) {
        try {
          onSuccess();
        } catch {
          // ignore
        }
      }

      setTimeout(() => {
        setSuccess(null);
        setSelectedFile(null);
        onClose();
      }, 1500);
    } catch (err: any) {
      const msg = err.response?.data?.detail || "Failed to process investigation request.";
      setError(typeof msg === "string" ? msg : JSON.stringify(msg));
    } finally {
      setIsUploading(false);
    }
  };

  const isSubmitting = createMutation.isPending || provideInfoMutation.isPending || isUploading;

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="relative w-full max-w-2xl bg-white rounded-xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 bg-[#EEF6FD]/60">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-[#0B3D91] text-white flex items-center justify-center shrink-0">
              <FileSearch className="w-5 h-5 text-white" />
            </div>
            <div>
              <h3 className="text-base font-extrabold text-slate-900">
                {isResubmitMode
                  ? `Resubmit Problem Investigation Request (${existingPIR?.request_number})`
                  : "Raise Problem Investigation Request (PIR)"}
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Source Incident <span className="font-mono font-bold text-[#0B3D91]">{incident.ticket_number}</span> &rarr; Problem Management Review Queue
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
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-4 text-xs">
          {error && (
            <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg font-medium text-rose-700 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
              <span>{error}</span>
            </div>
          )}

          {success && (
            <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg font-semibold text-emerald-800 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
              <span>{success}</span>
            </div>
          )}

          {/* Resubmit Mode: Problem Manager Questions Banner */}
          {isResubmitMode && existingPIR?.more_info_notes && (
            <div className="p-3.5 bg-amber-50 border border-amber-300 rounded-lg space-y-1 text-amber-950">
              <div className="flex items-center gap-2 font-bold text-amber-900">
                <AlertTriangle className="w-4 h-4 text-amber-700" />
                <span>Problem Manager Clarification Required:</span>
              </div>
              <p className="pl-6 text-amber-800 font-medium whitespace-pre-wrap">
                {existingPIR.more_info_notes}
              </p>
            </div>
          )}

          {/* Auto-Populated Incident Information (Read-Only) */}
          <div className="bg-slate-50 rounded-lg border border-slate-200 p-3.5 space-y-2.5">
            <div className="flex items-center justify-between border-b border-slate-200 pb-2">
              <span className="font-extrabold text-slate-800 text-[11.5px] uppercase tracking-wider flex items-center gap-1.5">
                <Info className="w-3.5 h-3.5 text-[#1F6FEB]" />
                Auto-Populated Incident Reference
              </span>
              <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-white text-slate-700 border border-slate-300">
                PIR ID: System Generated
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-[11.5px]">
              <div>
                <p className="text-slate-400 font-bold uppercase text-[10px]">Source Incident</p>
                <p className="font-mono font-bold text-[#0B3D91] mt-0.5">{incident.ticket_number}</p>
              </div>
              <div>
                <p className="text-slate-400 font-bold uppercase text-[10px]">Customer / Tenant</p>
                <p className="font-semibold text-slate-800 mt-0.5 truncate">{incident.customer_name || "MSP Internal"}</p>
              </div>
              <div>
                <p className="text-slate-400 font-bold uppercase text-[10px]">Requesting Agent</p>
                <p className="font-semibold text-slate-800 mt-0.5 truncate">{user?.full_name || user?.email || "Incident Agent"}</p>
              </div>
              <div>
                <p className="text-slate-400 font-bold uppercase text-[10px]">Priority</p>
                <p className="font-bold text-slate-800 mt-0.5">{incident.priority || "P3 - Moderate"}</p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1 border-t border-slate-200/60 text-[11.5px]">
              <div>
                <p className="text-slate-400 font-bold uppercase text-[10px]">Incident Title</p>
                <p className="font-semibold text-slate-800 mt-0.5 truncate">{incident.title}</p>
              </div>
              <div>
                <p className="text-slate-400 font-bold uppercase text-[10px]">Category / Affected CI</p>
                <p className="font-semibold text-slate-800 mt-0.5 truncate">
                  {incident.category || "General"} {incident.affected_service ? `• ${incident.affected_service}` : ""}
                </p>
              </div>
            </div>
          </div>

          {/* Mandatory Field: Reason for Investigation */}
          <div>
            <label className="block text-xs font-bold text-slate-800 mb-1">
              {isResubmitMode ? "Clarification & Additional Information" : "Reason for Investigation"} <span className="text-rose-600">*</span>
            </label>
            <textarea
              rows={4}
              required
              value={reasonForInvestigation}
              onChange={(e) => setReasonForInvestigation(e.target.value)}
              className="w-full text-xs p-3 border border-slate-300 rounded-lg focus:ring-1 focus:ring-[#0B3D91] focus:border-[#0B3D91] text-slate-900 font-medium"
              placeholder={
                isResubmitMode
                  ? "Provide answers to the manager's questions, troubleshooting findings, or clarification..."
                  : "Detail why formal problem investigation is requested (e.g. recurring incident pattern, significant business/service impact, or unknown root cause requiring dedicated engineering diagnosis)..."
              }
            />
          </div>

          {/* Optional Field: Supporting Evidence */}
          <div>
            <label className="block text-xs font-bold text-slate-800 mb-1">
              Supporting Evidence / Error Messages (Optional)
            </label>
            <textarea
              rows={2}
              value={supportingEvidence}
              onChange={(e) => setSupportingEvidence(e.target.value)}
              className="w-full text-xs p-2.5 border border-slate-300 rounded-lg font-mono text-[11px] text-slate-800"
              placeholder="Paste relevant error codes, stack traces, diagnostic outputs, or APM monitoring logs..."
            />
          </div>

          {/* Attachment Component (Max Limit 2MB) */}
          <FileUploadAttachment
            selectedFile={selectedFile}
            onFileSelect={setSelectedFile}
            maxSizeBytes={2 * 1024 * 1024}
            label="Supporting Evidence Attachment (Logs / Screenshots / Diagnostic Traces, Max 2MB)"
            disabled={isSubmitting}
          />

          {/* Footer Actions */}
          <div className="flex items-center justify-end gap-2.5 pt-4 border-t border-slate-200">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100 rounded-lg transition cursor-pointer disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="px-4 py-2 text-xs font-bold text-white bg-[#0B3D91] hover:bg-[#082a66] rounded-lg transition shadow-xs cursor-pointer flex items-center gap-1.5 disabled:opacity-50"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Submitting...</span>
                </>
              ) : (
                <span>
                  {isResubmitMode ? "Resubmit PIR to Problem Manager" : "Submit Problem Investigation Request"}
                </span>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
