import React, { useState, useEffect } from "react";
import {
  CheckCircle2,
  Circle,
  Clock,
  ArrowRight,
  RotateCcw,
  Check,
  AlertTriangle,
  FileCheck2,
  X,
  Loader2,
  HelpCircle,
  Wrench,
  Search,
  FolderCheck,
  Sparkles,
  Timer,
  PauseCircle,
  PlayCircle,
  ShieldAlert,
  Globe,
} from "lucide-react";
import {
  useTransitionProblemStatus,
  usePauseProblemSLA,
  useResumeProblemSLA,
  type Problem,
  type ProblemSLATarget,
} from "../../hooks/useProblems";

interface ProblemStatusBarProps {
  problem: Problem;
  onRefresh?: () => void;
  canManage?: boolean;
}

export const PROBLEM_LIFECYCLE_STAGES = [
  {
    key: "New",
    label: "New",
    description: "Created and awaiting assessment",
    icon: Circle,
  },
  {
    key: "Assess",
    label: "Assess",
    description: "Review impact, priority, scope & investigation",
    icon: Search,
  },
  {
    key: "RCA",
    label: "Root Cause Analysis (RCA)",
    shortLabel: "RCA",
    description: "Investigate and document root cause",
    icon: FileCheck2,
  },
  {
    key: "Fix in Progress",
    label: "Fix in Progress",
    shortLabel: "Fix in Progress",
    description: "Engineering team implementing permanent solution",
    icon: Wrench,
  },
  {
    key: "Resolved",
    label: "Resolved",
    description: "Permanent fix implemented and validated",
    icon: CheckCircle2,
  },
  {
    key: "Closed",
    label: "Closed",
    description: "Reviewed and formally closed",
    icon: FolderCheck,
  },
] as const;

function formatRemainingSeconds(totalSecs: number): string {
  if (totalSecs <= 0) return "0m";
  const days = Math.floor(totalSecs / 86400);
  const hours = Math.floor((totalSecs % 86400) / 3600);
  const mins = Math.floor((totalSecs % 3600) / 60);
  const secs = totalSecs % 60;

  if (days > 0) return `${days}d ${hours}h ${mins}m`;
  if (hours > 0) return `${hours}h ${mins}m ${secs}s`;
  return `${mins}m ${secs}s`;
}

function formatMinutes(mins: number): string {
  if (mins < 60) return `${mins}m`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h >= 24) {
    const d = Math.floor(h / 24);
    const remH = h % 24;
    return remH > 0 ? `${d}d ${remH}h` : `${d}d`;
  }
  return m > 0 ? `${h}h ${m}m` : `${h}h`;
}

export function ProblemStatusBar({
  problem,
  onRefresh,
  canManage = true,
}: ProblemStatusBarProps) {
  // Navigation tab state: Problem Lifecycle vs Problem SLA
  const [activeTab, setActiveTab] = useState<"lifecycle" | "sla">("lifecycle");

  const transitionMutation = useTransitionProblemStatus();
  const pauseSlaMutation = usePauseProblemSLA();
  const resumeSlaMutation = useResumeProblemSLA();

  // Dialog states for lifecycle modals
  const [modalType, setModalType] = useState<
    "advance" | "rca_fix" | "resolve" | "close" | "reopen" | null
  >(null);
  const [targetStatus, setTargetStatus] = useState<string>("");
  const [notes, setNotes] = useState<string>("");
  const [rootCause, setRootCause] = useState<string>(problem.root_cause || "");
  const [permanentFix, setPermanentFix] = useState<string>(
    problem.permanent_fix_description || problem.permanent_resolution || ""
  );
  const [resolutionCode, setResolutionCode] = useState<string>(
    problem.resolution_code || "Permanent Fix Applied"
  );
  const [closureReason, setClosureReason] = useState<string>(
    problem.closure_reason || "Root Cause Eliminated"
  );
  const [closureNotes, setClosureNotes] = useState<string>("");
  const [reopenReason, setReopenReason] = useState<string>("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Dialog states for SLA pause modal
  const [isPauseModalOpen, setIsPauseModalOpen] = useState(false);
  const [pauseReason, setPauseReason] = useState("");
  const [slaErrorMsg, setSlaErrorMsg] = useState<string | null>(null);

  // Live timer tick for SLA countdown
  const [nowTick, setNowTick] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNowTick(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  // Normalize status mapping
  const normalizedStatus =
    problem.status === "In Progress"
      ? "RCA"
      : problem.status;

  const currentStageIndex = PROBLEM_LIFECYCLE_STAGES.findIndex(
    (s) => s.key.toLowerCase() === normalizedStatus.toLowerCase()
  );

  const isCancelled = problem.status === "Cancelled";

  // SLA details & status indicators
  const sla = problem.sla;
  const isSlaPaused = Boolean(sla?.is_paused);
  const isSlaBreached = Boolean(
    sla?.resolution?.is_breached ||
    sla?.assessment?.is_breached ||
    sla?.rca?.is_breached
  );
  const isSlaMet = Boolean(sla?.resolution?.is_completed);

  const handleOpenAdvance = (stageKey: string) => {
    setErrorMsg(null);
    setNotes("");
    if (stageKey === "Fix in Progress") {
      setRootCause(problem.root_cause || "");
      setModalType("rca_fix");
    } else if (stageKey === "Resolved") {
      setPermanentFix(problem.permanent_fix_description || problem.permanent_resolution || "");
      setResolutionCode(problem.resolution_code || "Permanent Fix Applied");
      setModalType("resolve");
    } else if (stageKey === "Closed") {
      setClosureReason(problem.closure_reason || "Root Cause Eliminated");
      setClosureNotes("");
      setModalType("close");
    } else {
      setTargetStatus(stageKey);
      setModalType("advance");
    }
  };

  const handleOpenReopen = () => {
    setErrorMsg(null);
    setReopenReason("");
    setTargetStatus("Assess");
    setModalType("reopen");
  };

  const executeTransition = async (target: string, payloadExtras: Record<string, any> = {}) => {
    setErrorMsg(null);
    try {
      await transitionMutation.mutateAsync({
        problemId: problem.id,
        data: {
          target_status: target,
          notes: notes.trim() || undefined,
          ...payloadExtras,
        },
      });
      setModalType(null);
      if (onRefresh) onRefresh();
    } catch (err: any) {
      const msg = err.response?.data?.detail || err.message || "Failed to update problem status.";
      setErrorMsg(typeof msg === "string" ? msg : JSON.stringify(msg));
    }
  };

  const handlePauseSla = async (e: React.FormEvent) => {
    e.preventDefault();
    setSlaErrorMsg(null);
    if (!pauseReason.trim()) {
      setSlaErrorMsg("A reason for pausing the Problem SLA is required.");
      return;
    }
    try {
      await pauseSlaMutation.mutateAsync({
        problemId: problem.id,
        pause_reason: pauseReason.trim(),
      });
      setIsPauseModalOpen(false);
      setPauseReason("");
      if (onRefresh) onRefresh();
    } catch (err: any) {
      const msg = err.response?.data?.detail || err.message || "Failed to pause Problem SLA.";
      setSlaErrorMsg(typeof msg === "string" ? msg : JSON.stringify(msg));
    }
  };

  const handleResumeSla = async () => {
    setSlaErrorMsg(null);
    try {
      await resumeSlaMutation.mutateAsync({ problemId: problem.id });
      if (onRefresh) onRefresh();
    } catch (err: any) {
      const msg = err.response?.data?.detail || err.message || "Failed to resume Problem SLA.";
      setSlaErrorMsg(typeof msg === "string" ? msg : JSON.stringify(msg));
    }
  };

  const renderStageTarget = (title: string, target?: ProblemSLATarget) => {
    if (!target) return null;

    let dynamicRemaining = target.remaining_seconds;
    if (target.due_time && !target.is_completed && !isSlaPaused) {
      const dueMs = new Date(target.due_time).getTime();
      const diffSecs = Math.max(0, Math.floor((dueMs - nowTick) / 1000));
      dynamicRemaining = diffSecs;
    }

    const isBreached = target.is_breached || (!target.is_completed && target.due_time && new Date(target.due_time).getTime() < nowTick);

    return (
      <div
        className={`p-2.5 rounded-lg border flex flex-col justify-between transition-colors ${
          isBreached
            ? "bg-rose-50/70 border-rose-200"
            : target.is_completed
            ? "bg-emerald-50/60 border-emerald-200"
            : target.is_active
            ? "bg-blue-50/60 border-blue-200 ring-1 ring-blue-100"
            : "bg-slate-50 border-slate-200/80 opacity-80"
        }`}
      >
        <div className="flex items-center justify-between gap-1.5 mb-1.5">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="text-[11.5px] font-bold text-slate-800 truncate">{title}</span>
            {target.is_active && !isBreached && (
              <span className="text-[9.5px] font-bold px-1.5 py-0.2 rounded bg-blue-100 text-blue-800 shrink-0">
                Active
              </span>
            )}
            {target.is_completed && (
              <span className="text-[9.5px] font-bold px-1.5 py-0.2 rounded bg-emerald-100 text-emerald-800 flex items-center gap-0.5 shrink-0">
                <CheckCircle2 className="w-2.5 h-2.5" /> Met
              </span>
            )}
          </div>

          <div className="shrink-0">
            {isBreached ? (
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-extrabold rounded bg-rose-600 text-white">
                <ShieldAlert className="w-2.5 h-2.5" /> Breached
              </span>
            ) : isSlaPaused && target.is_active ? (
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-bold rounded bg-amber-100 text-amber-900 border border-amber-300">
                <Clock className="w-2.5 h-2.5" /> Paused
              </span>
            ) : target.is_completed ? (
              <span className="text-[11px] font-bold text-emerald-700">Done</span>
            ) : (
              <span className="text-[11px] font-mono font-bold text-slate-700">
                {formatRemainingSeconds(dynamicRemaining)}
              </span>
            )}
          </div>
        </div>

        {/* Micro Progress Bar */}
        <div className="w-full bg-slate-200/80 rounded-full h-1 mb-1.5 overflow-hidden">
          <div
            className={`h-1 rounded-full transition-all duration-500 ${
              isBreached
                ? "bg-rose-600"
                : target.is_completed
                ? "bg-emerald-600"
                : target.percentage > 80
                ? "bg-amber-500"
                : "bg-[#1B45A8]"
            }`}
            style={{ width: `${Math.min(100, target.percentage || (target.is_completed ? 100 : 0))}%` }}
          />
        </div>

        {/* Micro Detail Stats Row */}
        <div className="flex items-center justify-between text-[10.5px] text-slate-500">
          <span>Target: <strong className="text-slate-700">{formatMinutes(target.target_minutes)}</strong></span>
          <span>Elapsed: <strong className="text-slate-700">{formatMinutes(target.elapsed_minutes)}</strong></span>
          <span>
            {target.is_completed ? (
              <span className="text-emerald-700 font-bold">Validated</span>
            ) : isBreached ? (
              <span className="text-rose-600 font-bold">Overdue</span>
            ) : (
              <span>Left: <strong className="font-mono text-slate-800">{formatRemainingSeconds(dynamicRemaining)}</strong></span>
            )}
          </span>
        </div>
      </div>
    );
  };

  return (
    <div className="bg-white border border-slate-200 rounded-xl shadow-xs overflow-hidden mb-6">
      {/* Top Banner: Navigation Tabs & Actions */}
      <div className="px-4 sm:px-5 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
        {/* Left: Tab Switcher & Context Subtitle */}
        <div className="flex items-center gap-3 flex-wrap">
          <div className="flex items-center p-1 bg-slate-200/80 rounded-lg gap-1">
            {/* Tab 1: Problem Lifecycle */}
            <button
              type="button"
              onClick={() => setActiveTab("lifecycle")}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-bold transition-all cursor-pointer ${
                activeTab === "lifecycle"
                  ? "bg-white text-slate-900 shadow-xs"
                  : "text-slate-600 hover:text-slate-900 hover:bg-white/60"
              }`}
            >
              <Sparkles className="w-3.5 h-3.5 text-[#1B45A8]" />
              <span>Problem Lifecycle</span>
            </button>

            {/* Tab 2: Problem SLA */}
            <button
              type="button"
              onClick={() => setActiveTab("sla")}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-bold transition-all cursor-pointer ${
                activeTab === "sla"
                  ? "bg-white text-slate-900 shadow-xs"
                  : "text-slate-600 hover:text-slate-900 hover:bg-white/60"
              }`}
            >
              <Timer className="w-3.5 h-3.5 text-[#1B45A8]" />
              <span>Problem SLA</span>
              {sla && (
                <span
                  className={`text-[10px] font-extrabold px-1.5 py-0.2 rounded ${
                    isSlaPaused
                      ? "bg-amber-100 text-amber-900 border border-amber-300"
                      : isSlaBreached
                      ? "bg-rose-100 text-rose-800 border border-rose-200"
                      : isSlaMet
                      ? "bg-emerald-100 text-emerald-800 border border-emerald-200"
                      : "bg-blue-100 text-blue-800 border border-blue-200"
                  }`}
                >
                  {isSlaPaused ? "Paused" : isSlaBreached ? "Breached" : isSlaMet ? "Met" : "Active"}
                </span>
              )}
            </button>
          </div>

          {/* Subtitle / Contextual Metadata */}
          {activeTab === "lifecycle" ? (
            <span className="text-xs text-slate-500 hidden md:inline">
              Standard 6-stage structured root-cause resolution
            </span>
          ) : sla ? (
            <div className="hidden md:flex items-center gap-2 text-xs text-slate-600">
              <span className="font-semibold text-slate-800">{sla.sla_name || "Standard Problem SLA"}</span>
              <span className="text-slate-300">•</span>
              <span className="inline-flex items-center gap-1 text-slate-500">
                <Globe className="w-3 h-3 text-slate-400" />
                {sla.business_hours_mode} ({sla.timezone})
              </span>
            </div>
          ) : (
            <span className="text-xs text-slate-500 hidden md:inline">
              Problem SLA compliance tracking
            </span>
          )}
        </div>

        {/* Right: Actions */}
        {activeTab === "lifecycle" ? (
          canManage && !isCancelled && (
            <div className="flex items-center gap-2">
              {normalizedStatus === "New" && (
                <button
                  type="button"
                  onClick={() => handleOpenAdvance("Assess")}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 text-white shadow-xs transition-colors cursor-pointer"
                >
                  Move to Assess
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}

              {normalizedStatus === "Assess" && (
                <button
                  type="button"
                  onClick={() => handleOpenAdvance("RCA")}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 text-white shadow-xs transition-colors cursor-pointer"
                >
                  Begin RCA Investigation
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}

              {normalizedStatus === "RCA" && (
                <button
                  type="button"
                  onClick={() => handleOpenAdvance("Fix in Progress")}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 text-white shadow-xs transition-colors cursor-pointer"
                >
                  Proceed to Fix in Progress
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}

              {normalizedStatus === "Fix in Progress" && (
                <button
                  type="button"
                  onClick={() => handleOpenAdvance("Resolved")}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs transition-colors cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" />
                  Resolve Problem
                </button>
              )}

              {normalizedStatus === "Resolved" && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleOpenAdvance("Closed")}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-slate-800 hover:bg-slate-900 text-white shadow-xs transition-colors cursor-pointer"
                  >
                    <FolderCheck className="w-3.5 h-3.5" />
                    Formally Close
                  </button>
                  <button
                    type="button"
                    onClick={handleOpenReopen}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-300 transition-colors cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Reopen
                  </button>
                </div>
              )}

              {normalizedStatus === "Closed" && (
                <button
                  type="button"
                  onClick={handleOpenReopen}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-300 transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Reopen Problem
                </button>
              )}
            </div>
          )
        ) : (
          /* Problem SLA Controls */
          sla && (
            <div className="flex items-center gap-2">
              {isSlaPaused ? (
                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold text-amber-900 hidden lg:inline">
                    Paused: {sla.pause_reason || "Work Stopped"}
                  </span>
                  {canManage && (
                    <button
                      type="button"
                      onClick={handleResumeSla}
                      disabled={resumeSlaMutation.isPending}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs cursor-pointer disabled:opacity-50"
                    >
                      {resumeSlaMutation.isPending ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <PlayCircle className="w-3.5 h-3.5" />
                      )}
                      Resume SLA
                    </button>
                  )}
                </div>
              ) : (
                canManage && !isSlaMet && !isCancelled && (
                  <button
                    type="button"
                    onClick={() => setIsPauseModalOpen(true)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-lg bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 shadow-2xs cursor-pointer"
                  >
                    <PauseCircle className="w-3.5 h-3.5 text-amber-600" />
                    Pause SLA
                  </button>
                )
              )}
            </div>
          )
        )}

        {isCancelled && activeTab === "lifecycle" && (
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold text-rose-700 bg-rose-50 border border-rose-200 px-2.5 py-1 rounded-md">
              Problem Cancelled
            </span>
            {canManage && (
              <button
                type="button"
                onClick={handleOpenReopen}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reactivate Problem
              </button>
            )}
          </div>
        )}
      </div>

      {/* Main Tab Content */}
      {activeTab === "lifecycle" ? (
        /* Compact Horizontal Arrow Progress Bar */
        <div className="px-3 sm:px-4 py-2.5 overflow-x-auto scrollbar-thin bg-slate-50/70 border-t border-slate-200">
          <div className="min-w-[640px] flex items-center">
            {PROBLEM_LIFECYCLE_STAGES.map((stage, idx) => {
              const isCurrent = idx === currentStageIndex;
              const isCompleted = currentStageIndex >= 0 && idx < currentStageIndex;
              const isNext = canManage && !isCancelled && idx === currentStageIndex + 1;

              // Connected Chevron Polygon:
              // First item: flat left, arrow point right
              // Middle items: arrow indent left, arrow point right
              // Last item: arrow indent left, flat right
              const clipStyle =
                idx === 0
                  ? { clipPath: "polygon(0% 0%, calc(100% - 12px) 0%, 100% 50%, calc(100% - 12px) 100%, 0% 100%)" }
                  : idx === PROBLEM_LIFECYCLE_STAGES.length - 1
                  ? { clipPath: "polygon(0% 0%, 100% 0%, 100% 100%, 0% 100%, 12px 50%)" }
                  : { clipPath: "polygon(0% 0%, calc(100% - 12px) 0%, 100% 50%, calc(100% - 12px) 100%, 0% 100%, 12px 50%)" };

              return (
                <div
                  key={stage.key}
                  style={clipStyle}
                  onClick={() => {
                    if (isNext) {
                      handleOpenAdvance(stage.key);
                    }
                  }}
                  title={
                    isCurrent
                      ? `Current Stage: ${stage.label}`
                      : isCompleted
                      ? `Completed: ${stage.label}`
                      : isNext
                      ? `Click to advance to ${stage.label}`
                      : stage.label
                  }
                  className={`relative flex-1 h-9 sm:h-10 flex items-center justify-center text-xs font-bold transition-all select-none px-2 sm:px-4 ${
                    idx > 0 ? "-ml-2.5" : ""
                  } ${
                    isCurrent
                      ? "bg-[#1B45A8] text-white z-20 shadow-sm ring-1 ring-blue-300"
                      : isCompleted
                      ? "bg-emerald-600 text-white z-10"
                      : isNext
                      ? "bg-blue-50 text-blue-900 border-l border-white hover:bg-blue-100 cursor-pointer z-10"
                      : "bg-slate-100 text-slate-500 z-0"
                  }`}
                >
                  <div className={`flex items-center gap-1.5 ${idx === 0 ? "pl-1" : "pl-2.5"} ${idx === PROBLEM_LIFECYCLE_STAGES.length - 1 ? "pr-1" : "pr-2"}`}>
                    {isCompleted ? (
                      <Check className="w-3.5 h-3.5 text-white shrink-0 stroke-[2.5]" />
                    ) : isCurrent ? (
                      <span className="relative flex h-2 w-2 shrink-0">
                        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-white opacity-75"></span>
                        <span className="relative inline-flex rounded-full h-2 w-2 bg-white"></span>
                      </span>
                    ) : isNext ? (
                      <span className="w-1.5 h-1.5 rounded-full bg-blue-500 shrink-0" />
                    ) : null}

                    <span className="truncate whitespace-nowrap text-[11.5px] sm:text-xs">
                      {"shortLabel" in stage ? stage.shortLabel : stage.label}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        /* Problem SLA Targets Grid */
        <div className="p-3 sm:p-4 bg-slate-50/60 border-t border-slate-200">
          {sla ? (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {renderStageTarget("Assessment SLA", sla.assessment)}
              {renderStageTarget("Root Cause Analysis (RCA)", sla.rca)}
              {renderStageTarget("Permanent Resolution SLA", sla.resolution)}
            </div>
          ) : (
            <div className="text-center py-6 text-xs text-slate-500">
              No SLA policy currently assigned to this problem.
            </div>
          )}
        </div>
      )}

      {/* ── Modal: General Stage Advance (e.g. New -> Assess, Assess -> RCA) ── */}
      {modalType === "advance" && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-xl max-w-md w-full p-6 animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 mb-4">
              <h3 className="text-base font-semibold text-slate-900 flex items-center gap-2">
                <ArrowRight className="w-5 h-5 text-blue-600" />
                Transition to {targetStatus}
              </h3>
              <button
                type="button"
                onClick={() => setModalType(null)}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {errorMsg && (
              <div className="mb-4 p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
            )}

            <p className="text-xs text-slate-600 mb-3">
              You are moving problem <strong className="text-slate-800">{problem.problem_number}</strong> from{" "}
              <span className="font-semibold text-blue-700">{normalizedStatus}</span> to{" "}
              <span className="font-semibold text-emerald-700">{targetStatus}</span>.
            </p>

            <div className="mb-4">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Investigation / Assessment Notes (Optional)
              </label>
              <textarea
                rows={3}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Enter scope observations, impacted services, or handoff notes..."
                className="w-full text-xs rounded-lg border border-slate-300 p-2.5 focus:outline-hidden focus:ring-2 focus:ring-blue-500"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setModalType(null)}
                className="px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 rounded-lg cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => executeTransition(targetStatus)}
                disabled={transitionMutation.isPending}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 text-white shadow-xs cursor-pointer disabled:opacity-50"
              >
                {transitionMutation.isPending ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    Transitioning...
                  </>
                ) : (
                  <>Confirm Transition</>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Modal: RCA -> Fix in Progress (Requires Root Cause) ── */}
      {modalType === "rca_fix" && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-xl max-w-lg w-full p-6 animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 mb-4">
              <h3 className="text-base font-semibold text-slate-900 flex items-center gap-2">
                <Wrench className="w-5 h-5 text-blue-600" />
                Proceed to Fix in Progress
              </h3>
              <button
                type="button"
                onClick={() => setModalType(null)}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {errorMsg && (
              <div className="mb-4 p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
            )}

            <div className="p-3 mb-4 rounded-lg bg-blue-50 border border-blue-200 text-blue-800 text-xs flex items-start gap-2">
              <HelpCircle className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
              <span>
                Advancing to <strong>Fix in Progress</strong> requires documenting the identified root cause.
              </span>
            </div>

            <div className="mb-4">
              <label className="block text-xs font-medium text-slate-800 mb-1">
                Root Cause Analysis (RCA) <span className="text-rose-500">*</span>
              </label>
              <textarea
                rows={3}
                value={rootCause}
                onChange={(e) => setRootCause(e.target.value)}
                placeholder="Explain the technical defect, bug, or environmental failure discovered..."
                className="w-full text-xs rounded-lg border border-slate-300 p-2.5 focus:outline-hidden focus:ring-2 focus:ring-blue-500"
              />
            </div>

            <div className="mb-4">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Planned Fix Strategy (Optional)
              </label>
              <textarea
                rows={2}
                value={permanentFix}
                onChange={(e) => setPermanentFix(e.target.value)}
                placeholder="Outline the planned code fix, architecture change, or patch..."
                className="w-full text-xs rounded-lg border border-slate-300 p-2.5 focus:outline-hidden focus:ring-2 focus:ring-blue-500"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setModalType(null)}
                className="px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 rounded-lg cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!rootCause.trim()) {
                    setErrorMsg("Root Cause Analysis (RCA) documentation is required to proceed with fix.");
                    return;
                  }
                  executeTransition("Fix in Progress", {
                    root_cause: rootCause.trim(),
                    permanent_fix_description: permanentFix.trim() || undefined,
                  });
                }}
                disabled={transitionMutation.isPending}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 text-white shadow-xs cursor-pointer disabled:opacity-50"
              >
                {transitionMutation.isPending ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    Submitting...
                  </>
                ) : (
                  <>Confirm & Begin Fix</>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Modal: Fix in Progress -> Resolved (Requires Permanent Fix & Resolution Code) ── */}
      {modalType === "resolve" && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-xl max-w-lg w-full p-6 animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 mb-4">
              <h3 className="text-base font-semibold text-slate-900 flex items-center gap-2">
                <Check className="w-5 h-5 text-emerald-600" />
                Resolve Problem
              </h3>
              <button
                type="button"
                onClick={() => setModalType(null)}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {errorMsg && (
              <div className="mb-4 p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
            )}

            <div className="p-3 mb-4 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <span>
                <strong>Problem Workflow Rule:</strong> A workaround alone does NOT resolve a problem.
                A verified permanent fix or software patch is strictly required to resolve the problem.
              </span>
            </div>

            <div className="mb-4">
              <label className="block text-xs font-medium text-slate-800 mb-1">
                Permanent Fix Description <span className="text-rose-500">*</span>
              </label>
              <textarea
                rows={3}
                value={permanentFix}
                onChange={(e) => setPermanentFix(e.target.value)}
                placeholder="Detail the code commit, patch release, architectural change, or hardware upgrade applied..."
                className="w-full text-xs rounded-lg border border-slate-300 p-2.5 focus:outline-hidden focus:ring-2 focus:ring-emerald-500"
              />
            </div>

            <div className="mb-4">
              <label className="block text-xs font-medium text-slate-800 mb-1">
                Resolution Code <span className="text-rose-500">*</span>
              </label>
              <select
                value={resolutionCode}
                onChange={(e) => setResolutionCode(e.target.value)}
                className="w-full text-xs rounded-lg border border-slate-300 p-2.5 focus:outline-hidden focus:ring-2 focus:ring-emerald-500 bg-white"
              >
                <option value="Permanent Fix Applied">Permanent Fix Applied</option>
                <option value="Software Patch Released">Software Patch Released</option>
                <option value="Configuration Update">Configuration Update</option>
                <option value="Hardware Replaced">Hardware Replaced</option>
                <option value="Vendor Patch Applied">Vendor Patch Applied</option>
                <option value="No Error Found">No Error Found</option>
              </select>
            </div>

            <div className="mb-4">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Resolution Verification Notes (Optional)
              </label>
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Document test cases, monitoring validation, or customer verification..."
                className="w-full text-xs rounded-lg border border-slate-300 p-2.5 focus:outline-hidden focus:ring-2 focus:ring-emerald-500"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setModalType(null)}
                className="px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 rounded-lg cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!permanentFix.trim()) {
                    setErrorMsg("A permanent fix description is required to resolve a problem.");
                    return;
                  }
                  executeTransition("Resolved", {
                    permanent_fix_description: permanentFix.trim(),
                    permanent_resolution: permanentFix.trim(),
                    resolution_code: resolutionCode,
                  });
                }}
                disabled={transitionMutation.isPending}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs cursor-pointer disabled:opacity-50"
              >
                {transitionMutation.isPending ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    Resolving...
                  </>
                ) : (
                  <>Confirm Resolution</>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Modal: Resolved -> Closed (Formal Problem Closure) ── */}
      {modalType === "close" && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-xl max-w-md w-full p-6 animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 mb-4">
              <h3 className="text-base font-semibold text-slate-900 flex items-center gap-2">
                <FolderCheck className="w-5 h-5 text-slate-800" />
                Formally Close Problem
              </h3>
              <button
                type="button"
                onClick={() => setModalType(null)}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {errorMsg && (
              <div className="mb-4 p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
            )}

            <p className="text-xs text-slate-600 mb-3">
              Formally close <strong className="text-slate-800">{problem.problem_number}</strong>. This concludes
              all investigation and verifies permanent resolution across linked incidents.
            </p>

            <div className="mb-3">
              <label className="block text-xs font-medium text-slate-800 mb-1">
                Closure Reason <span className="text-rose-500">*</span>
              </label>
              <select
                value={closureReason}
                onChange={(e) => setClosureReason(e.target.value)}
                className="w-full text-xs rounded-lg border border-slate-300 p-2.5 focus:outline-hidden focus:ring-2 focus:ring-slate-500 bg-white"
              >
                <option value="Root Cause Eliminated">Root Cause Eliminated</option>
                <option value="Known Error Documented in Knowledge Base">Known Error Documented in KB</option>
                <option value="Duplicate Problem Merged">Duplicate Problem Merged</option>
                <option value="Risk Accepted by Change Board">Risk Accepted by Change Board</option>
                <option value="Retired / Obsolete System">Retired / Obsolete System</option>
              </select>
            </div>

            <div className="mb-4">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Final Closure Notes
              </label>
              <textarea
                rows={3}
                value={closureNotes}
                onChange={(e) => setClosureNotes(e.target.value)}
                placeholder="Final summary of actions taken, patch IDs, and long-term stability results..."
                className="w-full text-xs rounded-lg border border-slate-300 p-2.5 focus:outline-hidden focus:ring-2 focus:ring-slate-500"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setModalType(null)}
                className="px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 rounded-lg cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  executeTransition("Closed", {
                    closure_reason: closureReason,
                    closure_notes: closureNotes.trim() || undefined,
                  });
                }}
                disabled={transitionMutation.isPending}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-slate-900 hover:bg-black text-white shadow-xs cursor-pointer disabled:opacity-50"
              >
                {transitionMutation.isPending ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    Closing...
                  </>
                ) : (
                  <>Formally Close Problem</>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Modal: Reopen Problem (From Resolved or Closed) ── */}
      {modalType === "reopen" && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-xl max-w-md w-full p-6 animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 mb-4">
              <h3 className="text-base font-semibold text-slate-900 flex items-center gap-2">
                <RotateCcw className="w-5 h-5 text-amber-600" />
                Reopen Problem
              </h3>
              <button
                type="button"
                onClick={() => setModalType(null)}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {errorMsg && (
              <div className="mb-4 p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
            )}

            <p className="text-xs text-slate-600 mb-3">
              Reopening <strong className="text-slate-800">{problem.problem_number}</strong> returns it to the
              active investigation workflow.
            </p>

            <div className="mb-3">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Return to Workflow Stage
              </label>
              <select
                value={targetStatus}
                onChange={(e) => setTargetStatus(e.target.value)}
                className="w-full text-xs rounded-lg border border-slate-300 p-2.5 focus:outline-hidden focus:ring-2 focus:ring-amber-500 bg-white"
              >
                <option value="Assess">Assess (Re-evaluate scope & impact)</option>
                <option value="RCA">RCA (Resume root cause investigation)</option>
                <option value="Fix in Progress">Fix in Progress (Resume fix development)</option>
              </select>
            </div>

            <div className="mb-4">
              <label className="block text-xs font-medium text-slate-800 mb-1">
                Reopen Justification <span className="text-rose-500">*</span>
              </label>
              <textarea
                rows={3}
                value={reopenReason}
                onChange={(e) => setReopenReason(e.target.value)}
                placeholder="Explain the recurrence, failed validation, or new evidence justifying reopening..."
                className="w-full text-xs rounded-lg border border-slate-300 p-2.5 focus:outline-hidden focus:ring-2 focus:ring-amber-500"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setModalType(null)}
                className="px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 rounded-lg cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!reopenReason.trim()) {
                    setErrorMsg("A justification reason is required to reopen this problem.");
                    return;
                  }
                  executeTransition(targetStatus, { reopen_reason: reopenReason.trim() });
                }}
                disabled={transitionMutation.isPending}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-amber-600 hover:bg-amber-700 text-white shadow-xs cursor-pointer disabled:opacity-50"
              >
                {transitionMutation.isPending ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    Reopening...
                  </>
                ) : (
                  <>Confirm Reopen</>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Modal: Pause Problem SLA ── */}
      {isPauseModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-xl max-w-md w-full p-6 animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 mb-4">
              <h3 className="text-base font-semibold text-slate-900 flex items-center gap-2">
                <PauseCircle className="w-5 h-5 text-amber-600" />
                Pause Problem SLA
              </h3>
              <button
                type="button"
                onClick={() => {
                  setIsPauseModalOpen(false);
                  setPauseReason("");
                  setSlaErrorMsg(null);
                }}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {slaErrorMsg && (
              <div className="mb-4 p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{slaErrorMsg}</span>
              </div>
            )}

            <p className="text-xs text-slate-600 mb-3">
              Pausing the SLA stops all timers and prevents breaches while awaiting third-party vendor fix,
              change freeze, or scheduled maintenance window.
            </p>

            <form onSubmit={handlePauseSla}>
              <div className="mb-4">
                <label className="block text-xs font-medium text-slate-800 mb-1">
                  Reason for Pause <span className="text-rose-500">*</span>
                </label>
                <textarea
                  rows={3}
                  value={pauseReason}
                  onChange={(e) => setPauseReason(e.target.value)}
                  placeholder="e.g. Awaiting vendor firmware patch, scheduled maintenance window..."
                  className="w-full text-xs rounded-lg border border-slate-300 p-2.5 focus:outline-hidden focus:ring-2 focus:ring-amber-500"
                  required
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => {
                    setIsPauseModalOpen(false);
                    setPauseReason("");
                    setSlaErrorMsg(null);
                  }}
                  className="px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={pauseSlaMutation.isPending}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-amber-600 hover:bg-amber-700 text-white shadow-xs cursor-pointer disabled:opacity-50"
                >
                  {pauseSlaMutation.isPending ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      Pausing...
                    </>
                  ) : (
                    <>Confirm Pause</>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
