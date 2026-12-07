import { Fragment, useState, useRef } from "react";
import { Dialog, Transition } from "@headlessui/react";
import { X, ArrowUpRight, AlertTriangle, AlertCircle } from "lucide-react";
import { useEscalateTicket } from "../hooks/useQueues";

interface EscalateModalProps {
  isOpen: boolean;
  onClose: () => void;
  ticketId: string;
  ticketNumber: string;
  currentTitle: string;
}

export function EscalateModal({
  isOpen,
  onClose,
  ticketId,
  ticketNumber,
  currentTitle,
}: EscalateModalProps) {
  const escalateTicket = useEscalateTicket();
  const [escalationReason, setEscalationReason] = useState("");
  const [touched, setTouched] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const reasonRef = useRef<HTMLTextAreaElement>(null);

  const isInvalid = (touched || error) && (!escalationReason.trim() || escalationReason.trim().length < 5);

  const handleEscalate = (e: React.FormEvent) => {
    e.preventDefault();
    setTouched(true);
    if (!escalationReason.trim() || escalationReason.trim().length < 5) {
      setError("Please provide a valid reason for escalation (minimum 5 characters).");
      reasonRef.current?.focus();
      return;
    }

    setError(null);
    escalateTicket.mutate(
      {
        ticketId,
        reason: escalationReason.trim(),
      },
      {
        onSuccess: () => {
          onClose();
          setEscalationReason("");
          setTouched(false);
          setError(null);
        },
        onError: (err: any) => {
          const detail = err?.response?.data?.detail;
          const msg = typeof detail === "string"
            ? detail
            : (Array.isArray(detail) ? detail.map((e: any) => e.msg || e.message || String(e)).join(", ") : "Please provide a valid reason for escalation (minimum 5 characters).");
          setError(msg);
          reasonRef.current?.focus();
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
                <div className="flex items-center justify-between border-b border-gray-100 px-6 py-4 bg-[#EEF6FD]">
                  <div className="flex items-center gap-3 min-w-0 flex-1 mr-2">
                    <div className="shrink-0 text-[#1B45A8]">
                      <ArrowUpRight className="h-5 w-5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <Dialog.Title className="text-[15px] font-bold text-gray-900">
                        Escalate Incident to MSP
                      </Dialog.Title>
                      <p className="text-[13px] text-[#1B45A8] font-semibold break-words [overflow-wrap:anywhere] max-h-20 overflow-y-auto" title={`${ticketNumber}: ${currentTitle}`}>
                        {ticketNumber}: {currentTitle}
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

                <form onSubmit={handleEscalate} className="p-6 space-y-4">
                  <div className="rounded-lg bg-[#EEF6FD] p-3.5 text-[13px] text-[#1B45A8] border border-[#CFE3F6] flex items-start gap-2.5">
                    <AlertTriangle className="h-4 w-4 text-[#1B45A8] shrink-0 mt-0.5" />
                    <span className="leading-relaxed">
                      Escalating will transfer ownership of this incident directly to the <strong>MSP Available Queue</strong> for resolution by the MSP engineering team.
                    </span>
                  </div>

                  <div>
                    <div className="flex justify-between items-center mb-1">
                      <label className="block text-[13px] font-bold uppercase tracking-wider text-gray-600">
                        Reason for Escalation <span className="text-red-500">*</span>
                      </label>
                      <span className="text-[11px] font-semibold text-slate-400">{escalationReason.length}/200</span>
                    </div>
                    <textarea
                      ref={reasonRef}
                      required
                      rows={4}
                      maxLength={200}
                      placeholder="Specify why internal support could not resolve (minimum 5 characters, max 200 chars)..."
                      value={escalationReason}
                      onChange={(e) => {
                        setEscalationReason(e.target.value.slice(0, 200));
                        if (error) setError(null);
                      }}
                      onBlur={() => setTouched(true)}
                      className={`block w-full rounded-lg border px-4 py-2.5 text-[13px] text-gray-900 shadow-sm break-words transition-colors ${
                        isInvalid
                          ? "border-red-500 bg-red-50 focus:border-red-500 focus:ring-2 focus:ring-red-200"
                          : "border-gray-300 focus:border-[#1B45A8] focus:ring-2 focus:ring-[#1B45A8]/20"
                      }`}
                    />
                    {isInvalid && (
                      <p className="mt-1.5 text-xs text-red-600 font-bold flex items-center gap-1 animate-fade-in">
                        <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                        {error || "Please provide a valid reason for escalation (minimum 5 characters)."}
                      </p>
                    )}
                  </div>

                  <div className="pt-4 flex items-center justify-end gap-3 border-t border-gray-100">
                    <button
                      type="button"
                      className="rounded-lg border border-gray-300 bg-white px-4 py-2.5 text-[13px] font-semibold text-gray-700 shadow-sm hover:bg-[#1B45A8] hover:text-white hover:border-[#1B45A8] active:bg-[#1B45A8] active:text-white focus:bg-[#1B45A8] focus:text-white transition cursor-pointer"
                      onClick={() => {
                        setError(null);
                        onClose();
                      }}
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={escalateTicket.isPending}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#1B45A8] hover:bg-[#153784] px-5 py-2.5 text-[13px] font-semibold text-white shadow-sm disabled:opacity-50 transition cursor-pointer"
                    >
                      <ArrowUpRight className="h-4 w-4" />
                      {escalateTicket.isPending ? "Escalating..." : "Confirm Escalation"}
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
