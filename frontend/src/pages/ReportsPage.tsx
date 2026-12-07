import React, { useState, useEffect, useMemo } from "react";
import { useSearchParams } from "react-router-dom";
import { ChevronDown, FileText, SlidersHorizontal, BarChart3 } from "lucide-react";
import { useAuthStore } from "../store/authStore";
import { getUserTierInfo, getReportingRoleType } from "../utils/roleUtils";
import {
  useReportsMeta,
  useReportTabData,
  fetchFullReportTabData,
  type ReportsFilterState,
  type MonthlyReportData
} from "../hooks/useReports";
import { ReportTabsNav, type ReportTabKey } from "../components/reports/ReportTabsNav";
import { ReportFilterBar } from "../components/reports/ReportFilterBar";
import { exportReportToPDF } from "../utils/reportExportUtils";
import { useTenantStore } from "../store/tenantStore";
import { useCustomerContextStore } from "../store/customerContextStore";
import { useCustomers } from "../hooks/useCustomers";

// 9 Dedicated Report Tab Subcomponents (Aging removed per requirement)
import { OverviewTab } from "../components/reports/OverviewTab";
import { MonthlyReportTab } from "../components/reports/MonthlyReportTab";
import { IncidentsTab } from "../components/reports/IncidentsTab";
import { SLATab } from "../components/reports/SLATab";
import { AssignmentGroupsTab } from "../components/reports/AssignmentGroupsTab";
import { AgentsTab } from "../components/reports/AgentsTab";
import { CustomersTab } from "../components/reports/CustomersTab";
import { CategoriesTab } from "../components/reports/CategoriesTab";
import { ResolutionTab } from "../components/reports/ResolutionTab";
import { ReopenedTab } from "../components/reports/ReopenedTab";

export function ReportsPage() {
  const user = useAuthStore((s) => s.user);
  const tierInfo = getUserTierInfo(user);
  const [searchParams, setSearchParams] = useSearchParams();
  const { customerSlug } = useTenantStore();
  const { selectedCustomerId } = useCustomerContextStore();
  const { data: customers = [] } = useCustomers();

  // Robustly resolve customer scope
  const pathname = typeof window !== "undefined" ? window.location.pathname : "";
  const pathParts = pathname.split("/").filter(Boolean);
  const routeCustomerSlug = pathParts.length > 0 && !["dashboard", "incidents", "total-incidents", "reports", "platform", "login", "register", "customers", "contracts", "admin"].includes(pathParts[0].toLowerCase()) ? pathParts[0] : "";
  const currentSlug = customerSlug || routeCustomerSlug || user?.customer_slug || "";

  // Metadata for filter options (includes server-authoritative RBAC role)
  const { data: metadata } = useReportsMeta();

  const isExplicitMspStaff = Boolean(tierInfo.isMspUser || (user?.msp_id && !user?.customer_id && !user?.customer_slug && user?.role_type !== "customer"));

  const matchedCustomer = useMemo(() => {
    return (customers || []).find((c: any) =>
      (user?.customer_id && c.id === user.customer_id) ||
      (currentSlug && (
        c.slug?.toLowerCase() === currentSlug.toLowerCase() ||
        c.code?.toLowerCase() === currentSlug.toLowerCase() ||
        c.name?.toLowerCase() === currentSlug.toLowerCase()
      )) ||
      (user?.customer_slug && (
        c.slug?.toLowerCase() === user.customer_slug.toLowerCase() ||
        c.code?.toLowerCase() === user.customer_slug.toLowerCase() ||
        c.name?.toLowerCase() === user.customer_slug.toLowerCase()
      )) ||
      (user?.customer_name && c.name?.toLowerCase() === user.customer_name.toLowerCase()) ||
      (!isExplicitMspStaff && selectedCustomerId && selectedCustomerId !== "all" && c.id === selectedCustomerId) ||
      (!isExplicitMspStaff && c.name && c.name.trim().length > 2 && (user?.email || "").toLowerCase().includes(c.name.trim().toLowerCase())) ||
      (!isExplicitMspStaff && c.name && c.name.trim().length > 2 && (user?.full_name || "").toLowerCase().includes(c.name.trim().toLowerCase()))
    );
  }, [customers, user, currentSlug, selectedCustomerId, isExplicitMspStaff]);

  const isCustomerScope = Boolean(
    tierInfo.isCustomerAdmin ||
    user?.customer_id ||
    metadata?.rbac?.customer_id ||
    currentSlug ||
    (matchedCustomer && !isExplicitMspStaff)
  );
  const effectiveCustomerId = matchedCustomer?.id || user?.customer_id || metadata?.rbac?.customer_id || (!isExplicitMspStaff && selectedCustomerId !== "all" ? selectedCustomerId : undefined);

  const reportingRole = useMemo(
    () => metadata?.rbac?.reporting_role || getReportingRoleType(user),
    [metadata?.rbac?.reporting_role, user]
  );
  const isAgent = reportingRole === "agent";
  const isManager = reportingRole === "manager";

  // Valid tabs in Reports Module
  const validTabs = useMemo<ReportTabKey[]>(
    () => {
      if (isAgent) {
        return [
          "overview",
          "incidents",
          "sla",
          "categories",
          "resolution",
          "reopened",
        ];
      }
      if (isManager || isCustomerScope) {
        return [
          "overview",
          "incidents",
          "sla",
          "assignment_groups",
          "agents",
          "categories",
          "resolution",
          "reopened",
        ];
      }
      return [
        "overview",
        "incidents",
        "sla",
        "assignment_groups",
        "agents",
        "customers",
        "categories",
        "resolution",
        "reopened",
      ];
    },
    [isAgent, isManager, isCustomerScope]
  );

  // Active Tab State (Synchronized with URL query param '?tab=' and session storage for persistent back/forward navigation)
  const tabParam = searchParams.get("tab") as ReportTabKey | null;
  const activeTab: ReportTabKey = useMemo(() => {
    if (tabParam && validTabs.includes(tabParam)) {
      return tabParam;
    }
    const saved = sessionStorage.getItem("reports_active_tab") as ReportTabKey | null;
    if (saved && validTabs.includes(saved)) {
      return saved;
    }
    return "overview";
  }, [tabParam, validTabs]);

  const handleSelectTab = (newTab: ReportTabKey) => {
    sessionStorage.setItem("reports_active_tab", newTab);
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.set("tab", newTab);
        return next;
      },
      { replace: false }
    );
  };

  // Ensure current activeTab is reflected in the URL search params so browser back/forward buttons work across all cards & views
  useEffect(() => {
    sessionStorage.setItem("reports_active_tab", activeTab);
    if (searchParams.get("tab") !== activeTab) {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          next.set("tab", activeTab);
          return next;
        },
        { replace: true }
      );
    }
  }, [activeTab, searchParams, setSearchParams]);

  // Global Filter State (Maintained and retained across tab switches)
  const [appliedFilters, setAppliedFilters] = useState<ReportsFilterState>(() => ({
    date_range: "all",
    start_date: undefined,
    end_date: undefined,
    customer_id: isCustomerScope && effectiveCustomerId ? effectiveCustomerId : "all",
    group: "All",
    agent_id: "All",
    priority: "All",
    category: "All",
    status: "All",
  }));

  // Automatically sync customer scope to filters when resolved
  useEffect(() => {
    if (isCustomerScope && effectiveCustomerId) {
      setAppliedFilters((prev) => {
        if (!prev.customer_id || prev.customer_id === "all") {
          return { ...prev, customer_id: effectiveCustomerId };
        }
        return prev;
      });
    }
  }, [isCustomerScope, effectiveCustomerId]);

  // Filter Popover state (all filters tucked under one button)
  const [filterOpen, setFilterOpen] = useState(false);

  // Export state
  const [isExporting, setIsExporting] = useState(false);

  // Count active non-default filters
  const activeFilterCount = useMemo(() => {
    let count = 0;
    if (appliedFilters.date_range && appliedFilters.date_range !== "all") count++;
    if (appliedFilters.date_range === "custom" && (appliedFilters.start_date || appliedFilters.end_date)) count++;
    if (!isAgent && !isCustomerScope && appliedFilters.customer_id && appliedFilters.customer_id !== "all") count++;
    if (!isAgent && appliedFilters.group && appliedFilters.group !== "All") count++;
    if (!isAgent && appliedFilters.agent_id && appliedFilters.agent_id !== "All") count++;
    if (appliedFilters.priority && appliedFilters.priority !== "All") count++;
    if (appliedFilters.category && appliedFilters.category !== "All") count++;
    if (appliedFilters.status && appliedFilters.status !== "All") count++;
    return count;
  }, [appliedFilters, isAgent, isCustomerScope]);

  // Pagination states for tabular tabs
  const [incidentPage, setIncidentPage] = useState(1);
  const [incidentPageSize, setIncidentPageSize] = useState(10);

  const [reopenedPage, setReopenedPage] = useState(1);
  const [reopenedPageSize, setReopenedPageSize] = useState(10);

  const [monthlyPage, setMonthlyPage] = useState(1);
  const [monthlyPageSize, setMonthlyPageSize] = useState(10);
  const [selectedMonth, setSelectedMonth] = useState<string>(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
  });
  const [selectedMonthlyMetric, setSelectedMonthlyMetric] = useState<string>("all");

  // Tab-specific filters & pagination
  const effectiveFilters = useMemo(() => {
    const base = { ...appliedFilters };
    if (isCustomerScope && effectiveCustomerId) {
      base.customer_id = effectiveCustomerId;
    }
    if (isAgent) {
      base.group = "All";
      base.agent_id = "All";
    }
    if (activeTab === "monthly") {
      return {
        ...base,
        month: selectedMonth,
        metric: selectedMonthlyMetric,
      };
    }
    return base;
  }, [activeTab, appliedFilters, isCustomerScope, effectiveCustomerId, isAgent, selectedMonth, selectedMonthlyMetric]);

  const activePage =
    activeTab === "incidents"
      ? incidentPage
      : activeTab === "reopened"
        ? reopenedPage
        : activeTab === "monthly"
          ? monthlyPage
          : 1;

  const activePageSize =
    activeTab === "incidents"
      ? incidentPageSize
      : activeTab === "reopened"
        ? reopenedPageSize
        : activeTab === "monthly"
          ? monthlyPageSize
          : 10;

  const { data: tabData, isLoading, isFetching } = useReportTabData(
    activeTab,
    effectiveFilters,
    activePage,
    activePageSize
  );

  // Fetch Monthly Lifecycle Data across all report tabs to power the dual top console
  const isMonthlyRelevantTab = true;
  const monthlyFilters = useMemo(() => {
    return {
      ...effectiveFilters,
      month: selectedMonth,
      metric: selectedMonthlyMetric,
    };
  }, [effectiveFilters, selectedMonth, selectedMonthlyMetric]);

  const { data: monthlyData, isLoading: isMonthlyLoading } = useReportTabData<MonthlyReportData>(
    "monthly",
    monthlyFilters,
    monthlyPage,
    monthlyPageSize,
    isMonthlyRelevantTab
  );

  const handleApplyFilters = (newFilters: ReportsFilterState) => {
    setAppliedFilters(newFilters);
    // Reset pagination to first page
    setIncidentPage(1);
    setReopenedPage(1);
    setMonthlyPage(1);
  };

  const handleResetFilters = () => {
    const defaultState: ReportsFilterState = {
      date_range: "all",
      start_date: undefined,
      end_date: undefined,
      customer_id: isCustomerScope && effectiveCustomerId ? effectiveCustomerId : "all",
      group: "All",
      agent_id: "All",
      priority: "All",
      category: "All",
      status: "All",
    };
    setAppliedFilters(defaultState);
    setIncidentPage(1);
    setReopenedPage(1);
    setMonthlyPage(1);
  };

  // Helper to compile entire report module data including monthly lifecycle and SLA breach tables
  const prepareFullExportData = async (targetTab: string) => {
    let exportData: any = { ...tabData };

    // 1. Fetch complete table data only if current tab is paginated and has remaining records not yet loaded
    const isPaginatedTab = targetTab === "incidents" || targetTab === "reopened" || targetTab === "monthly";
    const alreadyHasAllItems =
      exportData?.table?.items &&
      exportData?.table?.total != null &&
      exportData.table.items.length >= exportData.table.total;

    if (isPaginatedTab && !alreadyHasAllItems) {
      try {
        const fullTabData = await fetchFullReportTabData(targetTab, effectiveFilters, 1000);
        exportData = { ...exportData, ...fullTabData };
      } catch (err) {
        console.warn(`Could not fetch full paginated data for tab ${targetTab}:`, err);
      }
    }

    // 2. Attach preloaded monthly overview data if present
    if (monthlyData) {
      exportData.monthlyData = monthlyData;
    }

    // 3. Fetch lifecycle bundle only for Overview & Monthly tabs
    const isMonthlyLifecycleNeeded = ["overview", "monthly"].includes(targetTab);
    if (!isMonthlyLifecycleNeeded) {
      return exportData;
    }

    // 4. Fetch lifecycle breakdown only for tabs that explicitly require them
    try {
      const targetYear = selectedMonth ? parseInt(selectedMonth.split("-")[0], 10) : new Date().getFullYear();
      const targetMonth = selectedMonth ? parseInt(selectedMonth.split("-")[1], 10) : (new Date().getMonth() + 1);
      const prevDate = new Date(targetYear, targetMonth - 2, 1);
      const prevMonthStr = `${prevDate.getFullYear()}-${String(prevDate.getMonth() + 1).padStart(2, "0")}`;
      const monthNames = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
      const prevMonthLabel = `${monthNames[prevDate.getMonth()]} ${prevDate.getFullYear()}`;
      const currentMonthLabel = `${monthNames[targetMonth - 1]} ${targetYear}`;

      // Fetch entire monthly lifecycle breakdown in ONE single batch request (takes <150ms total)
      const bundleData = await fetchFullReportTabData<any>(
        "monthly",
        { ...effectiveFilters, month: selectedMonth, metric: "export_bundle" },
        1000
      );
      const b = bundleData?.bundle || {};

      exportData.monthlyData = monthlyData;
      exportData.thisMonthRaised = b.this_raised || [];
      exportData.thisMonthResolved = b.this_resolved || [];
      exportData.currentMonthBreaches = b.curr_breaches || [];
      exportData.lastMonthBreachesResolved = b.prev_breached_res || [];
      exportData.thisMonthPending = b.this_pending || [];
      exportData.lastMonthBreaches = b.prev_breaches || [];
      exportData.priorBreachedUnresolved = b.prior_breached_unres || [];
      exportData.prevMonthResolved = b.prev_resolved || [];
      exportData.lastMonthPending = b.prev_pending || [];
      exportData.prevMonthPending = exportData.lastMonthPending;

      // SLA Breach Unresolved Incidents
      exportData.lastMonthBreachesUnresolved = (exportData.lastMonthBreaches || []).filter((t: any) => {
        const s = String(t.status || "").toLowerCase();
        return s !== "resolved" && s !== "closed";
      });
      exportData.currMonthBreachesUnresolved = (exportData.currentMonthBreaches || []).filter((t: any) => {
        const s = String(t.status || "").toLowerCase();
        return s !== "resolved" && s !== "closed";
      });
      if (exportData.currMonthBreachesUnresolved.length === 0 && Array.isArray(exportData.priorBreachedUnresolved) && exportData.priorBreachedUnresolved.length > 0) {
        exportData.currMonthBreachesUnresolved = exportData.priorBreachedUnresolved;
      }

      // SLA Tab helper (Previous Month Breaches Resolved)
      exportData.lastMonthBreachesResolvedOnly = (exportData.lastMonthBreaches || []).filter((t: any) => {
        const s = String(t.status || "").toLowerCase();
        return s === "resolved" || s === "closed";
      });

      // Prior month incidents resolved in current month
      exportData.prevIncidentsResolvedCurrent = b.prev_created_res_curr || [];
      exportData.lastMonthPendingResolvedCurrent = exportData.prevIncidentsResolvedCurrent;

      // 6 Resolution Tables Data
      const monthStart = new Date(targetYear, targetMonth - 1, 1);
      exportData.currMonthAllResolved = exportData.thisMonthResolved;
      exportData.currMonthCreatedResolved = exportData.thisMonthResolved.filter((t: any) => {
        if (!t.created_at) return true;
        return new Date(t.created_at) >= monthStart;
      });
      exportData.prevMonthSlaNotBreachedResolved = exportData.prevMonthResolved.filter((t: any) => !t.resolution_breached && !t.sla_breached_at);
      exportData.currMonthSlaNotBreachedResolved = exportData.thisMonthResolved.filter((t: any) => !t.resolution_breached && !t.sla_breached_at);

      // Incidents Tab helpers
      exportData.currMonthCreatedPending = (exportData.thisMonthPending || []).filter((t: any) => {
        if (!t.created_at) return true;
        return new Date(t.created_at) >= monthStart;
      });
      exportData.lastMonthPendingStillUnresolved = (exportData.lastMonthPending || []).filter((t: any) => {
        const s = String(t.status || "").toLowerCase();
        return s !== "resolved" && s !== "closed";
      });

      exportData.prevMonthLabel = prevMonthLabel;
      exportData.selectedMonthLabel = currentMonthLabel;
    } catch (mErr) {
      console.warn("Could not fetch full monthly lifecycle export tables:", mErr);
      if (monthlyData) {
        exportData.monthlyData = monthlyData;
      }
    }

    return exportData;
  };

  const handleExportPDF = async () => {
    setIsExporting(true);
    try {
      let exportData: any;
      try {
        exportData = await prepareFullExportData(activeTab);
      } catch (err) {
        console.error("Failed to fetch full PDF export data, falling back to cached tab data:", err);
        exportData = { ...tabData, monthlyData };
      }
      exportReportToPDF(activeTab, exportData, effectiveFilters);
    } catch (err) {
      console.error("Export to PDF failed:", err);
      alert("Failed to generate PDF report. Please try again.");
    } finally {
      setIsExporting(false);
    }
  };

  const isCustomerUser = Boolean(tierInfo.isCustomerAdmin || user?.customer_id || isCustomerScope);

  return (
    <div className="w-full pb-16 min-h-screen" style={{ background: "linear-gradient(180deg, #F1F5F9 0%, #F8FAFC 40%, #FFFFFF 100%)" }}>
      {/* 1. PREMIUM HEADER SECTION */}
      <div
        className="px-4 md:px-0 pt-4 pb-5"
        style={{
          background: "linear-gradient(135deg, rgba(23,63,138,0.03) 0%, rgba(37,99,235,0.02) 50%, rgba(16,185,129,0.015) 100%)",
          borderBottom: "1px solid rgba(226,232,240,0.7)",
        }}
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center gap-3">
              <div
                className="p-2 rounded-lg shrink-0"
                style={{
                  background: "linear-gradient(135deg, #173F8A 0%, #2563EB 100%)",
                  boxShadow: "0 2px 8px rgba(23,63,138,0.25)",
                }}
              >
                <BarChart3 className="h-5 w-5 text-white" />
              </div>
              <div>
                <h1 className="text-[24px] font-semibold text-[#2A262C] tracking-[-0.4px]">
                  {isAgent ? "Agent Performance & Analytics" : isManager ? "Team Performance & Analytics" : "Reports & Analytics"}
                </h1>
                <p className="text-[14px] text-[#69666D] font-medium max-w-2xl mt-0.5">
                  {isAgent
                    ? "Individual operational workload, SLA compliance, and personal resolution performance"
                    : isManager
                    ? "Team workload distribution, assignment-group performance, and SLA compliance"
                    : "Operational metrics, SLA compliance, capacity allocation, and resolution performance"}
                </p>
              </div>
            </div>
          </div>

          {/* Action Controls: Unified Filter & Export Buttons */}
          <div className="flex items-center gap-2 shrink-0">
            {/* Header Filters Trigger */}
            <button
              type="button"
              data-filter-trigger="true"
              onClick={() => setFilterOpen(!filterOpen)}
              className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-lg text-[12.5px] font-bold transition-all duration-200 cursor-pointer"
              style={{
                background: activeFilterCount > 0 || filterOpen
                  ? "linear-gradient(135deg, #173F8A 0%, #1E5BB0 100%)"
                  : "rgba(255,255,255,0.9)",
                color: activeFilterCount > 0 || filterOpen ? "#fff" : "#475569",
                border: activeFilterCount > 0 || filterOpen
                  ? "1px solid rgba(23,63,138,0.3)"
                  : "1px solid rgba(203,213,225,0.8)",
                boxShadow: activeFilterCount > 0 || filterOpen
                  ? "0 2px 8px rgba(23,63,138,0.2)"
                  : "0 1px 3px rgba(0,0,0,0.04)",
                backdropFilter: "blur(8px)",
              }}
              title="Toggle Report Filters"
            >
              <SlidersHorizontal className="h-4 w-4" />
              <span>Filters</span>
              {activeFilterCount > 0 && (
                <span
                  className="inline-flex items-center justify-center h-5 min-w-[20px] px-1.5 rounded-lg text-[10.5px] font-black"
                  style={{
                    background: filterOpen ? "rgba(255,255,255,0.2)" : "rgba(23,63,138,0.1)",
                    color: filterOpen ? "#fff" : "#173F8A",
                  }}
                >
                  {activeFilterCount}
                </span>
              )}
              <ChevronDown className={`h-3.5 w-3.5 transition-transform duration-200 ${filterOpen ? "rotate-180" : ""}`} />
            </button>

            {/* Direct Export PDF Button */}
            <button
              type="button"
              onClick={handleExportPDF}
              disabled={isLoading || !tabData || isExporting}
              className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-lg text-[12.5px] font-bold transition-all duration-200 cursor-pointer disabled:opacity-50 active:scale-[0.97] shrink-0"
              style={{
                background: "rgba(255,255,255,0.9)",
                color: "#475569",
                border: "1px solid rgba(203,213,225,0.8)",
                boxShadow: "0 1px 3px rgba(0,0,0,0.04)",
                backdropFilter: "blur(8px)",
              }}
              title="Export active report as PDF"
            >
              <FileText className={`h-4 w-4 text-rose-600 ${isExporting ? "animate-pulse" : ""}`} />
              <span>{isExporting ? "Exporting..." : "Export PDF"}</span>
            </button>
          </div>
        </div>
      </div>

      {/* 2. TAB NAVIGATION (9 DEDICATED REPORT TABS) */}
      <div className="px-4 md:px-0 pt-4">
        <ReportTabsNav
          activeTab={activeTab}
          onSelectTab={handleSelectTab}
          isCustomerUser={isCustomerUser}
          reportingRole={reportingRole}
        />
      </div>

      {/* 3. GLOBAL REPORT FILTER BAR (Single-button popover with active filter chips) */}
      <div className="px-4 md:px-0 mt-4">
        <ReportFilterBar
          metadata={metadata}
          filters={appliedFilters}
          onApply={handleApplyFilters}
          onReset={handleResetFilters}
          isLoading={isFetching}
          isOpen={filterOpen}
          onToggleOpen={() => setFilterOpen((prev) => !prev)}
          isCustomerScope={isCustomerScope}
          reportingRole={reportingRole}
        />

        {/* 4. SELECTED TAB CONTENT (Only selected tab is rendered) */}
        <div className="mt-4 transition-all">
          {activeTab === "overview" && (
            <OverviewTab
              data={tabData}
              isLoading={isLoading}
              monthlyData={monthlyData}
              isMonthlyLoading={isMonthlyLoading}
              selectedGroup={appliedFilters.group}
              selectedMonth={selectedMonth}
              onMonthChange={(m) => {
                setSelectedMonth(m);
                setMonthlyPage(1);
              }}
              selectedMetric={selectedMonthlyMetric}
              onMetricChange={(metric) => {
                setSelectedMonthlyMetric(metric);
                setMonthlyPage(1);
              }}
              monthlyPage={monthlyPage}
              monthlyPageSize={monthlyPageSize}
              onMonthlyPageChange={setMonthlyPage}
              onMonthlyPageSizeChange={setMonthlyPageSize}
            />
          )}

          {activeTab === "monthly" && (
            <MonthlyReportTab
              data={tabData?.selected_month ? tabData : (monthlyData ? { ...monthlyData, ...tabData, selected_month: tabData?.selected_month || monthlyData.selected_month, months_summary: (tabData?.months_summary?.length ? tabData.months_summary : monthlyData.months_summary) || [] } : tabData)}
              isLoading={isLoading}
              selectedMonth={selectedMonth}
              onMonthChange={(m) => {
                setSelectedMonth(m);
                setMonthlyPage(1);
              }}
              selectedMetric={selectedMonthlyMetric}
              onMetricChange={(metric) => {
                setSelectedMonthlyMetric(metric);
                setMonthlyPage(1);
              }}
              page={monthlyPage}
              pageSize={monthlyPageSize}
              onPageChange={setMonthlyPage}
              onPageSizeChange={setMonthlyPageSize}
            />
          )}

          {activeTab === "incidents" && (
            <IncidentsTab
              data={tabData}
              isLoading={isLoading}
              page={incidentPage}
              pageSize={incidentPageSize}
              onPageChange={setIncidentPage}
              onPageSizeChange={setIncidentPageSize}
              monthlyData={monthlyData}
              isMonthlyLoading={isMonthlyLoading}
            />
          )}

          {activeTab === "sla" && (
            <SLATab
              data={tabData}
              isLoading={isLoading}
              monthlyData={monthlyData}
              isMonthlyLoading={isMonthlyLoading}
            />
          )}

          {activeTab === "assignment_groups" && (
            <AssignmentGroupsTab
              data={tabData}
              isLoading={isLoading}
              monthlyData={monthlyData}
              isMonthlyLoading={isMonthlyLoading}
              filters={appliedFilters}
            />
          )}

          {activeTab === "agents" && (
            <AgentsTab
              data={tabData}
              isLoading={isLoading}
              monthlyData={monthlyData}
              isMonthlyLoading={isMonthlyLoading}
            />
          )}

          {activeTab === "customers" && (
            <CustomersTab
              data={tabData}
              isLoading={isLoading}
              monthlyData={monthlyData}
              isMonthlyLoading={isMonthlyLoading}
            />
          )}

          {activeTab === "categories" && (
            <CategoriesTab
              data={tabData}
              isLoading={isLoading}
              monthlyData={monthlyData}
              isMonthlyLoading={isMonthlyLoading}
            />
          )}

          {activeTab === "resolution" && (
            <ResolutionTab
              data={tabData}
              isLoading={isLoading}
              monthlyData={monthlyData}
              isMonthlyLoading={isMonthlyLoading}
            />
          )}

          {activeTab === "reopened" && (
            <ReopenedTab
              data={tabData}
              isLoading={isLoading}
              page={reopenedPage}
              pageSize={reopenedPageSize}
              onPageChange={setReopenedPage}
              onPageSizeChange={setReopenedPageSize}
              monthlyData={monthlyData}
              isMonthlyLoading={isMonthlyLoading}
            />
          )}
        </div>
      </div>
    </div>
  );
}
