import React from "react";
import { CHART_TOKENS } from "../../lib/chartTheme";

export interface ProgressMeterProps {
  label: string;
  value: number; // 0 to 100
  color?: string;
  isLowerBetter?: boolean;
}

export const ProgressMeterComponent: React.FC<ProgressMeterProps> = ({
  label,
  value,
  color,
  isLowerBetter = false,
}) => {
  const clamped = Math.min(100, Math.max(0, value));
  // Meters in lists: Muted for 'lower is better' metrics
  const barColor = color || (isLowerBetter ? CHART_TOKENS.context : CHART_TOKENS.series1);

  return (
    <div className="w-full space-y-1.5 py-1">
      <div className="flex items-center justify-between text-[12px]">
        <span className="text-[#2A262C] font-normal truncate">{label}</span>
        <span className="text-[#2A262C] font-semibold tabular-nums ml-2">{clamped}%</span>
      </div>
      {/* 8px high, fully rounded, Tint track #EEF6FD */}
      <div
        className="w-full h-[8px] rounded-full overflow-hidden"
        style={{ backgroundColor: CHART_TOKENS.surfaceSunk }}
      >
        <div
          className="h-full rounded-full transition-all duration-500 ease-out"
          style={{ width: `${clamped}%`, backgroundColor: barColor }}
        />
      </div>
    </div>
  );
};
