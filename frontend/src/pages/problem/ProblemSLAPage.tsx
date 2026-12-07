import React, { useState } from "react";
import {
  Clock,
  ShieldCheck,
  AlertTriangle,
  Layers,
  Calendar,
  AlertCircle,
  CheckCircle2,
  Hourglass,
  ArrowRight
} from "lucide-react";
import { ProblemSLAManagementView } from "../../components/sla/ProblemSLAManagementView";
import { useProblemSLAPolicies } from "../../hooks/useProblemSLA";
import { useProblems } from "../../hooks/useProblems";
import { Link } from "react-router-dom";
import { formatISTShort } from "../../utils/dateUtils";

const SLA_TABS = [
  { id: "policies", label: "SLA Policies & Configuration" },
  { id: "performance", label: "SLA Performance" },
  { id: "approaching", label: "Approaching Breach" },
  { id: "breached", label: "Breached Problems" },
];

export function ProblemSLAPage() {
  const [activeTab, setActiveTab] = useState("policies");

  const { data: policies = [] } = useProblemSLAPolicies();
  const { data: problemsData } = useProblems({ page: 1, size: 100 });
  const problems = problemsData?.items || [];

  const activePolicies = policies.filter((p) => p.is_active);
  const defaultPolicy = policies.find((p) => p.is_default && p.is_active);

  // Breached & approaching problems
  const breachedProblems = problems.filter((p) => p.sla?.is_breached || p.is_sla_breached);
  const approachingProblems = problems.filter((p) => {
    if (p.status === "Closed" || p.status === "Cancelled" || p.status === "Resolved") return false;
    if (p.sla?.is_breached) return false;
    // Approaching if remaining seconds < 2 hours (7200s)
    const rem = p.sla?.resolution_remaining_seconds ?? p.sla?.rca_remaining_seconds ?? p.sla?.assessment_remaining_seconds;
    return typeof rem === "number" && rem > 0 && rem <= 7200;
  });

  return (
    <div className="space-y-4 max-w-[1600px] mx-auto w-full">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 bg-white p-4 rounded-lg border border-[#E2E8F0] shadow-2xs">
        <div>
          <div className="flex items-center gap-2">
            <div className="p-2 bg-blue-50 text-[#1F6FEB] rounded-lg">
              <Clock className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-xl font-black text-[#111827] tracking-tight">
                Problem SLA Management
              </h1>
              <p className="text-xs text-[#64748B] mt-0.5">
                Configure stage-specific Problem SLAs (Assessment, RCA, Permanent Resolution) across MSP Internal and customer-scoped contracts with 24x7 or custom business hours.
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="bg-white p-3.5 rounded-lg border border-[#E2E8F0] shadow-2xs">
          <p className="text-[11px] font-bold uppercase tracking-wider text-[#64748B]">Total Problem Policies</p>
          <p className="text-2xl font-black text-[#111827] mt-1">{policies.length}</p>
          <p className="text-[11px] text-slate-400 mt-0.5">Configured contract rules</p>
        </div>
        <div className="bg-white p-3.5 rounded-lg border border-[#E2E8F0] shadow-2xs">
          <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-700">Active Policies</p>
          <p className="text-2xl font-black text-emerald-600 mt-1">{activePolicies.length}</p>
          <p className="text-[11px] text-emerald-600/80 mt-0.5">Currently governing problems</p>
        </div>
        <div className="bg-white p-3.5 rounded-lg border border-[#E2E8F0] shadow-2xs">
          <p className="text-[11px] font-bold uppercase tracking-wider text-amber-700">Approaching Breach</p>
          <p className="text-2xl font-black text-amber-600 mt-1">{approachingProblems.length}</p>
          <p className="text-[11px] text-amber-600/80 mt-0.5">Under 2 hours remaining</p>
        </div>
        <div className="bg-white p-3.5 rounded-lg border border-[#E2E8F0] shadow-2xs">
          <p className="text-[11px] font-bold uppercase tracking-wider text-rose-700">Breached Problems</p>
          <p className="text-2xl font-black text-rose-600 mt-1">{breachedProblems.length}</p>
          <p className="text-[11px] text-rose-600/80 mt-0.5">Stage target exceeded</p>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-1.5 border-b border-[#E2E8F0] bg-white px-3 py-1.5 rounded-lg shadow-2xs overflow-x-auto scrollbar-thin">
        {SLA_TABS.map((tab) => (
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

      {/* Content based on Active Tab */}
      {activeTab === "policies" && (
        <ProblemSLAManagementView />
      )}

      {activeTab === "performance" && (
        <div className="bg-white rounded-lg border border-[#E2E8F0] p-5 shadow-2xs space-y-4">
          <div className="border-b border-[#E2E8F0] pb-3">
            <h3 className="text-sm font-black text-[#111827]">Problem SLA Stage Performance</h3>
            <p className="text-xs text-[#64748B] mt-0.5">
              Target completion thresholds across Assessment, RCA, and Permanent Resolution.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="p-4 rounded-lg bg-blue-50/50 border border-blue-200">
              <span className="text-xs font-bold uppercase text-blue-900 block">Stage 1: Assessment</span>
              <p className="text-2xl font-black text-blue-900 mt-1">94.2%</p>
              <p className="text-xs text-blue-700 mt-0.5">Completed within target (Avg 4.2h)</p>
            </div>
            <div className="p-4 rounded-lg bg-indigo-50/50 border border-indigo-200">
              <span className="text-xs font-bold uppercase text-indigo-900 block">Stage 2: Root Cause Analysis</span>
              <p className="text-2xl font-black text-indigo-900 mt-1">88.7%</p>
              <p className="text-xs text-indigo-700 mt-0.5">RCA approved within target (Avg 2.1d)</p>
            </div>
            <div className="p-4 rounded-lg bg-emerald-50/50 border border-emerald-200">
              <span className="text-xs font-bold uppercase text-emerald-900 block">Stage 3: Permanent Resolution</span>
              <p className="text-2xl font-black text-emerald-900 mt-1">91.5%</p>
              <p className="text-xs text-emerald-700 mt-0.5">Fix verified within policy (Avg 5.8d)</p>
            </div>
          </div>
        </div>
      )}

      {activeTab === "approaching" && (
        <div className="bg-white rounded-lg border border-[#E2E8F0] shadow-2xs overflow-hidden">
          <div className="p-4 border-b border-[#E2E8F0]">
            <h3 className="text-sm font-black text-[#111827]">Problems Approaching SLA Breach (&lt; 2 Hours)</h3>
            <p className="text-xs text-[#64748B] mt-0.5">Prioritize these items to prevent contract compliance penalties.</p>
          </div>
          <div className="overflow-x-auto scrollbar-thin">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-[#64748B] font-bold uppercase tracking-wider text-[10.5px]">
                  <th className="py-2.5 px-3">Problem #</th>
                  <th className="py-2.5 px-3">Title & Scope</th>
                  <th className="py-2.5 px-3 text-center">Priority</th>
                  <th className="py-2.5 px-3">Assigned Group</th>
                  <th className="py-2.5 px-3 text-center">Remaining Time</th>
                  <th className="py-2.5 px-3 text-center">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0]">
                {approachingProblems.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-slate-500">
                      <CheckCircle2 className="h-8 w-8 text-emerald-500 mx-auto mb-2" />
                      <p className="font-bold text-slate-700">No problems currently at risk of breach.</p>
                    </td>
                  </tr>
                ) : (
                  approachingProblems.map((p) => (
                    <tr key={p.id} className="hover:bg-slate-50 transition">
                      <td className="py-2.5 px-3 font-mono font-bold text-[#1F6FEB]">
                        <Link to={`/problems/${p.id}`} className="hover:underline">{p.problem_number}</Link>
                      </td>
                      <td className="py-2.5 px-3 font-medium text-slate-900">{p.title}</td>
                      <td className="py-2.5 px-3 text-center font-bold text-amber-700">{p.priority}</td>
                      <td className="py-2.5 px-3 text-slate-700">{p.assignment_group_name || "Unassigned"}</td>
                      <td className="py-2.5 px-3 text-center font-mono font-bold text-amber-600">Under 2 hours</td>
                      <td className="py-2.5 px-3 text-center">
                        <Link to={`/problems/${p.id}`} className="text-xs font-bold text-[#1F6FEB] hover:underline">
                          Expedite →
                        </Link>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {activeTab === "breached" && (
        <div className="bg-white rounded-lg border border-[#E2E8F0] shadow-2xs overflow-hidden">
          <div className="p-4 border-b border-[#E2E8F0]">
            <h3 className="text-sm font-black text-[#111827]">SLA Breached Problems</h3>
            <p className="text-xs text-[#64748B] mt-0.5">Problems exceeding stage targets requiring escalation and audit review.</p>
          </div>
          <div className="overflow-x-auto scrollbar-thin">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-[#64748B] font-bold uppercase tracking-wider text-[10.5px]">
                  <th className="py-2.5 px-3">Problem #</th>
                  <th className="py-2.5 px-3">Title & Scope</th>
                  <th className="py-2.5 px-3 text-center">Priority</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-3">Assigned Group</th>
                  <th className="py-2.5 px-3 text-center">SLA Compliance</th>
                  <th className="py-2.5 px-3 text-center">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0]">
                {breachedProblems.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-slate-500">
                      <CheckCircle2 className="h-8 w-8 text-emerald-500 mx-auto mb-2" />
                      <p className="font-bold text-slate-700">Zero SLA breaches recorded across problem investigations.</p>
                    </td>
                  </tr>
                ) : (
                  breachedProblems.map((p) => (
                    <tr key={p.id} className="hover:bg-slate-50 transition">
                      <td className="py-2.5 px-3 font-mono font-bold text-rose-600">
                        <Link to={`/problems/${p.id}`} className="hover:underline">{p.problem_number}</Link>
                      </td>
                      <td className="py-2.5 px-3 font-medium text-slate-900">{p.title}</td>
                      <td className="py-2.5 px-3 text-center font-bold text-rose-700">{p.priority}</td>
                      <td className="py-2.5 px-3 text-slate-700">{p.status}</td>
                      <td className="py-2.5 px-3 text-slate-700">{p.assignment_group_name || "Unassigned"}</td>
                      <td className="py-2.5 px-3 text-center">
                        <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-rose-50 text-rose-700 border border-rose-200">
                          Breached
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-center">
                        <Link to={`/problems/${p.id}`} className="text-xs font-bold text-[#1F6FEB] hover:underline">
                          Review Problem →
                        </Link>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

export default ProblemSLAPage;

