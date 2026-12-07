import { Fragment, useState, useEffect, useMemo, useRef } from "react";
import { Dialog, Transition } from "@headlessui/react";
import { X, UserCheck, Shield, Users, Layers, AlertCircle, FileText } from "lucide-react";
import { useAssignTicket, useBulkAssignTickets } from "../hooks/useQueues";
import { useAssignmentGroups, useGroupMembers } from "../hooks/useAssignmentGroups";
import { useManagerDashboard } from "../hooks/useManagerDashboard";
import { useAuthStore } from "../store/authStore";
import { getUserTierInfo } from "../utils/roleUtils";

interface AssignTicketModalProps {
  isOpen: boolean;
  onClose: () => void;
  ticketId?: string;
  ticketNumber?: string;
  title?: string;
  currentGroupId?: string;
  currentAssignedToId?: string;
  currentPriority?: string;
  isBulk?: boolean;
  bulkTicketIds?: string[];
}

export function AssignTicketModal({
  isOpen,
  onClose,
  ticketId,
  ticketNumber,
  title,
  currentGroupId,
  currentAssignedToId,
  currentPriority = "P3 - Moderate",
  isBulk = false,
  bulkTicketIds = [],
}: AssignTicketModalProps) {
  const user = useAuthStore((s) => s.user);
  const tierInfo = getUserTierInfo(user);
  const rawRole = (user?.role || "user") as string;
  const isManagerOrAdmin = tierInfo.isManager || tierInfo.isAdmin || tierInfo.isCustomerAdmin;
  const isAuthorizedToChangeGroup = isManagerOrAdmin || rawRole === "l2_engineer";

  const { data: allGroups } = useAssignmentGroups();
  const { data: managerMetrics } = useManagerDashboard(tierInfo.isManager ? user?.id : undefined);
  const assignTicket = useAssignTicket();
  const bulkAssignTickets = useBulkAssignTickets();

  // Filter groups available based on role:
  // - Admin: All groups
  // - Manager: Only groups under his management scope
  // - Agent: Only his team / assignment group
  const availableGroups = useMemo(() => {
    const safeGroups = Array.isArray(allGroups) ? allGroups : [];
    if (safeGroups.length === 0) return [];

    if (tierInfo.isAdmin) {
      return safeGroups;
    }

    if (tierInfo.isManager) {
      const managedIds = Array.isArray(managerMetrics?.managed_teams)
        ? managerMetrics.managed_teams.map((t) => t.id)
        : [];
      if (managedIds.length > 0) {
        return safeGroups.filter((g) => managedIds.includes(g.id));
      }
      if (user?.assignment_group_id) {
        return safeGroups.filter((g) => g.id === user.assignment_group_id);
      }
      return safeGroups;
    }

    if (user?.assignment_group_id) {
      const userGroup = safeGroups.find((g) => g.id === user.assignment_group_id);
      if (userGroup) return [userGroup];
    }

    return safeGroups;
  }, [allGroups, managerMetrics, tierInfo, user]);

  // Find user's default group or initial group
  const defaultGroupId = currentGroupId || (availableGroups && availableGroups.length > 0 ? availableGroups[0].id : "");

  const [selectedGroupId, setSelectedGroupId] = useState<string>(defaultGroupId);
  const [selectedAssigneeId, setSelectedAssigneeId] = useState<string>(currentAssignedToId || "");
  const [priority, setPriority] = useState<string>(currentPriority);
  const [notes, setNotes] = useState<string>("");
  const [assigneeError, setAssigneeError] = useState<string>("");
  const [groupError, setGroupError] = useState<string>("");
  const groupRef = useRef<HTMLSelectElement>(null);
  const assigneeRef = useRef<HTMLSelectElement>(null);

  // Update selected group when modal opens
  useEffect(() => {
    if (isOpen) {
      const gId = currentGroupId || (availableGroups && availableGroups.length > 0 ? availableGroups[0].id : "");
      setSelectedGroupId(gId);
      const defaultAssignee = currentAssignedToId || "";
      setSelectedAssigneeId(defaultAssignee);
      setPriority(currentPriority || "P3 - Moderate");
      setNotes("");
      setAssigneeError("");
      setGroupError("");
    }
  }, [isOpen]);

  // Fetch users in selected assignment group
  const { data: members, isLoading: isMembersLoading } = useGroupMembers(isOpen ? selectedGroupId : undefined);

  // Agent only has assign to me option (no need/permission to assign to other agents)
  // Manager can assign to others in their managed groups, Admin has full access
  const selectableMembers = useMemo(() => {
    if (!Array.isArray(members)) return [];
    if (isManagerOrAdmin) return members;
    return members.filter((m: any) => {
      const u = m?.user || m;
      const userId = u?.id || m?.user_id || m?.id;
      return userId === user?.id;
    });
  }, [members, isManagerOrAdmin, user]);

  const handleAssignToMe = () => {
    if (user?.id) {
      setSelectedAssigneeId(user.id);
      setAssigneeError("");
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedGroupId) {
      setGroupError("Please select an assignment group.");
      groupRef.current?.focus();
      return;
    }
    setGroupError("");

    if (!selectedAssigneeId) {
      setAssigneeError("Please select an engineer to assign this incident.");
      assigneeRef.current?.focus();
      return;
    }
    setAssigneeError("");
    if (isBulk) {
      if (bulkTicketIds.length === 0) return;
      bulkAssignTickets.mutate(
        {
          ticketIds: bulkTicketIds,
          assignment_group_id: selectedGroupId || undefined,
          assigned_to_id: selectedAssigneeId || undefined,
          priority: isAuthorizedToChangeGroup ? priority : undefined,
          notes: notes.trim() || undefined,
        },
        {
          onSuccess: () => {
            onClose();
          },
        }
      );
    } else {
      if (!ticketId) return;
      assignTicket.mutate(
        {
          ticketId,
          assignment_group_id: selectedGroupId || undefined,
          assigned_to_id: selectedAssigneeId || undefined,
          priority: isAuthorizedToChangeGroup ? priority : undefined,
          notes: notes.trim() || undefined,
        },
        {
          onSuccess: () => {
            onClose();
          },
        }
      );
    }
  };

  const isSubmitting = assignTicket.isPending || bulkAssignTickets.isPending;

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
                {/* Modal Header */}
                <div className="flex items-center justify-between border-b border-gray-100 px-6 py-4 bg-brand-50/60">
                  <div className="flex items-center gap-3 min-w-0 flex-1 mr-2">
                    <div className="shrink-0 text-brand-700">
                      <UserCheck className="h-5 w-5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <Dialog.Title className="text-[15px] font-bold text-gray-900">
                        {isBulk ? `Bulk Assign Incidents (${bulkTicketIds.length})` : "Incident Assignment Workflow"}
                      </Dialog.Title>
                      {!isBulk && ticketNumber && (
                        <p className="text-[13px] text-brand-700 font-semibold break-words [overflow-wrap:anywhere] max-h-20 overflow-y-auto" title={`${ticketNumber}: ${title}`}>
                          {ticketNumber}: {title}
                        </p>
                      )}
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

                <form onSubmit={handleSubmit} noValidate className="p-6 space-y-4">
                  {/* Quick Action: Assign to Me — hidden for Managers and Admins */}
                  {!isManagerOrAdmin && !currentAssignedToId && currentAssignedToId !== user?.id && (
                    <div className="flex items-center justify-between bg-gray-50 p-3 rounded-lg border border-gray-200">
                      <span className="text-[13px] font-semibold text-gray-700">Quick Ownership Claim</span>
                      <button
                        type="button"
                        onClick={handleAssignToMe}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-brand-600 px-3 py-1.5 text-[13px] font-bold text-white shadow-sm hover:bg-brand-500 transition active:scale-95"
                      >
                        <UserCheck className="h-3.5 w-3.5" /> Assign to Me
                      </button>
                    </div>
                  )}

                  {/* Field 1: Assignment Group */}
                  <div>
                    <label className="block text-[13px] font-bold uppercase tracking-wider text-gray-600 mb-1 flex items-center justify-between">
                      <span>Assignment Group <span className="text-red-500">*</span></span>
                      {!isAuthorizedToChangeGroup && (
                        <span className="text-[10px] text-gray-400 font-normal">Restricted to your team</span>
                      )}
                    </label>
                    <div className="relative">
                      <select
                        ref={groupRef}
                        value={selectedGroupId}
                        disabled={!isAuthorizedToChangeGroup && availableGroups && availableGroups.length > 1}
                        onChange={(e) => {
                          setSelectedGroupId(e.target.value);
                          setSelectedAssigneeId(""); // Reset assignee when group changes
                          if (e.target.value) setGroupError("");
                        }}
                        className={`block w-full rounded-lg border px-3 py-2.5 text-[13px] text-gray-900 shadow-sm focus:ring-2 disabled:bg-gray-50 disabled:text-gray-500 ${
                          groupError
                            ? "border-red-500 bg-red-50 focus:border-red-500 focus:ring-red-500/20"
                            : "border-gray-300 focus:border-brand-500 focus:ring-brand-500/20"
                        }`}
                      >
                        <option value="" disabled>Select Assignment Group...</option>
                        {availableGroups?.map((g) => (
                          <option key={g.id} value={g.id}>
                            {g.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    {groupError && (
                      <p className="text-[11px] font-semibold text-red-600 mt-1 flex items-center gap-1">
                        <AlertCircle className="h-3 w-3" />
                        {groupError}
                      </p>
                    )}
                  </div>

                  {/* Field 2: Assign To (Dropdown filtered by selected group) */}
                  <div>
                    <label className="block text-[13px] font-bold uppercase tracking-wider text-gray-600 mb-1">
                      Assign To Engineer <span className="text-red-500">*</span>
                    </label>
                    <select
                      ref={assigneeRef}
                      value={selectedAssigneeId}
                      onChange={(e) => {
                        setSelectedAssigneeId(e.target.value);
                        if (e.target.value) setAssigneeError("");
                      }}
                      disabled={isMembersLoading}
                      className={`block w-full rounded-lg border px-3 py-2.5 text-[13px] text-gray-900 shadow-sm focus:ring-2 disabled:bg-gray-50 ${
                        assigneeError
                          ? "border-red-500 bg-red-50 focus:border-red-500 focus:ring-red-500/20"
                          : "border-gray-300 focus:border-brand-500 focus:ring-brand-500/20"
                      }`}
                    >
                      <option value="">-- Select an Engineer --</option>
                      {selectableMembers?.map((m: any) => {
                        const u = m?.user || m;
                        const userId = u?.id || m?.user_id || m?.id;
                        if (!userId) return null;
                        const nameStr = u?.full_name || m?.full_name || u?.email || m?.email || "User";
                        const roleStr = (u?.role || m?.member_role || m?.role || "Engineer") as string;

                        return (
                          <option key={userId} value={userId}>
                            {nameStr} ({String(roleStr).toUpperCase()}){userId === user?.id ? " (You)" : ""}
                          </option>
                        );
                      })}
                    </select>
                    {isMembersLoading && (
                      <p className="text-[11px] text-gray-400 mt-1">Loading group engineers...</p>
                    )}
                    {assigneeError && (
                      <p className="text-[11px] font-semibold text-red-600 mt-1 flex items-center gap-1">
                        <AlertCircle className="h-3 w-3" />
                        {assigneeError}
                      </p>
                    )}
                  </div>



                  {/* Field 4: Assignment Notes (Optional) */}
                  <div>
                    <label className="block text-[13px] font-bold uppercase tracking-wider text-gray-600 mb-1">
                      Assignment Notes (Optional)
                    </label>
                    <textarea
                      rows={2}
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="Add reason for assignment, skill requirements, or transfer context..."
                      className="block w-full rounded-lg border border-gray-300 px-3 py-2.5 text-[13px] text-gray-900 shadow-sm focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20"
                    />
                  </div>

                  {/* Footer Buttons */}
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
                      disabled={isSubmitting}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-brand-600 px-5 py-2.5 text-[13px] font-semibold text-white shadow-sm hover:bg-brand-500 disabled:opacity-50 transition active:scale-95"
                    >
                      <UserCheck className="h-4 w-4" />
                      {isSubmitting ? "Assigning..." : isBulk ? "Bulk Assign Incidents" : "Confirm Assignment"}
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
