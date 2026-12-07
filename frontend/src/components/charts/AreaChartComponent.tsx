import React from "react";
import {
  ResponsiveContainer,
  AreaChart as RechartsAreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from "recharts";
import { CHART_TOKENS } from "../../lib/chartTheme";
import { ChartTooltip } from "./ChartTooltip";

export interface AreaSeriesConfig {
  key: string;
  name: string;
  color?: string;
  isForecast?: boolean;
}

export interface AreaChartComponentProps {
  data: any[];
  xKey: string;
  series: AreaSeriesConfig[];
  height?: number;
  yUnit?: string;
}

export const AreaChartComponent: React.FC<AreaChartComponentProps> = ({
  data,
  xKey,
  series,
  height = 240,
  yUnit = "",
}) => {
  const seriesPalette = [CHART_TOKENS.series1, CHART_TOKENS.series2, CHART_TOKENS.context];

  return (
    <div style={{ width: "100%", height }}>
      <ResponsiveContainer width="100%" height="100%">
        <RechartsAreaChart data={data} margin={{ top: 12, right: 28, left: -16, bottom: 4 }}>
          {/* Solid 1px horizontal grid */}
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

          {/* Zero baseline mandatory for areas */}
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

          <Tooltip
            content={<ChartTooltip unit={yUnit} />}
            cursor={{ stroke: CHART_TOKENS.crosshair, strokeWidth: 1 }}
          />

          {series.map((s, idx) => {
            const color = s.color || seriesPalette[idx % seriesPalette.length];
            return (
              <Area
                key={s.key}
                type="monotone"
                dataKey={s.key}
                name={s.name}
                stroke={color}
                strokeWidth={CHART_TOKENS.lineWidth}
                strokeDasharray={s.isForecast ? "4 4" : undefined}
                fill={color}
                fillOpacity={0.1} // Flat 10% fill, no gradient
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
        </RechartsAreaChart>
      </ResponsiveContainer>
    </div>
  );
};
