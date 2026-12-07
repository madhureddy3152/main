import React from "react";
import {
  ResponsiveContainer,
  BarChart as RechartsBarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Cell,
} from "recharts";
import { CHART_TOKENS } from "../../lib/chartTheme";
import { ChartTooltip } from "./ChartTooltip";

export type BarVariant = "column" | "horizontal" | "grouped" | "stacked";

export interface BarSeriesConfig {
  key: string;
  name: string;
  color?: string;
  stackId?: string;
}

export interface BarChartComponentProps {
  data: any[];
  categoryKey: string;
  series: BarSeriesConfig[];
  variant?: BarVariant;
  height?: number;
  yUnit?: string;
}

export const BarChartComponent: React.FC<BarChartComponentProps> = ({
  data,
  categoryKey,
  series,
  variant = "column",
  height = 240,
  yUnit = "",
}) => {
  const isHorizontal = variant === "horizontal";
  const seriesPalette = [CHART_TOKENS.series1, CHART_TOKENS.series2, CHART_TOKENS.context];

  const renderHorizontalYAxisTick = (props: any) => {
    const { x, y, payload } = props;
    const rawValue = String(payload?.value || "");
    const maxChars = 14;
    const displayText = rawValue.length > maxChars ? `${rawValue.slice(0, maxChars)}...` : rawValue;

    return (
      <g transform={`translate(${x},${y})`}>
        <text
          x={-8}
          y={4}
          textAnchor="end"
          fill={CHART_TOKENS.text}
          fontSize={11}
          fontFamily="'Wix Madefor Display', sans-serif"
          className="select-none"
        >
          <title>{rawValue}</title>
          {displayText}
        </text>
      </g>
    );
  };

  const renderColumnXAxisTick = (props: any) => {
    const { x, y, payload } = props;
    const rawValue = String(payload?.value || "");
    const maxChars = 12;
    const displayText = rawValue.length > maxChars ? `${rawValue.slice(0, maxChars)}...` : rawValue;

    return (
      <g transform={`translate(${x},${y})`}>
        <text
          x={0}
          y={14}
          textAnchor="middle"
          fill={CHART_TOKENS.textSecondary}
          fontSize={11}
          fontFamily="'Wix Madefor Display', sans-serif"
          className="select-none"
        >
          <title>{rawValue}</title>
          {displayText}
        </text>
      </g>
    );
  };

  return (
    <div style={{ width: "100%", height }}>
      <ResponsiveContainer width="100%" height="100%">
        <RechartsBarChart
          data={data}
          layout={isHorizontal ? "vertical" : "horizontal"}
          margin={
            isHorizontal
              ? { top: 8, right: 24, left: 12, bottom: 8 }
              : { top: 12, right: 16, left: -16, bottom: 4 }
          }
        >
          <CartesianGrid
            stroke={CHART_TOKENS.grid}
            strokeWidth={1}
            vertical={isHorizontal}
            horizontal={!isHorizontal}
          />

          {isHorizontal ? (
            <>
              <XAxis
                type="number"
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
              <YAxis
                type="category"
                dataKey={categoryKey}
                width={100}
                tick={renderHorizontalYAxisTick}
                tickLine={false}
                axisLine={{ stroke: CHART_TOKENS.axis }}
              />
            </>
          ) : (
            <>
              <XAxis
                dataKey={categoryKey}
                tick={renderColumnXAxisTick}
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
            </>
          )}

          <Tooltip
            content={<ChartTooltip unit={yUnit} />}
            cursor={{ fill: "rgba(238, 246, 253, 0.5)" }}
            wrapperStyle={{ outline: "none", zIndex: 50 }}
          />

          {series.map((s, idx) => {
            const color = s.color || seriesPalette[idx % seriesPalette.length];
            // 4px rounded data-end, square at the baseline
            const radius: [number, number, number, number] = isHorizontal
              ? [0, 4, 4, 0]
              : [4, 4, 0, 0];

            return (
              <Bar
                key={s.key}
                dataKey={s.key}
                name={s.name}
                fill={color}
                stackId={s.stackId}
                radius={radius}
                barSize={isHorizontal ? 16 : 20}
                isAnimationActive={true}
                animationDuration={600}
                animationEasing="ease-out"
              />
            );
          })}
        </RechartsBarChart>
      </ResponsiveContainer>
    </div>
  );
};
