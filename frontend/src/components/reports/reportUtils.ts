import { CHART_TOKENS } from "../../lib/chartTheme";

export const getIncidentsRoute = (user: any, params: Record<string, string> = {}) => {
  const isCustomerUser = Boolean(user?.customer_id || user?.customer_slug);
  const customerSlug = isCustomerUser
    ? (user?.customer_slug || (user?.customer_code ? user.customer_code.toLowerCase() : "")).trim()
    : "";
  const prefix = customerSlug ? `/${customerSlug}/incidents` : "/incidents";
  const searchParams = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== "") {
      searchParams.set(k, v);
    }
  });
  const q = searchParams.toString();
  return q ? `${prefix}?${q}` : prefix;
};

export const getIncidentDetailRoute = (user: any, ticketId: string) => {
  const isCustomerUser = Boolean(user?.customer_id || user?.customer_slug);
  const customerSlug = isCustomerUser
    ? (user?.customer_slug || (user?.customer_code ? user.customer_code.toLowerCase() : "")).trim()
    : "";
  return customerSlug ? `/${customerSlug}/incidents/${ticketId}` : `/incidents/${ticketId}`;
};

export const CANONICAL_PRIORITIES = [
  "P1 - Critical",
  "P2 - High",
  "P3 - Moderate",
  "P4 - Low",
] as const;

export const normalizePriority = (priority?: string): string => {
  if (!priority) return "P4 - Low";
  const p = priority.toLowerCase().trim();
  if (p.includes("1") || p.includes("critical")) return "P1 - Critical";
  if (p.includes("2") || p.includes("high")) return "P2 - High";
  if (p.includes("3") || p.includes("moderate") || p.includes("medium") || p.includes("mod")) return "P3 - Moderate";
  if (p.includes("4") || p.includes("low")) return "P4 - Low";
  return "P4 - Low";
};

export const normalizePriorityDistribution = (
  items?: Array<{ name: string; count: number; [key: string]: any }>
): Array<{ name: string; count: number }> => {
  if (!items || items.length === 0) return [];
  const map: Record<string, number> = {
    "P1 - Critical": 0,
    "P2 - High": 0,
    "P3 - Moderate": 0,
    "P4 - Low": 0,
  };
  items.forEach((item) => {
    const key = normalizePriority(item.name || (item as any).priority);
    map[key] = (map[key] || 0) + (Number(item.count) || 0);
  });
  return CANONICAL_PRIORITIES
    .map((name) => ({ name, count: map[name] }))
    .filter((entry) => entry.count > 0);
};

export const PRIORITY_COLORS: Record<string, string> = {
  "P1 - Critical": CHART_TOKENS.ord1, // P1 Critical (Darkest blue)
  "P1": CHART_TOKENS.ord1,
  "Critical": CHART_TOKENS.ord1,
  "1 - Critical": CHART_TOKENS.ord1,
  "P2 - High": CHART_TOKENS.ord2,     // P2 High
  "P2": CHART_TOKENS.ord2,
  "High": CHART_TOKENS.ord2,
  "2 - High": CHART_TOKENS.ord2,
  "P3 - Moderate": CHART_TOKENS.ord3, // P3 Moderate
  "P3 - Medium": CHART_TOKENS.ord3,
  "P3": CHART_TOKENS.ord3,
  "Medium": CHART_TOKENS.ord3,
  "Moderate": CHART_TOKENS.ord3,
  "3 - Moderate": CHART_TOKENS.ord3,
  "P4 - Low": CHART_TOKENS.ord4,      // P4 Low (Lightest blue)
  "P4": CHART_TOKENS.ord4,
  "Low": CHART_TOKENS.ord4,
  "4 - Low": CHART_TOKENS.ord4,
};

export const getPriorityColor = (priority?: string): string => {
  if (!priority) return CHART_TOKENS.ord4;
  const p = priority.toLowerCase().trim();
  if (p.includes("1") || p.includes("critical")) return CHART_TOKENS.ord1;
  if (p.includes("2") || p.includes("high")) return CHART_TOKENS.ord2;
  if (p.includes("3") || p.includes("moderate") || p.includes("medium") || p.includes("mod")) return CHART_TOKENS.ord3;
  if (p.includes("4") || p.includes("low")) return CHART_TOKENS.ord4;
  return CHART_TOKENS.ord4;
};

export const CANONICAL_STATUSES = [
  "New",
  "In Progress",
  "On Hold",
  "Waiting for Customer",
  "Resolved",
  "Closed",
  "Reopened",
] as const;

export const normalizeStatus = (status?: string): string => {
  if (!status) return "New";
  const s = status.trim();
  const lower = s.toLowerCase();
  if (lower === "pending msp" || lower === "pending_msp") return "In Progress";
  if (lower === "acknowledged" || lower === "accepted") return "New";
  if (lower === "assigned") return "In Progress";
  if (lower.includes("progress")) return "In Progress";
  if (lower.includes("waiting") || lower.includes("customer")) return "Waiting for Customer";
  if (lower.includes("hold")) return "On Hold";
  if (lower.includes("resolved")) return "Resolved";
  if (lower.includes("closed")) return "Closed";
  if (lower.includes("reopened") || lower.includes("reopen")) return "Reopened";
  if (lower.includes("new")) return "New";
  return s;
};

export const normalizeStatusDistribution = (
  items?: Array<{ name: string; count: number; [key: string]: any }>
): Array<{ name: string; count: number }> => {
  if (!items || items.length === 0) return [];
  const map: Record<string, number> = {
    "New": 0,
    "In Progress": 0,
    "On Hold": 0,
    "Waiting for Customer": 0,
    "Resolved": 0,
    "Closed": 0,
    "Reopened": 0,
  };
  items.forEach((item) => {
    const rawName = item.name || (item as any).status || "";
    const key = normalizeStatus(rawName);
    if (map[key] !== undefined) {
      map[key] += (Number(item.count) || 0);
    } else {
      map[key] = (map[key] || 0) + (Number(item.count) || 0);
    }
  });
  return CANONICAL_STATUSES
    .map((name) => ({ name, count: map[name] || 0 }))
    .filter((entry) => entry.count > 0);
};

export const STATUS_COLORS: Record<string, string> = {
  "New": CHART_TOKENS.ord1,          // #153784
  "Assigned": CHART_TOKENS.ord2,     // #2356C7
  "In Progress": CHART_TOKENS.series1, // #2356C7
  "On Hold": CHART_TOKENS.ord3,      // #459BDF
  "Waiting for Customer": CHART_TOKENS.ord4, // #5CBFED
  "Resolved": CHART_TOKENS.success,  // #047857
  "Closed": CHART_TOKENS.text,       // #2A262C
  "Reopened": CHART_TOKENS.danger,   // #B91C1C
};

export const getStatusColor = (status?: string): string => {
  if (!status) return CHART_TOKENS.series1;
  if (STATUS_COLORS[status]) return STATUS_COLORS[status];
  const s = status.toLowerCase();
  if (s.includes("new")) return CHART_TOKENS.ord1;
  if (s.includes("progress")) return CHART_TOKENS.series1;
  if (s.includes("hold")) return CHART_TOKENS.ord3;
  if (s.includes("waiting") || s.includes("customer")) return CHART_TOKENS.ord4;
  if (s.includes("resolved")) return CHART_TOKENS.success;
  if (s.includes("closed")) return CHART_TOKENS.text;
  if (s.includes("reopened") || s.includes("reopen")) return CHART_TOKENS.danger;
  return CHART_TOKENS.series1;
};

export const formatMinsDuration = (mins: number): string => {
  if (mins === undefined || mins === null || isNaN(mins) || mins <= 0) return "0m";
  if (mins < 1) {
    const secs = Math.max(1, Math.round(mins * 60));
    if (secs < 60) return `${secs}s`;
  }
  const totalMins = Math.round(mins);
  const hours = Math.floor(totalMins / 60);
  const remMins = totalMins % 60;
  if (hours > 0 && remMins > 0) return `${hours}h ${remMins}m`;
  if (hours > 0) return `${hours}h`;
  return `${remMins}m`;
};

export const CHART_PALETTE = [
  CHART_TOKENS.series1,    // #2356C7 (Brand Blue)
  CHART_TOKENS.series2,    // #5CBFED (Sky)
  CHART_TOKENS.context,    // #69666D (Muted, Other)
  CHART_TOKENS.mutedFill,  // #99D7F4 (Light sky)
  CHART_TOKENS.ord1,       // #153784 (Deep blue)
  CHART_TOKENS.ord3,       // #459BDF (Azure)
];

export const MODERN_TOOLTIP_STYLE = {
  backgroundColor: CHART_TOKENS.tooltipBg,
  border: "none",
  borderRadius: "8px",
  color: CHART_TOKENS.tooltipBody,
  fontSize: "12px",
  boxShadow: "0 17px 38px rgba(27, 69, 168, 0.08)",
  padding: "12px",
};

