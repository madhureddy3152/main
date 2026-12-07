/**
 * =====================================================================
 * ITSM Admin Dashboard Chart Theme & Token Single Source of Truth
 * Derived from ITSM Admin Dashboard Chart Guidelines v1.0
 * =====================================================================
 */

export const CHART_TOKENS = {
  // Categorical Series (Fixed order, max 2 hues + neutral)
  series1: "#2356C7", // Brand Blue (Series 1 · primary)
  series2: "#5CBFED", // Sky (Series 2 · always direct-labelled)
  context: "#69666D", // Muted ("Other" / context series)
  mutedFill: "#99D7F4", // Light sky (Context / de-emphasised marks)

  // Ordinal (Priority P1 -> P4: dark -> light blue, <= 4 steps)
  ord1: "#153784", // P1 Critical
  ord2: "#2356C7", // P2 High
  ord3: "#459BDF", // P3 Moderate
  ord4: "#5CBFED", // P4 Low
  ordinal: ["#153784", "#2356C7", "#459BDF", "#5CBFED"] as const,

  // Sequential (6 steps, light -> dark magnitude)
  seq1: "#EEF6FD", // Low
  seq2: "#CFE3F6",
  seq3: "#99D7F4",
  seq4: "#459BDF",
  seq5: "#2356C7",
  seq6: "#153784", // High
  sequential: [
    "#EEF6FD",
    "#CFE3F6",
    "#99D7F4",
    "#459BDF",
    "#2356C7",
    "#153784",
  ] as const,

  // Diverging (Target Variance: Blue above, Danger below, neutral midpoint)
  divergingPos: "#2356C7",
  divergingNeg: "#B91C1C",
  divergingMid: "#E3EAF1",

  // Grid & Axis (Solid 1px horizontal hairline, no vertical, no dashed grid)
  grid: "#E3EAF1",
  axis: "#D3DCE6",
  baseline: "#D3DCE6",
  crosshair: "#D3DCE6",

  // Typography
  text: "#2A262C", // Ink (#2A262C)
  textSecondary: "#69666D", // Muted (#69666D)

  // Status (Reserved, dashboard-only extension; always icon + label)
  danger: "#B91C1C",
  dangerBg: "#FEE2E2",
  warning: "#B45309",
  warningBg: "#EEF6FD",
  success: "#047857",
  successBg: "#ECFDF5",

  // Interaction, Focus & Tooltip
  action: "#1B45A8", // Selected, focus, links
  hover: "#153784", // Ordinal step 1 / hover
  tooltipBg: "#2A262C",
  tooltipTitle: "rgba(255, 255, 255, 0.72)",
  tooltipValue: "#FFFFFF",

  // Card Surface
  cardBg: "#FFFFFF",
  border: "#CFE3F6",
  cardShadow: "0 17px 38px rgba(27, 69, 168, 0.04)",
  surfaceSunk: "#EEF6FD",
  tableRowHover: "#F7FAFD",

  // Mark Specs
  barRadius: 4,
  lineWidth: 2,
  markerSize: 8,
  markerRing: 2,
  donutRingThickness: 18,
} as const;

export type ChartTokens = typeof CHART_TOKENS;

/**
 * Recharts & library default presets
 */
export const itsmChart = {
  colors: [CHART_TOKENS.series1, CHART_TOKENS.series2, CHART_TOKENS.context],
  font: {
    family: "Wix Madefor Display",
    size: 11,
  },
  grid: {
    stroke: CHART_TOKENS.grid,
    strokeWidth: 1,
    vertical: false,
    horizontal: true,
  },
  axis: {
    stroke: CHART_TOKENS.axis,
    tick: {
      fontSize: 11,
      fill: CHART_TOKENS.textSecondary,
      fontFamily: "Wix Madefor Display",
    },
    tickLine: false,
    axisLine: { stroke: CHART_TOKENS.axis },
  },
  line: {
    strokeWidth: CHART_TOKENS.lineWidth,
    type: "monotone" as const,
    dot: false,
    activeDot: {
      r: 4,
      fill: CHART_TOKENS.series1,
      stroke: CHART_TOKENS.cardBg,
      strokeWidth: CHART_TOKENS.markerRing,
    },
  },
  bar: {
    radius: [4, 4, 0, 0] as [number, number, number, number],
    categoryPercentage: 0.7,
  },
  area: {
    type: "monotone" as const,
    strokeWidth: CHART_TOKENS.lineWidth,
    fillOpacity: 0.1, // 10% flat fill, no gradient
  },
  tooltip: {
    contentStyle: {
      backgroundColor: CHART_TOKENS.tooltipBg,
      borderRadius: "8px",
      border: "none",
      padding: "12px",
      color: CHART_TOKENS.tooltipValue,
      boxShadow: "0 10px 25px rgba(0, 0, 0, 0.2)",
      fontFamily: "Wix Madefor Display",
      fontSize: "12px",
    },
    itemStyle: {
      color: CHART_TOKENS.tooltipValue,
      fontWeight: 600,
    },
    labelStyle: {
      color: CHART_TOKENS.tooltipTitle,
      marginBottom: "4px",
      fontSize: "11px",
    },
  },
  animation: {
    duration: 750,
    easing: "ease-out" as const,
  },
};

/**
 * Priority color mapping adhering strictly to the Ordinal blue ramp:
 * P1 -> #153784 (darkest blue)
 * P2 -> #2356C7
 * P3 -> #459BDF
 * P4 -> #5CBFED (lightest blue)
 * Status colors (red, amber, green) are NEVER used for priority rank!
 */
export const getOrdinalPriorityColor = (priority?: string): string => {
  if (!priority) return CHART_TOKENS.ord4;
  const p = priority.toLowerCase().trim();
  if (p.includes("1") || p.includes("critical")) return CHART_TOKENS.ord1;
  if (p.includes("2") || p.includes("high")) return CHART_TOKENS.ord2;
  if (p.includes("3") || p.includes("mod") || p.includes("medium")) return CHART_TOKENS.ord3;
  if (p.includes("4") || p.includes("low")) return CHART_TOKENS.ord4;
  return CHART_TOKENS.ord4;
};

/**
 * Status color helper (Only for SLA breach, uptime, state; always icon + label)
 */
export const getStatusColorTokens = (status: "danger" | "warning" | "success") => {
  switch (status) {
    case "danger":
      return { text: CHART_TOKENS.danger, bg: CHART_TOKENS.dangerBg };
    case "warning":
      return { text: CHART_TOKENS.warning, bg: CHART_TOKENS.warningBg };
    case "success":
      return { text: CHART_TOKENS.success, bg: CHART_TOKENS.successBg };
  }
};
