import React from "react";
import { ResponsiveContainer, PieChart, Pie, Cell } from "recharts";
import { CHART_TOKENS } from "../../lib/chartTheme";

export interface RadialGaugeProps {
  value: number; // 0 to 100
  label: string;
  target?: number;
  color?: string;
  size?: number;
}

export const RadialGaugeComponent: React.FC<RadialGaugeProps> = ({
  value,
  label,
  target = 95,
  color = CHART_TOKENS.series1,
  size = 140,
}) => {
  const clampedValue = Math.min(100, Math.max(0, value));
  const remaining = 100 - clampedValue;

  const chartData = [
    { name: "Achieved", value: clampedValue, color },
    { name: "Remaining", value: remaining, color: CHART_TOKENS.surfaceSunk },
  ];

  return (
    <div className="flex flex-col items-center justify-center text-center" style={{ width: size }}>
      <div className="relative" style={{ width: size, height: size }}>
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={chartData}
              dataKey="value"
              cx="50%"
              cy="50%"
              startAngle={90}
              endAngle={-270} // Clockwise from 12 o'clock
              innerRadius={size * 0.35} // ~18px ring thickness
              outerRadius={size * 0.48}
              stroke="#FFFFFF"
              strokeWidth={1}
              isAnimationActive={true}
              animationDuration={750}
            >
              <Cell fill={color} />
              <Cell fill={CHART_TOKENS.surfaceSunk} />
            </Pie>
          </PieChart>
        </ResponsiveContainer>

        {/* Centre percentage number */}
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none text-center">
          <span
            className="text-[22px] font-bold text-[#2A262C] leading-none tabular-nums"
            style={{ fontFamily: "'Wix Madefor Display', sans-serif" }}
          >
            {clampedValue}%
          </span>
        </div>
      </div>

      {/* Label & Target underneath gauge */}
      <div className="mt-1.5 flex flex-col items-center">
        <span
          className="text-[12px] font-semibold text-[#2A262C] leading-tight"
          style={{ fontFamily: "'Wix Madefor Display', sans-serif" }}
        >
          {label}
        </span>
        {target !== undefined && (
          <span className="text-[10.5px] font-normal text-[#69666D] mt-0.5">
            Target ≥{target}%
          </span>
        )}
      </div>
    </div>
  );
};
