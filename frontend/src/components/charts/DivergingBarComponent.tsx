import React from "react";
import { CHART_TOKENS } from "../../lib/chartTheme";

export interface DivergingItem {
  category: string;
  variance: number; // positive or negative
}

export interface DivergingBarComponentProps {
  data: DivergingItem[];
  unit?: string;
  height?: number;
}

export const DivergingBarComponent: React.FC<DivergingBarComponentProps> = ({
  data = [],
  unit = "min",
  height = 240,
}) => {
  const safeData = data || [];
  const maxAbs = safeData.length > 0 ? Math.max(...safeData.map((d) => Math.abs(d.variance)), 1) : 1;

  return (
    <div className="w-full flex flex-col justify-center space-y-2 py-2" style={{ minHeight: height }}>
      {data.map((item) => {
        const isPos = item.variance >= 0;
        const absVal = Math.abs(item.variance);
        const widthPct = Math.min(100, (absVal / maxAbs) * 100);
        const color = isPos ? CHART_TOKENS.divergingPos : CHART_TOKENS.divergingNeg;
        const sign = isPos ? "+" : "−";

        return (
          <div key={item.category} className="flex items-center text-[12px] h-7">
            {/* Category label on the left */}
            <div className="w-24 text-right pr-3 font-medium text-[#2A262C] truncate shrink-0">
              {item.category}
            </div>

            {/* Negative half (left of midpoint) */}
            <div className="flex-1 flex justify-end h-4 relative">
              {!isPos && (
                <div
                  className="h-full rounded-l-[4px] transition-all duration-500"
                  style={{ width: `${widthPct}%`, backgroundColor: color }}
                />
              )}
            </div>

            {/* Zero line midpoint (#D3DCE6) */}
            <div
              className="w-[2px] h-6 shrink-0 z-10"
              style={{ backgroundColor: CHART_TOKENS.baseline }}
            />

            {/* Positive half (right of midpoint) */}
            <div className="flex-1 flex justify-start h-4 relative">
              {isPos && (
                <div
                  className="h-full rounded-r-[4px] transition-all duration-500"
                  style={{ width: `${widthPct}%`, backgroundColor: color }}
                />
              )}
            </div>

            {/* Value with sign indicator */}
            <div
              className="w-16 pl-3 font-semibold tabular-nums truncate shrink-0"
              style={{ color }}
            >
              {sign}
              {absVal} {unit}
            </div>
          </div>
        );
      })}
    </div>
  );
};
