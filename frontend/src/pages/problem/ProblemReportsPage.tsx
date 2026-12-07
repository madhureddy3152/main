import React, { useState, useMemo } from "react";
import {
  BarChart3,
  Calendar,
  Download,
  Filter,
  CheckCircle2,
  Clock,
  AlertTriangle,
  BookOpen,
  Wrench,
  Activity,
  Layers,
  ArrowUpRight,
  Loader2
} from "lucide-react";
import { useProblemReportsSummary, useProblems } from "../../hooks/useProblems";
import { useCustomers } from "../../hooks/useCustomers";
import { UniversalChart } from "../../components/UniversalChart";
import { CHART_TOKENS } from "../../lib/chartTheme";

const REPORT_TABS = [
  { id: "overview", label: "Executive Overview" },
  { id: "lifecycle", label: "Problem Lifecycle" },
  { id: "rca", label: "Investigation & RCA Analytics" },
  { id: "kedb", label: "KEDB & Permanent Fixes" },
];

export function ProblemReportsPage() {
  const [activeTab, setActiveTab] = useState("overview");
  const [customerFilter, setCustomerFilter] = useState("all");

  const { data: customers = [] } = useCustomers();
  const { data: summary, isLoading: isSummaryLoading } = useProblemReportsSummary(
    customerFilter !== "all" ? customerFilter : undefined
  );
  const { data: problemsData } = useProblems({
    page: 1,
    size: 200,
    customer_id: customerFilter !== "all" ? customerFilter : undefined,
  });
  const problems = problemsData?.items || [];

  // Metrics computation
  const metrics = useMemo(() => {
    const total = summary?.total || problems.length || 0;
    const byStatus = summary?.by_status || {};
    const active = total - (byStatus["Closed"] || 0) - (byStatus["Cancelled"] || 0);
    const rcaApproved = problems.filter((p) => p.rca_status === "Approved" || p.root_cause).length;
    const kedbCount = summary?.known_errors || problems.filter((p) => p.is_known_error).length;
    const breached = summary?.sla_breached || problems.filter((p) => p.is_sla_breached || p.sla?.is_breached).length;
    const complianceRate = total > 0 ? Math.round(((total - breached) / total) * 100) : 100;
    const reactiveCount = summary?.by_type?.Reactive ?? problems.filter((p) => p.problem_type !== "Proactive").length;
    const proactiveCount = summary?.by_type?.Proactive ?? problems.filter((p) => p.problem_type === "Proactive").length;

    return {
      total,
      active,
      rcaApproved,
      kedbCount,
      breached,
      complianceRate,
      reactiveCount,
      proactiveCount,
    };
  }, [summary, problems]);

  // Chart data: by priority
  const priorityChartData = useMemo(() => {
    const pCounts: Record<string, number> = { P1: 0, P2: 0, P3: 0, P4: 0 };
    problems.forEach((p) => {
      if (p.priority?.includes("1") || p.priority?.toLowerCase().includes("critical")) pCounts.P1++;
      else if (p.priority?.includes("2") || p.priority?.toLowerCase().includes("high")) pCounts.P2++;
      else if (p.priority?.includes("3") || p.priority?.toLowerCase().includes("medium") || p.priority?.toLowerCase().includes("moderate")) pCounts.P3++;
      else pCounts.P4++;
    });

    return [
      { name: "P1 Critical", value: pCounts.P1, color: CHART_TOKENS.statusCritical },
      { name: "P2 High", value: pCounts.P2, color: CHART_TOKENS.statusHigh },
      { name: "P3 Moderate", value: pCounts.P3, color: CHART_TOKENS.statusMedium },
      { name: "P4 Low", value: pCounts.P4, color: CHART_TOKENS.statusLow },
    ];
  }, [problems]);

  // Chart data: by status
  const statusChartData = useMemo(() => {
    const sCounts: Record<string, number> = {};
    problems.forEach((p) => {
      const s = p.status || "New";
      sCounts[s] = (sCounts[s] || 0) + 1;
    });

    return Object.entries(sCounts).map(([name, value], i) => ({
      name,
      value,
      color: [CHART_TOKENS.series1, CHART_TOKENS.series2, CHART_TOKENS.ord3, CHART_TOKENS.context, CHART_TOKENS.statusResolved][i % 5],
    }));
  }, [problems]);

  // Export report to CSV
  const handleExportCSV = () => {
    if (problems.length === 0) return;
    const headers = [
      "Problem #",
      "Title",
      "Priority",
      "Status",
      "Scope",
      "Assignment Group",
      "Assigned To",
      "Root Cause",
      "Workaround",
      "Is Known Error",
      "Verification Status",
      "Created At"
    ];

    const rows = problems.map((p) => [
      `"${p.problem_number}"`,
      `"${(p.title || "").replace(/"/g, '""')}"`,
      `"${p.priority || ""}"`,
      `"${p.status || ""}"`,
      `"${p.customer_name || "MSP Internal"}"`,
      `"${p.assignment_group_name || ""}"`,
      `"${p.assigned_to_name || ""}"`,
      `"${(p.root_cause || "").replace(/"/g, '""')}"`,
      `"${(p.workaround || "").replace(/"/g, '""')}"`,
      `"${p.is_known_error ? "Yes" : "No"}"`,
      `"${p.verification_status || ""}"`,
      `"${p.created_at || ""}"`
    ]);

    const csvContent = "data:text/csv;charset=utf-8," + [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", `problem_management_report_${new Date().toISOString().split("T")[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <div className="space-y-4 max-w-[1600px] mx-auto w-full">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 bg-white p-4 rounded-lg border border-[#E2E8F0] shadow-2xs">
        <div>
          <div className="flex items-center gap-2">
            <div className="p-2 bg-blue-50 text-[#1F6FEB] rounded-lg">
              <BarChart3 className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-xl font-black text-[#111827] tracking-tight">
                Problem Management Analytics & Reports
              </h1>
              <p className="text-xs text-[#64748B] mt-0.5">
                Executive analytics, investigation cycle times, RCA sign-off throughput, KEDB adoption, and SLA compliance metrics.
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 self-start sm:self-center">
          <select
            value={customerFilter}
            onChange={(e) => setCustomerFilter(e.target.value)}
            className="py-1.5 px-3 text-xs rounded-lg border border-[#E2E8F0] bg-white text-[#111827] font-medium"
          >
            <option value="all">All Scopes (Consolidated)</option>
            <option value="msp">MSP Internal Only</option>
            {customers.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>

          <button
            type="button"
            onClick={handleExportCSV}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-white bg-[#0B3D91] hover:bg-[#1F6FEB] rounded-lg shadow-2xs transition cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" />
            Export CSV
          </button>
        </div>
      </div>

      {/* KPI Stats */}
      <div className="grid grid-cols-2 md:grid-cols-6 gap-3">
        <div className="bg-white p-3.5 rounded-lg border border-[#E2E8F0] shadow-2xs">
          <p className="text-[10.5px] font-bold uppercase tracking-wider text-[#64748B]">Total Problems</p>
          <p className="text-2xl font-black text-[#111827] mt-1">{metrics.total}</p>
          <p className="text-[10.5px] text-slate-400 mt-0.5">Logged investigations</p>
        </div>

        <div className="bg-white p-3.5 rounded-lg border border-[#E2E8F0] shadow-2xs">
          <p className="text-[10.5px] font-bold uppercase tracking-wider text-amber-700">Active Backlog</p>
          <p className="text-2xl font-black text-amber-600 mt-1">{metrics.active}</p>
          <p className="text-[10.5px] text-amber-600/80 mt-0.5">Open & In-Flight</p>
        </div>

        <div className="bg-white p-3.5 rounded-lg border border-[#E2E8F0] shadow-2xs">
          <p className="text-[10.5px] font-bold uppercase tracking-wider text-indigo-700">RCA Identified</p>
          <p className="text-2xl font-black text-indigo-600 mt-1">{metrics.rcaApproved}</p>
          <p className="text-[10.5px] text-indigo-600/80 mt-0.5">Diagnosed root causes</p>
        </div>

        <div className="bg-white p-3.5 rounded-lg border border-[#E2E8F0] shadow-2xs">
          <p className="text-[10.5px] font-bold uppercase tracking-wider text-emerald-700">KEDB Published</p>
          <p className="text-2xl font-black text-emerald-600 mt-1">{metrics.kedbCount}</p>
          <p className="text-[10.5px] text-emerald-600/80 mt-0.5">Reusable workarounds</p>
        </div>

        <div className="bg-white p-3.5 rounded-lg border border-[#E2E8F0] shadow-2xs">
          <p className="text-[10.5px] font-bold uppercase tracking-wider text-blue-700">SLA Compliance</p>
          <p className="text-2xl font-black text-blue-600 mt-1">{metrics.complianceRate}%</p>
          <p className="text-[10.5px] text-blue-600/80 mt-0.5">Met stage deadlines</p>
        </div>

        <div className="bg-white p-3.5 rounded-lg border border-[#E2E8F0] shadow-2xs">
          <p className="text-[10.5px] font-bold uppercase tracking-wider text-[#0B3D91]">Proactive / Reactive</p>
          <p className="text-2xl font-black text-[#1F6FEB] mt-1">{metrics.proactiveCount} / {metrics.reactiveCount}</p>
          <p className="text-[10.5px] text-[#64748B] mt-0.5">Prevention vs Symptom</p>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-1.5 border-b border-[#E2E8F0] bg-white px-3 py-1.5 rounded-lg shadow-2xs overflow-x-auto scrollbar-thin">
        {REPORT_TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`px-3 py-1.5 text-xs font-bold rounded-md whitespace-nowrap transition cursor-pointer ${
              activeTab === tab.id
                ? "bg-[#0B3D91] text-white shadow-2xs"
                : "text-[#64748B] hover:text-[#111827] hover:bg-slate-100"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Chart Visualizations Row */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <UniversalChart
          title="Problem Priority Distribution"
          subtitle={`Total ${metrics.total} problems categorized by severity`}
          defaultType="doughnut"
          totalValue={metrics.total}
          totalLabel="problems"
          data={priorityChartData}
        />

        <UniversalChart
          title="Problems by Lifecycle State"
          subtitle="Breakdown of problems across Assess, RCA, Fix, and Resolved"
          defaultType="bar"
          totalValue={metrics.total}
          totalLabel="problems"
          data={statusChartData}
        />
      </div>

      {/* Breakdown Details Table */}
      <div className="bg-white rounded-lg border border-[#E2E8F0] shadow-2xs overflow-hidden">
        <div className="p-4 border-b border-[#E2E8F0]">
          <h3 className="text-sm font-black text-[#111827]">Problem Investigation Summary Table</h3>
          <p className="text-xs text-[#64748B] mt-0.5">Recent problem records reflecting current investigation stage and RCA progress.</p>
        </div>
        <div className="overflow-x-auto scrollbar-thin">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-[#64748B] font-bold uppercase tracking-wider text-[10.5px]">
                <th className="py-2.5 px-3">Problem #</th>
                <th className="py-2.5 px-3">Title & Scope</th>
                <th className="py-2.5 px-3 text-center">Priority</th>
                <th className="py-2.5 px-3 text-center">Status</th>
                <th className="py-2.5 px-3">Type</th>
                <th className="py-2.5 px-3 text-center">RCA Status</th>
                <th className="py-2.5 px-3 text-center">KEDB</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0]">
              {problems.slice(0, 15).map((p) => (
                <tr key={p.id} className="hover:bg-slate-50 transition">
                  <td className="py-2.5 px-3 font-mono font-bold text-[#1F6FEB]">{p.problem_number}</td>
                  <td className="py-2.5 px-3 font-medium text-slate-900">{p.title}</td>
                  <td className="py-2.5 px-3 text-center font-bold">{p.priority}</td>
                  <td className="py-2.5 px-3 text-center">
                    <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-blue-50 text-blue-700 border border-blue-200">
                      {p.status}
                    </span>
                  </td>
                  <td className="py-2.5 px-3 text-slate-700">{p.problem_type || "Reactive"}</td>
                  <td className="py-2.5 px-3 text-center">
                    <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                      p.rca_status === "Approved" ? "bg-emerald-50 text-emerald-700 border border-emerald-200" : "bg-slate-100 text-slate-700 border border-slate-200"
                    }`}>
                      {p.rca_status || "Pending"}
                    </span>
                  </td>
                  <td className="py-2.5 px-3 text-center">
                    {p.is_known_error ? (
                      <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-900 border border-amber-300">
                        KEDB
                      </span>
                    ) : (
                      <span className="text-slate-400 text-[10.5px]">—</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

export default ProblemReportsPage;

