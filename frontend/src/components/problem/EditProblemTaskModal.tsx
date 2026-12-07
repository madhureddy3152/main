import React, { useState, useEffect, useMemo } from "react";
import { X, CheckSquare, Loader2, AlertCircle } from "lucide-react";
import { type ProblemTask, useUpdateProblemTask } from "../../hooks/useProblems";
import { useAssignmentGroups, useGroupMembers } from "../../hooks/useAssignmentGroups";

interface EditProblemTaskModalProps {
  isOpen: boolean;
  onClose: () => void;
  task: ProblemTask | null;
  problemId: string;
  problemNumber?: string;
  customerId?: string;
}

export function EditProblemTaskModal({
  isOpen,
  onClose,
  task,
  problemId,
  problemNumber,
  customerId,
}: EditProblemTaskModalProps) {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [status, setStatus] = useState("New");
  const [priority, setPriority] = useState("P3 - Moderate");
  const [assignmentGroupId, setAssignmentGroupId] = useState("");
  const [assignedToId, setAssignedToId] = useState("");
  const [workNotes, setWorkNotes] = useState("");
  const [completionNotes, setCompletionNotes] = useState("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const { data: groups = [] } = useAssignmentGroups(
    customerId ? { customer_id: customerId } : undefined
  );

  const { data: fetchedMembers = [], isLoading: isMembersLoading } = useGroupMembers(assignmentGroupId || undefined);

  const groupMembers = useMemo(() => {
    if (fetchedMembers && fetchedMembers.length > 0) {
      return fetchedMembers;
    }
    const selectedGroup = groups.find((g) => g.id === assignmentGroupId);
    if (selectedGroup?.members && selectedGroup.members.length > 0) {
      return selectedGroup.members;
    }
    if (selectedGroup?.engineers && selectedGroup.engineers.length > 0) {
      return selectedGroup.engineers;
    }
    return [];
  }, [fetchedMembers, groups, assignmentGroupId]);

  const updateTaskMutation = useUpdateProblemTask();

  useEffect(() => {
    if (task) {
      setTitle(task.title || "");
      setDescription(task.description || "");
      setStatus(task.status || "New");
      setPriority(task.priority || "P3 - Moderate");
      setAssignmentGroupId(task.assignment_group_id || "");
      setAssignedToId(task.assigned_to_id || "");
      setWorkNotes(task.work_notes || "");
      setCompletionNotes(task.completion_notes || "");
      setErrorMsg(null);
    }
  }, [task]);

  if (!isOpen || !task) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const cleanTitle = title.trim();
    if (!cleanTitle) {
      setErrorMsg("Task title is required.");
      return;
    }

    if (status === "Completed") {
      const cleanCompNotes = completionNotes.trim();
      if (!cleanCompNotes) {
        setErrorMsg("Completion notes are mandatory when marking a problem task as Completed.");
        return;
      }
    }

    try {
      await updateTaskMutation.mutateAsync({
        taskId: task.id,
        problemId,
        data: {
          title: cleanTitle,
          description: description.trim() || undefined,
          status,
          priority,
          assignment_group_id: assignmentGroupId || undefined,
          assigned_to_id: assignedToId || undefined,
          work_notes: workNotes.trim() || undefined,
          completion_notes: completionNotes.trim() || undefined,
        },
      });
      onClose();
    } catch (err: any) {
      const msg = err.response?.data?.detail || err.message || "Failed to update problem task.";
      setErrorMsg(typeof msg === "string" ? msg : JSON.stringify(msg));
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-150">
      <div className="bg-white rounded-lg shadow-2xl border border-slate-200 w-full max-w-lg max-h-[90vh] overflow-y-auto animate-in zoom-in-95 duration-150">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 bg-slate-50/80 sticky top-0 bg-white z-10">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
                <CheckSquare className="h-4 w-4 text-[#1B45A8]" /> Update Task: {task.task_number}
              </h3>
              {(task.problem_number || problemNumber) && (
                <span className="px-2 py-0.5 rounded-lg text-xs font-mono font-bold bg-blue-100 text-[#1B45A8] border border-blue-200">
                  {task.problem_number || problemNumber}
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              {(task.problem_number || problemNumber) ? (
                <>Task under Problem <strong className="font-mono text-slate-800">{task.problem_number || problemNumber}</strong> • </>
              ) : null}
              Update task status, ownership, work progress, or record completion details.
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
            <label className="block text-xs font-bold text-slate-700 mb-1">
              Task Title <span className="text-rose-500">*</span>
            </label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1B45A8]"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Status</label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1B45A8]"
              >
                <option value="New">New</option>
                <option value="In Progress">In Progress</option>
                <option value="Completed">Completed</option>
                <option value="Cancelled">Cancelled</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Priority</label>
              <select
                value={priority}
                onChange={(e) => setPriority(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1B45A8]"
              >
                <option value="P1 - Critical">P1 - Critical</option>
                <option value="P2 - High">P2 - High</option>
                <option value="P3 - Moderate">P3 - Moderate</option>
                <option value="P4 - Low">P4 - Low</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Assignment Group</label>
              <select
                value={assignmentGroupId}
                onChange={(e) => {
                  setAssignmentGroupId(e.target.value);
                  setAssignedToId("");
                }}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1B45A8]"
              >
                <option value="">Select Group...</option>
                {groups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Assigned Owner</label>
              <select
                value={assignedToId}
                onChange={(e) => setAssignedToId(e.target.value)}
                disabled={!assignmentGroupId || (groupMembers.length === 0 && !isMembersLoading)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-[#1B45A8] disabled:bg-slate-50 disabled:text-slate-400 bg-white font-medium"
              >
                <option value="">
                  {!assignmentGroupId
                    ? "Select a group first"
                    : isMembersLoading
                    ? "Loading agents..."
                    : groupMembers.length === 0
                    ? "No agents in group"
                    : "Unassigned"}
                </option>
                {groupMembers.map((m: any) => {
                  const u = m.user || m;
                  const userId = u.id || m.user_id || m.id;
                  if (!userId) return null;
                  const displayName = u.full_name || m.full_name || u.email || m.email || u.name || m.name || "Agent";
                  const roleStr = u.role || m.member_role ? ` (${u.role || m.member_role})` : "";
                  return (
                    <option key={userId} value={userId}>
                      {displayName}{roleStr}
                    </option>
                  );
                })}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">Work Notes / Progress</label>
            <textarea
              rows={3}
              value={workNotes}
              onChange={(e) => setWorkNotes(e.target.value)}
              placeholder="Record intermediate investigation findings or activity notes..."
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1B45A8]"
            />
          </div>

          {status === "Completed" && (
            <div className="p-3 bg-emerald-50/70 border border-emerald-200 rounded-lg space-y-2">
              <label className="block text-xs font-bold text-emerald-950">
                Completion Notes <span className="text-rose-500">* (Mandatory for Completed tasks)</span>
              </label>
              <textarea
                required
                rows={3}
                value={completionNotes}
                onChange={(e) => setCompletionNotes(e.target.value)}
                placeholder="Describe how the investigation or implementation task was completed and the outcome..."
                className="w-full px-3 py-2 text-xs border border-emerald-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500 bg-white"
              />
            </div>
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
              disabled={updateTaskMutation.isPending}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-[#1B45A8] hover:bg-[#153784] rounded-lg shadow-2xs transition cursor-pointer disabled:opacity-50"
            >
              {updateTaskMutation.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>{updateTaskMutation.isPending ? "Saving..." : "Save Changes"}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

