import React, { useMemo } from "react";
import {
  ResponsiveContainer,
  LineChart as RechartsLineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
} from "recharts";
import { CHART_TOKENS, itsmChart } from "../../lib/chartTheme";
import { ChartTooltip } from "./ChartTooltip";

export interface LineSeriesConfig {
  key: string;
  name: string;
  color?: string;
  isTarget?: boolean;
}

export interface LineChartComponentProps {
  data: any[];
  xKey: string;
  series: LineSeriesConfig[];
  targetValue?: number;
  targetLabel?: string;
  height?: number;
  yUnit?: string;
}

export const LineChartComponent: React.FC<LineChartComponentProps> = ({
  data,
  xKey,
  series,
  targetValue,
  targetLabel = "Target",
  height = 240,
  yUnit = "",
}) => {
  // Guidelines: Series 1 = Brand Blue, series 2 = Sky, 3rd = Muted
  const seriesPalette = [CHART_TOKENS.series1, CHART_TOKENS.series2, CHART_TOKENS.context];

  const lastIndex = data.length - 1;

  return (
    <div style={{ width: "100%", height }}>
      <ResponsiveContainer width="100%" height="100%">
        <RechartsLineChart data={data} margin={{ top: 12, right: 28, left: -16, bottom: 4 }}>
          {/* Solid 1px horizontal-only grid */}
          <CartesianGrid
            stroke={CHART_TOKENS.grid}
            strokeWidth={1}
            vertical={false}
            horizontal={true}
          />

          <XAxis
            dataKey={xKey}
            tick={{
              fontSize: 11,
              fill: CHART_TOKENS.textSecondary,
              fontFamily: "'Wix Madefor Display', sans-serif",
            }}
            tickLine={false}
            axisLine={{ stroke: CHART_TOKENS.axis }}
          />

          <YAxis
            tick={{
              fontSize: 11,
              fill: CHART_TOKENS.textSecondary,
              fontFamily: "'Wix Madefor Display', sans-serif",
            }}
            tickLine={false}
            axisLine={{ stroke: CHART_TOKENS.axis }}
            allowDecimals={false}
          />

          <Tooltip
            content={<ChartTooltip unit={yUnit} />}
            cursor={{ stroke: CHART_TOKENS.crosshair, strokeWidth: 1 }}
          />

          {/* Optional target dashed line */}
          {targetValue !== undefined && (
            <ReferenceLine
              y={targetValue}
              stroke={CHART_TOKENS.context}
              strokeDasharray="4 4"
              strokeWidth={1.5}
              label={{
                value: targetLabel,
                position: "right",
                fill: CHART_TOKENS.text,
                fontSize: 11,
                fontFamily: "'Wix Madefor Display', sans-serif",
              }}
            />
          )}

          {series.map((s, idx) => {
            const color = s.color || seriesPalette[idx % seriesPalette.length];
            return (
              <Line
                key={s.key}
                type="monotone"
                dataKey={s.key}
                name={s.name}
                stroke={color}
                strokeWidth={CHART_TOKENS.lineWidth}
                strokeDasharray={s.isTarget ? "4 4" : undefined}
                dot={(props: any) => {
                  // Only draw marker on the last point
                  if (props.index === lastIndex) {
                    return (
                      <circle
                        key={props.index}
                        cx={props.cx}
                        cy={props.cy}
                        r={4}
                        fill={color}
                        stroke="#FFFFFF"
                        strokeWidth={2}
                      />
                    );
                  }
                  return <React.Fragment key={props.index} />;
                }}
                activeDot={{
                  r: 4,
                  fill: color,
                  stroke: "#FFFFFF",
                  strokeWidth: 2,
                }}
                isAnimationActive={true}
                animationDuration={900}
                animationEasing="ease-out"
              />
            );
          })}
        </RechartsLineChart>
      </ResponsiveContainer>
    </div>
  );
};
