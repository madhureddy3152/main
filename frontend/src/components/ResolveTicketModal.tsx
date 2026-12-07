import { Fragment, useState, useEffect, useRef } from "react";
import { Dialog, Transition } from "@headlessui/react";
import { X, CheckCircle2, AlertCircle } from "lucide-react";
import { useResolveTicket } from "../hooks/useIncidents";

interface ResolveTicketModalProps {
  isOpen: boolean;
  onClose: () => void;
  ticketId: string;
  ticketNumber: string;
  title: string;
  createdAt?: string;
  resolutionSlaStart?: string;
}

const RESOLUTION_CODES = [
  "Solved - Permanently",
  "Solved - Workaround",
  "Not Reproducible",
  "Duplicate",
  "Cancelled"
];

export function ResolveTicketModal({
  isOpen,
  onClose,
  ticketId,
  ticketNumber,
  title,
  createdAt,
  resolutionSlaStart,
}: ResolveTicketModalProps) {
  const resolveTicket = useResolveTicket();

  const [summary, setSummary] = useState("");
  const [summaryError, setSummaryError] = useState("");
  const [code, setCode] = useState("Solved - Permanently");
  const [rootCause, setRootCause] = useState("");
  const [rootCauseError, setRootCauseError] = useState("");
  const [notes, setNotes] = useState("");

  const summaryRef = useRef<HTMLTextAreaElement>(null);
  const rootCauseRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isOpen) {
      setSummary("");
      setSummaryError("");
      setCode("Solved - Permanently");
      setRootCause("");
      setRootCauseError("");
      setNotes("");
    }
  }, [isOpen]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    let hasError = false;

    if (!summary.trim()) {
      setSummaryError("Resolution Summary is required.");
      summaryRef.current?.focus();
      hasError = true;
    } else {
      setSummaryError("");
    }

    if (!rootCause.trim()) {
      setRootCauseError("Root Cause is mandatory.");
      if (!hasError) rootCauseRef.current?.focus();
      hasError = true;
    } else {
      setRootCauseError("");
    }

    if (hasError) return;

    resolveTicket.mutate(
      {
        ticketId,
        resolution_summary: summary.trim(),
        resolution_code: code,
        time_spent: 0,
        root_cause: rootCause.trim(),
        resolution_notes: notes
      },
      {
        onSuccess: () => {
          onClose();
        },
      }
    );
  };

  return (
    <Transition.Root show={isOpen} as={Fragment}>
      <Dialog as="div" className="relative z-50" onClose={onClose}>
        <Transition.Child
          as={Fragment}
          enter="ease-out duration-300"
          enterFrom="opacity-0"
          enterTo="opacity-100"
          leave="ease-in duration-200"
          leaveFrom="opacity-100"
          leaveTo="opacity-0"
        >
          <div className="fixed inset-0 bg-gray-900/60 backdrop-blur-sm transition-opacity" />
        </Transition.Child>

        <div className="fixed inset-0 z-10 overflow-y-auto">
          <div className="flex min-h-full items-center justify-center p-4 text-center sm:p-6">
            <Transition.Child
              as={Fragment}
              enter="ease-out duration-300"
              enterFrom="opacity-0 scale-95 translate-y-4 sm:translate-y-0"
              enterTo="opacity-100 scale-100 translate-y-0"
              leave="ease-in duration-200"
              leaveFrom="opacity-100 scale-100 translate-y-0"
              leaveTo="opacity-0 scale-95 translate-y-4 sm:translate-y-0"
            >
              <Dialog.Panel className="relative transform overflow-hidden rounded-lg bg-white text-left shadow-2xl transition-all sm:my-8 w-full sm:max-w-lg max-w-[calc(100vw-2rem)] border border-slate-200">
                <div className="flex items-center justify-between border-b border-gray-100 px-6 py-4 bg-green-50/50">
                  <div className="flex items-center gap-3 min-w-0 flex-1 mr-2">
                    <div className="shrink-0 text-green-700">
                      <CheckCircle2 className="h-5 w-5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <Dialog.Title className="text-[15px] font-bold text-gray-900">
                        Resolve Incident
                      </Dialog.Title>
                      <p className="text-[13px] text-green-700 font-semibold break-words [overflow-wrap:anywhere] max-h-20 overflow-y-auto" title={`${ticketNumber}: ${title}`}>
                        {ticketNumber}: {title}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="rounded-lg p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-600 transition shrink-0 cursor-pointer"
                    onClick={onClose}
                  >
                    <X className="h-5 w-5" />
                  </button>
                </div>

                <form noValidate onSubmit={handleSubmit} className="p-6 space-y-4">
                  <div>
                    <label className="block text-[13px] font-bold uppercase tracking-wider text-gray-600 mb-1">
                      Resolution Code <span className="text-red-500">*</span>
                    </label>
                    <select
                      value={code}
                      onChange={(e) => setCode(e.target.value)}
                      className="block w-full rounded-lg border border-gray-300 px-3 py-2.5 text-[13px] text-gray-900 shadow-sm focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20"
                    >
                      {RESOLUTION_CODES.map(c => (
                        <option key={c} value={c}>{c}</option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <div className="flex justify-between items-center mb-1">
                      <label className="block text-[13px] font-bold uppercase tracking-wider text-gray-600">
                        Resolution Summary <span className="text-red-500">*</span>
                      </label>
                      <span className="text-[11px] font-semibold text-slate-400">{summary.length}/200</span>
                    </div>
                    <textarea
                      ref={summaryRef}
                      rows={3}
                      maxLength={200}
                      placeholder="Briefly state how the incident was resolved (max 200 chars)..."
                      value={summary}
                      onChange={(e) => {
                        setSummary(e.target.value.slice(0, 200));
                        if (summaryError && e.target.value.trim()) setSummaryError("");
                      }}
                      className={`block w-full rounded-lg border px-4 py-2 text-[13px] text-gray-900 shadow-sm focus:ring-2 break-words transition-colors ${
                        summaryError
                          ? "border-red-500 bg-red-50 focus:border-red-500 focus:ring-red-500/20"
                          : "border-gray-300 focus:border-brand-500 focus:ring-brand-500/20"
                      }`}
                    />
                    {summaryError && (
                      <p className="mt-1 text-[11px] font-bold text-red-600 flex items-center gap-1 animate-fade-in">
                        <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                        {summaryError}
                      </p>
                    )}
                  </div>

                  <div>
                    <div className="flex justify-between items-center mb-1">
                      <label className="block text-[13px] font-bold uppercase tracking-wider text-gray-600">
                        Root Cause <span className="text-red-500">*</span>
                      </label>
                      <span className="text-[11px] font-semibold text-slate-400">{rootCause.length}/100</span>
                    </div>
                    <input
                      ref={rootCauseRef}
                      type="text"
                      maxLength={100}
                      placeholder="e.g. Memory leak, DNS misconfiguration (max 100 chars)"
                      value={rootCause}
                      onChange={(e) => {
                        setRootCause(e.target.value.slice(0, 100));
                        if (rootCauseError && e.target.value.trim()) setRootCauseError("");
                      }}
                      className={`block w-full rounded-lg border px-3.5 py-2 text-[13px] text-gray-900 shadow-sm focus:ring-2 bg-white break-words transition-colors ${
                        rootCauseError
                          ? "border-red-500 bg-red-50 focus:border-red-500 focus:ring-red-500/20"
                          : "border-gray-300 focus:border-brand-500 focus:ring-brand-500/20"
                      }`}
                    />
                    {rootCauseError && (
                      <p className="mt-1 text-[11px] font-bold text-red-600 flex items-center gap-1 animate-fade-in">
                        <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                        {rootCauseError}
                      </p>
                    )}
                  </div>



                  <div className="pt-4 flex items-center justify-end gap-3 border-t border-gray-100">
                    <button
                      type="button"
                      className="rounded-lg border border-gray-300 bg-white px-4 py-2.5 text-[13px] font-semibold text-gray-700 shadow-sm hover:bg-[#1B45A8] hover:text-white hover:border-[#1B45A8] active:bg-[#1B45A8] active:text-white focus:bg-[#1B45A8] focus:text-white transition cursor-pointer"
                      onClick={onClose}
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={resolveTicket.isPending}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-green-600 px-5 py-2.5 text-[13px] font-semibold text-white shadow-sm hover:bg-green-500 disabled:opacity-50 transition cursor-pointer"
                    >
                      <CheckCircle2 className="h-4 w-4" />
                      {resolveTicket.isPending ? "Resolving..." : "Confirm Resolution"}
                    </button>
                  </div>
                </form>
              </Dialog.Panel>
            </Transition.Child>
          </div>
        </div>
      </Dialog>
    </Transition.Root>
  );
}
