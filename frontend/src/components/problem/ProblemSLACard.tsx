import React, { useState, useEffect } from "react";
import {
  Clock,
  AlertTriangle,
  PauseCircle,
  PlayCircle,
  CheckCircle2,
  ShieldAlert,
  Calendar,
  Globe,
  Info,
  X,
  Loader2,
  Timer
} from "lucide-react";
import {
  usePauseProblemSLA,
  useResumeProblemSLA,
  type Problem,
  type ProblemSLADetails,
  type ProblemSLATarget,
} from "../../hooks/useProblems";

interface ProblemSLACardProps {
  problem: Problem;
  canManage?: boolean;
  onRefresh?: () => void;
}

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

export function ProblemSLACard({ problem, canManage = true, onRefresh }: ProblemSLACardProps) {
  const sla = problem.sla;
  const pauseMutation = usePauseProblemSLA();
  const resumeMutation = useResumeProblemSLA();

  const [isPauseModalOpen, setIsPauseModalOpen] = useState(false);
  const [pauseReason, setPauseReason] = useState("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Dynamic live countdown tick
  const [nowTick, setNowTick] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNowTick(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  if (!sla) {
    return null;
  }

  const isPaused = Boolean(sla.is_paused);

  const handlePause = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!pauseReason.trim()) {
      setErrorMsg("A reason for pausing the Problem SLA is required.");
      return;
    }
    try {
      await pauseMutation.mutateAsync({
        problemId: problem.id,
        pause_reason: pauseReason.trim(),
      });
      setIsPauseModalOpen(false);
      setPauseReason("");
      if (onRefresh) onRefresh();
    } catch (err: any) {
      const msg = err.response?.data?.detail || err.message || "Failed to pause Problem SLA.";
      setErrorMsg(typeof msg === "string" ? msg : JSON.stringify(msg));
    }
  };

  const handleResume = async () => {
    setErrorMsg(null);
    try {
      await resumeMutation.mutateAsync({ problemId: problem.id });
      if (onRefresh) onRefresh();
    } catch (err: any) {
      const msg = err.response?.data?.detail || err.message || "Failed to resume Problem SLA.";
      setErrorMsg(typeof msg === "string" ? msg : JSON.stringify(msg));
    }
  };

  const renderStageTarget = (title: string, target?: ProblemSLATarget) => {
    if (!target) return null;

    // Calculate dynamic remaining if due_time is present and not completed
    let dynamicRemaining = target.remaining_seconds;
    if (target.due_time && !target.is_completed && !isPaused) {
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
            ) : isPaused && target.is_active ? (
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
    <div className="bg-white border border-slate-200 rounded-xl shadow-xs overflow-hidden mb-5">
      {/* Compact SLA Header */}
      <div className="px-4 py-2.5 bg-slate-50/90 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2 flex-wrap">
          <Timer className="w-3.5 h-3.5 text-[#1B45A8]" />
          <span className="text-xs font-bold text-slate-900">Problem SLA</span>
          <span className="text-[11px] px-2 py-0.5 rounded-md font-semibold bg-slate-200/80 text-slate-700">
            {sla.sla_name || "Standard Problem SLA"}
          </span>
          <span className="text-[11px] text-slate-500 hidden sm:inline-flex items-center gap-1">
            <Globe className="w-3 h-3 text-slate-400" />
            {sla.business_hours_mode} ({sla.timezone})
          </span>
          {/* Overall SLA Status Pill */}
          <span className={`text-[10.5px] font-bold px-2 py-0.5 rounded-md ${
            isPaused
              ? "bg-amber-100 text-amber-900 border border-amber-300"
              : sla.resolution?.is_breached || sla.assessment?.is_breached || sla.rca?.is_breached
              ? "bg-rose-100 text-rose-800 border border-rose-200"
              : sla.resolution?.is_completed
              ? "bg-emerald-100 text-emerald-800 border border-emerald-200"
              : "bg-blue-100 text-blue-800 border border-blue-200"
          }`}>
            {isPaused ? "Paused" : (sla.resolution?.is_breached || sla.assessment?.is_breached || sla.rca?.is_breached) ? "Breached" : sla.resolution?.is_completed ? "Met" : "Active"}
          </span>
        </div>

        {/* Controls: Pause / Resume Button */}
        <div className="flex items-center gap-2">
          {isPaused ? (
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-semibold text-amber-900 hidden md:inline">
                Reason: {sla.pause_reason || "Work Stopped"}
              </span>
              {canManage && (
                <button
                  type="button"
                  onClick={handleResume}
                  disabled={resumeMutation.isPending}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs cursor-pointer disabled:opacity-50"
                >
                  <PlayCircle className="w-3.5 h-3.5" />
                  Resume SLA
                </button>
              )}
            </div>
          ) : (
            canManage &&
            problem.status !== "Resolved" &&
            problem.status !== "Closed" && (
              <button
                type="button"
                onClick={() => setIsPauseModalOpen(true)}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-lg bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 shadow-2xs cursor-pointer"
              >
                <PauseCircle className="w-3.5 h-3.5 text-slate-500" />
                Pause SLA
              </button>
            )
          )}
        </div>
      </div>

      {/* Compact Targets Strip (Assessment, RCA, Resolution) */}
      <div className="p-3">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
          {renderStageTarget("Assessment SLA", sla.assessment)}
          {renderStageTarget("Root Cause Analysis (RCA)", sla.rca)}
          {renderStageTarget("Permanent Resolution SLA", sla.resolution)}
        </div>

        {/* Compact Audit Note */}
        {sla.total_paused_minutes > 0 && (
          <div className="mt-2 pt-2 border-t border-slate-100 text-[10.5px] text-slate-500 flex items-center justify-between">
            <span>
              Total pause accrued: <strong>{sla.total_paused_minutes}m</strong> (due dates extended).
            </span>
            <span className="text-slate-400">Problem SLA Engine</span>
          </div>
        )}
      </div>

      {/* ── Modal: Pause SLA ── */}
      {isPauseModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-xl max-w-md w-full p-6 animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 mb-4">
              <h3 className="text-base font-semibold text-slate-900 flex items-center gap-2">
                <PauseCircle className="w-5 h-5 text-amber-600" />
                Pause Problem SLA Countdown
              </h3>
              <button
                type="button"
                onClick={() => setIsPauseModalOpen(false)}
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

            <p className="text-xs text-slate-600 mb-4">
              Pausing the SLA stops the clock on Assessment, RCA, and Resolution timers.
              When resumed, deadlines are shifted by the elapsed paused period.
            </p>

            <form onSubmit={handlePause}>
              <div className="mb-4">
                <label className="block text-xs font-medium text-slate-800 mb-1">
                  Reason for SLA Pause <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  value={pauseReason}
                  onChange={(e) => setPauseReason(e.target.value)}
                  placeholder="e.g., Awaiting 3rd party vendor defect reproduction build"
                  className="w-full text-xs rounded-lg border border-slate-300 p-2.5 focus:outline-hidden focus:ring-2 focus:ring-amber-500"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsPauseModalOpen(false)}
                  className="px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={pauseMutation.isPending}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-amber-600 hover:bg-amber-700 text-white shadow-xs cursor-pointer disabled:opacity-50"
                >
                  {pauseMutation.isPending ? (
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

