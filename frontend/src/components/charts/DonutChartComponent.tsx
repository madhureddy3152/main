import React, { useMemo } from "react";
import { ResponsiveContainer, PieChart, Pie, Cell, Tooltip } from "recharts";
import { CHART_TOKENS } from "../../lib/chartTheme";
import { ChartTooltip } from "./ChartTooltip";
import { ChartLegend, type LegendItem } from "./ChartLegend";

export interface DonutSegment {
  name: string;
  value: number;
  color?: string;
}

export interface DonutChartComponentProps {
  data: DonutSegment[];
  totalLabel?: string;
  totalOverride?: number | string;
  height?: number;
  useOrdinalRamp?: boolean;
}

export const DonutChartComponent: React.FC<DonutChartComponentProps> = ({
  data,
  totalLabel = "incidents",
  totalOverride,
  height = 240,
  useOrdinalRamp = false,
}) => {
  // Sort descending, limit to top 4 + Other (Muted) if > 5 parts
  const processedData = useMemo(() => {
    if (!Array.isArray(data) || data.length === 0) return [];
    const sorted = [...data].sort((a, b) => b.value - a.value);

    let items = sorted;
    if (sorted.length > 5) {
      const top4 = sorted.slice(0, 4);
      const rest = sorted.slice(4);
      const otherVal = rest.reduce((acc, curr) => acc + curr.value, 0);
      items = [...top4, { name: "Other", value: otherVal, color: CHART_TOKENS.context }];
    }

    // Default palette assignment
    const defaultPalette = useOrdinalRamp
      ? CHART_TOKENS.ordinal
      : [CHART_TOKENS.series1, CHART_TOKENS.series2, CHART_TOKENS.mutedFill, CHART_TOKENS.context];

    return items.map((item, idx) => ({
      ...item,
      color: item.color || defaultPalette[idx % defaultPalette.length],
    }));
  }, [data, useOrdinalRamp]);

  const total = useMemo(() => {
    if (totalOverride !== undefined) return totalOverride;
    return processedData.reduce((acc, curr) => acc + curr.value, 0);
  }, [processedData, totalOverride]);

  const legendItems: LegendItem[] = useMemo(() => {
    const sum = Number(total) || 1;
    return processedData.map((d) => {
      const pct = Math.round((d.value / sum) * 100);
      return {
        id: d.name,
        label: `${d.name} ${pct}%`,
        color: d.color,
        type: "rect" as const,
      };
    });
  }, [processedData, total]);

  return (
    <div className="w-full flex items-center justify-center gap-4 sm:gap-6 py-1" style={{ height }}>
      {/* ── Donut Chart Ring with Centre Total ── */}
      <div className="relative w-[140px] h-[140px] shrink-0">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={processedData}
              dataKey="value"
              nameKey="name"
              cx="50%"
              cy="50%"
              startAngle={90}
              endAngle={-270} // Clockwise from 12 o'clock
              innerRadius={46} // Ring thickness = 64 - 46 = 18px
              outerRadius={64}
              stroke="#FFFFFF"
              strokeWidth={2} // 2px white gap
              isAnimationActive={true}
              animationDuration={900}
            >
              {processedData.map((entry, index) => (
                <Cell key={`cell-${index}`} fill={entry.color} />
              ))}
            </Pie>
            <Tooltip content={<ChartTooltip />} />
          </PieChart>
        </ResponsiveContainer>

        {/* Centre Number: 22px bold with 10.5px Muted caption */}
        <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none text-center">
          <span
            className="text-[22px] font-bold text-[#2A262C] leading-none tabular-nums"
            style={{ fontFamily: "'Wix Madefor Display', sans-serif" }}
          >
            {typeof total === "number" ? total.toLocaleString() : total}
          </span>
          <span
            className="text-[10.5px] font-normal text-[#69666D] mt-1 capitalize"
            style={{ fontFamily: "'Wix Madefor Display', sans-serif" }}
          >
            {totalLabel}
          </span>
        </div>
      </div>

      {/* ── Legend beside the donut ── */}
      <div className="flex flex-col gap-2 shrink-0">
        {legendItems.map((item) => (
          <div key={item.id} className="flex items-center gap-2 text-[12px]">
            <span
              className="w-2.5 h-2.5 rounded-[2px] shrink-0"
              style={{ backgroundColor: item.color }}
            />
            <span className="text-[#2A262C] font-medium text-[11.5px] whitespace-nowrap">{item.label}</span>
          </div>
        ))}
      </div>
    </div>
  );
};
