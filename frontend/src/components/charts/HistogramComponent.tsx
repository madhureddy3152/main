import React from "react";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
} from "recharts";
import { CHART_TOKENS } from "../../lib/chartTheme";
import { ChartTooltip } from "./ChartTooltip";

export interface HistogramBin {
  bin: string; // e.g. "1h", "3h", "5h"
  count: number;
}

export interface HistogramComponentProps {
  data: HistogramBin[];
  percentileMarker?: {
    binValue: string | number;
    label: string; // e.g. "P95 · 6.5 h"
  };
  height?: number;
}

export const HistogramComponent: React.FC<HistogramComponentProps> = ({
  data,
  percentileMarker,
  height = 240,
}) => {
  return (
    <div style={{ width: "100%", height }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart
          data={data}
          barGap={2}
          barCategoryGap={2}
          margin={{ top: 12, right: 28, left: -16, bottom: 4 }}
        >
          <CartesianGrid stroke={CHART_TOKENS.grid} strokeWidth={1} vertical={false} />
          <XAxis
            dataKey="bin"
            tick={{
              fontSize: 11,
              fill: CHART_TOKENS.textSecondary,
              fontFamily: "'Wix Madefor Display', sans-serif",
            }}
            tickLine={false}
            axisLine={{ stroke: CHART_TOKENS.axis }}
          />
          <YAxis
            domain={[0, "auto"]}
            tick={{
              fontSize: 11,
              fill: CHART_TOKENS.textSecondary,
              fontFamily: "'Wix Madefor Display', sans-serif",
            }}
            tickLine={false}
            axisLine={{ stroke: CHART_TOKENS.axis }}
            allowDecimals={false}
          />
          <Tooltip content={<ChartTooltip />} />

          {/* Percentile dashed line (e.g. P95 · 6.5 h) */}
          {percentileMarker && (
            <ReferenceLine
              x={percentileMarker.binValue}
              stroke={CHART_TOKENS.text}
              strokeDasharray="4 4"
              strokeWidth={1.5}
              label={{
                value: percentileMarker.label,
                position: "top",
                fill: CHART_TOKENS.text,
                fontSize: 11,
                fontFamily: "'Wix Madefor Display', sans-serif",
              }}
            />
          )}

          {/* Single colour bar, equal width, zero baseline */}
          <Bar
            dataKey="count"
            name="Incidents"
            fill={CHART_TOKENS.series1}
            radius={[4, 4, 0, 0]}
            isAnimationActive={true}
            animationDuration={600}
          />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
};
