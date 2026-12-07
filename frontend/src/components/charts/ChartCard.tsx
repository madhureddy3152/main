import React, { useState } from "react";
import { Table, Eye, AlertTriangle, Inbox, RefreshCw } from "lucide-react";
import { CHART_TOKENS } from "../../lib/chartTheme";

export interface ChartTableTwinData {
  headers: string[];
  rows: (string | number)[][];
}

export interface ChartCardProps {
  title: string;
  subtitle?: string;
  takeaway?: string;
  ariaLabel?: string;
  filter?: React.ReactNode;
  legend?: React.ReactNode;
  legendItems?: { name: string; color: string; isLine?: boolean }[];
  isLoading?: boolean;
  isEmpty?: boolean;
  emptyMessage?: string;
  emptyNextStep?: string;
  error?: string | null;
  onRetry?: () => void;
  tableData?: ChartTableTwinData;
  showTableButton?: boolean;
  showTableTwin?: boolean;
  onToggleTableTwin?: (show: boolean) => void;
  minHeight?: number | string;
  className?: string;
  children: React.ReactNode;
}

export const ChartCard: React.FC<ChartCardProps> = ({
  title,
  subtitle,
  takeaway,
  ariaLabel,
  filter,
  legend,
  legendItems,
  isLoading = false,
  isEmpty = false,
  emptyMessage = "No data available in this range",
  emptyNextStep = "Try adjusting your filters or date range.",
  error = null,
  onRetry,
  tableData,
  showTableButton = false,
  showTableTwin: controlledShowTableTwin,
  onToggleTableTwin,
  minHeight = 210,
  className = "",
  children,
}) => {
  const [internalShowTableTwin, setInternalShowTableTwin] = useState(false);
  const isTableActive =
    controlledShowTableTwin !== undefined ? controlledShowTableTwin : internalShowTableTwin;

  const handleToggleTable = () => {
    const nextVal = !isTableActive;
    setInternalShowTableTwin(nextVal);
    onToggleTableTwin?.(nextVal);
  };

  const effectiveAriaLabel =
    ariaLabel ||
    `${title}. ${subtitle ? subtitle + ". " : ""}${takeaway ? takeaway : ""}`;

  return (
    <section
      className={`itsm-chart-card-anim rounded-[8px] bg-white border border-[#CFE3F6] p-3 sm:p-3.5 xl:p-4 transition-shadow shadow-[0_4px_20px_rgba(27,69,168,0.03)] flex flex-col justify-between min-w-0 ${className}`}
      style={{
        boxSizing: "border-box",
        minHeight: typeof minHeight === "number" ? `${minHeight + 64}px` : minHeight,
      }}
      aria-label={effectiveAriaLabel}
      tabIndex={0}
      role="region"
    >
      {/* ── Header row: title on left, controls on right. Fits completely without truncation ── */}
      <div className="flex items-start justify-between gap-3 mb-2.5 shrink-0">
        <div className="min-w-0 flex-1 pr-1">
          <h2
            className="text-[15px] sm:text-[16px] font-bold text-[#2A262C] leading-snug tracking-[-0.2px] m-0"
            style={{ fontFamily: "'Wix Madefor Display', sans-serif" }}
          >
            {title}
          </h2>
          {subtitle && (
            <p
              className="text-[12px] sm:text-[12.5px] font-normal text-[#69666D] mt-0.5 m-0 leading-normal"
              style={{ fontFamily: "'Wix Madefor Display', sans-serif" }}
            >
              {subtitle}
            </p>
          )}
        </div>

        {/* Right header controls: filter chips and optional table button */}
        <div className="flex items-center gap-1.5 shrink-0">
          {showTableButton && tableData && (
            <button
              type="button"
              onClick={handleToggleTable}
              aria-label={isTableActive ? "View as chart" : "View as data table"}
              title={isTableActive ? "Switch to chart" : "Switch to table view"}
              className={`h-[28px] px-2.5 rounded-[5px] text-[11px] font-medium transition-colors flex items-center gap-1.5 cursor-pointer border ${
                isTableActive
                  ? "bg-[#1B45A8] text-white border-[#1B45A8]"
                  : "bg-white text-[#69666D] border-[#CFE3F6] hover:text-[#2A262C] hover:bg-[#F7FAFD]"
              }`}
              style={{ minHeight: "28px" }}
            >
              {isTableActive ? (
                <>
                  <Eye className="w-3.5 h-3.5 shrink-0" />
                  <span>Chart</span>
                </>
              ) : (
                <>
                  <Table className="w-3.5 h-3.5 shrink-0" />
                  <span>Table</span>
                </>
              )}
            </button>
          )}
          {filter}
        </div>
      </div>

      {/* ── Legend slot (below header for 2+ series) ── */}
      {(legend || legendItems) && !isTableActive && !isLoading && !isEmpty && !error && (
        <div className="mb-2.5 shrink-0">
          {legend}
          {legendItems && (
            <div className="flex flex-wrap items-center gap-3">
              {legendItems.map((item, idx) => (
                <div key={idx} className="flex items-center gap-1.5 text-[11px] font-medium text-[#69666D]">
                  {item.isLine ? (
                    <span className="w-3.5 h-[2px] rounded-full inline-block shrink-0" style={{ backgroundColor: item.color }} />
                  ) : (
                    <span className="w-2 h-2 rounded-[2px] inline-block shrink-0" style={{ backgroundColor: item.color }} />
                  )}
                  <span>{item.name}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ── Plot / Body Area ── */}
      <div
        className="relative w-full flex-1 flex flex-col justify-center"
        style={{ minHeight: typeof minHeight === "number" ? `${minHeight}px` : minHeight }}
      >
        {/* Loading state: tint skeleton pulsing opacity .6 -> 1 over 1.2s */}
        {isLoading && (
          <div
            className="w-full h-full flex flex-col justify-end p-4 bg-[#EEF6FD] rounded-lg itsm-skeleton-pulse gap-3"
            style={{ minHeight: typeof minHeight === "number" ? `${minHeight}px` : minHeight }}
            role="status"
            aria-live="polite"
          >
            <div className="flex items-end justify-between h-[80%] gap-3 px-2">
              <div className="w-full bg-[#CFE3F6] rounded-t-[4px] h-[35%]" />
              <div className="w-full bg-[#CFE3F6] rounded-t-[4px] h-[75%]" />
              <div className="w-full bg-[#CFE3F6] rounded-t-[4px] h-[55%]" />
              <div className="w-full bg-[#CFE3F6] rounded-t-[4px] h-[90%]" />
              <div className="w-full bg-[#CFE3F6] rounded-t-[4px] h-[60%]" />
              <div className="w-full bg-[#CFE3F6] rounded-t-[4px] h-[40%]" />
            </div>
            <div className="h-[2px] w-full bg-[#D3DCE6]" />
            <span className="sr-only">Loading chart data...</span>
          </div>
        )}

        {/* Error state: Danger pill with icon + label + Retry */}
        {!isLoading && error && (
          <div
            className="w-full h-full flex flex-col items-center justify-center p-6 text-center"
            style={{ minHeight: typeof minHeight === "number" ? `${minHeight}px` : minHeight }}
            role="alert"
          >
            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#FEE2E2] text-[#B91C1C] text-[13px] font-medium border border-[#B91C1C]/20 mb-3">
              <AlertTriangle className="w-4 h-4 text-[#B91C1C] shrink-0" />
              <span>{error || "Couldn't load this chart"}</span>
            </div>
            {onRetry && (
              <button
                type="button"
                onClick={onRetry}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[5px] text-[12px] font-semibold text-[#1B45A8] border border-[#CFE3F6] bg-white hover:bg-[#F7FAFD] transition cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Retry</span>
              </button>
            )}
          </div>
        )}

        {/* Empty state: Blue icon + one line + one next step */}
        {!isLoading && !error && isEmpty && (
          <div
            className="w-full h-full flex flex-col items-center justify-center p-6 text-center"
            style={{ minHeight: typeof minHeight === "number" ? `${minHeight}px` : minHeight }}
          >
            <div className="w-10 h-10 rounded-full bg-[#EEF6FD] flex items-center justify-center text-[#2356C7] mb-2">
              <Inbox className="w-5 h-5 text-[#2356C7]" />
            </div>
            <p className="text-[14px] font-medium text-[#2A262C] m-0">{emptyMessage}</p>
            <p className="text-[12px] text-[#69666D] mt-1 m-0">{emptyNextStep}</p>
          </div>
        )}

        {/* Table view twin for accessibility */}
        {!isLoading && !error && !isEmpty && isTableActive && tableData && (
          <div className="w-full h-full overflow-auto max-h-[360px] rounded-lg border border-[#E3EAF1]">
            <table className="w-full border-collapse text-left" role="table">
              <thead className="bg-[#F7FAFD] border-b border-[#E3EAF1] sticky top-0">
                <tr>
                  {tableData.headers.map((h, i) => (
                    <th
                      key={i}
                      className="px-3 py-2 text-[11px] font-semibold text-[#69666D] uppercase tracking-wider tabular-nums"
                      style={{ textAlign: i === 0 ? "left" : "right" }}
                    >
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E3EAF1]">
                {tableData.rows.map((row, rIdx) => (
                  <tr key={rIdx} className="hover:bg-[#F7FAFD] transition-colors">
                    {row.map((val, cIdx) => (
                      <td
                        key={cIdx}
                        className={`px-3 py-2 text-[12px] tabular-nums ${
                          cIdx === 0 ? "text-[#2A262C] font-medium text-left" : "text-[#2A262C] text-right"
                        }`}
                      >
                        {val}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Normal Chart Renderer */}
        {!isLoading && !error && !isEmpty && !isTableActive && children}
      </div>

      {/* Screen-reader takeaway */}
      {takeaway && <p className="sr-only">{takeaway}</p>}
    </section>
  );
};
