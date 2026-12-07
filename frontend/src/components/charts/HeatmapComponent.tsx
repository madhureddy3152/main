import React from "react";
import { CHART_TOKENS } from "../../lib/chartTheme";

export interface HeatmapCell {
  x: string; // e.g. hour "08", "10"
  y: string; // e.g. day "Mon", "Tue"
  value: number;
}

export interface HeatmapComponentProps {
  data: HeatmapCell[];
  xLabels: string[];
  yLabels: string[];
  maxVal?: number;
  height?: number;
}

export const HeatmapComponent: React.FC<HeatmapComponentProps> = ({
  data = [],
  xLabels = [],
  yLabels = [],
  maxVal,
  height = 240,
}) => {
  const safeData = data || [];
  const calculatedMax =
    maxVal ?? (safeData.length > 0 ? Math.max(...safeData.map((d) => d.value), 1) : 1);

  // Map value to 6-step sequential ramp
  const getColorForValue = (val: number) => {
    if (val === 0) return { bg: CHART_TOKENS.seq1, border: `1px solid ${CHART_TOKENS.grid}`, text: "#94A3B8" };
    const ratio = Math.min(1, Math.max(0, val / calculatedMax));
    const step = Math.min(5, Math.floor(ratio * 6));
    const bg = CHART_TOKENS.sequential[step];
    // Contrast flip: steps 4 and 5 (dark blue) flip to white text
    const text = step >= 4 ? "#FFFFFF" : CHART_TOKENS.text;
    return { bg, border: "none", text };
  };

  const getCell = (x: string, y: string) => {
    return data.find((d) => d.x === x && d.y === y)?.value ?? 0;
  };

  return (
    <div className="w-full flex flex-col justify-between" style={{ minHeight: height }}>
      {/* ── Heatmap Grid ── */}
      <div className="overflow-x-auto">
        <div className="inline-block min-w-full">
          {/* Header xLabels */}
          <div className="flex items-center gap-[2px] ml-12 mb-1">
            {xLabels.map((xl) => (
              <div
                key={xl}
                className="flex-1 text-center text-[11px] text-[#69666D] font-normal"
                style={{ minWidth: "28px" }}
              >
                {xl}
              </div>
            ))}
          </div>

          {/* Rows */}
          <div className="space-y-[2px]">
            {yLabels.map((yl) => (
              <div key={yl} className="flex items-center gap-[2px]">
                <div className="w-12 text-[11px] text-[#69666D] font-medium text-right pr-2 shrink-0">
                  {yl}
                </div>
                {xLabels.map((xl) => {
                  const val = getCell(xl, yl);
                  const style = getColorForValue(val);
                  return (
                    <div
                      key={xl}
                      className="flex-1 h-7 rounded-[4px] flex items-center justify-center text-[10px] font-semibold tabular-nums cursor-pointer transition-transform hover:scale-105 hover:z-10"
                      style={{
                        backgroundColor: style.bg,
                        border: style.border,
                        color: style.text,
                        minWidth: "28px",
                      }}
                      title={`${yl} ${xl}: ${val} incidents`}
                    >
                      {val}
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* ── Sequential Ramp Scale Legend (Always visible) ── */}
      <div className="flex items-center justify-between mt-4 text-[11px] text-[#69666D]">
        <span>0</span>
        <div className="flex items-center gap-1">
          {CHART_TOKENS.sequential.map((col, idx) => (
            <div
              key={idx}
              className="w-5 h-2.5 rounded-[2px]"
              style={{
                backgroundColor: col,
                border: idx === 0 ? `1px solid ${CHART_TOKENS.grid}` : "none",
              }}
            />
          ))}
        </div>
        <span>{calculatedMax}+</span>
      </div>
    </div>
  );
};
