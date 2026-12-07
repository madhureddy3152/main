import { Fragment, useState, useEffect, useMemo } from "react";
import { Dialog, Transition } from "@headlessui/react";
import { X, RefreshCw, ArrowRightLeft, ArrowUpRight, AlertCircle } from "lucide-react";
import { useTransferTicket } from "../hooks/useIncidents";
import { useAssignmentGroups } from "../hooks/useAssignmentGroups";

interface TransferTicketModalProps {
  isOpen: boolean;
  onClose: () => void;
  ticketId: string;
  ticketNumber: string;
  title: string;
  currentGroup?: string;
  currentGroupId?: string;
  onSuccess?: () => void;
}

export function TransferTicketModal({
  isOpen,
  onClose,
  ticketId,
  ticketNumber,
  title,
  currentGroup,
  currentGroupId,
  onSuccess,
}: TransferTicketModalProps) {
  const transferTicket = useTransferTicket();
  const { data: groups } = useAssignmentGroups();

  // Issue 6: Exclude Problem Management groups from incident transfer target groups
  const incidentGroups = useMemo(() => {
    return groups?.filter(g =>
      (g.module_type || "incident").toLowerCase() !== "problem" &&
      (g.group_type || "").toLowerCase() !== "problem management"
    ) || [];
  }, [groups]);

  const [selectedGroupId, setSelectedGroupId] = useState<string>("");
  const [transferReason, setTransferReason] = useState<string>("");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) {
      setSelectedGroupId("");
      setTransferReason("");
      setErrorMessage(null);
    }
  }, [isOpen]);

  // Helper to parse tier integer (L1 -> 1, L2 -> 2, L3 -> 3)
  const parseTier = (level?: string): number => {
    if (!level) return 1;
    const str = String(level).toUpperCase();
    if (str.includes("3")) return 3;
    if (str.includes("2")) return 2;
    return 1;
  };

  const isCurrentGroup = (g?: { id?: string; name?: string }) => {
    if (!g) return false;
    if (currentGroupId && g.id === currentGroupId) return true;
    if (currentGroup && (g.name === currentGroup || g.id === currentGroup)) return true;
    return false;
  };

  const activeSourceGroup = groups?.find(g => isCurrentGroup(g)) || groups?.[0];
  const targetGroup = groups?.find(g => g.id === selectedGroupId);
  const isSameGroup = Boolean(targetGroup && isCurrentGroup(targetGroup));

  const sourceTier = parseTier(activeSourceGroup?.support_level);
  const targetTier = parseTier(targetGroup?.support_level);
  const isEscalation = targetGroup && !isSameGroup ? targetTier > sourceTier : false;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (isSameGroup) {
      setErrorMessage(`Cannot transfer incident to the same assignment group (${targetGroup?.name}). Please select a different target group.`);
      return;
    }
    if (!selectedGroupId) {
      setErrorMessage("Please select a target assignment group.");
      return;
    }
    if (!transferReason.trim()) {
      setErrorMessage("Please enter a reason for transferring or escalating this incident.");
      return;
    }

    setErrorMessage(null);
    transferTicket.mutate(
      {
        ticketId,
        assignment_group_id: selectedGroupId,
        transfer_reason: transferReason.trim(),
      },
      {
        onSuccess: () => {
          setTransferReason("");
          setErrorMessage(null);
          if (onSuccess) {
            onSuccess();
          } else {
            onClose();
          }
        },
        onError: (err: any) => {
          const detail = err?.response?.data?.detail || err?.message || "Failed to transfer incident.";
          setErrorMessage(detail);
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
                <div className="flex items-center justify-between border-b border-gray-100 px-6 py-4 bg-slate-50">
                  <div className="flex items-center gap-3 min-w-0 flex-1 mr-2">
                    <div className={`p-2.5 rounded-lg shrink-0 ${isEscalation ? "bg-[#EEF6FD] text-[#1B45A8]" : "bg-slate-100 text-slate-700"}`}>
                      {isEscalation ? <ArrowUpRight className="h-5 w-5" /> : <ArrowRightLeft className="h-5 w-5" />}
                    </div>
                    <div className="min-w-0 flex-1">
                      <Dialog.Title className="text-[15px] font-bold text-gray-900">
                        Transfer / Route Incident
                      </Dialog.Title>
                      <p className="text-[13px] text-gray-500 font-semibold break-words [overflow-wrap:anywhere] max-h-20 overflow-y-auto" title={`${ticketNumber}: ${title}`}>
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
                  {/* Dynamic Action Classification Banner or Same-Group Error Banner */}
                  {isSameGroup ? (
                    <div className="rounded-lg p-3.5 bg-red-50 border border-red-200 text-red-800 text-[13px] flex items-start gap-2.5 font-medium">
                      <AlertCircle className="h-5 w-5 text-red-600 shrink-0 mt-0.5" />
                      <div className="min-w-0 flex-1">
                        <p className="font-bold text-red-900">Cannot transfer to the same assignment group</p>
                        <p className="text-xs text-red-700 mt-0.5">
                          This incident is already assigned to <strong>{targetGroup?.name}</strong>. Please select a different target assignment group.
                        </p>
                      </div>
                    </div>
                  ) : targetGroup ? (
                    <div className={`rounded-lg p-3.5 border text-[13px] flex items-center justify-between font-bold ${isEscalation
                      ? "bg-[#EEF6FD] border-[#CFE3F6] text-[#1B45A8]"
                      : "bg-slate-50 border-slate-200 text-slate-800"
                      }`}>
                      <div className="flex items-center gap-2">
                        {isEscalation ? (
                          <ArrowUpRight className="h-4 w-4 text-[#1B45A8] shrink-0" />
                        ) : (
                          <ArrowRightLeft className="h-4 w-4 text-slate-600 shrink-0" />
                        )}
                        <span>
                          Action Type: <strong>{isEscalation ? "Tier Escalation" : "Standard Transfer"}</strong>
                        </span>
                      </div>
                      <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-white/70 border border-black/10">
                        Tier {sourceTier} → Tier {targetTier}
                      </span>
                    </div>
                  ) : (
                    <div className="rounded-lg bg-slate-50 p-3 text-[13px] text-slate-700 border border-slate-200">
                      Transferring routes the incident to the target assignment group and moves it to their <strong>Available Queue</strong>.
                    </div>
                  )}

                  <div>
                    <label className="block text-[13px] font-bold uppercase tracking-wider text-gray-600 mb-1">
                      Target Assignment Group <span className="text-red-500">*</span>
                    </label>
                    <select
                      value={selectedGroupId}
                      onChange={(e) => {
                        setSelectedGroupId(e.target.value);
                        setErrorMessage(null);
                      }}
                      required
                      className={`block w-full rounded-lg border px-3 py-2.5 text-[13px] text-gray-900 shadow-sm focus:ring-2 ${isSameGroup
                        ? "border-red-300 focus:border-red-500 focus:ring-red-500/20"
                        : "border-gray-300 focus:border-brand-500 focus:ring-brand-500/20"
                        }`}
                    >
                      <option value="" disabled>Select target assignment group...</option>
                      {incidentGroups.map(g => (
                        <option key={g.id} value={g.id}>
                          {g.name} ({g.support_level || "L1"} Tier){isCurrentGroup(g) ? " (Current)" : ""}
                        </option>
                      ))}
                    </select>
                    {isSameGroup && (
                      <p className="mt-1.5 text-xs text-red-600 font-semibold flex items-center gap-1.5">
                        <AlertCircle className="h-3.5 w-3.5 text-red-500 shrink-0" />
                        Incident is already assigned to this group. Please select another group.
                      </p>
                    )}
                  </div>

                  <div>
                    <div className="flex justify-between items-center mb-1">
                      <label className="block text-[13px] font-bold uppercase tracking-wider text-gray-600">
                        Transfer / Escalation Reason <span className="text-red-500">*</span>
                      </label>
                      <span className="text-[11px] font-semibold text-slate-400">{transferReason.length}/200</span>
                    </div>
                    <textarea
                      rows={3}
                      required
                      maxLength={200}
                      value={transferReason}
                      onChange={(e) => setTransferReason(e.target.value.slice(0, 200))}
                      placeholder="Explain why this incident is being transferred or escalated to the target team (max 200 chars)..."
                      className="block w-full rounded-lg border border-gray-300 px-3.5 py-2.5 text-[13px] text-gray-900 shadow-sm focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20 break-words"
                    />
                  </div>

                  {/* Backend / Submission Error Message */}
                  {(errorMessage || transferTicket.isError) && !isSameGroup && (
                    <div className="rounded-lg p-3 bg-red-50 border border-red-200 text-red-800 text-xs font-semibold flex items-center gap-2">
                      <AlertCircle className="h-4 w-4 text-red-600 shrink-0" />
                      <span>
                        {errorMessage ||
                          (transferTicket.error as any)?.response?.data?.detail ||
                          (transferTicket.error as any)?.message ||
                          "Failed to transfer incident."}
                      </span>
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
                      disabled={transferTicket.isPending || isSameGroup}
                      className="inline-flex items-center gap-1.5 rounded-lg px-5 py-2.5 text-[13px] font-semibold text-white shadow-sm disabled:opacity-50 disabled:cursor-not-allowed transition bg-[#1B45A8] hover:bg-[#153784] cursor-pointer"
                    >
                      <RefreshCw className={`h-4 w-4 ${transferTicket.isPending ? "animate-spin" : ""}`} />
                      {transferTicket.isPending
                        ? "Processing..."
                        : isEscalation
                          ? "Confirm Escalation"
                          : "Confirm Transfer"}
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
