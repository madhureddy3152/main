import React, { useState } from "react";
import { X, CheckCircle2, ShieldCheck, AlertCircle, Loader2 } from "lucide-react";
import { useVerifyProblem } from "../../hooks/useProblems";

interface VerifyProblemModalProps {
  isOpen: boolean;
  onClose: () => void;
  problemId: string;
  problemNumber: string;
  parentNumber?: string;
  onSuccess?: () => void;
}

export function VerifyProblemModal({
  isOpen,
  onClose,
  problemId,
  problemNumber,
  parentNumber,
  onSuccess,
}: VerifyProblemModalProps) {
  const [verificationStatus, setVerificationStatus] = useState<"Verified" | "Failed">("Verified");
  const [verificationNotes, setVerificationNotes] = useState("");
  const [resolutionCode, setResolutionCode] = useState("Customer Environment Verified");
  const [resolveLinkedIncidents, setResolveLinkedIncidents] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const verifyMutation = useVerifyProblem();

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const cleanNotes = verificationNotes.trim();
    if (!cleanNotes) {
      setErrorMsg("Verification notes describing the test or environment results are mandatory.");
      return;
    }

    try {
      await verifyMutation.mutateAsync({
        problemId,
        data: {
          verification_status: verificationStatus,
          verification_notes: cleanNotes,
          resolution_code: resolutionCode,
          resolve_linked_incidents: resolveLinkedIncidents,
        },
      });
      if (onSuccess) {
        onSuccess();
      }
      onClose();
    } catch (err: any) {
      const msg = err.response?.data?.detail || err.message || "Failed to submit verification.";
      setErrorMsg(typeof msg === "string" ? msg : JSON.stringify(msg));
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-150">
      <div className="bg-white rounded-lg shadow-2xl border border-slate-200 w-full max-w-lg overflow-hidden animate-in zoom-in-95 duration-150">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 bg-slate-50/80">
          <div>
            <h3 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-[#1B45A8]" /> Verify Parent Fix in Local Environment
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Confirm whether the resolution of Parent {parentNumber || "Problem"} resolves this child problem ({problemNumber}).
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

        {/* Form */}
        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {errorMsg && (
            <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-2">
              Verification Outcome <span className="text-rose-500">*</span>
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label
                className={`flex items-start gap-2.5 p-3 rounded-lg border cursor-pointer transition ${
                  verificationStatus === "Verified"
                    ? "bg-emerald-50/80 border-emerald-400 ring-2 ring-emerald-500/20"
                    : "border-slate-200 hover:bg-slate-50"
                }`}
              >
                <input
                  type="radio"
                  name="verStatus"
                  value="Verified"
                  checked={verificationStatus === "Verified"}
                  onChange={() => setVerificationStatus("Verified")}
                  className="mt-0.5 text-emerald-600 focus:ring-emerald-500"
                />
                <div>
                  <span className="text-xs font-extrabold text-emerald-900 block">Verified (Fix Works)</span>
                  <span className="text-[11px] text-emerald-700 block mt-0.5">
                    Parent fix is confirmed effective. This problem will be resolved.
                  </span>
                </div>
              </label>

              <label
                className={`flex items-start gap-2.5 p-3 rounded-lg border cursor-pointer transition ${
                  verificationStatus === "Failed"
                    ? "bg-rose-50/80 border-rose-400 ring-2 ring-rose-500/20"
                    : "border-slate-200 hover:bg-slate-50"
                }`}
              >
                <input
                  type="radio"
                  name="verStatus"
                  value="Failed"
                  checked={verificationStatus === "Failed"}
                  onChange={() => setVerificationStatus("Failed")}
                  className="mt-0.5 text-rose-600 focus:ring-rose-500"
                />
                <div>
                  <span className="text-xs font-extrabold text-rose-900 block">Failed (Issue Persists)</span>
                  <span className="text-[11px] text-rose-700 block mt-0.5">
                    Parent fix did not resolve the problem in this customer environment.
                  </span>
                </div>
              </label>
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              Environment Verification Notes <span className="text-rose-500">*</span>
            </label>
            <textarea
              required
              rows={4}
              value={verificationNotes}
              onChange={(e) => setVerificationNotes(e.target.value)}
              placeholder="Document the local tests performed, logs checked, and proof that the issue is or is not resolved..."
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1B45A8]"
            />
          </div>

          {verificationStatus === "Verified" && (
            <>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Resolution Code</label>
                <select
                  value={resolutionCode}
                  onChange={(e) => setResolutionCode(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1B45A8]"
                >
                  <option value="Customer Environment Verified">Customer Environment Verified</option>
                  <option value="Solved Permanently">Solved Permanently</option>
                  <option value="Patch/Upgrade Released">Patch/Upgrade Released</option>
                  <option value="Configuration Change">Configuration Change</option>
                </select>
              </div>

              <div className="flex items-center gap-2 p-3 bg-slate-50 rounded-lg border border-slate-200">
                <input
                  type="checkbox"
                  id="verResolveIncidents"
                  checked={resolveLinkedIncidents}
                  onChange={(e) => setResolveLinkedIncidents(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-[#1B45A8] focus:ring-[#1B45A8] cursor-pointer"
                />
                <label htmlFor="verResolveIncidents" className="text-xs font-bold text-slate-800 cursor-pointer select-none">
                  Also resolve all linked active incidents for this child problem
                </label>
              </div>
            </>
          )}

          {/* Footer Actions */}
          <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-lg cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={verifyMutation.isPending}
              className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white rounded-lg shadow-2xs transition cursor-pointer disabled:opacity-50 ${
                verificationStatus === "Verified"
                  ? "bg-emerald-600 hover:bg-emerald-700"
                  : "bg-rose-600 hover:bg-rose-700"
              }`}
            >
              {verifyMutation.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>{verifyMutation.isPending ? "Submitting..." : `Submit as ${verificationStatus}`}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

