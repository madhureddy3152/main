import React from "react";
import { CHART_TOKENS } from "../../lib/chartTheme";

export interface LegendItem {
  id: string;
  label: string;
  color: string;
  hidden?: boolean;
  type?: "line" | "rect";
}

export interface ChartLegendProps {
  items: LegendItem[];
  onToggle?: (id: string) => void;
  className?: string;
}

export const ChartLegend: React.FC<ChartLegendProps> = ({
  items,
  onToggle,
  className = "",
}) => {
  return (
    <div
      className={`flex flex-wrap items-center gap-4 text-[12px] ${className}`}
      role="group"
      aria-label="Chart series legend"
    >
      {items.map((item) => {
        const isHidden = item.hidden;
        const color = isHidden ? CHART_TOKENS.context : item.color;

        return (
          <button
            key={item.id}
            type="button"
            onClick={() => onToggle && onToggle(item.id)}
            className={`inline-flex items-center gap-2 py-1 px-1.5 rounded transition-colors cursor-pointer select-none text-[12px] font-medium ${
              isHidden ? "opacity-50 text-[#69666D]" : "text-[#2A262C] hover:text-[#153784]"
            }`}
            style={{
              minHeight: "28px",
              fontFamily: "'Wix Madefor Display', sans-serif",
            }}
            aria-pressed={!isHidden}
            title={onToggle ? `Toggle ${item.label}` : item.label}
          >
            {item.type === "line" ? (
              <span className="flex items-center justify-center w-4 h-3 shrink-0">
                <span
                  className="w-4 h-[2px] rounded-full inline-block"
                  style={{ backgroundColor: color }}
                />
              </span>
            ) : (
              <span
                className="w-2.5 h-2.5 rounded-[2px] shrink-0"
                style={{ backgroundColor: color }}
              />
            )}
            <span className="truncate">{item.label}</span>
          </button>
        );
      })}
    </div>
  );
};
