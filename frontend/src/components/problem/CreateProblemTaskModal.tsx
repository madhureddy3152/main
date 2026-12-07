import React, { useState, useMemo } from "react";
import { X, CheckSquare, Loader2, AlertCircle, Calendar, FileText, Layers } from "lucide-react";
import { useCreateProblemTask } from "../../hooks/useProblems";
import { useAssignmentGroups, useGroupMembers } from "../../hooks/useAssignmentGroups";

interface CreateProblemTaskModalProps {
  isOpen: boolean;
  onClose: () => void;
  problemId: string;
  problemNumber: string;
  customerId?: string;
}

const TASK_TEMPLATES = [
  {
    id: "application_investigation",
    label: "Application Investigation",
    defaultTitle: "Application Layer & Error Log Diagnostics",
    instructions: "1. Identify affected Application Name & Service Name.\n2. Collect detailed stack traces and error symptoms.\n3. Analyze recent code deployment or runtime log anomalies.\n4. Document initial RCA observations.",
    schemaKeys: ["application_name", "service_name", "error_details", "logs_stack_traces", "findings", "rca_observations"],
  },
  {
    id: "database_investigation",
    label: "Database Investigation",
    defaultTitle: "Database Performance & Query Lock Analysis",
    instructions: "1. Specify Database Name / Cluster & connection endpoint.\n2. Investigate slow queries, connection pool saturation, or table locks.\n3. Review database engine logs and I/O metrics.\n4. Document findings and indexing/tuning recommendations.",
    schemaKeys: ["database_name", "connection_details", "query_analysis", "database_logs", "findings"],
  },
  {
    id: "network_investigation",
    label: "Network Investigation",
    defaultTitle: "Network Latency & Connectivity Diagnostics",
    instructions: "1. Identify Source & Destination IP/endpoints.\n2. Measure latency, jitter, or packet drop symptoms.\n3. Check firewall rules, routing tables, and gateway logs.\n4. Document packet capture / traceroute analysis findings.",
    schemaKeys: ["source_destination", "connectivity_symptoms", "network_logs", "packet_analysis"],
  },
  {
    id: "rca_task",
    label: "RCA Task",
    defaultTitle: "Root Cause Analysis (RCA) Deep Dive",
    instructions: "1. Classify Root Cause Category (Configuration, Code Defect, Capacity, Vendor/3rd Party).\n2. Document full Root Cause Description.\n3. Analyze primary and secondary contributing factors.\n4. Provide technical explanation and recommended corrective action.",
    schemaKeys: ["rca_category", "rca_description", "contributing_factors", "technical_explanation", "recommended_corrective_action"],
  },
  {
    id: "workaround_task",
    label: "Workaround Task",
    defaultTitle: "Operational Workaround Development & Validation",
    instructions: "1. Document step-by-step Workaround Description.\n2. Detail manual or automated execution steps for Service Desk.\n3. Evaluate associated risks, side effects, and operational limitations.\n4. Record test verification results.",
    schemaKeys: ["workaround_description", "implementation_steps", "risks_limitations", "test_results"],
  },
  {
    id: "permanent_fix_task",
    label: "Permanent Fix Task",
    defaultTitle: "Permanent Fix Engineering & Change Plan",
    instructions: "1. Provide Permanent Fix Description.\n2. Detail the Implementation Plan and rollback steps.\n3. Link Associated Change Request (RFC) number.\n4. Attach implementation evidence.",
    schemaKeys: ["fix_description", "implementation_plan", "change_request_number", "implementation_evidence"],
  },
  {
    id: "fix_verification_task",
    label: "Fix Verification Task",
    defaultTitle: "Post-Implementation Fix Verification & Sign-Off",
    instructions: "1. Define Test Scenario and testing conditions.\n2. Record Expected Behavior vs Actual Observed Behavior.\n3. Upload verification metrics/logs/screenshots as verification evidence.\n4. Issue Pass / Fail recommendation.",
    schemaKeys: ["test_scenario", "expected_behavior", "actual_behavior", "verification_evidence", "pass_fail_recommendation"],
  },
];

export function CreateProblemTaskModal({
  isOpen,
  onClose,
  problemId,
  problemNumber,
  customerId,
}: CreateProblemTaskModalProps) {
  const [taskType, setTaskType] = useState("application_investigation");
  const [title, setTitle] = useState(TASK_TEMPLATES[0].defaultTitle);
  const [description, setDescription] = useState(TASK_TEMPLATES[0].instructions);
  const [taskInstructions, setTaskInstructions] = useState(TASK_TEMPLATES[0].instructions);
  const [dueDate, setDueDate] = useState("");
  const [priority, setPriority] = useState("P3 - Moderate");
  const [assignmentGroupId, setAssignmentGroupId] = useState("");
  const [assignedToId, setAssignedToId] = useState("");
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

  const createTaskMutation = useCreateProblemTask();

  if (!isOpen) return null;

  const handleTemplateChange = (newType: string) => {
    setTaskType(newType);
    const tmpl = TASK_TEMPLATES.find((t) => t.id === newType);
    if (tmpl) {
      setTitle(tmpl.defaultTitle);
      setDescription(tmpl.instructions);
      setTaskInstructions(tmpl.instructions);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const cleanTitle = title.trim();
    const cleanDesc = description.trim();

    if (!cleanTitle) {
      setErrorMsg("Task title is required.");
      return;
    }
    if (!cleanDesc) {
      setErrorMsg("Task description is required.");
      return;
    }

    try {
      await createTaskMutation.mutateAsync({
        problemId,
        data: {
          title: cleanTitle,
          description: cleanDesc,
          task_type: taskType,
          task_instructions: taskInstructions.trim() || cleanDesc,
          due_date: dueDate ? new Date(dueDate).toISOString() : undefined,
          priority,
          assignment_group_id: assignmentGroupId || undefined,
          assigned_to_id: assignedToId || undefined,
        },
      });
      setTitle(TASK_TEMPLATES[0].defaultTitle);
      setDescription(TASK_TEMPLATES[0].instructions);
      setTaskInstructions(TASK_TEMPLATES[0].instructions);
      setTaskType("application_investigation");
      setDueDate("");
      setAssignmentGroupId("");
      setAssignedToId("");
      onClose();
    } catch (err: any) {
      const msg = err.response?.data?.detail || err.message || "Failed to create problem task.";
      setErrorMsg(typeof msg === "string" ? msg : JSON.stringify(msg));
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-150">
      <div className="bg-white rounded-lg shadow-2xl border border-slate-200 w-full max-w-xl max-h-[90vh] flex flex-col overflow-hidden animate-in zoom-in-95 duration-150">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 bg-slate-50/80">
          <div>
            <h3 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
              <CheckSquare className="h-4 w-4 text-[#1B45A8]" /> Create Problem Task
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Delegate investigation or implementation activities under <span className="font-bold text-[#1B45A8]">{problemNumber}</span>.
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
        <form onSubmit={handleSubmit} className="p-6 space-y-4 overflow-y-auto flex-1">
          {errorMsg && (
            <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Task Template Selection */}
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1 flex items-center gap-1.5">
              <Layers className="w-3.5 h-3.5 text-[#1B45A8]" />
              Task Type & Template <span className="text-rose-500">*</span>
            </label>
            <select
              value={taskType}
              onChange={(e) => handleTemplateChange(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-[#1B45A8] bg-white font-medium"
            >
              {TASK_TEMPLATES.map((tmpl) => (
                <option key={tmpl.id} value={tmpl.id}>
                  {tmpl.label}
                </option>
              ))}
            </select>
            <p className="text-[11px] text-slate-400 mt-1">
              Selecting a template pre-configures recommended diagnostic guidelines and investigation fields.
            </p>
          </div>

          {/* Title */}
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              Task Title <span className="text-rose-500">*</span>
            </label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., Investigate database connection-pool leak"
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-[#1B45A8] font-medium"
            />
          </div>

          {/* Description & Task Instructions */}
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1 flex items-center gap-1.5">
              <FileText className="w-3.5 h-3.5 text-slate-500" />
              Task Instructions & Requirements <span className="text-rose-500">*</span>
            </label>
            <textarea
              required
              rows={4}
              value={taskInstructions}
              onChange={(e) => {
                setTaskInstructions(e.target.value);
                setDescription(e.target.value);
              }}
              placeholder="Step-by-step diagnostic guidelines, expected evidence, or required findings..."
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-[#1B45A8] font-mono leading-relaxed bg-slate-50/50"
            />
          </div>

          {/* Priority & Due Date Row */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Priority</label>
              <select
                value={priority}
                onChange={(e) => setPriority(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-[#1B45A8] bg-white font-medium"
              >
                <option value="P1 - Critical">P1 - Critical</option>
                <option value="P2 - High">P2 - High</option>
                <option value="P3 - Moderate">P3 - Moderate</option>
                <option value="P4 - Low">P4 - Low</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1 flex items-center gap-1">
                <Calendar className="w-3.5 h-3.5 text-slate-500" />
                Target Due Date
              </label>
              <input
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-[#1B45A8] bg-white font-medium"
              />
            </div>
          </div>

          {/* Assignment Group & Assignee Row */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Assignment Group</label>
              <select
                value={assignmentGroupId}
                onChange={(e) => {
                  setAssignmentGroupId(e.target.value);
                  setAssignedToId("");
                }}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-[#1B45A8] bg-white font-medium"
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
              <label className="block text-xs font-bold text-slate-700 mb-1">Assigned Agent</label>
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
                    ? "No agents in this group"
                    : "Unassigned (Group Pool)"}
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

          {/* Footer Actions */}
          <div className="flex items-center justify-end gap-2 pt-4 border-t border-slate-200">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-lg cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={createTaskMutation.isPending}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-[#1B45A8] hover:bg-[#153784] rounded-lg shadow-2xs transition cursor-pointer disabled:opacity-50"
            >
              {createTaskMutation.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>{createTaskMutation.isPending ? "Creating..." : "Create Problem Task"}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

