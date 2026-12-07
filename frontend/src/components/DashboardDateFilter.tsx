import { useMemo, useState } from "react";
import { Calendar, ChevronDown, Loader2 } from "lucide-react";
import { parseUTC } from "../utils/dateUtils";

export type DateRangePreset =
  | "7d"
  | "30d"
  | "this_month"
  | "last_month"
  | "last_3_months"
  | "custom";

export const DATE_RANGE_OPTIONS: { value: DateRangePreset; label: string }[] = [
  { value: "7d", label: "Last 7 Days" },
  { value: "30d", label: "Last 30 Days" },
  { value: "this_month", label: "This Month" },
  { value: "last_month", label: "Last Month" },
  { value: "last_3_months", label: "Last 3 Months" },
  { value: "custom", label: "Custom Date Range" },
];

export interface AppliedDateFilter {
  dateRange: DateRangePreset;
  startDate: string;
  endDate: string;
}

export function toLocalYMD(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function computePresetDateRange(
  preset: Exclude<DateRangePreset, "custom">
): { startDate: string; endDate: string } {
  const now = new Date();
  const todayEnd = toLocalYMD(now);
  if (preset === "7d") {
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6);
    return { startDate: toLocalYMD(start), endDate: todayEnd };
  }
  if (preset === "30d") {
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 29);
    return { startDate: toLocalYMD(start), endDate: todayEnd };
  }
  if (preset === "this_month") {
    const start = new Date(now.getFullYear(), now.getMonth(), 1);
    return { startDate: toLocalYMD(start), endDate: todayEnd };
  }
  if (preset === "last_month") {
    const start = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const end = new Date(now.getFullYear(), now.getMonth(), 0);
    return { startDate: toLocalYMD(start), endDate: toLocalYMD(end) };
  }
  const targetMonthIdx = now.getMonth() - 3;
  const candidate = new Date(now.getFullYear(), targetMonthIdx, 1);
  const maxDayInMonth = new Date(candidate.getFullYear(), candidate.getMonth() + 1, 0).getDate();
  const start = new Date(
    candidate.getFullYear(),
    candidate.getMonth(),
    Math.min(now.getDate(), maxDayInMonth)
  );
  return { startDate: toLocalYMD(start), endDate: todayEnd };
}

export function useGlobalDateFilter(defaultPreset: Exclude<DateRangePreset, "custom"> = "7d") {
  const defaultBounds = useMemo(() => computePresetDateRange(defaultPreset), [defaultPreset]);
  const todayYMD = useMemo(() => toLocalYMD(new Date()), []);

  const [selectedPreset, setSelectedPreset] = useState<DateRangePreset>(defaultPreset);
  const [appliedFilter, setAppliedFilter] = useState<AppliedDateFilter>({
    dateRange: defaultPreset,
    startDate: defaultBounds.startDate,
    endDate: defaultBounds.endDate,
  });
  const [customStartDate, setCustomStartDate] = useState<string>(defaultBounds.startDate);
  const [customEndDate, setCustomEndDate] = useState<string>(defaultBounds.endDate);
  const [customDateError, setCustomDateError] = useState<string | null>(null);

  const summaryDateParams = useMemo(
    () => ({
      date_range: appliedFilter.dateRange,
      start_date: appliedFilter.startDate,
      end_date: appliedFilter.endDate,
    }),
    [appliedFilter]
  );

  const handlePresetChange = (nextPreset: DateRangePreset) => {
    setSelectedPreset(nextPreset);
    setCustomDateError(null);
    if (nextPreset === "custom") {
      setCustomStartDate((prev) => prev || appliedFilter.startDate);
      setCustomEndDate((prev) => prev || appliedFilter.endDate);
      return;
    }
    const bounds = computePresetDateRange(nextPreset);
    setAppliedFilter({
      dateRange: nextPreset,
      startDate: bounds.startDate,
      endDate: bounds.endDate,
    });
  };

  const handleApplyCustomDateRange = () => {
    if (!customStartDate || !customEndDate) {
      setCustomDateError("Select both start and end dates.");
      return;
    }
    if (customStartDate > customEndDate) {
      setCustomDateError("Start date cannot be after end date.");
      return;
    }
    if (customEndDate > todayYMD) {
      setCustomDateError("End date cannot be in the future.");
      return;
    }
    setCustomDateError(null);
    setAppliedFilter({
      dateRange: "custom",
      startDate: customStartDate,
      endDate: customEndDate,
    });
  };

  const activeRangeLabel = useMemo(() => {
    if (appliedFilter.dateRange === "custom") {
      return `${appliedFilter.startDate} to ${appliedFilter.endDate}`;
    }
    const found = DATE_RANGE_OPTIONS.find((o) => o.value === appliedFilter.dateRange);
    return (found?.label || "Last 7 Days").toLowerCase();
  }, [appliedFilter]);

  return {
    todayYMD,
    selectedPreset,
    appliedFilter,
    summaryDateParams,
    customStartDate,
    customEndDate,
    customDateError,
    setCustomStartDate,
    setCustomEndDate,
    setCustomDateError,
    handlePresetChange,
    handleApplyCustomDateRange,
    activeRangeLabel,
  };
}

export interface DateBucket {
  label: string;
  startMs: number;
  endMs: number;
}

function parseLocalYMD(ymd: string, endOfDay = false): Date {
  const [y, m, d] = ymd.split("-").map((n) => Number(n));
  if (!y || !m || !d) return new Date();
  return endOfDay
    ? new Date(y, m - 1, d, 23, 59, 59, 999)
    : new Date(y, m - 1, d, 0, 0, 0, 0);
}

/** Build daily / weekly / monthly buckets matching the selected date filter window. */
export function buildDateBuckets(
  dateRange: DateRangePreset,
  startDate: string,
  endDate: string
): DateBucket[] {
  const sDate = parseLocalYMD(startDate, false);
  const eDateRaw = parseLocalYMD(endDate, true);
  const now = new Date();
  const eDate = eDateRaw.getTime() > now.getTime() ? now : eDateRaw;
  const effEnd = eDate.getTime() < sDate.getTime() ? eDateRaw : eDate;

  const spanDays = Math.max(
    1,
    Math.round(
      (new Date(effEnd.getFullYear(), effEnd.getMonth(), effEnd.getDate()).getTime() -
        new Date(sDate.getFullYear(), sDate.getMonth(), sDate.getDate()).getTime()) /
        86400000
    ) + 1
  );

  const buckets: DateBucket[] = [];

  if (dateRange === "last_3_months" || spanDays > 65) {
    let curY = sDate.getFullYear();
    let curM = sDate.getMonth();
    const endY = effEnd.getFullYear();
    const endM = effEnd.getMonth();
    while (curY < endY || (curY === endY && curM <= endM)) {
      const monthStart = new Date(curY, curM, 1, 0, 0, 0, 0);
      const monthEnd = new Date(curY, curM + 1, 0, 23, 59, 59, 999);
      const bStart = Math.max(sDate.getTime(), monthStart.getTime());
      const bEnd = Math.min(effEnd.getTime(), monthEnd.getTime());
      const label = monthStart.toLocaleDateString(
        "en-US",
        sDate.getFullYear() !== effEnd.getFullYear()
          ? { month: "short", year: "numeric" }
          : { month: "short" }
      );
      buckets.push({ label, startMs: bStart, endMs: bEnd });
      curM += 1;
      if (curM > 11) {
        curM = 0;
        curY += 1;
      }
    }
    return buckets;
  }

  if (
    ((dateRange === "this_month" || dateRange === "last_month") && spanDays > 7) ||
    spanDays > 35
  ) {
    let cur = new Date(sDate.getFullYear(), sDate.getMonth(), sDate.getDate());
    const endDay = new Date(effEnd.getFullYear(), effEnd.getMonth(), effEnd.getDate());
    while (cur.getTime() <= endDay.getTime()) {
      const wEndCandidate = new Date(cur.getFullYear(), cur.getMonth(), cur.getDate() + 6, 23, 59, 59, 999);
      const wEnd = wEndCandidate.getTime() > effEnd.getTime() ? effEnd : wEndCandidate;
      const sameMonth = cur.getMonth() === wEnd.getMonth();
      const label = sameMonth
        ? `${cur.toLocaleDateString("en-US", { month: "short" })} ${cur.getDate()}-${wEnd.getDate()}`
        : `${cur.toLocaleDateString("en-US", { month: "short", day: "numeric" })}-${wEnd.toLocaleDateString("en-US", { month: "short", day: "numeric" })}`;
      buckets.push({
        label,
        startMs: new Date(cur.getFullYear(), cur.getMonth(), cur.getDate(), 0, 0, 0, 0).getTime(),
        endMs: wEnd.getTime(),
      });
      cur = new Date(wEnd.getFullYear(), wEnd.getMonth(), wEnd.getDate() + 1);
    }
    return buckets;
  }

  let cur = new Date(sDate.getFullYear(), sDate.getMonth(), sDate.getDate());
  const endDay = new Date(effEnd.getFullYear(), effEnd.getMonth(), effEnd.getDate());
  while (cur.getTime() <= endDay.getTime()) {
    const startMs = new Date(cur.getFullYear(), cur.getMonth(), cur.getDate(), 0, 0, 0, 0).getTime();
    const endCandidateMs = new Date(cur.getFullYear(), cur.getMonth(), cur.getDate(), 23, 59, 59, 999).getTime();
    buckets.push({
      label: cur.toLocaleDateString("en-US", { month: "short", day: "numeric" }),
      startMs,
      endMs: Math.min(effEnd.getTime(), endCandidateMs),
    });
    cur = new Date(cur.getFullYear(), cur.getMonth(), cur.getDate() + 1);
  }
  return buckets;
}

export function isWithinDateRange(
  dateStr: string | Date | null | undefined,
  startDate: string,
  endDate: string
): boolean {
  if (!dateStr) return false;
  const parsed = typeof dateStr === "string" ? parseUTC(dateStr) : dateStr;
  if (!parsed || isNaN(parsed.getTime())) return false;
  const t = parsed.getTime();
  return t >= parseLocalYMD(startDate, false).getTime() && t <= parseLocalYMD(endDate, true).getTime();
}

export function buildIncidentTrendSeries(
  items: any[],
  dateRange: DateRangePreset,
  startDate: string,
  endDate: string
): { label: string; created: number; resolved: number }[] {
  const buckets = buildDateBuckets(dateRange, startDate, endDate).map((b) => ({
    ...b,
    created: 0,
    resolved: 0,
  }));

  (items || []).forEach((item) => {
    if (item.created_at) {
      const cDate = parseUTC(item.created_at);
      if (cDate && !isNaN(cDate.getTime())) {
        const cMs = cDate.getTime();
        const b = buckets.find((x) => cMs >= x.startMs && cMs <= x.endMs);
        if (b) b.created += 1;
      }
    }
    if (item.status === "Resolved" || item.status === "Closed") {
      const rRaw = item.resolved_at || item.closed_at || item.updated_at;
      if (rRaw) {
        const rDate = parseUTC(rRaw);
        if (rDate && !isNaN(rDate.getTime())) {
          const rMs = rDate.getTime();
          const b = buckets.find((x) => rMs >= x.startMs && rMs <= x.endMs);
          if (b) b.resolved += 1;
        }
      }
    }
  });

  return buckets.map(({ label, created, resolved }) => ({ label, created, resolved }));
}

export function buildRangeCountSparkline(
  items: { created_at?: string; updated_at?: string }[],
  dateRange: DateRangePreset,
  startDate: string,
  endDate: string
): number[] {
  const buckets = buildDateBuckets(dateRange, startDate, endDate);
  const counts = buckets.map(() => 0);
  (items || []).forEach((item) => {
    const raw = item.created_at || item.updated_at;
    if (!raw) return;
    const d = parseUTC(raw);
    if (!d || isNaN(d.getTime())) return;
    const ms = d.getTime();
    const idx = buckets.findIndex((b) => ms >= b.startMs && ms <= b.endMs);
    if (idx !== -1) counts[idx] += 1;
  });
  return counts;
}

interface DashboardDateFilterProps {
  selectedPreset: DateRangePreset;
  customStartDate: string;
  customEndDate: string;
  customDateError: string | null;
  todayYMD: string;
  isFetching?: boolean;
  onPresetChange: (preset: DateRangePreset) => void;
  onCustomStartChange: (val: string) => void;
  onCustomEndChange: (val: string) => void;
  onApplyCustom: () => void;
}

export function DashboardDateFilter({
  selectedPreset,
  customStartDate,
  customEndDate,
  customDateError,
  todayYMD,
  isFetching = false,
  onPresetChange,
  onCustomStartChange,
  onCustomEndChange,
  onApplyCustom,
}: DashboardDateFilterProps) {
  return (
    <div className="flex flex-wrap items-center justify-end gap-2 shrink-0">
      {isFetching && (
        <span
          className="inline-flex items-center gap-1.5 text-[11.5px] font-medium text-[#1B45A8]"
          aria-live="polite"
        >
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
          <span>Updating...</span>
        </span>
      )}
      <div className="relative inline-flex items-center">
        <Calendar className="h-3.5 w-3.5 text-[#1B45A8] absolute left-2.5 pointer-events-none" />
        <select
          aria-label="Dashboard Date Range"
          value={selectedPreset}
          onChange={(e) => onPresetChange(e.target.value as DateRangePreset)}
          className="appearance-none rounded-[8px] border border-[#CFE3F6] bg-white pl-8 pr-7 py-1.5 text-[12.5px] font-semibold text-[#2A262C] shadow-[0_2px_6px_rgba(27,69,168,0.04)] hover:border-[#2356C7]/60 focus:outline-none focus:border-[#2356C7] cursor-pointer transition-colors"
        >
          {DATE_RANGE_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
        <ChevronDown className="h-3.5 w-3.5 text-[#69666D] absolute right-2 pointer-events-none" />
      </div>

      {selectedPreset === "custom" && (
        <div className="flex flex-wrap items-center gap-1.5 bg-white border border-[#CFE3F6] rounded-[8px] px-2 py-1 shadow-[0_2px_6px_rgba(27,69,168,0.04)]">
          <input
            type="date"
            aria-label="Start Date"
            value={customStartDate}
            max={customEndDate || todayYMD}
            onChange={(e) => onCustomStartChange(e.target.value)}
            className="text-[12px] font-medium text-[#2A262C] bg-transparent border border-[#E3EAF1] rounded px-1.5 py-0.5 focus:outline-none focus:border-[#2356C7]"
          />
          <span className="text-[11px] text-[#69666D]">to</span>
          <input
            type="date"
            aria-label="End Date"
            value={customEndDate}
            min={customStartDate || undefined}
            max={todayYMD}
            onChange={(e) => onCustomEndChange(e.target.value)}
            className="text-[12px] font-medium text-[#2A262C] bg-transparent border border-[#E3EAF1] rounded px-1.5 py-0.5 focus:outline-none focus:border-[#2356C7]"
          />
          <button
            type="button"
            onClick={onApplyCustom}
            disabled={isFetching || !customStartDate || !customEndDate}
            className="rounded-[6px] bg-[#1B45A8] hover:bg-[#173F8A] text-white px-2.5 py-1 text-[11.5px] font-semibold transition-colors disabled:opacity-50 cursor-pointer"
          >
            Apply
          </button>
        </div>
      )}

      {customDateError && (
        <span className="text-[11px] font-medium text-[#B91C1C]">{customDateError}</span>
      )}
    </div>
  );
}
