import React from "react";
import { CHART_TOKENS } from "../../lib/chartTheme";

export interface DumbbellItem {
  category: string;
  before: number; // Light sky (then)
  after: number;  // Brand Blue (now)
}

export interface DumbbellComponentProps {
  data: DumbbellItem[];
  min?: number;
  max?: number;
  unit?: string;
  height?: number;
}

export const DumbbellComponent: React.FC<DumbbellComponentProps> = ({
  data = [],
  min = 0,
  max = 100,
  unit = "%",
  height = 240,
}) => {
  const safeData = data || [];
  const range = Math.max(1, max - min);

  return (
    <div className="w-full flex flex-col justify-center space-y-3 py-2" style={{ minHeight: height }}>
      {/* Legend */}
      <div className="flex items-center gap-4 text-[11px] text-[#69666D] mb-1">
        <div className="flex items-center gap-1.5">
          <span
            className="w-2.5 h-2.5 rounded-full border border-white"
            style={{ backgroundColor: CHART_TOKENS.mutedFill }}
          />
          <span>Before (Then)</span>
        </div>
        <div className="flex items-center gap-1.5">
          <span
            className="w-2.5 h-2.5 rounded-full border border-white"
            style={{ backgroundColor: CHART_TOKENS.series1 }}
          />
          <span>After (Now)</span>
        </div>
      </div>

      {safeData.map((item) => {
        const leftPct = Math.min(100, Math.max(0, ((item.before - min) / range) * 100));
        const rightPct = Math.min(100, Math.max(0, ((item.after - min) / range) * 100));
        const start = Math.min(leftPct, rightPct);
        const width = Math.abs(rightPct - leftPct);

        return (
          <div key={item.category} className="flex items-center text-[12px] h-7">
            <div className="w-24 text-right pr-3 font-medium text-[#2A262C] truncate shrink-0">
              {item.category}
            </div>

            {/* Plot track */}
            <div className="flex-1 relative h-4 flex items-center">
              {/* Background light track */}
              <div
                className="w-full h-[1px] absolute"
                style={{ backgroundColor: CHART_TOKENS.grid }}
              />

              {/* 2px Connector in Axis (#D3DCE6) */}
              <div
                className="h-[2px] absolute rounded-full"
                style={{
                  left: `${start}%`,
                  width: `${width}%`,
                  backgroundColor: CHART_TOKENS.axis,
                }}
              />

              {/* Before Dot (Light sky #99D7F4) */}
              <div
                className="w-3 h-3 rounded-full absolute -ml-1.5 border-2 border-white shadow-xs z-10 transition-all"
                style={{
                  left: `${leftPct}%`,
                  backgroundColor: CHART_TOKENS.mutedFill,
                }}
                title={`Before: ${item.before}${unit}`}
              />

              {/* After Dot (Brand Blue #2356C7) */}
              <div
                className="w-3 h-3 rounded-full absolute -ml-1.5 border-2 border-white shadow-xs z-20 transition-all"
                style={{
                  left: `${rightPct}%`,
                  backgroundColor: CHART_TOKENS.series1,
                }}
                title={`After: ${item.after}${unit}`}
              />
            </div>

            {/* Values */}
            <div className="w-24 pl-3 text-[11px] font-medium tabular-nums text-[#69666D] truncate shrink-0">
              {item.before}{unit} →{" "}
              <b className="text-[#2A262C]">{item.after}{unit}</b>
            </div>
          </div>
        );
      })}
    </div>
  );
};
