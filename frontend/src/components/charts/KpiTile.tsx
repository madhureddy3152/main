import React from "react";
import { ResponsiveContainer, LineChart, Line, YAxis } from "recharts";
import { CHART_TOKENS } from "../../lib/chartTheme";

export interface KpiTileProps {
  label: string;
  value: string | number;
  delta?: {
    direction: "up" | "down" | "neutral";
    value: string;
    period?: string;
    status: "danger" | "warning" | "success" | "neutral";
  };
  sparklineData?: (number | null)[];
  onClick?: () => void;
  className?: string;
}

export const KpiTile: React.FC<KpiTileProps> = ({
  label,
  value,
  delta,
  sparklineData,
  onClick,
  className = "",
}) => {
  // Format sparkline items strictly from real historical data without artificial curves
  const rawValues = (sparklineData && sparklineData.length > 0)
    ? sparklineData.map((v) => (v !== null && v !== undefined && !isNaN(Number(v))) ? Number(v) : 0)
    : (typeof value === "number" && !isNaN(value) ? [value, value, value, value, value, value, value] : [0, 0, 0, 0, 0, 0, 0]);

  const sparkData = rawValues.map((val, idx) => ({
    i: idx,
    val,
  }));

  const minVal = Math.min(...rawValues);
  const maxVal = Math.max(...rawValues);
  const range = maxVal - minVal;
  const yDomain = range === 0
    ? (minVal === 0 ? [0, 10] : [0, minVal * 1.5])
    : [Math.max(0, minVal - range * 0.25), maxVal + range * 0.15];

  const lastIndex = sparkData.length - 1;


  // Determine status color for delta
  let deltaColor: string = CHART_TOKENS.textSecondary;
  if (delta?.status === "danger") deltaColor = CHART_TOKENS.danger;
  else if (delta?.status === "warning") deltaColor = CHART_TOKENS.warning;
  else if (delta?.status === "success") deltaColor = CHART_TOKENS.success;

  const arrowSymbol =
    delta?.direction === "up" ? "▲" : delta?.direction === "down" ? "▼" : "";

  return (
    <div
      onClick={onClick}
      className={`itsm-chart-card-anim rounded-[8px] bg-white border border-[#CFE3F6] px-3 py-2 sm:px-3.5 sm:py-2.5 shadow-[0_2px_8px_rgba(27,69,168,0.03)] transition-all flex flex-col justify-between min-w-0 ${
        onClick ? "cursor-pointer hover:border-[#2356C7]/50 hover:shadow-xs" : ""
      } ${className}`}
      style={{
        boxSizing: "border-box",
        minHeight: "74px",
        fontFamily: "'Wix Madefor Display', sans-serif",
      }}
      role={onClick ? "button" : "region"}
      tabIndex={onClick ? 0 : undefined}
      onKeyDown={(e) => {
        if (onClick && (e.key === "Enter" || e.key === " ")) {
          e.preventDefault();
          onClick();
        }
      }}
      aria-label={`${label}: ${value}`}
    >
      {/* ── Eyebrow / Label ── */}
      <div className="text-[10px] font-bold uppercase tracking-[0.8px] text-[#69666D] truncate leading-tight">
        {label}
      </div>

      {/* ── Hero Figure & Sparkline Row ── */}
      <div className="flex items-center justify-between gap-2 my-1">
        <div className="text-[21px] sm:text-[23px] font-bold text-[#2A262C] leading-tight tabular-nums truncate">
          {value}
        </div>

        {/* Compact Sparkline (50x16) */}
        <div className="w-[50px] sm:w-[58px] h-[16px] sm:h-[18px] shrink-0" aria-hidden="true">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={sparkData} margin={{ top: 2, right: 4, bottom: 2, left: 2 }}>
              <YAxis hide domain={yDomain} />
              <Line
                type="monotone"
                dataKey="val"
                stroke={CHART_TOKENS.mutedFill}
                strokeWidth={1.5}
                dot={false}
                activeDot={false}
                isAnimationActive={false}
              />

              {/* Terminal marker dot in Brand Blue with a 1.2px white ring */}
              <Line
                type="monotone"
                dataKey="val"
                stroke="transparent"
                dot={(props: any) => {
                  if (props.index === lastIndex) {
                    return (
                      <circle
                        key={props.index}
                        cx={props.cx}
                        cy={props.cy}
                        r={2.8}
                        fill={CHART_TOKENS.series1}
                        stroke="#FFFFFF"
                        strokeWidth={1.2}
                      />
                    );
                  }
                  return <React.Fragment key={props.index} />;
                }}
                isAnimationActive={false}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* ── Delta Chip with ▲/▼ + status colour + comparison period ── */}
      {delta && (
        <div
          className="text-[10.5px] font-semibold flex items-center gap-1.5 truncate leading-tight"
          style={{ color: deltaColor }}
        >
          <span className="shrink-0 font-bold">
            {arrowSymbol} {delta.value}
          </span>
          {delta.period && (
            <span className="text-[9.5px] font-normal text-[#69666D] truncate">
              {delta.period}
            </span>
          )}
        </div>
      )}
    </div>
  );
};
