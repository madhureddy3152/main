import React, { useState } from "react";
import {
  AlertTriangle,
  Clock,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
} from "lucide-react";
import { CHART_TOKENS } from "../../lib/chartTheme";

export type StatusType = "danger" | "warning" | "success" | "neutral" | "info";

export interface TableColumn<T> {
  key: string;
  header: string;
  width?: string | number;
  align?: "left" | "right" | "center";
  render?: (row: T) => React.ReactNode;
  sortable?: boolean;
}

export interface DataTableProps<T> {
  columns: TableColumn<T>[];
  data: T[];
  keyField: keyof T;
  onRowClick?: (row: T) => void;
  className?: string;
}

/**
 * Standard Status Badge according to ITSM Guidelines:
 * Icon + Label in status colour on its tint. Never a bare coloured dot!
 */
export const StatusBadge: React.FC<{
  type: StatusType;
  label: string;
}> = ({ type, label }) => {
  switch (type) {
    case "danger":
      return (
        <span
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold border"
          style={{
            backgroundColor: CHART_TOKENS.dangerBg,
            color: CHART_TOKENS.danger,
            borderColor: `${CHART_TOKENS.danger}25`,
          }}
        >
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
          <span>{label}</span>
        </span>
      );
    case "info":
      return (
        <span
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold border bg-[#EEF6FD] text-[#1B45A8] border-[#CFE3F6]"
        >
          <Clock className="w-3.5 h-3.5 shrink-0" />
          <span>{label}</span>
        </span>
      );
    case "warning":
      return (
        <span
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold border bg-[#EEF6FD] text-[#1B45A8] border-[#CFE3F6]"
        >
          <Clock className="w-3.5 h-3.5 shrink-0" />
          <span>{label}</span>
        </span>
      );
    case "success":
      return (
        <span
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold border"
          style={{
            backgroundColor: CHART_TOKENS.successBg,
            color: CHART_TOKENS.success,
            borderColor: `${CHART_TOKENS.success}25`,
          }}
        >
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
          <span>{label}</span>
        </span>
      );
    default:
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-medium bg-[#F1F5F9] text-[#69666D]">
          {label}
        </span>
      );
  }
};

/**
 * Standard In-cell Bar: 8px high, Tint track, Brand Blue fill, % as text beside it
 */
export const InCellBar: React.FC<{
  percentage: number;
  color?: string;
}> = ({ percentage, color = CHART_TOKENS.series1 }) => {
  const clamped = Math.min(100, Math.max(0, percentage));
  return (
    <div className="flex items-center gap-2.5 min-w-[120px]">
      <div
        className="flex-1 h-[8px] rounded-full overflow-hidden"
        style={{ backgroundColor: CHART_TOKENS.surfaceSunk }}
      >
        <div
          className="h-full rounded-full transition-all duration-300"
          style={{ width: `${clamped}%`, backgroundColor: color }}
        />
      </div>
      <span className="text-[12px] font-medium text-[#2A262C] tabular-nums min-w-[32px] text-right">
        {clamped}%
      </span>
    </div>
  );
};

export function DataTableComponent<T extends Record<string, any>>({
  columns,
  data,
  keyField,
  onRowClick,
  className = "",
}: DataTableProps<T>) {
  const [sortKey, setSortKey] = useState<string | null>(null);
  const [sortOrder, setSortOrder] = useState<"asc" | "desc">("desc");

  const handleSort = (key: string) => {
    if (sortKey === key) {
      setSortOrder(sortOrder === "asc" ? "desc" : "asc");
    } else {
      setSortKey(key);
      setSortOrder("desc");
    }
  };

  const sortedData = [...data].sort((a, b) => {
    if (!sortKey) return 0;
    const aVal = a[sortKey];
    const bVal = b[sortKey];
    if (typeof aVal === "number" && typeof bVal === "number") {
      return sortOrder === "asc" ? aVal - bVal : bVal - aVal;
    }
    const aStr = String(aVal || "");
    const bStr = String(bVal || "");
    return sortOrder === "asc"
      ? aStr.localeCompare(bStr)
      : bStr.localeCompare(aStr);
  });

  return (
    <div className={`w-full overflow-x-auto rounded-lg border border-[#E3EAF1] ${className}`}>
      <table className="w-full border-collapse" role="table">
        {/* Header 12px caps Muted; rows 1px #E3EAF1 */}
        <thead className="bg-[#F7FAFD] border-b border-[#E3EAF1]">
          <tr>
            {columns.map((col) => (
              <th
                key={col.key}
                onClick={() => col.sortable && handleSort(col.key)}
                className={`px-4 py-3 text-[12px] font-bold uppercase tracking-[1px] text-[#69666D] select-none ${
                  col.sortable ? "cursor-pointer hover:text-[#2A262C]" : ""
                }`}
                style={{
                  width: col.width,
                  textAlign: col.align || "left",
                  fontFamily: "'Wix Madefor Display', sans-serif",
                }}
              >
                <div
                  className={`inline-flex items-center gap-1 ${
                    col.align === "right" ? "justify-end w-full" : ""
                  }`}
                >
                  <span>{col.header}</span>
                  {col.sortable && sortKey === col.key && (
                    <span>
                      {sortOrder === "asc" ? (
                        <ChevronUp className="w-3 h-3 text-[#1B45A8]" />
                      ) : (
                        <ChevronDown className="w-3 h-3 text-[#1B45A8]" />
                      )}
                    </span>
                  )}
                </div>
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-[#E3EAF1] bg-white">
          {sortedData.map((row) => (
            <tr
              key={String(row[keyField])}
              onClick={() => onRowClick && onRowClick(row)}
              className={`transition-colors hover:bg-[#F7FAFD] ${
                onRowClick ? "cursor-pointer" : ""
              }`}
              style={{
                height: "48px", // Row height 48px
              }}
            >
              {columns.map((col) => (
                <td
                  key={col.key}
                  className={`px-4 py-2 text-[12px] ${
                    col.align === "right"
                      ? "text-right tabular-nums text-[#2A262C]"
                      : "text-left text-[#2A262C]"
                  }`}
                  style={{ fontFamily: "'Wix Madefor Display', sans-serif" }}
                >
                  {col.render ? col.render(row) : row[col.key]}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
