/**
 * Scaloz ITSM - Agent Workload & Utilization Utilities
 *
 * Provides accurate, dynamic technician workload capacity and utilization
 * percentage calculations across dashboards, reports, and team queues.
 */

import type { AssignmentGroup } from "../hooks/useAssignmentGroups";
import type { Incident } from "../hooks/useIncidents";

/** Default fallback capacity limit per technician if no group limit is configured */
export const DEFAULT_WORKLOAD_LIMIT = 50;

export interface AgentWorkloadInfo {
  id: string;
  name: string;
  email: string;
  assignedCount: number;
  activeCount: number;
  workloadLimit: number;
  utilizationPercentage: number;
  formattedUtilization: string;
  barWidth: number;
  barColor: string;
  isOverloaded: boolean;
}

/**
 * Calculates technician utilization percentage without artificial caps at 100%.
 *
 * Formula: utilization_percentage = (active_incident_count / configured_workload_limit) * 100
 *
 * Example: (416 active / 10,000 limit) * 100 = 4.16%
 */
export function calculateUtilizationPercentage(
  activeIncidentCount: number,
  configuredWorkloadLimit?: number | null
): number {
  const limit =
    typeof configuredWorkloadLimit === "number" && configuredWorkloadLimit > 0
      ? configuredWorkloadLimit
      : DEFAULT_WORKLOAD_LIMIT;

  const count =
    typeof activeIncidentCount === "number" && activeIncidentCount > 0
      ? activeIncidentCount
      : 0;

  if (count === 0) {
    return 0;
  }

  const raw = (count / limit) * 100;
  // Round to 2 decimal places to avoid floating point precision artifacts
  return Math.round(raw * 100) / 100;
}

/**
 * Formats utilization percentage for display in labels and KPI cards.
 *
 * - 0% for zero incidents
 * - 4.16% for 416 active incidents with 10,000 capacity
 * - 100% for full capacity
 * - 120% or 120.5% for overloaded capacity
 */
export function formatUtilization(utilizationPercentage: number): string {
  if (!utilizationPercentage || utilizationPercentage <= 0) {
    return "0%";
  }
  if (Number.isInteger(utilizationPercentage)) {
    return `${utilizationPercentage}%`;
  }
  const rounded = Math.round(utilizationPercentage * 100) / 100;
  return `${rounded}%`;
}

/**
 * Determines whether technician active workload exceeds configured capacity.
 */
export function isCapacityExceeded(utilizationPercentage: number): boolean {
  return typeof utilizationPercentage === "number" && utilizationPercentage > 100;
}

/**
 * Returns the CSS width percentage for the progress bar (clamped between 0 and 100).
 */
export function getUtilizationBarWidth(utilizationPercentage: number): number {
  if (!utilizationPercentage || utilizationPercentage <= 0) return 0;
  return Math.min(100, Math.max(0, utilizationPercentage));
}

/**
 * Returns the theme-compatible color variable for utilization bar.
 * Overloaded (>100%) or critical (>80%) uses critical red.
 */
export function getUtilizationBarColor(utilizationPercentage: number): string {
  if (utilizationPercentage > 80) {
    return "var(--critical, #B91C1C)";
  }
  if (utilizationPercentage > 50) {
    return "var(--medium, #5CBFED)";
  }
  return "var(--accent, #1B45A8)";
}

/**
 * Dynamically resolves an agent's configured workload limit (max active tickets)
 * from assignment group settings, team memberships, or assigned tickets.
 */
export function resolveTechnicianWorkloadLimit(
  agent: {
    id?: string;
    email?: string;
    full_name?: string;
    name?: string;
    assignment_group_id?: string;
    group_name?: string;
    group_id?: string;
  },
  groups: AssignmentGroup[] = [],
  incidents: Incident[] = [],
  defaultLimit: number = DEFAULT_WORKLOAD_LIMIT
): number {
  const agentId = agent.id;
  const agentName = (agent.full_name || agent.name || "").trim().toLowerCase();
  const agentEmail = (agent.email || "").trim().toLowerCase();
  const directGroupId = agent.assignment_group_id || agent.group_id;

  // 1. Direct group ID match on user profile
  if (directGroupId) {
    const matchedGroup = groups.find((g) => g.id === directGroupId);
    if (matchedGroup?.max_active_tickets && matchedGroup.max_active_tickets > 0) {
      return matchedGroup.max_active_tickets;
    }
  }

  // 2. Direct group name match on user profile
  if (agent.group_name) {
    const targetName = agent.group_name.trim().toLowerCase();
    const matchedGroup = groups.find((g) => g.name && g.name.trim().toLowerCase() === targetName);
    if (matchedGroup?.max_active_tickets && matchedGroup.max_active_tickets > 0) {
      return matchedGroup.max_active_tickets;
    }
  }

  // 3. Match membership in group members / engineers list
  if (agentId) {
    const memberGroup = groups.find(
      (g) =>
        g.members?.some((m) => m.user_id === agentId) ||
        g.engineers?.some((e) => e.id === agentId)
    );
    if (memberGroup?.max_active_tickets && memberGroup.max_active_tickets > 0) {
      return memberGroup.max_active_tickets;
    }
  }

  // 4. Trace group from agent's assigned tickets
  if (incidents && incidents.length > 0) {
    const agentTickets = incidents.filter((i) => {
      const matchId = agentId && (i.assigned_to_id === agentId || (i as any).assigned_to_user_id === agentId);
      const matchName =
        agentName &&
        (i.assigned_to_name?.toLowerCase() === agentName ||
          i.assigned_to?.full_name?.toLowerCase() === agentName);
      const matchEmail = agentEmail && i.assigned_to?.email?.toLowerCase() === agentEmail;
      return matchId || matchName || matchEmail;
    });

    const ticketGroupLimits: number[] = [];
    for (const t of agentTickets) {
      const tGroupId = t.assignment_group_id;
      const tGroupName = (t.assigned_group || (t as any).assignment_group_name || "").trim().toLowerCase();

      const matched = groups.find(
        (g) =>
          (tGroupId && g.id === tGroupId) ||
          (tGroupName && g.name && g.name.trim().toLowerCase() === tGroupName)
      );
      if (matched?.max_active_tickets && matched.max_active_tickets > 0) {
        ticketGroupLimits.push(matched.max_active_tickets);
      }
    }

    if (ticketGroupLimits.length > 0) {
      // If agent handles tickets across groups, return the highest configured limit
      return Math.max(...ticketGroupLimits);
    }
  }

  // 5. Fallback to default
  return defaultLimit;
}

/**
 * Calculates team-wide average utilization percentage across engineers.
 */
export function calculateTeamAverageUtilization(
  utilizationPercentages: number[]
): number {
  if (!utilizationPercentages || utilizationPercentages.length === 0) return 0;
  const valid = utilizationPercentages.filter(
    (u) => typeof u === "number" && !isNaN(u)
  );
  if (valid.length === 0) return 0;
  const avg = valid.reduce((sum, u) => sum + u, 0) / valid.length;
  return Math.round(avg * 100) / 100;
}

/**
 * Calculates team-wide capacity utilization (total active / total capacity).
 */
export function calculateTeamAggregateUtilization(
  totalActiveCount: number,
  totalCapacityLimit: number
): number {
  if (!totalCapacityLimit || totalCapacityLimit <= 0) return 0;
  const raw = (totalActiveCount / totalCapacityLimit) * 100;
  return Math.round(raw * 100) / 100;
}

/**
 * Determines whether a user's role represents an actual support agent / engineer / technician.
 * Strictly excludes administrators, managers, and end-users.
 */
export function isAgentRole(role?: string | null): boolean {
  if (!role) return false;
  const r = role.toLowerCase().trim();
  // Strictly exclude admin, manager, customer, and end-user roles
  if (
    r.includes("admin") ||
    r.includes("manager") ||
    r === "user" ||
    r === "employee" ||
    r === "viewer" ||
    r === "customer" ||
    r === "requester"
  ) {
    return false;
  }
  return (
    r.includes("agent") ||
    r.includes("engineer") ||
    r.includes("technician") ||
    r.includes("tech") ||
    r === "service_desk"
  );
}

/**
 * Validates if a user candidate is an agent, inspecting both role and name/email fallback.
 */
export function isAgentCandidate(user?: {
  role?: string | null;
  full_name?: string | null;
  name?: string | null;
  email?: string | null;
} | null): boolean {
  if (!user) return false;
  if (user.role) {
    return isAgentRole(user.role);
  }
  const name = (user.full_name || user.name || user.email || "").toLowerCase().trim();
  if (name.includes("admin") || name.includes("manager")) {
    return false;
  }
  return name.includes("agent") || name.includes("engineer") || name.includes("tech");
}
