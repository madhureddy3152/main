import { Fragment, useState } from "react";
import { Dialog, Transition } from "@headlessui/react";
import { X, CheckCircle2, AlertCircle, Loader2 } from "lucide-react";
import { useCloseTicket } from "../hooks/useIncidents";

interface CloseIncidentModalProps {
  isOpen: boolean;
  onClose: () => void;
  ticketId: string;
  ticketNumber: string;
  title: string;
  onSuccess?: () => void;
}

export function CloseIncidentModal({
  isOpen,
  onClose,
  ticketId,
  ticketNumber,
  title,
  onSuccess,
}: CloseIncidentModalProps) {
  const closeTicket = useCloseTicket();
  const [notes, setNotes] = useState("");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    closeTicket.mutate(
      {
        ticketId,
        notes: notes.trim() || undefined,
      },
      {
        onSuccess: () => {
          setNotes("");
          setErrorMessage(null);
          onClose();
          if (onSuccess) {
            onSuccess();
          }
        },
        onError: (err: any) => {
          const detail = err?.response?.data?.detail || err?.message || "Failed to close incident. Please try again.";
          setErrorMessage(detail);
        },
      }
    );
  };

  const handleModalClose = () => {
    if (closeTicket.isPending) return;
    setErrorMessage(null);
    onClose();
  };

  return (
    <Transition.Root show={isOpen} as={Fragment}>
      <Dialog as="div" className="relative z-50" onClose={handleModalClose}>
        <Transition.Child
          as={Fragment}
          enter="ease-out duration-300"
          enterFrom="opacity-0"
          enterTo="opacity-100"
          leave="ease-in duration-200"
          leaveFrom="opacity-100"
          leaveTo="opacity-0"
        >
          <div className="fixed inset-0 bg-gray-900/60 backdrop-blur-xs transition-opacity" />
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
              <Dialog.Panel className="relative transform overflow-hidden rounded-lg bg-white text-left shadow-2xl transition-all sm:my-8 w-full sm:max-w-lg border border-gray-100">
                {/* Header */}
                <div className="flex items-center justify-between border-b border-gray-100 px-6 py-4">
                  <div className="flex items-center gap-3">
                    <div className="flex items-center justify-center shrink-0">
                      <CheckCircle2 className="h-5 w-5 text-emerald-600" />
                    </div>
                    <div>
                      <Dialog.Title as="h3" className="text-sm font-bold text-gray-900 flex items-center gap-2">
                        <span>Close Incident</span>
                        <span className="font-mono text-xs font-bold text-[#1B45A8] bg-[#EEF6FD] border border-[#CFE3F6] px-2 py-0.5 rounded-md">
                          {ticketNumber}
                        </span>
                      </Dialog.Title>
                      <p className="text-xs text-gray-500 mt-0.5">
                        Confirm resolution and permanently close this incident
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleModalClose}
                    className="rounded-lg p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-500 transition cursor-pointer"
                  >
                    <X className="h-5 w-5" />
                  </button>
                </div>

                {/* Form */}
                <form onSubmit={handleSubmit} className="px-6 py-5 space-y-4">
                  {errorMessage && (
                    <div className="flex items-start gap-2.5 rounded-lg bg-red-50 border border-red-200 p-3 text-xs text-red-700">
                      <AlertCircle className="h-4 w-4 shrink-0 text-red-500 mt-0.5" />
                      <div>
                        <p className="font-bold">Cannot Close Incident</p>
                        <p className="mt-0.5">{errorMessage}</p>
                      </div>
                    </div>
                  )}

                  {/* Incident Summary Card */}
                  <div className="rounded-lg bg-slate-50 border border-slate-200/80 p-3.5 space-y-1">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      Incident Summary
                    </span>
                    <p className="text-xs font-bold text-slate-900 leading-snug break-words">
                      {title}
                    </p>
                  </div>

                  {/* Confirmation text */}
                  <div className="rounded-lg bg-[#EEF6FD]/60 border border-[#CFE3F6] p-3 text-xs text-slate-700 space-y-1">
                    <p className="font-semibold text-slate-900">
                      Are you satisfied with the resolution?
                    </p>
                    <p className="text-slate-600 text-[11.5px] leading-relaxed">
                      As the person who raised this incident, closing it confirms that your issue has been successfully resolved. Once closed, the incident will be archived in Closed Incidents.
                    </p>
                  </div>

                  {/* Optional Notes */}
                  <div>
                    <div className="flex justify-between items-center mb-1">
                      <label className="block text-xs font-bold text-gray-700">
                        Closing Feedback / Comments <span className="font-normal text-gray-400">(Optional)</span>
                      </label>
                      <span className="text-[11px] font-semibold text-slate-400">{notes.length}/200</span>
                    </div>
                    <textarea
                      rows={3}
                      maxLength={200}
                      value={notes}
                      onChange={(e) => setNotes(e.target.value.slice(0, 200))}
                      placeholder="e.g., Confirmed working properly. Thank you for resolving this issue! (max 200 chars)"
                      className="w-full rounded-lg border border-gray-300 p-2.5 text-xs text-gray-900 placeholder:text-gray-400 focus:border-[#1B45A8] focus:ring-1 focus:ring-[#1B45A8] transition resize-none break-words"
                    />
                  </div>

                  {/* Footer Actions */}
                  <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-gray-100">
                    <button
                      type="button"
                      onClick={handleModalClose}
                      disabled={closeTicket.isPending}
                      className="rounded-lg border border-gray-300 bg-white px-4 py-2 text-xs font-semibold text-gray-700 shadow-2xs hover:bg-[#1B45A8] hover:text-white hover:border-[#1B45A8] active:bg-[#1B45A8] active:text-white transition cursor-pointer disabled:opacity-50"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={closeTicket.isPending}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#1B45A8] px-4 py-2 text-xs font-bold text-white shadow-xs hover:bg-[#153784] transition cursor-pointer disabled:opacity-50"
                    >
                      {closeTicket.isPending ? (
                        <>
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          <span>Closing...</span>
                        </>
                      ) : (
                        <>
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          <span>Confirm &amp; Close Incident</span>
                        </>
                      )}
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
