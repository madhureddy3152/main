import { Fragment, useState } from "react";
import { Dialog, Transition } from "@headlessui/react";
import { X, HelpCircle, Send } from "lucide-react";
import { useRequestInfo } from "../hooks/useIncidents";

interface RequestInfoModalProps {
  isOpen: boolean;
  onClose: () => void;
  ticketId: string;
  ticketNumber: string;
  title: string;
}

export function RequestInfoModal({
  isOpen,
  onClose,
  ticketId,
  ticketNumber,
  title,
}: RequestInfoModalProps) {
  const requestInfo = useRequestInfo();
  const [message, setMessage] = useState("");

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!message.trim()) return;

    requestInfo.mutate(
      { ticketId, message },
      {
        onSuccess: () => {
          onClose();
          setMessage("");
        },
      }
    );
  };

  const setExample = (text: string) => {
    setMessage(text);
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
                <div className="flex items-center justify-between border-b border-gray-100 px-6 py-4 bg-blue-50/50">
                  <div className="flex items-center gap-3 min-w-0 flex-1 mr-2">
                    <div className="shrink-0 text-blue-700">
                      <HelpCircle className="h-5 w-5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <Dialog.Title className="text-[15px] font-bold text-gray-900">
                        Request Info from Customer
                      </Dialog.Title>
                      <p className="text-[13px] text-blue-700 font-semibold break-words [overflow-wrap:anywhere] max-h-20 overflow-y-auto" title={`${ticketNumber}: ${title}`}>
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
                  <div className="rounded-lg bg-blue-50/80 p-3 text-[13px] text-blue-800 border border-blue-200">
                    <span>
                      Submitting will update status to <strong>Waiting for Customer</strong>, pause the Resolution SLA, send an automated email & in-app notification, and log timeline events.
                    </span>
                  </div>

                  <div>
                    <label className="block text-[13px] font-bold uppercase tracking-wider text-gray-600 mb-1">
                      Quick Preset Examples
                    </label>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => setExample("Please upload a screenshot of the error message.")}
                        className="rounded-lg bg-gray-100 px-2.5 py-1 text-[13px] text-gray-700 font-medium hover:bg-blue-100 hover:text-blue-800 transition cursor-pointer"
                      >
                        Screenshot
                      </button>
                      <button
                        type="button"
                        onClick={() => setExample("Please provide the exact error code or log file.")}
                        className="rounded-lg bg-gray-100 px-2.5 py-1 text-[13px] text-gray-700 font-medium hover:bg-blue-100 hover:text-blue-800 transition cursor-pointer"
                      >
                        Error Code
                      </button>
                    </div>
                  </div>

                  <div>
                    <div className="flex justify-between items-center mb-1">
                      <label className="block text-[13px] font-bold uppercase tracking-wider text-gray-600">
                        Message to Customer <span className="text-red-500">*</span>
                      </label>
                      <span className="text-[11px] font-semibold text-slate-400">{message.length}/200</span>
                    </div>
                    <textarea
                      rows={4}
                      required
                      maxLength={200}
                      placeholder="Specify the details or files required from the customer (max 200 chars)..."
                      value={message}
                      onChange={(e) => setMessage(e.target.value.slice(0, 200))}
                      className="block w-full rounded-lg border border-gray-300 px-4 py-2.5 text-[13px] text-gray-900 shadow-sm focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20 break-words"
                    />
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
                      disabled={requestInfo.isPending}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#1B45A8] px-5 py-2.5 text-[13px] font-semibold text-white shadow-sm hover:bg-[#153784] disabled:opacity-50 transition cursor-pointer"
                    >
                      <Send className="h-4 w-4" />
                      {requestInfo.isPending ? "Sending..." : "Submit & Pause SLA"}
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
