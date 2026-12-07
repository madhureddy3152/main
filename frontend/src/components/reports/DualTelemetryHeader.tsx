import React, { useMemo } from "react";
import { AlertCircle, Hourglass, TrendingUp } from "lucide-react";
import type { MonthlyReportData } from "../../hooks/useReports";

interface DualTelemetryHeaderProps {
  monthlyData?: MonthlyReportData;
  isLoading?: boolean;
}

export const DualTelemetryHeader: React.FC<DualTelemetryHeaderProps> = ({
  monthlyData,
  isLoading = false,
}) => {
  const currentMonthData =
    monthlyData?.selected_month ||
    (monthlyData?.months_summary && monthlyData.months_summary[monthlyData.months_summary.length - 1]);

  const prevMonthData = useMemo(() => {
    if (!monthlyData?.months_summary || !currentMonthData) return null;
    const [yearStr, monthStr] = (currentMonthData.month_str || "").split("-");
    const y = parseInt(yearStr, 10);
    const m = parseInt(monthStr, 10);
    if (!y || !m) return null;
    const prevDate = new Date(y, m - 2, 1);
    const prevTargetStr = `${prevDate.getFullYear()}-${String(prevDate.getMonth() + 1).padStart(2, "0")}`;
    return monthlyData.months_summary.find((item) => item.month_str === prevTargetStr) || null;
  }, [monthlyData, currentMonthData]);

  if (!monthlyData && !isLoading) {
    return null;
  }

  const comparisonBadgeLabel = `${prevMonthData?.month_label || "Previous Month"} vs ${currentMonthData?.month_label || "Current Month"}`;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5 items-stretch">
      {/* LEFT HALF (50%): Monthly Intake Comparison (Raised Volume) */}
      <div className="bg-white rounded-lg border border-slate-200/80 shadow-xs p-3 sm:p-3.5 flex flex-col justify-between h-full">
        <div className="flex items-center justify-between gap-2 mb-2.5">
          <div className="flex items-center gap-2 min-w-0">
            <TrendingUp className="h-4 w-4 text-[#173F8A] shrink-0" />
            <div className="min-w-0">
              <h4 className="text-[12.5px] font-bold text-slate-800 tracking-tight truncate">
                Monthly Intake Comparison
              </h4>
              <p className="text-[10.5px] text-slate-500 font-medium truncate">
                Intake volume comparison
              </p>
            </div>
          </div>
          <span className="text-[10px] font-bold px-2 py-0.5 rounded-[6px] bg-slate-100 text-slate-700 border border-slate-200 shrink-0">
            {comparisonBadgeLabel}
          </span>
        </div>

        <div className="grid grid-cols-2 gap-2.5 flex-1">
          {/* 1. Previous Month Raised */}
          <div
            className="bg-slate-50/70 rounded-lg p-2.5 border border-slate-200/80 flex flex-col justify-between"
            title={`${prevMonthData?.month_label || "Previous Month"} Raised Incidents`}
          >
            <div className="flex items-center justify-between mb-1">
              <span className="text-[10px] font-bold tracking-wider text-slate-500 uppercase truncate">
                {prevMonthData?.month_label || "Previous Month"} Raised
              </span>
              <div className="shrink-0 text-blue-600">
                <AlertCircle className="h-3.5 w-3.5" />
              </div>
            </div>
            <div className="text-[20px] font-extrabold text-slate-900 tracking-tight leading-tight">
              {isLoading ? "-" : (prevMonthData?.raised ?? 0)}
            </div>
            <p className="text-[10px] text-slate-500 font-medium mt-0.5 truncate">
              Created in {prevMonthData?.month_label || "previous month"}
            </p>
          </div>

          {/* 2. Current Month Raised */}
          <div
            className="bg-slate-50/70 rounded-lg p-2.5 border border-slate-200/80 flex flex-col justify-between"
            title={`${currentMonthData?.month_label || "Current Month"} Raised Incidents`}
          >
            <div className="flex items-center justify-between mb-1">
              <span className="text-[10px] font-bold tracking-wider text-slate-500 uppercase truncate">
                {currentMonthData?.month_label || "Current Month"} Raised
              </span>
              <div className="shrink-0 text-blue-600">
                <AlertCircle className="h-3.5 w-3.5" />
              </div>
            </div>
            <div className="text-[20px] font-extrabold text-slate-900 tracking-tight leading-tight">
              {isLoading ? "-" : (currentMonthData?.raised ?? 0)}
            </div>
            <p className="text-[10px] text-slate-500 font-medium mt-0.5 truncate">
              Created in {currentMonthData?.month_label || "current month"}
            </p>
          </div>
        </div>
      </div>

      {/* RIGHT HALF (50%): Monthly Pending / Backlog Comparison */}
      <div className="bg-white rounded-lg border border-slate-200/80 shadow-xs p-3 sm:p-3.5 flex flex-col justify-between h-full">
        <div className="flex items-center justify-between gap-2 mb-2.5">
          <div className="flex items-center gap-2 min-w-0">
            <Hourglass className="h-4 w-4 text-purple-700 shrink-0" />
            <div className="min-w-0">
              <h4 className="text-[12.5px] font-bold text-slate-800 tracking-tight truncate">
                Monthly Pending Comparison
              </h4>
              <p className="text-[10.5px] text-slate-500 font-medium truncate">
                Active backlog comparison
              </p>
            </div>
          </div>
          <span className="text-[10px] font-bold px-2 py-0.5 rounded-[6px] bg-slate-100 text-slate-700 border border-slate-200 shrink-0">
            {comparisonBadgeLabel}
          </span>
        </div>

        <div className="grid grid-cols-2 gap-2.5 flex-1">
          {/* 1. Previous Month Pending */}
          <div
            className="bg-slate-50/70 rounded-lg p-2.5 border border-slate-200/80 flex flex-col justify-between"
            title={`${prevMonthData?.month_label || "Previous Month"} Pending Incidents`}
          >
            <div className="flex items-center justify-between mb-1">
              <span className="text-[10px] font-bold tracking-wider text-slate-500 uppercase truncate">
                {prevMonthData?.month_label || "Previous Month"} Pending
              </span>
              <div className="shrink-0 text-purple-600">
                <Hourglass className="h-3.5 w-3.5" />
              </div>
            </div>
            <div className="text-[20px] font-extrabold text-purple-700 tracking-tight leading-tight">
              {isLoading ? "-" : (prevMonthData?.pending ?? 0)}
            </div>
            <p className="text-[10px] text-slate-500 font-medium mt-0.5 truncate">
              Pending at {prevMonthData?.month_label || "month-end"}
            </p>
          </div>

          {/* 2. Current Month Pending */}
          <div
            className="bg-slate-50/70 rounded-lg p-2.5 border border-slate-200/80 flex flex-col justify-between"
            title={`${currentMonthData?.month_label || "Current Month"} Pending Incidents`}
          >
            <div className="flex items-center justify-between mb-1">
              <span className="text-[10px] font-bold tracking-wider text-slate-500 uppercase truncate">
                {currentMonthData?.month_label || "Current Month"} Pending
              </span>
              <div className="shrink-0 text-purple-600">
                <Hourglass className="h-3.5 w-3.5" />
              </div>
            </div>
            <div className="text-[20px] font-extrabold text-purple-700 tracking-tight leading-tight">
              {isLoading ? "-" : (currentMonthData?.pending ?? 0)}
            </div>
            <p className="text-[10px] text-slate-500 font-medium mt-0.5 truncate">
              Pending at {currentMonthData?.month_label || "month-end"}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
