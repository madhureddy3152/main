import React from "react";
import {
  ResponsiveContainer,
  ScatterChart,
  Scatter,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from "recharts";
import { CHART_TOKENS } from "../../lib/chartTheme";
import { ChartTooltip } from "./ChartTooltip";

export interface ScatterPoint {
  x: number;
  y: number;
  z?: number;
  name?: string;
}

export interface ScatterGroup {
  name: string;
  data: ScatterPoint[];
  color?: string;
}

export interface ScatterPlotComponentProps {
  groups?: ScatterGroup[];
  data?: Array<{ x: number; y: number; z?: number; name?: string; group?: string }>;
  xAxisLabel?: string;
  yAxisLabel?: string;
  xLabel?: string;
  yLabel?: string;
  height?: number;
}

export const ScatterPlotComponent: React.FC<ScatterPlotComponentProps> = ({
  groups: rawGroups,
  data: rawData,
  xAxisLabel,
  yAxisLabel,
  xLabel,
  yLabel,
  height = 240,
}) => {
  const xTitle = xAxisLabel || xLabel || "Effort (h)";
  const yTitle = yAxisLabel || yLabel || "Resolution Time (h)";
  const groupColors = [CHART_TOKENS.series1, CHART_TOKENS.series2];

  const groups = React.useMemo(() => {
    if (rawGroups && rawGroups.length > 0) return rawGroups;
    if (rawData && rawData.length > 0) {
      const gMap: Record<string, ScatterPoint[]> = {};
      rawData.forEach((pt) => {
        const gName = pt.group || "Standard";
        if (!gMap[gName]) gMap[gName] = [];
        gMap[gName].push({ x: pt.x, y: pt.y, z: pt.z, name: pt.name });
      });
      return Object.entries(gMap).map(([name, data], idx) => ({
        name,
        data,
        color: groupColors[idx % groupColors.length],
      }));
    }
    return [];
  }, [rawGroups, rawData]);

  return (
    <div style={{ width: "100%", height }}>
      <ResponsiveContainer width="100%" height="100%">
        <ScatterChart margin={{ top: 12, right: 28, left: -8, bottom: 12 }}>
          <CartesianGrid stroke={CHART_TOKENS.grid} strokeWidth={1} />
          <XAxis
            type="number"
            dataKey="x"
            name={xTitle}
            tick={{
              fontSize: 11,
              fill: CHART_TOKENS.textSecondary,
              fontFamily: "'Wix Madefor Display', sans-serif",
            }}
            tickLine={false}
            axisLine={{ stroke: CHART_TOKENS.axis }}
          />
          <YAxis
            type="number"
            dataKey="y"
            name={yTitle}
            tick={{
              fontSize: 11,
              fill: CHART_TOKENS.textSecondary,
              fontFamily: "'Wix Madefor Display', sans-serif",
            }}
            tickLine={false}
            axisLine={{ stroke: CHART_TOKENS.axis }}
          />
          <Tooltip content={<ChartTooltip />} cursor={{ strokeDasharray: "3 3" }} />
          {groups.slice(0, 2).map((group, idx) => {
            const color = group.color || groupColors[idx % groupColors.length];
            const isDense = group.data.length >= 40;

            return (
              <Scatter
                key={group.name}
                name={group.name}
                data={group.data}
                fill={color}
                fillOpacity={isDense ? 0.6 : 1}
                stroke="#FFFFFF"
                strokeWidth={2}
                shape={(props: any) => {
                  return (
                    <circle
                      cx={props.cx}
                      cy={props.cy}
                      r={4} // 8px diameter
                      fill={color}
                      stroke="#FFFFFF"
                      strokeWidth={2}
                    />
                  );
                }}
              />
            );
          })}
        </ScatterChart>
      </ResponsiveContainer>
    </div>
  );
};
