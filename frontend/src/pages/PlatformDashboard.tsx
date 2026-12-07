import { useQuery } from "@tanstack/react-query";
import { api } from "../lib/api";
import { KpiTile } from "../components/charts";
import { DashboardDateFilter, useGlobalDateFilter } from "../components/DashboardDateFilter";

export interface PlatformAnalytics {
  total_msps: number;
  total_customers: number;
  total_tickets: number;
  total_active_agents: number;
  platform_health: string;
  sparklines?: Record<string, number[]>;
}

export function PlatformDashboard() {
  const {
    todayYMD,
    selectedPreset,
    summaryDateParams,
    customStartDate,
    customEndDate,
    customDateError,
    setCustomStartDate,
    setCustomEndDate,
    setCustomDateError,
    handlePresetChange,
    handleApplyCustomDateRange,
  } = useGlobalDateFilter("7d");

  const { data: analytics, isFetching: isFetchingPlatform } = useQuery<PlatformAnalytics>({
    queryKey: [
      "platform-analytics",
      summaryDateParams.date_range,
      summaryDateParams.start_date,
      summaryDateParams.end_date,
    ],
    queryFn: async () => {
      const { data } = await api.get<PlatformAnalytics>("/platform/analytics", {
        params: summaryDateParams,
      });
      return data;
    },
    placeholderData: (prev) => prev,
  });

  return (
    <div id="itsm-dashboard" className="dashboard-zoom-wrapper space-y-8 w-full pb-12">
      <div className="border-b border-[#CFE3F6] pb-5 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-[28px] font-semibold text-[#2A262C] tracking-[-0.4px] leading-tight">
            Scaloz Platform Control Center (Super Admin)
          </h1>
          <p className="mt-1 text-[14px] text-[#69666D] font-normal">
            Global multi-tenant governance, MSP provisioning, licensing health, and infrastructure security analytics.
          </p>
        </div>
        <DashboardDateFilter
          selectedPreset={selectedPreset}
          customStartDate={customStartDate}
          customEndDate={customEndDate}
          customDateError={customDateError}
          todayYMD={todayYMD}
          isFetching={isFetchingPlatform}
          onPresetChange={handlePresetChange}
          onCustomStartChange={(val) => {
            setCustomStartDate(val);
            setCustomDateError(null);
          }}
          onCustomEndChange={(val) => {
            setCustomEndDate(val);
            setCustomDateError(null);
          }}
          onApplyCustom={handleApplyCustomDateRange}
        />
      </div>

      {/* KPI Cards Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
        <KpiTile
          label="Registered MSPs"
          value={analytics?.total_msps ?? 0}
          delta={{ direction: "up", value: "Active Tenants", status: "neutral" }}
          sparklineData={analytics?.sparklines?.registered_msps}
        />
        <KpiTile
          label="Total Customers"
          value={analytics?.total_customers ?? 0}
          delta={{ direction: "up", value: "Provisioned Accounts", status: "neutral" }}
          sparklineData={analytics?.sparklines?.total_customers}
        />
        <KpiTile
          label="Active Incidents"
          value={analytics?.total_tickets ?? 0}
          delta={{ direction: "neutral", value: "Global Backlog", status: "neutral" }}
          sparklineData={analytics?.sparklines?.active_incidents}
        />
        <KpiTile
          label="Platform Health"
          value="100%"
          delta={{ direction: "up", value: "Operational Status", status: "success" }}
          sparklineData={analytics?.sparklines?.platform_health}
        />
      </div>
    </div>
  );
}

