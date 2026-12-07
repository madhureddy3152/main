import React from "react";
import { CHART_TOKENS } from "../../lib/chartTheme";

export interface TooltipItem {
  name: string;
  value: number | string;
  color?: string;
  formatted?: string;
}

export interface ChartTooltipProps {
  active?: boolean;
  payload?: any[];
  label?: string | number;
  title?: string;
  unit?: string;
}

export const ChartTooltip: React.FC<ChartTooltipProps> = ({
  active,
  payload,
  label,
  title,
  unit = "",
}) => {
  if (!active || !Array.isArray(payload) || payload.length === 0) return null;

  // Sort series by value descending
  const sortedItems = [...payload].sort((a, b) => {
    const valA = Number(a.value ?? 0);
    const valB = Number(b.value ?? 0);
    return valB - valA;
  });

  const displayTitle = title || String(label ?? "");

  return (
    <div
      className="rounded-[8px] p-3 shadow-xl text-left pointer-events-none transition-all z-50 border border-white/15 max-w-[260px] sm:max-w-[280px]"
      style={{
        backgroundColor: CHART_TOKENS.tooltipBg,
        minWidth: "150px",
        maxWidth: "260px",
        fontFamily: "'Wix Madefor Display', sans-serif",
      }}
      role="tooltip"
    >
      {displayTitle && (
        <div
          className="text-[11px] font-semibold tracking-wide mb-1.5 border-b border-white/15 pb-1 break-words [overflow-wrap:anywhere] leading-snug"
          style={{ color: CHART_TOKENS.tooltipTitle }}
          title={displayTitle}
        >
          {displayTitle}
        </div>
      )}
      <div className="space-y-1">
        {sortedItems.map((entry, idx) => {
          const color = entry.color || entry.fill || entry.stroke || CHART_TOKENS.series1;
          const val = entry.value !== undefined ? Number(entry.value).toLocaleString() : "";
          return (
            <div key={idx} className="flex items-center justify-between gap-3 text-[12px]">
              <div className="flex items-center gap-1.5 min-w-0 flex-1">
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: color }}
                />
                <span className="text-white/80 font-normal truncate">{entry.name}</span>
              </div>
              <span className="text-white font-bold tabular-nums shrink-0 ml-2">
                {val}
                {unit ? ` ${unit}` : ""}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
};
