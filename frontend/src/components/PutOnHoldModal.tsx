import { Fragment, useState } from "react";
import { Dialog, Transition } from "@headlessui/react";
import { X, PauseCircle } from "lucide-react";
import { usePutOnHold } from "../hooks/useIncidents";

interface PutOnHoldModalProps {
  isOpen: boolean;
  onClose: () => void;
  ticketId: string;
  ticketNumber: string;
  title: string;
}

const HOLD_REASONS = [
  "Waiting Vendor",
  "Waiting Third Party",
  "Waiting Hardware",
  "Waiting Change Window",
  "Waiting Approval",
  "Other"
];

export function PutOnHoldModal({
  isOpen,
  onClose,
  ticketId,
  ticketNumber,
  title,
}: PutOnHoldModalProps) {
  const putOnHold = usePutOnHold();
  const [holdReason, setHoldReason] = useState("Waiting Vendor");
  const [customReason, setCustomReason] = useState("");

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const effectiveReason = holdReason === "Other" ? (customReason.trim() || "Other") : holdReason;
    putOnHold.mutate(
      { ticketId, hold_reason: effectiveReason },
      {
        onSuccess: () => {
          setCustomReason("");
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
                <div className="flex items-center justify-between border-b border-gray-100 px-6 py-4 bg-amber-50/70">
                  <div className="flex items-center gap-3 min-w-0 flex-1 mr-2">
                    <div className="shrink-0 text-amber-800">
                      <PauseCircle className="h-5 w-5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <Dialog.Title className="text-[15px] font-bold text-gray-900">
                        Put Incident On Hold
                      </Dialog.Title>
                      <p className="text-[13px] text-amber-800 font-semibold break-words [overflow-wrap:anywhere] max-h-20 overflow-y-auto" title={`${ticketNumber}: ${title}`}>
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

                <form onSubmit={handleSubmit} className="p-6 space-y-4">
                  <div className="rounded-lg bg-amber-50 p-3 text-[13px] text-amber-900 border border-amber-200">
                    <span>
                      Placing an incident on hold updates status to <strong>On Hold</strong> and pauses SLA target timers.
                    </span>
                  </div>

                  <div>
                    <label className="block text-[13px] font-bold uppercase tracking-wider text-gray-600 mb-1">
                      Hold Reason <span className="text-red-500">*</span>
                    </label>
                    <select
                      value={holdReason}
                      onChange={(e) => setHoldReason(e.target.value)}
                      className="block w-full rounded-lg border border-gray-300 px-3 py-2.5 text-[13px] text-gray-900 shadow-sm focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20 bg-white"
                    >
                      {HOLD_REASONS.map(r => (
                        <option key={r} value={r}>{r}</option>
                      ))}
                    </select>
                  </div>

                  {holdReason === "Other" && (
                    <div className="space-y-1">
                      <div className="flex justify-between items-center mb-1">
                        <label className="block text-[13px] font-bold uppercase tracking-wider text-gray-600">
                          Specify Reason / Details <span className="text-red-500">*</span>
                        </label>
                        <span className="text-[11px] font-semibold text-slate-400">{customReason.length}/200</span>
                      </div>
                      <textarea
                        required
                        rows={3}
                        maxLength={200}
                        value={customReason}
                        onChange={(e) => setCustomReason(e.target.value.slice(0, 200))}
                        placeholder="Please describe why this incident is being put on hold (max 200 chars)..."
                        className="block w-full rounded-lg border border-gray-300 px-3.5 py-2 text-[13px] text-gray-900 shadow-sm focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20 font-medium bg-white break-words"
                        autoFocus
                      />
                    </div>
                  )}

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
                      disabled={putOnHold.isPending}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-5 py-2.5 text-[13px] font-semibold text-white shadow-sm hover:bg-amber-700 disabled:opacity-50 transition cursor-pointer"
                    >
                      <PauseCircle className="h-4 w-4" />
                      {putOnHold.isPending ? "Updating..." : "Put On Hold"}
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
