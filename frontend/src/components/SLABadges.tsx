import React, { useState, useEffect } from "react";
import { Clock, CheckCircle, AlertTriangle, PauseCircle } from "lucide-react";
import type { Incident } from "../hooks/useIncidents";
import { formatIST, parseUTC } from "../utils/dateUtils";

interface SLABadgeProps {
  incident: Incident;
}

function getDateMs(dateVal?: string | Date | null): number | null {
  const d = parseUTC(dateVal);
  return d && !isNaN(d.getTime()) ? d.getTime() : null;
}

function formatHHMMSS(totalSeconds: number): string {
  const absSec = Math.abs(Math.floor(totalSeconds));
  const h = Math.floor(absSec / 3600);
  const m = Math.floor((absSec % 3600) / 60);
  const s = absSec % 60;
  return `${h.toString().padStart(2, "0")}:${m.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}`;
}

function formatShortDuration(totalSeconds: number): string {
  const absSec = Math.abs(Math.floor(totalSeconds));
  const h = Math.floor(absSec / 3600);
  const m = Math.floor((absSec % 3600) / 60);
  if (h > 0) {
    return m > 0 ? `${h}h ${m}m` : `${h}h`;
  }
  if (m === 0 && absSec > 0) {
    return `${absSec}s`;
  }
  return `${m}m`;
}

function formatLongDuration(totalSeconds: number): string {
  const absSec = Math.abs(Math.floor(totalSeconds));
  const h = Math.floor(absSec / 3600);
  const m = Math.floor((absSec % 3600) / 60);
  const s = absSec % 60;
  const hStr = h === 1 ? "1 hour" : `${h} hours`;
  const mStr = m === 1 ? "1 minute" : `${m} minutes`;
  if (h > 0) {
    return m > 0 ? `${hStr} ${mStr}` : hStr;
  }
  if (m === 0 && absSec > 0) {
    return s === 1 ? "1 second" : `${s} seconds`;
  }
  return mStr;
}

export function hasConfiguredSLATiers(incident?: any): boolean {
  try {
    if (!incident) return false;
    // Internal MSP incident without SLA configuration
    if (!incident.customer_id && !incident.customer_name && !incident.sla_id && !incident.response_sla_due && !incident.resolution_sla_due) {
      return false;
    }
    if (incident.response_sla_due || incident.resolution_sla_due) {
      return true;
    }
    if (incident.response_sla?.status && incident.response_sla.status.toLowerCase() !== "none") {
      return true;
    }
    if (incident.resolution_sla?.status && incident.resolution_sla.status.toLowerCase() !== "none") {
      return true;
    }
  } catch (e) {
    /* fallback */
  }
  return false;
}

// ============================================================================
// 1. RESPONSE SLA BADGE (Enterprise Compact with UTC-Safe Parsing & Fresh Escalation SLA)
// ============================================================================
export const InitialResponseSLABadge = React.memo(function InitialResponseSLABadge(props: SLABadgeProps) {
  const incident = props.ticket || props.incident;
  const [now, setNow] = useState<number>(Date.now());

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  if (!incident) return null;
  if (!hasConfiguredSLATiers(incident) || !incident.response_sla_due) {
    return (
      <div className="inline-flex justify-center" title="No Response SLA Policy Assigned">
        <span className="inline-flex items-center gap-1 rounded-md bg-slate-100/90 px-2.5 py-1 text-[13px] font-bold text-slate-500 border border-slate-200 shadow-2xs min-w-[75px] justify-center whitespace-nowrap">
          None
        </span>
      </div>
    );
  }

  const backendSLA = incident.response_sla;
  const isEscalated = incident.status === "Pending MSP" || incident.waiting_for_msp === true || incident.is_escalated === true || Boolean(incident.escalated_at) || incident.status === "Escalated" || incident.status === "Escalated to MSP";
  const startRaw = incident.response_sla_start || (isEscalated ? incident.escalated_at : null) || incident.created_at;
  const slaStartMs = getDateMs(startRaw) ?? now;

  const rawAck = incident.accepted_at || incident.acknowledged_at;
  let ackMs: number | null = null;
  if (rawAck) {
    const ackObj = getDateMs(rawAck);
    if (ackObj !== null) {
      if (!isEscalated || ackObj >= slaStartMs) {
        ackMs = ackObj;
      }
    }
  }

  const hasAssignee = Boolean(incident.assigned_to_id || incident.assigned_to_name);
  const isInProgressOrBeyond = [
    "Assigned",
    "In Progress",
    "Work In Progress",
    "Waiting for Customer",
    "Pending Customer",
    "Pending Vendor",
    "On Hold",
    "Resolved",
    "Closed"
  ].includes(incident.status);

  const isAck = ackMs !== null || hasAssignee || isInProgressOrBeyond || (backendSLA && (backendSLA.status === "met" || (backendSLA.status as any) === "Met"));
  const isPaused = Boolean(incident.sla_paused) || incident.status === "On Hold" || incident.status === "Waiting for Customer" || incident.status === "Pending Customer" || incident.status === "Pending Vendor";
  
  const pausedSeconds = incident.total_paused_seconds || 0;
  const respDueMs = getDateMs(incident.response_sla_due);
  if (!respDueMs) {
    return (
      <div className="inline-flex justify-center" title="No Response SLA Policy Assigned">
        <span className="inline-flex items-center gap-1 rounded-md bg-slate-100/90 px-2.5 py-1 text-[13px] font-bold text-slate-500 border border-slate-200 shadow-2xs min-w-[75px] justify-center whitespace-nowrap">
          None
        </span>
      </div>
    );
  }
  const dueTimeMs = respDueMs;
  const targetSeconds = Math.max(1, Math.floor((respDueMs - slaStartMs) / 1000));
  const dueFormatted = formatIST(new Date(dueTimeMs));

  // Explicit Breached Check takes precedence
  const isExplicitBreached = Boolean(
    incident.response_breached === true ||
    (backendSLA && (backendSLA.status === "breached" || (backendSLA.status as any) === "Breached"))
  );
  if (isExplicitBreached) {
    let breachedSec: number;
    if (isAck) {
      const effectiveAckMs =
        ackMs ||
        (incident.resolved_at ? getDateMs(incident.resolved_at) : null) ||
        (incident.closed_at ? getDateMs(incident.closed_at) : null) ||
        (incident.updated_at ? getDateMs(incident.updated_at) : null) ||
        now;
      const durSec = Math.max(0, Math.floor((effectiveAckMs - slaStartMs) / 1000) - pausedSeconds);
      const calcBreach = durSec - targetSeconds;
      const apiBreach = typeof backendSLA?.breached_by_seconds === "number" ? backendSLA.breached_by_seconds : 0;
      breachedSec = Math.max(1, calcBreach > 0 ? calcBreach : apiBreach);
    } else {
      const effectiveDueTimeMs = dueTimeMs + (pausedSeconds * 1000);
      const liveBreach = Math.floor((now - effectiveDueTimeMs) / 1000);
      const apiBreach = typeof backendSLA?.breached_by_seconds === "number" ? backendSLA.breached_by_seconds : 0;
      breachedSec = Math.max(1, liveBreach, apiBreach);
    }
    const tooltip = `Response SLA Breached\nBreached by ${formatLongDuration(breachedSec)}`;
    return (
      <div className="inline-flex justify-center" title={tooltip}>
        <span className="inline-flex items-center gap-1 rounded-md bg-red-50 px-2.5 py-1 text-[13px] font-extrabold text-red-700 border border-red-200 shadow-2xs cursor-help min-w-[85px] justify-center whitespace-nowrap">
          <AlertTriangle className="h-3.5 w-3.5 text-red-600 shrink-0" />
          +{formatShortDuration(breachedSec)}
        </span>
      </div>
    );
  }

  // Met State
  if (isAck) {
    const effectiveAckMs =
      ackMs ||
      (incident.resolved_at ? getDateMs(incident.resolved_at) : null) ||
      (incident.closed_at ? getDateMs(incident.closed_at) : null) ||
      (incident.updated_at ? getDateMs(incident.updated_at) : null) ||
      slaStartMs;
    const durSec = Math.max(0, Math.floor((effectiveAckMs - slaStartMs) / 1000) - pausedSeconds);

    if (durSec <= targetSeconds || (backendSLA && backendSLA.status === "met")) {
      const tooltip = `Response SLA Met\nResponded in ${formatLongDuration(durSec)}`;
      return (
        <div className="inline-flex justify-center" title={tooltip}>
          <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2.5 py-1 text-[13px] font-bold text-emerald-700 border border-emerald-200 shadow-2xs cursor-help min-w-[85px] justify-center whitespace-nowrap">
            <CheckCircle className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
            Met
          </span>
        </div>
      );
    } else {
      const breachedSec = Math.max(1, durSec - targetSeconds);
      const tooltip = `Response SLA Breached\nBreached by ${formatLongDuration(breachedSec)}`;
      return (
        <div className="inline-flex justify-center" title={tooltip}>
          <span className="inline-flex items-center gap-1 rounded-md bg-red-50 px-2.5 py-1 text-[13px] font-extrabold text-red-700 border border-red-200 shadow-2xs cursor-help min-w-[85px] justify-center whitespace-nowrap">
            <AlertTriangle className="h-3.5 w-3.5 text-red-600 shrink-0" />
            +{formatShortDuration(breachedSec)}
          </span>
        </div>
      );
    }
  }

  // Paused State
  if (isPaused || (backendSLA && backendSLA.status === "paused")) {
    const tooltip = `Response SLA Paused\nReason: ${incident.hold_reason || incident.status}`;
    return (
      <div className="inline-flex justify-center" title={tooltip}>
        <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2.5 py-1 text-[13px] font-semibold text-slate-700 border border-slate-300 shadow-2xs cursor-help min-w-[85px] justify-center whitespace-nowrap">
          <PauseCircle className="h-3.5 w-3.5 text-slate-500 shrink-0" />
          Paused
        </span>
      </div>
    );
  }

  // Calculate effective due time accounting for all paused seconds (mirrors backend logic)
  const effectiveDueTimeMs = dueTimeMs + (pausedSeconds * 1000);
  const rawRemainingSec = Math.floor((effectiveDueTimeMs - now) / 1000);
  // Cap remaining seconds at targetSeconds to prevent client-server clock drift from displaying extra time
  const remainingSec = rawRemainingSec < 0 ? rawRemainingSec : Math.min(targetSeconds, rawRemainingSec);

  // Breached State
  if (remainingSec < 0) {
    const breachedSec = Math.abs(remainingSec);
    const tooltip = `Response SLA Breached\nBreached by ${formatLongDuration(breachedSec)}`;
    return (
      <div className="inline-flex justify-center" title={tooltip}>
        <span className="inline-flex items-center gap-1 rounded-md bg-red-50 px-2.5 py-1 text-[13px] font-extrabold text-red-700 border border-red-200 shadow-2xs cursor-help min-w-[85px] justify-center whitespace-nowrap">
          <AlertTriangle className="h-3.5 w-3.5 text-red-600 shrink-0" />
          +{formatShortDuration(breachedSec)}
        </span>
      </div>
    );
  }

  // Near Breach State (<= 15 mins)
  if (remainingSec <= 900) {
    const tooltip = `Response SLA Near Breach\nDue: ${dueFormatted}\nRemaining: ${formatHHMMSS(remainingSec)}`;
    return (
      <div className="inline-flex justify-center" title={tooltip}>
        <span className="inline-flex items-center gap-1 rounded-md bg-[#EEF6FD] px-2.5 py-1 text-[13px] font-extrabold text-[#B45309] border border-[#CFE3F6] shadow-2xs cursor-help min-w-[96px] justify-center whitespace-nowrap tabular-nums">
          <Clock className="h-3.5 w-3.5 text-[#B45309] shrink-0" />
          <span className="tabular-nums font-mono tracking-tight text-[12.5px]">{formatHHMMSS(remainingSec)}</span>
        </span>
      </div>
    );
  }

  // Running State
  const tooltip = `Response SLA Running\nDue: ${dueFormatted}\nRemaining: ${formatHHMMSS(remainingSec)}`;
  return (
    <div className="inline-flex justify-center" title={tooltip}>
      <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2.5 py-1 text-[13px] font-extrabold text-emerald-800 border border-emerald-200 shadow-2xs cursor-help min-w-[96px] justify-center whitespace-nowrap tabular-nums">
        <Clock className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
        <span className="tabular-nums font-mono tracking-tight text-[12.5px]">{formatHHMMSS(remainingSec)}</span>
      </span>
    </div>
  );
});

// Alias for Response SLA
export const ResponseSLABadge = InitialResponseSLABadge;

// ============================================================================
// 2. RESOLUTION SLA BADGE (Enterprise Compact with UTC-Safe Parsing & Fresh Escalation SLA)
// ============================================================================
export const ResolutionSLABadge = React.memo(function ResolutionSLABadge(props: SLABadgeProps) {
  const incident = props.ticket || props.incident;
  const [now, setNow] = useState<number>(Date.now());

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  if (!incident) return null;
  if (!hasConfiguredSLATiers(incident) || !incident.resolution_sla_due) {
    return (
      <div className="inline-flex justify-center" title="No Resolution SLA Policy Assigned">
        <span className="inline-flex items-center gap-1 rounded-md bg-slate-100/90 px-2.5 py-1 text-[13px] font-bold text-slate-500 border border-slate-200 shadow-2xs min-w-[75px] justify-center whitespace-nowrap">
          None
        </span>
      </div>
    );
  }

  const backendSLA = incident.resolution_sla;
  const isResolved = incident.status === "Resolved" || incident.status === "Closed";
  const isPaused = Boolean(incident.sla_paused) || incident.status === "On Hold" || incident.status === "Waiting for Customer" || incident.status === "Pending Customer" || incident.status === "Pending Vendor";
  
  const isEscalated = incident.status === "Pending MSP" || incident.waiting_for_msp === true || incident.is_escalated === true || Boolean(incident.escalated_at) || incident.status === "Escalated" || incident.status === "Escalated to MSP";
  const startRaw = incident.resolution_sla_start || (isEscalated ? incident.escalated_at : null) || incident.created_at;
  const slaStartMs = getDateMs(startRaw) ?? now;

  const pausedSeconds = incident.total_paused_seconds || 0;
  const resDueMs = getDateMs(incident.resolution_sla_due);
  if (!resDueMs) {
    return (
      <div className="inline-flex justify-center" title="No Resolution SLA Policy Assigned">
        <span className="inline-flex items-center gap-1 rounded-md bg-slate-100/90 px-2.5 py-1 text-[13px] font-bold text-slate-500 border border-slate-200 shadow-2xs min-w-[75px] justify-center whitespace-nowrap">
          None
        </span>
      </div>
    );
  }
  const dueTimeMs = resDueMs;
  const targetSeconds = Math.max(1, Math.floor((resDueMs - slaStartMs) / 1000));
  const dueFormatted = formatIST(new Date(dueTimeMs));

  // Resolved / Met State
  if (isResolved || (backendSLA && (backendSLA.status === "met" || (backendSLA.status as any) === "Met"))) {
    const resMs = getDateMs(incident.resolved_at) || getDateMs(incident.closed_at) || slaStartMs;
    const durSec = Math.max(0, Math.floor((resMs - slaStartMs) / 1000) - pausedSeconds);

    if (durSec <= targetSeconds) {
      const tooltip = `Resolution SLA Met\nResolved in ${formatLongDuration(durSec)}`;
      return (
        <div className="inline-flex justify-center" title={tooltip}>
          <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2.5 py-1 text-[13px] font-bold text-emerald-700 border border-emerald-200 shadow-2xs cursor-help min-w-[85px] justify-center whitespace-nowrap">
            <CheckCircle className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
            Met
          </span>
        </div>
      );
    } else {
      const breachedSec = durSec - targetSeconds;
      const tooltip = `Resolution SLA Breached\nBreached by ${formatLongDuration(breachedSec)}`;
      return (
        <div className="inline-flex justify-center" title={tooltip}>
          <span className="inline-flex items-center gap-1 rounded-md bg-red-50 px-2.5 py-1 text-[13px] font-extrabold text-red-700 border border-red-200 shadow-2xs cursor-help min-w-[85px] justify-center whitespace-nowrap">
            <AlertTriangle className="h-3.5 w-3.5 text-red-600 shrink-0" />
            +{formatShortDuration(breachedSec)}
          </span>
        </div>
      );
    }
  }

  // Paused State
  if (isPaused || (backendSLA && backendSLA.status === "paused")) {
    const tooltip = `Resolution SLA Paused\nReason: ${incident.hold_reason || incident.status}`;
    return (
      <div className="inline-flex justify-center" title={tooltip}>
        <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2.5 py-1 text-[13px] font-semibold text-slate-700 border border-slate-300 shadow-2xs cursor-help min-w-[85px] justify-center whitespace-nowrap">
          <PauseCircle className="h-3.5 w-3.5 text-slate-500 shrink-0" />
          Paused
        </span>
      </div>
    );
  }

  // Calculate effective due time accounting for all paused seconds (mirrors backend logic)
  const effectiveDueTimeMs = dueTimeMs + (pausedSeconds * 1000);
  const rawRemainingSec = Math.floor((effectiveDueTimeMs - now) / 1000);
  // Cap remaining seconds at targetSeconds to prevent client-server clock drift from displaying extra time
  const remainingSec = rawRemainingSec < 0 ? rawRemainingSec : Math.min(targetSeconds, rawRemainingSec);

  // Breached State
  if (remainingSec < 0 || (incident.resolution_breached === true && !isResolved && !isPaused)) {
    const breachedSec = Math.max(1, Math.abs(remainingSec));
    const tooltip = `Resolution SLA Breached\nBreached by ${formatLongDuration(breachedSec)}`;
    return (
      <div className="inline-flex justify-center" title={tooltip}>
        <span className="inline-flex items-center gap-1 rounded-md bg-red-50 px-2.5 py-1 text-[13px] font-extrabold text-red-700 border border-red-200 shadow-2xs cursor-help min-w-[96px] justify-center whitespace-nowrap tabular-nums">
          <AlertTriangle className="h-3.5 w-3.5 text-red-600 shrink-0" />
          <span className="tabular-nums font-mono tracking-tight text-[12.5px]">+{formatHHMMSS(breachedSec)}</span>
        </span>
      </div>
    );
  }

  // Near Breach / At Risk State (<= 30 mins OR <= 30% of target duration remaining)
  const isNearBreach = remainingSec <= 1800 || (targetSeconds > 0 && (remainingSec / targetSeconds) <= 0.30);
  if (isNearBreach) {
    const tooltip = `Resolution SLA Near Breach / At Risk\nDue: ${dueFormatted}\nRemaining: ${formatHHMMSS(remainingSec)}`;
    return (
      <div className="inline-flex justify-center" title={tooltip}>
        <span className="inline-flex items-center gap-1 rounded-md bg-[#EEF6FD] px-2.5 py-1 text-[13px] font-extrabold text-[#B45309] border border-[#CFE3F6] shadow-2xs cursor-help min-w-[96px] justify-center whitespace-nowrap tabular-nums">
          <Clock className="h-3.5 w-3.5 text-[#B45309] shrink-0" />
          <span className="tabular-nums font-mono tracking-tight text-[12.5px]">{formatHHMMSS(remainingSec)}</span>
        </span>
      </div>
    );
  }

  // Running State
  const tooltip = `Resolution SLA Running\nDue: ${dueFormatted}\nRemaining: ${formatHHMMSS(remainingSec)}`;
  return (
    <div className="inline-flex justify-center" title={tooltip}>
      <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2.5 py-1 text-[13px] font-extrabold text-emerald-800 border border-emerald-200 shadow-2xs cursor-help min-w-[96px] justify-center whitespace-nowrap tabular-nums">
        <Clock className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
        <span className="tabular-nums font-mono tracking-tight text-[12.5px]">{formatHHMMSS(remainingSec)}</span>
      </span>
    </div>
  );
});
