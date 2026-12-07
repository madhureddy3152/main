import React, { useState, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import {
  X,
  Search,
  Building2,
  Users,
  ShieldAlert,
  AlertTriangle,
  Clock,
  CheckCircle2,
  ExternalLink,
  ChevronRight,
  Layers,
  Activity,
  Briefcase,
  FolderTree,
  Mail,
  Phone,
  Calendar,
  Settings,
  RefreshCw,
  SlidersHorizontal,
  ArrowUpDown,
  Filter
} from "lucide-react";
import { PaginationControl } from "../PaginationControl";
import type { CustomerDTO } from "../../hooks/useCustomers";
import type { AssignmentGroup } from "../../hooks/useAssignmentGroups";
import type { UserAdmin } from "../../hooks/useUsers";
import type { Category } from "../../hooks/useCategories";
import type { AuditLogItem } from "../../hooks/useAuditLogs";
import type { Incident } from "../../hooks/useIncidents";

// ─── Helpers ────────────────────────────────────────────────────────────────
function formatDate(dateStr?: string) {
  if (!dateStr) return "N/A";
  try {
    const d = new Date(dateStr);
    return isNaN(d.getTime()) ? dateStr : d.toLocaleString("en-US", {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
      hour12: true
    });
  } catch {
    return dateStr;
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// 1. CUSTOMER DRILL-DOWN MODAL
// ─────────────────────────────────────────────────────────────────────────────
interface CustomerDrillDownModalProps {
  isOpen: boolean;
  onClose: () => void;
  customer: CustomerDTO | null;
  incidents: Incident[];
  groups: AssignmentGroup[];
  users: UserAdmin[];
  categories: Category[];
  auditLogs: AuditLogItem[];
  onDrillToGroup: (group: AssignmentGroup) => void;
  onDrillToUser: (user: UserAdmin) => void;
}

export function CustomerDrillDownModal({
  isOpen,
  onClose,
  customer,
  incidents,
  groups,
  users,
  categories,
  auditLogs,
  onDrillToGroup,
  onDrillToUser
}: CustomerDrillDownModalProps) {
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState<"overview" | "incidents" | "sla" | "groups" | "employees" | "categories" | "activity">("overview");
  const [searchQuery, setSearchQuery] = useState("");
  const [incidentPage, setIncidentPage] = useState(1);
  const [incidentPageSize, setIncidentPageSize] = useState(10);

  if (!isOpen || !customer) return null;

  // Filter scoped data for this customer
  const customerIncidents = incidents.filter(
    (i) => i.customer_id === customer.id || (i as any).organization_id === customer.id
  );
  const openIncidents = customerIncidents.filter((i) => !["Closed", "Cancelled"].includes(i.status));
  const criticalCount = customerIncidents.filter((i) => i.priority?.includes("P1") && !["Closed", "Cancelled"].includes(i.status)).length;
  const slaRiskCount = customerIncidents.filter((i) => i.response_sla?.status === "near_breach" || i.resolution_sla?.status === "near_breach").length;
  const slaBreachedCount = customerIncidents.filter((i) => i.response_breached || i.resolution_breached || i.response_sla?.status === "breached" || i.resolution_sla?.status === "breached").length;
  const unassignedCount = customerIncidents.filter((i) => !i.assigned_to_id && !["Closed", "Cancelled"].includes(i.status)).length;

  const customerGroups = groups.filter((g) => g.customer_id === customer.id || (g.owner_type === "CUSTOMER" && g.customer_id === customer.id));
  const customerUsers = users.filter((u) => u.customer_id === customer.id);
  const customerAudit = auditLogs.filter((a) => a.details?.toLowerCase().includes(customer.name.toLowerCase()) || a.details?.toLowerCase().includes(customer.code.toLowerCase()));

  // Filtered incidents for search
  const filteredIncidents = customerIncidents.filter((inc) => {
    if (!searchQuery.trim()) return true;
    const q = searchQuery.trim().toLowerCase();
    return (
      inc.ticket_number?.toLowerCase().includes(q) ||
      inc.title?.toLowerCase().includes(q) ||
      inc.priority?.toLowerCase().includes(q) ||
      inc.status?.toLowerCase().includes(q) ||
      inc.assigned_group?.toLowerCase().includes(q)
    );
  });

  const paginatedIncidents = filteredIncidents.slice((incidentPage - 1) * incidentPageSize, incidentPage * incidentPageSize);
  const totalIncidentPages = Math.ceil(filteredIncidents.length / incidentPageSize) || 1;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 overflow-y-auto">
      <div className="bg-white rounded-lg shadow-2xl border border-slate-200 w-full max-w-5xl max-h-[92vh] flex flex-col overflow-hidden my-auto animate-fade-in">

        {/* Header */}
        <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 rounded-lg bg-blue-600/20 border border-blue-400/30 flex items-center justify-center text-blue-400 font-bold">
              <Building2 className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-lg font-extrabold text-white tracking-tight">{customer.name}</h2>
                <span className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700">
                  {customer.code}
                </span>
                <span className={`text-[11px] font-bold px-2 py-0.5 rounded-lg ${customer.is_active ? "bg-emerald-500/20 text-emerald-400 border border-emerald-500/30" : "bg-slate-700 text-slate-400"
                  }`}>
                  {customer.is_active ? "Active Contract" : "Inactive"}
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                {customer.domain ? `@${customer.domain}` : "No custom domain configured"} &bull; {customer.contract_tier || "Enterprise Support"}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {customer.portal_url && (
              <a
                href={customer.portal_url}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-800 text-slate-300 hover:text-white hover:bg-slate-700 transition"
              >
                <span>Customer Portal</span>
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            )}
            <button
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Compact Operations Metric Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-6 divide-x divide-slate-200 border-b border-slate-200 bg-slate-50/70 text-xs font-semibold">
          <div className="p-3 text-center">
            <span className="text-slate-500 block text-[11px] font-bold uppercase tracking-wider">Active Incidents</span>
            <span className="text-base font-extrabold text-slate-900 font-mono mt-0.5 block">{openIncidents.length}</span>
          </div>
          <div className="p-3 text-center">
            <span className="text-slate-500 block text-[11px] font-bold uppercase tracking-wider">Critical P1</span>
            <span className={`text-base font-extrabold font-mono mt-0.5 block ${criticalCount > 0 ? "text-rose-600" : "text-slate-900"}`}>{criticalCount}</span>
          </div>
          <div className="p-3 text-center">
            <span className="text-slate-500 block text-[11px] font-bold uppercase tracking-wider">SLA At Risk</span>
            <span className={`text-base font-extrabold font-mono mt-0.5 block ${slaRiskCount > 0 ? "text-[#B45309]" : "text-slate-900"}`}>{slaRiskCount}</span>
          </div>
          <div className="p-3 text-center">
            <span className="text-slate-500 block text-[11px] font-bold uppercase tracking-wider">SLA Breached</span>
            <span className={`text-base font-extrabold font-mono mt-0.5 block ${slaBreachedCount > 0 ? "text-rose-600" : "text-slate-900"}`}>{slaBreachedCount}</span>
          </div>
          <div className="p-3 text-center">
            <span className="text-slate-500 block text-[11px] font-bold uppercase tracking-wider">Unassigned</span>
            <span className={`text-base font-extrabold font-mono mt-0.5 block ${unassignedCount > 0 ? "text-slate-800" : "text-slate-500"}`}>{unassignedCount}</span>
          </div>
          <div className="p-3 text-center">
            <span className="text-slate-500 block text-[11px] font-bold uppercase tracking-wider">Support Team</span>
            <span className="text-xs font-bold text-slate-700 mt-1 block">
              {customer.support_team_available !== false ? "Dedicated Available" : "Shared MSP Only"}
            </span>
          </div>
        </div>

        {/* Tab Navigation */}
        <div className="flex items-center gap-1 px-6 border-b border-slate-200 bg-white overflow-x-auto shrink-0">
          {[
            { key: "overview", label: "Overview", icon: Building2 },
            { key: "incidents", label: `Incidents (${customerIncidents.length})`, icon: ShieldAlert },
            { key: "sla", label: "SLA Status", icon: Clock },
            { key: "groups", label: `Assignment Groups (${customerGroups.length})`, icon: Layers },
            { key: "employees", label: `Employees (${customerUsers.length})`, icon: Users },
            { key: "categories", label: "Categories", icon: FolderTree },
            { key: "activity", label: "Activity", icon: Activity }
          ].map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.key;
            return (
              <button
                key={tab.key}
                onClick={() => setActiveTab(tab.key as any)}
                className={`flex items-center gap-2 px-3.5 py-2 text-xs font-bold rounded-lg transition whitespace-nowrap cursor-pointer ${isActive
                  ? "bg-blue-50 text-blue-600 border border-blue-200"
                  : "text-slate-600 hover:text-slate-900 hover:bg-slate-100"
                  }`}
              >
                <Icon className="h-4 w-4" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Tab Body */}
        <div className="p-6 overflow-y-auto flex-1 bg-slate-50/50">

          {/* TAB 1: OVERVIEW */}
          {activeTab === "overview" && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="bg-white p-4 rounded-lg border border-slate-200 shadow-2xs space-y-3">
                  <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-500">Service Configuration</h3>
                  <div className="space-y-2 text-xs">
                    <div className="flex justify-between py-1 border-b border-slate-100">
                      <span className="text-slate-500 font-medium">Primary Assignment Group</span>
                      <span className="font-bold text-slate-900">{customer.primary_group_name || "General Service Desk"}</span>
                    </div>
                    <div className="flex justify-between py-1 border-b border-slate-100">
                      <span className="text-slate-500 font-medium">Customer Success Manager (CSM)</span>
                      <span className="font-bold text-slate-900">{customer.csm_name || "Enterprise Desk"}</span>
                    </div>
                    <div className="flex justify-between py-1 border-b border-slate-100">
                      <span className="text-slate-500 font-medium">Business Hours</span>
                      <span className="font-bold text-slate-900">{customer.business_hours || "24x7 Coverage"}</span>
                    </div>
                    <div className="flex justify-between py-1 border-b border-slate-100">
                      <span className="text-slate-500 font-medium">Timezone</span>
                      <span className="font-bold text-slate-900">{customer.timezone || "UTC+05:30 (IST)"}</span>
                    </div>
                    <div className="flex justify-between py-1">
                      <span className="text-slate-500 font-medium">Contact Email</span>
                      <span className="font-mono text-slate-800">{customer.contact_email || "support@" + (customer.domain || "company.com")}</span>
                    </div>
                  </div>
                </div>

                <div className="bg-white p-4 rounded-lg border border-slate-200 shadow-2xs space-y-3">
                  <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-500">Contract & Entitlements</h3>
                  <div className="space-y-2 text-xs">
                    <div className="flex justify-between py-1 border-b border-slate-100">
                      <span className="text-slate-500 font-medium">SLA Contract Tier</span>
                      <span className="font-bold text-blue-700 bg-blue-50 px-2 py-0.5 rounded">{customer.contract_tier || "Premium Support"}</span>
                    </div>
                    <div className="flex justify-between py-1 border-b border-slate-100">
                      <span className="text-slate-500 font-medium">SLA Policy</span>
                      <span className="font-bold text-slate-900">{customer.sla_contract || "Default Tiered SLA"}</span>
                    </div>
                    <div className="flex justify-between py-1">
                      <span className="text-slate-500 font-medium">Customer Support Team</span>
                      <span className="font-bold text-slate-900">{customer.support_team_available !== false ? "Enabled (Internal Routing)" : "Disabled (Direct to MSP)"}</span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Quick Actions / Jump to Navigation */}
              <div className="bg-white p-4 rounded-lg border border-slate-200 flex flex-wrap items-center justify-between gap-3">
                <div className="text-xs">
                  <span className="font-bold text-slate-900 block">Need deep incident investigation?</span>
                  <span className="text-slate-500">Filter full Incident Management workspace to this customer's incidents.</span>
                </div>
                <button
                  onClick={() => {
                    onClose();
                    navigate(`/total-incidents?customer=${encodeURIComponent(customer.id)}`);
                  }}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 text-white text-xs font-bold hover:bg-blue-700 transition cursor-pointer"
                >
                  <span>Open Customer Incident Queue</span>
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}

          {/* TAB 2: INCIDENTS */}
          {activeTab === "incidents" && (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-3">
                <div className="relative flex-1 max-w-sm">
                  <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => {
                      setSearchQuery(e.target.value);
                      setIncidentPage(1);
                    }}
                    placeholder="Search customer incidents..."
                    className="w-full pl-9 pr-3 py-1.5 text-xs rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
                <span className="text-xs font-bold text-slate-500">
                  Showing {paginatedIncidents.length} of {filteredIncidents.length}
                </span>
              </div>

              <div className="bg-white rounded-lg border border-slate-200 overflow-hidden shadow-2xs">
                <table className="min-w-full divide-y divide-slate-200 text-xs">
                  <thead className="bg-slate-50 text-slate-600 font-bold uppercase text-[11px]">
                    <tr>
                      <th className="px-4 py-2.5 text-left">Incident #</th>
                      <th className="px-4 py-2.5 text-left">Title</th>
                      <th className="px-4 py-2.5 text-left">Priority</th>
                      <th className="px-4 py-2.5 text-left">Status</th>
                      <th className="px-4 py-2.5 text-left">Assignment Group</th>
                      <th className="px-4 py-2.5 text-left">Assignee</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-medium text-slate-800">
                    {paginatedIncidents.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                          No incidents found for this customer.
                        </td>
                      </tr>
                    ) : (
                      paginatedIncidents.map((inc) => (
                        <tr
                          key={inc.id}
                          onClick={() => {
                            onClose();
                            navigate(`/incidents/${inc.id}`);
                          }}
                          className="hover:bg-slate-50 transition cursor-pointer"
                        >
                          <td className="px-4 py-3 font-mono font-bold text-blue-600 hover:underline">
                            {inc.ticket_number}
                          </td>
                          <td className="px-4 py-3 max-w-xs truncate font-semibold text-slate-900">
                            {inc.title}
                          </td>
                          <td className="px-4 py-3">
                            <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${inc.priority?.includes("P1") ? "bg-[#EEF6FD] text-[#153784] border border-[#CFE3F6]" :
                                inc.priority?.includes("P2") ? "bg-[#EEF6FD] text-[#2356C7] border border-[#CFE3F6]" :
                                  inc.priority?.includes("P3") ? "bg-[#EEF6FD] text-[#459BDF] border border-[#CFE3F6]" :
                                    "bg-[#F7FAFD] text-slate-700 border border-[#E3EAF1]"
                              }`}>
                              {inc.priority || "P4"}
                            </span>
                          </td>
                          <td className="px-4 py-3">
                            <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-slate-100 text-slate-800">
                              {inc.status}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-slate-600">
                            {inc.assigned_group || "Unassigned"}
                          </td>
                          <td className="px-4 py-3 text-slate-600">
                            {inc.assigned_to_name || "Unassigned"}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>

                {filteredIncidents.length > incidentPageSize && (
                  <div className="p-3 border-t border-slate-200 bg-slate-50">
                    <PaginationControl
                      currentPage={incidentPage}
                      totalPages={totalIncidentPages}
                      totalCount={filteredIncidents.length}
                      pageSize={incidentPageSize}
                      onPageChange={setIncidentPage}
                      onPageSizeChange={setIncidentPageSize}
                      itemLabel="incidents"
                    />
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 3: SLA */}
          {activeTab === "sla" && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="bg-white p-4 rounded-lg border border-slate-200 shadow-2xs">
                  <span className="text-xs font-bold text-slate-500 uppercase tracking-wider block">Compliance Rate</span>
                  <span className="text-2xl font-extrabold text-slate-900 font-mono mt-1 block">
                    {customerIncidents.length > 0
                      ? `${Math.max(0, Math.round(((customerIncidents.length - slaBreachedCount) / customerIncidents.length) * 100))}%`
                      : "100%"}
                  </span>
                  <span className="text-[11px] text-slate-400 mt-1 block">Contract Target: 95.0%</span>
                </div>
                <div className="bg-white p-4 rounded-lg border border-slate-200 shadow-2xs">
                  <span className="text-xs font-bold text-slate-500 uppercase tracking-wider block">Active Breaches</span>
                  <span className={`text-2xl font-extrabold font-mono mt-1 block ${slaBreachedCount > 0 ? "text-rose-600" : "text-slate-900"}`}>
                    {slaBreachedCount}
                  </span>
                  <span className="text-[11px] text-slate-400 mt-1 block">Resolution or Response target exceeded</span>
                </div>
                <div className="bg-white p-4 rounded-lg border border-slate-200 shadow-2xs">
                  <span className="text-xs font-bold text-slate-500 uppercase tracking-wider block">Imminent SLA Risk</span>
                  <span className={`text-2xl font-extrabold font-mono mt-1 block ${slaRiskCount > 0 ? "text-[#B45309]" : "text-slate-900"}`}>
                    {slaRiskCount}
                  </span>
                  <span className="text-[11px] text-slate-400 mt-1 block">&lt; 4 hours remaining to deadline</span>
                </div>
              </div>

              {slaBreachedCount > 0 && (
                <div className="bg-rose-50 border border-rose-200 rounded-lg p-4 text-xs">
                  <div className="flex items-center gap-2 text-rose-800 font-bold mb-2">
                    <ShieldAlert className="h-4 w-4 text-rose-600" />
                    <span>Breached SLA Incidents Requiring Attention</span>
                  </div>
                  <div className="space-y-1.5">
                    {customerIncidents
                      .filter((i) => i.response_breached || i.resolution_breached)
                      .slice(0, 5)
                      .map((b) => (
                        <div
                          key={b.id}
                          onClick={() => {
                            onClose();
                            navigate(`/incidents/${b.id}`);
                          }}
                          className="flex items-center justify-between p-2 rounded bg-white border border-rose-100 hover:border-rose-300 transition cursor-pointer"
                        >
                          <span className="font-mono font-bold text-rose-700">{b.ticket_number}</span>
                          <span className="text-slate-700 font-semibold truncate max-w-md">{b.title}</span>
                          <span className="text-rose-600 font-bold">Target Exceeded</span>
                        </div>
                      ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 4: ASSIGNMENT GROUPS */}
          {activeTab === "groups" && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {customerGroups.length === 0 ? (
                  <div className="p-8 text-center text-xs text-slate-400 col-span-2">
                    No custom assignment groups dedicated exclusively to this customer.
                    Customer incidents are handled by MSP Internal Groups.
                  </div>
                ) : (
                  customerGroups.map((g) => {
                    const groupTickets = customerIncidents.filter((i) => i.assignment_group_id === g.id || i.assigned_group === g.name);
                    return (
                      <div
                        key={g.id}
                        onClick={() => {
                          onDrillToGroup(g);
                        }}
                        className="p-4 bg-white rounded-lg border border-slate-200 hover:border-blue-400 transition cursor-pointer shadow-2xs group"
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold text-slate-900 group-hover:text-blue-600 transition">{g.name}</span>
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-slate-100 text-slate-600">
                            {g.support_level || "Standard Tier"}
                          </span>
                        </div>
                        <div className="mt-2 flex items-center justify-between text-xs text-slate-500">
                          <span>{groupTickets.length} Active Incidents</span>
                          <span className="text-blue-600 font-bold flex items-center gap-1">
                            <span>Inspect Group</span>
                            <ChevronRight className="h-3.5 w-3.5" />
                          </span>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}

          {/* TAB 5: EMPLOYEES */}
          {activeTab === "employees" && (
            <div className="space-y-4">
              <div className="bg-white rounded-lg border border-slate-200 overflow-hidden shadow-2xs">
                <table className="min-w-full divide-y divide-slate-200 text-xs">
                  <thead className="bg-slate-50 text-slate-600 font-bold uppercase text-[11px]">
                    <tr>
                      <th className="px-4 py-2.5 text-left">Employee Name</th>
                      <th className="px-4 py-2.5 text-left">Email Address</th>
                      <th className="px-4 py-2.5 text-left">Role</th>
                      <th className="px-4 py-2.5 text-left">Active Incidents</th>
                      <th className="px-4 py-2.5 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-medium text-slate-800">
                    {customerUsers.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="px-4 py-8 text-center text-slate-400">
                          No employee accounts onboarded under this customer yet.
                        </td>
                      </tr>
                    ) : (
                      customerUsers.map((u) => {
                        const userTickets = customerIncidents.filter((i) => i.assigned_to_id === u.id);
                        return (
                          <tr key={u.id} className="hover:bg-slate-50 transition">
                            <td className="px-4 py-3 font-bold text-slate-900">{u.full_name || "Unnamed"}</td>
                            <td className="px-4 py-3 text-slate-600 font-mono">{u.email}</td>
                            <td className="px-4 py-3">
                              <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-slate-100 text-slate-700 uppercase">
                                {u.role}
                              </span>
                            </td>
                            <td className="px-4 py-3 font-mono font-bold text-slate-900">{userTickets.length}</td>
                            <td className="px-4 py-3 text-right">
                              <button
                                onClick={() => onDrillToUser(u)}
                                className="text-blue-600 hover:text-blue-800 font-bold cursor-pointer"
                              >
                                View Profile
                              </button>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* TAB 6: CATEGORIES */}
          {activeTab === "categories" && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                {categories.map((cat) => {
                  const catIncidents = customerIncidents.filter((i) => i.category === cat.name);
                  return (
                    <div key={cat.id} className="p-4 bg-white rounded-lg border border-slate-200 shadow-2xs">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-slate-900">{cat.name}</span>
                        <span className="text-xs font-mono font-bold text-blue-600 bg-blue-50 px-2 py-0.5 rounded">
                          {catIncidents.length} incidents
                        </span>
                      </div>
                      <div className="mt-2 text-[11px] text-slate-500">
                        {cat.subcategories?.length || 0} subcategories configured
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* TAB 7: ACTIVITY */}
          {activeTab === "activity" && (
            <div className="space-y-3">
              {customerAudit.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-400">
                  No recent audit events recorded for this customer organization.
                </div>
              ) : (
                customerAudit.slice(0, 10).map((log) => (
                  <div key={log.id} className="p-3 bg-white rounded-lg border border-slate-200 text-xs flex items-start gap-3">
                    <Activity className="h-4 w-4 text-blue-600 shrink-0 mt-0.5" />
                    <div className="flex-1">
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-slate-900">{log.action}</span>
                        <span className="text-[11px] text-slate-400">{formatDate(log.created_at)}</span>
                      </div>
                      <p className="text-slate-600 mt-0.5">{log.details}</p>
                      <span className="text-[10px] text-slate-400 font-mono mt-1 block">Actor: {log.actor_email || "System"}</span>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// 2. ASSIGNMENT GROUP DRILL-DOWN MODAL (Hierarchical: Group → Employees → Incidents)
// ─────────────────────────────────────────────────────────────────────────────
interface AssignmentGroupDrillDownModalProps {
  isOpen: boolean;
  onClose: () => void;
  group: AssignmentGroup | null;
  incidents: Incident[];
  users: UserAdmin[];
  customers: CustomerDTO[];
  onDrillToUser: (user: UserAdmin) => void;
  onDrillToIncident: (incidentId: string) => void;
}

export function AssignmentGroupDrillDownModal({
  isOpen,
  onClose,
  group,
  incidents,
  users,
  customers,
  onDrillToUser,
  onDrillToIncident
}: AssignmentGroupDrillDownModalProps) {
  const [activeTab, setActiveTab] = useState<"employees" | "incidents" | "customers">("employees");

  if (!isOpen || !group) return null;

  const groupIncidents = incidents.filter(
    (i) => i.assignment_group_id === group.id || i.assigned_group === group.name
  );
  const openCount = groupIncidents.filter((i) => !["Closed", "Cancelled"].includes(i.status)).length;
  const inProgressCount = groupIncidents.filter((i) => i.status === "In Progress").length;
  const slaRiskCount = groupIncidents.filter((i) => i.response_sla?.status === "near_breach" || i.resolution_sla?.status === "near_breach").length;
  const breachedCount = groupIncidents.filter((i) => i.response_breached || i.resolution_breached).length;
  const unassignedCount = groupIncidents.filter((i) => !i.assigned_to_id && !["Closed", "Cancelled"].includes(i.status)).length;

  // Filter members of this group
  const groupMembers = users.filter(
    (u) => u.assignment_group_id === group.id || (group.members && group.members.some((m) => m.user_id === u.id))
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 overflow-y-auto">
      <div className="bg-white rounded-lg shadow-2xl border border-slate-200 w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden my-auto animate-fade-in">

        {/* Header */}
        <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 rounded-lg bg-blue-600/20 border border-blue-400/30 flex items-center justify-center text-blue-400 font-bold">
              <Layers className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-lg font-extrabold text-white tracking-tight">{group.name}</h2>
                <span className="text-[11px] font-bold px-2 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700">
                  {group.support_level || "L2 Support"}
                </span>
                <span className="text-[11px] font-bold px-2 py-0.5 rounded bg-blue-900 text-blue-200 border border-blue-800">
                  {group.owner_type || "MSP Internal"}
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                Method: {group.assignment_method || "Manual Claim"} &bull; SLA Policy: {group.sla_policy || "Default Enterprise SLA"}
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Compact Operational Metric Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-6 divide-x divide-slate-200 border-b border-slate-200 bg-slate-50/70 text-xs font-semibold">
          <div className="p-3 text-center">
            <span className="text-slate-500 block text-[11px] font-bold uppercase tracking-wider">Total Active</span>
            <span className="text-base font-extrabold text-slate-900 font-mono mt-0.5 block">{openCount}</span>
          </div>
          <div className="p-3 text-center">
            <span className="text-slate-500 block text-[11px] font-bold uppercase tracking-wider">In Progress</span>
            <span className="text-base font-extrabold text-blue-700 font-mono mt-0.5 block">{inProgressCount}</span>
          </div>
          <div className="p-3 text-center">
            <span className="text-slate-500 block text-[11px] font-bold uppercase tracking-wider">SLA Risk</span>
            <span className={`text-base font-extrabold font-mono mt-0.5 block ${slaRiskCount > 0 ? "text-[#B45309]" : "text-slate-900"}`}>{slaRiskCount}</span>
          </div>
          <div className="p-3 text-center">
            <span className="text-slate-500 block text-[11px] font-bold uppercase tracking-wider">Breached</span>
            <span className={`text-base font-extrabold font-mono mt-0.5 block ${breachedCount > 0 ? "text-rose-600" : "text-slate-900"}`}>{breachedCount}</span>
          </div>
          <div className="p-3 text-center">
            <span className="text-slate-500 block text-[11px] font-bold uppercase tracking-wider">Unassigned</span>
            <span className={`text-base font-extrabold font-mono mt-0.5 block ${unassignedCount > 0 ? "text-slate-800" : "text-slate-500"}`}>{unassignedCount}</span>
          </div>
          <div className="p-3 text-center">
            <span className="text-slate-500 block text-[11px] font-bold uppercase tracking-wider">Team Size</span>
            <span className="text-base font-extrabold text-slate-900 font-mono mt-0.5 block">{groupMembers.length}</span>
          </div>
        </div>

        {/* Tab Navigation */}
        <div className="flex items-center gap-1 px-6 border-b border-slate-200 bg-white shrink-0">
          {[
            { key: "employees", label: `Engineers (${groupMembers.length})`, icon: Users },
            { key: "incidents", label: `Assigned Incidents (${groupIncidents.length})`, icon: ShieldAlert },
            { key: "customers", label: "Serviced Customers", icon: Building2 }
          ].map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.key;
            return (
              <button
                key={tab.key}
                onClick={() => setActiveTab(tab.key as any)}
                className={`flex items-center gap-2 px-4 py-2 text-xs font-bold rounded-lg transition cursor-pointer ${isActive
                  ? "bg-blue-50 text-blue-600 border border-blue-200"
                  : "text-slate-600 hover:text-slate-900 hover:bg-slate-100"
                  }`}
              >
                <Icon className="h-4 w-4" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Content */}
        <div className="p-6 overflow-y-auto flex-1 bg-slate-50/50">
          {activeTab === "employees" && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {groupMembers.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-400 col-span-2">
                  No engineers currently mapped to this assignment group.
                </div>
              ) : (
                groupMembers.map((eng) => {
                  const assignedToEng = groupIncidents.filter((i) => i.assigned_to_id === eng.id);
                  return (
                    <div
                      key={eng.id}
                      onClick={() => onDrillToUser(eng)}
                      className="p-3.5 bg-white rounded-lg border border-slate-200 hover:border-blue-400 transition cursor-pointer shadow-2xs flex items-center justify-between"
                    >
                      <div className="flex items-center gap-3">
                        <div className="h-8 w-8 rounded-full bg-slate-100 flex items-center justify-center font-bold text-slate-700 text-xs">
                          {eng.full_name?.charAt(0) || eng.email.charAt(0).toUpperCase()}
                        </div>
                        <div>
                          <span className="font-bold text-xs text-slate-900 block">{eng.full_name || eng.email}</span>
                          <span className="text-[11px] text-slate-500 font-mono">{eng.role}</span>
                        </div>
                      </div>
                      <div className="text-right">
                        <span className="text-xs font-mono font-bold text-blue-700 block">{assignedToEng.length} Active</span>
                        <span className="text-[10px] text-slate-400">Incidents</span>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}

          {activeTab === "incidents" && (
            <div className="space-y-2">
              {groupIncidents.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-400">
                  No active incidents currently assigned to this group.
                </div>
              ) : (
                groupIncidents.slice(0, 15).map((inc) => (
                  <div
                    key={inc.id}
                    onClick={() => {
                      onClose();
                      onDrillToIncident(inc.id);
                    }}
                    className="p-3 bg-white rounded-lg border border-slate-200 hover:border-blue-400 transition cursor-pointer shadow-2xs flex items-center justify-between text-xs"
                  >
                    <div className="flex items-center gap-3">
                      <span className="font-mono font-bold text-blue-600">{inc.ticket_number}</span>
                      <span className="font-bold text-slate-900 truncate max-w-sm">{inc.title}</span>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="text-[11px] text-slate-500">{inc.assigned_to_name || "Unassigned"}</span>
                      <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-slate-100 text-slate-700">{inc.status}</span>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {activeTab === "customers" && (
            <div className="p-4 bg-white rounded-lg border border-slate-200 text-xs text-slate-600">
              <span className="font-bold text-slate-900 block mb-1">Customer Scope Association</span>
              {group.customer_id ? (
                <p>This group is dedicated exclusively to customer ID: <span className="font-mono">{group.customer_id}</span>.</p>
              ) : (
                <p>This group is an MSP Internal Group that provides multi-tenant coverage across all subscribed customers.</p>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// 3. EMPLOYEE DRILL-DOWN MODAL
// ─────────────────────────────────────────────────────────────────────────────
interface EmployeeDrillDownModalProps {
  isOpen: boolean;
  onClose: () => void;
  employee: UserAdmin | null;
  incidents: Incident[];
  onDrillToIncident: (incidentId: string) => void;
}

export function EmployeeDrillDownModal({
  isOpen,
  onClose,
  employee,
  incidents,
  onDrillToIncident
}: EmployeeDrillDownModalProps) {
  if (!isOpen || !employee) return null;

  const assignedIncidents = incidents.filter((i) => i.assigned_to_id === employee.id);
  const activeIncidents = assignedIncidents.filter((i) => !["Closed", "Cancelled"].includes(i.status));
  const criticalCount = activeIncidents.filter((i) => i.priority?.includes("P1")).length;
  const slaRiskCount = activeIncidents.filter((i) => i.response_sla?.status === "near_breach" || i.resolution_sla?.status === "near_breach").length;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 overflow-y-auto">
      <div className="bg-white rounded-lg shadow-2xl border border-slate-200 w-full max-w-3xl max-h-[88vh] flex flex-col overflow-hidden my-auto animate-fade-in">

        {/* Header */}
        <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 rounded-full bg-blue-600 flex items-center justify-center font-bold text-white text-sm">
              {employee.full_name?.charAt(0) || employee.email.charAt(0).toUpperCase()}
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-lg font-extrabold text-white tracking-tight">{employee.full_name || employee.email}</h2>
                <span className="text-[11px] font-bold px-2 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700 uppercase">
                  {employee.role}
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                {employee.email} &bull; Group: {employee.group_name || "General Desk"}
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Workload Metric Strip */}
        <div className="grid grid-cols-4 divide-x divide-slate-200 border-b border-slate-200 bg-slate-50 text-xs font-semibold text-center">
          <div className="p-3">
            <span className="text-slate-500 block text-[11px] font-bold uppercase tracking-wider">Active Assigned</span>
            <span className="text-base font-extrabold text-slate-900 font-mono mt-0.5 block">{activeIncidents.length}</span>
          </div>
          <div className="p-3">
            <span className="text-slate-500 block text-[11px] font-bold uppercase tracking-wider">Critical P1</span>
            <span className={`text-base font-extrabold font-mono mt-0.5 block ${criticalCount > 0 ? "text-rose-600" : "text-slate-900"}`}>{criticalCount}</span>
          </div>
          <div className="p-3">
            <span className="text-slate-500 block text-[11px] font-bold uppercase tracking-wider">SLA Risk</span>
            <span className={`text-base font-extrabold font-mono mt-0.5 block ${slaRiskCount > 0 ? "text-[#B45309]" : "text-slate-900"}`}>{slaRiskCount}</span>
          </div>
          <div className="p-3">
            <span className="text-slate-500 block text-[11px] font-bold uppercase tracking-wider">Workload Status</span>
            <span className={`text-xs font-bold mt-1 block ${activeIncidents.length > 8 ? "text-rose-600" : activeIncidents.length > 4 ? "text-[#B45309]" : "text-emerald-600"
              }`}>
              {activeIncidents.length > 8 ? "Overloaded" : activeIncidents.length > 4 ? "Busy" : "Optimal"}
            </span>
          </div>
        </div>

        {/* Assigned Incidents List */}
        <div className="p-6 overflow-y-auto flex-1 bg-slate-50/50 space-y-2">
          <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-500 mb-2">Currently Assigned Work Queue</h3>
          {activeIncidents.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-400 bg-white rounded-lg border border-slate-200">
              No active incidents currently assigned to this technician.
            </div>
          ) : (
            activeIncidents.map((inc) => (
              <div
                key={inc.id}
                onClick={() => {
                  onClose();
                  onDrillToIncident(inc.id);
                }}
                className="p-3 bg-white rounded-lg border border-slate-200 hover:border-blue-400 transition cursor-pointer shadow-2xs flex items-center justify-between text-xs"
              >
                <div className="flex items-center gap-3">
                  <span className="font-mono font-bold text-blue-600">{inc.ticket_number}</span>
                  <span className="font-bold text-slate-900 truncate max-w-sm">{inc.title}</span>
                </div>
                <div className="flex items-center gap-3">
                  <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${inc.priority?.includes("P1") ? "bg-rose-100 text-rose-800" : "bg-slate-100 text-slate-700"
                    }`}>
                    {inc.priority || "P4"}
                  </span>
                  <span className="text-slate-500">{inc.status}</span>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// 4. CATEGORY DRILL-DOWN MODAL
// ─────────────────────────────────────────────────────────────────────────────
interface CategoryDrillDownModalProps {
  isOpen: boolean;
  onClose: () => void;
  category: Category | null;
  incidents: Incident[];
  onDrillToIncident: (incidentId: string) => void;
}

export function CategoryDrillDownModal({
  isOpen,
  onClose,
  category,
  incidents,
  onDrillToIncident
}: CategoryDrillDownModalProps) {
  if (!isOpen || !category) return null;

  const categoryIncidents = incidents.filter((i) => i.category === category.name);
  const openCount = categoryIncidents.filter((i) => !["Closed", "Cancelled"].includes(i.status)).length;
  const slaRiskCount = categoryIncidents.filter((i) => i.response_sla?.status === "near_breach" || i.resolution_sla?.status === "near_breach").length;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 overflow-y-auto">
      <div className="bg-white rounded-lg shadow-2xl border border-slate-200 w-full max-w-3xl max-h-[88vh] flex flex-col overflow-hidden my-auto animate-fade-in">

        <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 rounded-lg bg-blue-600/20 border border-blue-400/30 flex items-center justify-center text-blue-400 font-bold">
              <FolderTree className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-lg font-extrabold text-white tracking-tight">{category.name}</h2>
              <p className="text-xs text-slate-400 mt-0.5">
                {category.subcategories?.length || 0} configured subcategories &bull; {categoryIncidents.length} recorded incidents
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="grid grid-cols-3 divide-x divide-slate-200 border-b border-slate-200 bg-slate-50 text-xs font-semibold text-center">
          <div className="p-3">
            <span className="text-slate-500 block text-[11px] font-bold uppercase tracking-wider">Total Volume</span>
            <span className="text-base font-extrabold text-slate-900 font-mono mt-0.5 block">{categoryIncidents.length}</span>
          </div>
          <div className="p-3">
            <span className="text-slate-500 block text-[11px] font-bold uppercase tracking-wider">Active Open</span>
            <span className="text-base font-extrabold text-blue-600 font-mono mt-0.5 block">{openCount}</span>
          </div>
          <div className="p-3">
            <span className="text-slate-500 block text-[11px] font-bold uppercase tracking-wider">SLA Risk</span>
            <span className={`text-base font-extrabold font-mono mt-0.5 block ${slaRiskCount > 0 ? "text-[#B45309]" : "text-slate-900"}`}>{slaRiskCount}</span>
          </div>
        </div>

        <div className="p-6 overflow-y-auto flex-1 bg-slate-50/50 space-y-4">
          <div>
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-500 mb-2">Subcategory Breakdown</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {(category.subcategories || []).map((sub) => {
                const subTickets = categoryIncidents.filter((i) => i.subcategory === sub.name);
                return (
                  <div key={sub.id} className="p-3 bg-white rounded-lg border border-slate-200 shadow-2xs flex items-center justify-between text-xs">
                    <span className="font-bold text-slate-900">{sub.name}</span>
                    <span className="font-mono text-blue-700 bg-blue-50 px-2 py-0.5 rounded font-bold">
                      {subTickets.length} incidents
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          <div>
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-500 mb-2">Recent Incidents</h3>
            <div className="space-y-1.5">
              {categoryIncidents.slice(0, 8).map((inc) => (
                <div
                  key={inc.id}
                  onClick={() => {
                    onClose();
                    onDrillToIncident(inc.id);
                  }}
                  className="p-3 bg-white rounded-lg border border-slate-200 hover:border-blue-400 transition cursor-pointer shadow-2xs flex items-center justify-between text-xs"
                >
                  <span className="font-mono font-bold text-blue-600">{inc.ticket_number}</span>
                  <span className="font-semibold text-slate-800 truncate max-w-xs">{inc.title}</span>
                  <span className="text-slate-500">{inc.status}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// 5. VIEW ALL GROUPS MODAL (Full Search, Sorting, 25/50/100 Pagination)
// ─────────────────────────────────────────────────────────────────────────────
interface ViewAllGroupsModalProps {
  isOpen: boolean;
  onClose: () => void;
  groups: AssignmentGroup[];
  incidents: Incident[];
  onSelectGroup: (group: AssignmentGroup) => void;
}

export function ViewAllGroupsModal({
  isOpen,
  onClose,
  groups,
  incidents,
  onSelectGroup
}: ViewAllGroupsModalProps) {
  const [search, setSearch] = useState("");
  const [ownerFilter, setOwnerFilter] = useState<"ALL" | "MSP" | "CUSTOMER">("ALL");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  if (!isOpen) return null;

  const filteredGroups = groups.filter((g) => {
    if (ownerFilter !== "ALL" && g.owner_type !== ownerFilter) return false;
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      return g.name.toLowerCase().includes(q) || (g.support_level || "").toLowerCase().includes(q);
    }
    return true;
  });

  const totalPages = Math.ceil(filteredGroups.length / pageSize) || 1;
  const paginated = filteredGroups.slice((page - 1) * pageSize, page * pageSize);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 overflow-y-auto">
      <div className="bg-white rounded-lg shadow-2xl border border-slate-200 w-full max-w-5xl max-h-[90vh] flex flex-col overflow-hidden my-auto animate-fade-in">

        {/* Header */}
        <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between shrink-0">
          <div>
            <h2 className="text-lg font-extrabold tracking-tight">Enterprise Assignment Groups Directory</h2>
            <p className="text-xs text-slate-400 mt-0.5">Showing {filteredGroups.length} total operational assignment groups</p>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg text-slate-400 hover:text-white cursor-pointer">
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Filter Bar */}
        <div className="p-4 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3">
          <div className="relative w-80">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search assignment groups..."
              className="w-full pl-9 pr-3 py-1.5 text-xs rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>

          <div className="flex items-center gap-2 text-xs font-bold">
            <span className="text-slate-500">Ownership:</span>
            {(["ALL", "MSP", "CUSTOMER"] as const).map((ot) => (
              <button
                key={ot}
                onClick={() => {
                  setOwnerFilter(ot);
                  setPage(1);
                }}
                className={`px-3 py-1 rounded-lg transition cursor-pointer ${ownerFilter === ot ? "bg-blue-600 text-white" : "bg-white border border-slate-300 text-slate-700 hover:bg-slate-100"
                  }`}
              >
                {ot}
              </button>
            ))}
          </div>
        </div>

        {/* Table */}
        <div className="p-6 overflow-y-auto flex-1 bg-white">
          <table className="min-w-full divide-y divide-slate-200 text-xs">
            <thead className="bg-slate-50 text-slate-600 font-bold uppercase text-[11px]">
              <tr>
                <th className="px-4 py-2.5 text-left">Assignment Group</th>
                <th className="px-4 py-2.5 text-left">Support Tier</th>
                <th className="px-4 py-2.5 text-left">Owner Type</th>
                <th className="px-4 py-2.5 text-left">Assigned Incidents</th>
                <th className="px-4 py-2.5 text-left">SLA Risk</th>
                <th className="px-4 py-2.5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-medium text-slate-800">
              {paginated.map((grp) => {
                const groupTickets = incidents.filter((i) => i.assignment_group_id === grp.id || i.assigned_group === grp.name);
                const slaRisk = groupTickets.filter((i) => i.response_sla?.status === "near_breach" || i.resolution_sla?.status === "near_breach").length;
                return (
                  <tr key={grp.id} className="hover:bg-slate-50 transition">
                    <td className="px-4 py-3 font-bold text-slate-900">{grp.name}</td>
                    <td className="px-4 py-3 font-semibold text-slate-600">{grp.support_level || "Standard"}</td>
                    <td className="px-4 py-3">
                      <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-slate-100 text-slate-700">
                        {grp.owner_type || "MSP"}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-mono font-bold">{groupTickets.length}</td>
                    <td className="px-4 py-3 font-mono font-bold text-[#B45309]">{slaRisk}</td>
                    <td className="px-4 py-3 text-right">
                      <button
                        onClick={() => {
                          onClose();
                          onSelectGroup(grp);
                        }}
                        className="text-blue-600 hover:text-blue-800 font-bold cursor-pointer"
                      >
                        Inspect &rarr;
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Footer */}
        <div className="p-3 border-t border-slate-200 bg-slate-50">
          <PaginationControl
            currentPage={page}
            totalPages={totalPages}
            totalCount={filteredGroups.length}
            pageSize={pageSize}
            onPageChange={setPage}
            onPageSizeChange={setPageSize}
            pageSizeOptions={[25, 50, 100]}
            itemLabel="assignment groups"
          />
        </div>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// 6. VIEW ALL EMPLOYEES MODAL (Full Search, Filters, 25/50/100 Pagination)
// ─────────────────────────────────────────────────────────────────────────────
interface ViewAllEmployeesModalProps {
  isOpen: boolean;
  onClose: () => void;
  users: UserAdmin[];
  incidents: Incident[];
  onSelectEmployee: (user: UserAdmin) => void;
}

export function ViewAllEmployeesModal({
  isOpen,
  onClose,
  users,
  incidents,
  onSelectEmployee
}: ViewAllEmployeesModalProps) {
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  if (!isOpen) return null;

  const filteredUsers = users.filter((u) => {
    if (!search.trim()) return true;
    const q = search.trim().toLowerCase();
    return (
      (u.full_name || "").toLowerCase().includes(q) ||
      u.email.toLowerCase().includes(q) ||
      u.role.toLowerCase().includes(q) ||
      (u.group_name || "").toLowerCase().includes(q)
    );
  });

  const totalPages = Math.ceil(filteredUsers.length / pageSize) || 1;
  const paginated = filteredUsers.slice((page - 1) * pageSize, page * pageSize);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 overflow-y-auto">
      <div className="bg-white rounded-lg shadow-2xl border border-slate-200 w-full max-w-5xl max-h-[90vh] flex flex-col overflow-hidden my-auto animate-fade-in">

        <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between shrink-0">
          <div>
            <h2 className="text-lg font-extrabold tracking-tight">Workforce & Technical Personnel Directory</h2>
            <p className="text-xs text-slate-400 mt-0.5">Total {filteredUsers.length} staff across MSP and Customer organizations</p>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg text-slate-400 hover:text-white cursor-pointer">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-4 border-b border-slate-200 bg-slate-50">
          <div className="relative w-80">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search by name, email, group or role..."
              className="w-full pl-9 pr-3 py-1.5 text-xs rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
        </div>

        <div className="p-6 overflow-y-auto flex-1 bg-white">
          <table className="min-w-full divide-y divide-slate-200 text-xs">
            <thead className="bg-slate-50 text-slate-600 font-bold uppercase text-[11px]">
              <tr>
                <th className="px-4 py-2.5 text-left">Employee</th>
                <th className="px-4 py-2.5 text-left">Role</th>
                <th className="px-4 py-2.5 text-left">Assignment Group</th>
                <th className="px-4 py-2.5 text-left">Active Incidents</th>
                <th className="px-4 py-2.5 text-left">Status</th>
                <th className="px-4 py-2.5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-medium text-slate-800">
              {paginated.map((u) => {
                const assignedCount = incidents.filter((i) => i.assigned_to_id === u.id && !["Closed", "Cancelled"].includes(i.status)).length;
                return (
                  <tr key={u.id} className="hover:bg-slate-50 transition">
                    <td className="px-4 py-3">
                      <span className="font-bold text-slate-900 block">{u.full_name || u.email}</span>
                      <span className="text-[11px] text-slate-400 font-mono">{u.email}</span>
                    </td>
                    <td className="px-4 py-3">
                      <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-slate-100 text-slate-700 uppercase">
                        {u.role}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-slate-600 font-semibold">{u.group_name || "General Desk"}</td>
                    <td className="px-4 py-3 font-mono font-bold text-blue-600">{assignedCount}</td>
                    <td className="px-4 py-3">
                      <span className={`px-2 py-0.5 rounded-lg text-[10px] font-bold ${u.is_active ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500"
                        }`}>
                        {u.is_active ? "Active" : "Disabled"}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        onClick={() => {
                          onClose();
                          onSelectEmployee(u);
                        }}
                        className="text-blue-600 hover:text-blue-800 font-bold cursor-pointer"
                      >
                        Inspect &rarr;
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="p-3 border-t border-slate-200 bg-slate-50">
          <PaginationControl
            currentPage={page}
            totalPages={totalPages}
            totalCount={filteredUsers.length}
            pageSize={pageSize}
            onPageChange={setPage}
            onPageSizeChange={setPageSize}
            pageSizeOptions={[25, 50, 100]}
            itemLabel="employees"
          />
        </div>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// 7. VIEW ALL CATEGORIES MODAL (Full Pagination)
// ─────────────────────────────────────────────────────────────────────────────
interface ViewAllCategoriesModalProps {
  isOpen: boolean;
  onClose: () => void;
  categories: Category[];
  incidents: Incident[];
  onSelectCategory: (category: Category) => void;
}

export function ViewAllCategoriesModal({
  isOpen,
  onClose,
  categories,
  incidents,
  onSelectCategory
}: ViewAllCategoriesModalProps) {
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  if (!isOpen) return null;

  const filtered = categories.filter((c) => {
    if (!search.trim()) return true;
    const q = search.trim().toLowerCase();
    return c.name.toLowerCase().includes(q) || (c.code || "").toLowerCase().includes(q);
  });

  const totalPages = Math.ceil(filtered.length / pageSize) || 1;
  const paginated = filtered.slice((page - 1) * pageSize, page * pageSize);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 overflow-y-auto">
      <div className="bg-white rounded-lg shadow-2xl border border-slate-200 w-full max-w-4xl max-h-[88vh] flex flex-col overflow-hidden my-auto animate-fade-in">

        <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between shrink-0">
          <div>
            <h2 className="text-lg font-extrabold tracking-tight">ITSM Service Catalog Categories</h2>
            <p className="text-xs text-slate-400 mt-0.5">Showing {filtered.length} categories</p>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg text-slate-400 hover:text-white cursor-pointer">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-4 border-b border-slate-200 bg-slate-50">
          <div className="relative w-80">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search categories..."
              className="w-full pl-9 pr-3 py-1.5 text-xs rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
        </div>

        <div className="p-6 overflow-y-auto flex-1 bg-white">
          <table className="min-w-full divide-y divide-slate-200 text-xs">
            <thead className="bg-slate-50 text-slate-600 font-bold uppercase text-[11px]">
              <tr>
                <th className="px-4 py-2.5 text-left">Category Name</th>
                <th className="px-4 py-2.5 text-left">Subcategories</th>
                <th className="px-4 py-2.5 text-left">Total Incident Volume</th>
                <th className="px-4 py-2.5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-medium text-slate-800">
              {paginated.map((cat) => {
                const count = incidents.filter((i) => i.category === cat.name).length;
                return (
                  <tr key={cat.id} className="hover:bg-slate-50 transition">
                    <td className="px-4 py-3 font-bold text-slate-900">{cat.name}</td>
                    <td className="px-4 py-3 text-slate-500">{cat.subcategories?.length || 0} subcategories</td>
                    <td className="px-4 py-3 font-mono font-bold text-blue-600">{count}</td>
                    <td className="px-4 py-3 text-right">
                      <button
                        onClick={() => {
                          onClose();
                          onSelectCategory(cat);
                        }}
                        className="text-blue-600 hover:text-blue-800 font-bold cursor-pointer"
                      >
                        Inspect &rarr;
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="p-3 border-t border-slate-200 bg-slate-50">
          <PaginationControl
            currentPage={page}
            totalPages={totalPages}
            totalCount={filtered.length}
            pageSize={pageSize}
            onPageChange={setPage}
            onPageSizeChange={setPageSize}
            pageSizeOptions={[25, 50, 100]}
            itemLabel="categories"
          />
        </div>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// 8. VIEW ALL ACTIVITY MODAL (Audit Log Viewer)
// ─────────────────────────────────────────────────────────────────────────────
interface ViewAllActivityModalProps {
  isOpen: boolean;
  onClose: () => void;
  auditLogs: AuditLogItem[];
}

export function ViewAllActivityModal({
  isOpen,
  onClose,
  auditLogs
}: ViewAllActivityModalProps) {
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  if (!isOpen) return null;

  const filtered = auditLogs.filter((a) => {
    if (!search.trim()) return true;
    const q = search.trim().toLowerCase();
    return (
      a.action.toLowerCase().includes(q) ||
      (a.details || "").toLowerCase().includes(q) ||
      (a.actor_email || "").toLowerCase().includes(q)
    );
  });

  const totalPages = Math.ceil(filtered.length / pageSize) || 1;
  const paginated = filtered.slice((page - 1) * pageSize, page * pageSize);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 overflow-y-auto">
      <div className="bg-white rounded-lg shadow-2xl border border-slate-200 w-full max-w-4xl max-h-[88vh] flex flex-col overflow-hidden my-auto animate-fade-in">

        <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between shrink-0">
          <div>
            <h2 className="text-lg font-extrabold tracking-tight">Operational Audit & Activity Trail</h2>
            <p className="text-xs text-slate-400 mt-0.5">Showing {filtered.length} recorded operations</p>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg text-slate-400 hover:text-white cursor-pointer">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-4 border-b border-slate-200 bg-slate-50">
          <div className="relative w-80">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search audit trail..."
              className="w-full pl-9 pr-3 py-1.5 text-xs rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
        </div>

        <div className="p-6 overflow-y-auto flex-1 bg-white space-y-3">
          {paginated.map((log) => (
            <div key={log.id} className="p-3 bg-slate-50 rounded-lg border border-slate-200 text-xs flex items-start gap-3">
              <Activity className="h-4 w-4 text-blue-600 shrink-0 mt-0.5" />
              <div className="flex-1">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-900">{log.action}</span>
                  <span className="text-[11px] text-slate-400">{formatDate(log.created_at)}</span>
                </div>
                <p className="text-slate-600 mt-0.5">{log.details}</p>
                <span className="text-[10px] text-slate-400 font-mono mt-1 block">Actor: {log.actor_email || "System"}</span>
              </div>
            </div>
          ))}
        </div>

        <div className="p-3 border-t border-slate-200 bg-slate-50">
          <PaginationControl
            currentPage={page}
            totalPages={totalPages}
            totalCount={filtered.length}
            pageSize={pageSize}
            onPageChange={setPage}
            onPageSizeChange={setPageSize}
            pageSizeOptions={[25, 50, 100]}
            itemLabel="activity logs"
          />
        </div>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// 9. DASHBOARD SETTINGS MODAL
// ─────────────────────────────────────────────────────────────────────────────
interface DashboardSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  autoRefreshInterval: number; // in seconds (0 = off)
  onAutoRefreshChange: (interval: number) => void;
  density: "compact" | "standard";
  onDensityChange: (d: "compact" | "standard") => void;
}

export function DashboardSettingsModal({
  isOpen,
  onClose,
  autoRefreshInterval,
  onAutoRefreshChange,
  density,
  onDensityChange
}: DashboardSettingsModalProps) {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
      <div className="bg-white rounded-lg shadow-2xl border border-slate-200 w-full max-w-md overflow-hidden animate-fade-in">
        <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Settings className="h-5 w-5 text-blue-400" />
            <h2 className="text-base font-extrabold tracking-tight">Command Center Preferences</h2>
          </div>
          <button onClick={onClose} className="p-1 rounded-lg text-slate-400 hover:text-white cursor-pointer">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-6 space-y-5 text-xs">
          <div>
            <label className="block font-bold text-slate-700 mb-1.5 uppercase tracking-wider text-[11px]">
              Live Feed Auto-Refresh Interval
            </label>
            <div className="grid grid-cols-4 gap-2">
              {[
                { label: "Off", val: 0 },
                { label: "30s", val: 30 },
                { label: "60s", val: 60 },
                { label: "5m", val: 300 }
              ].map((opt) => (
                <button
                  key={opt.val}
                  onClick={() => onAutoRefreshChange(opt.val)}
                  className={`py-2 px-3 rounded-lg font-bold border transition cursor-pointer text-center ${autoRefreshInterval === opt.val
                    ? "bg-blue-600 text-white border-blue-600 shadow-xs"
                    : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
                    }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <p className="text-[11px] text-slate-400 mt-1.5">
              Automatically polls incident states, SLA countdowns, and queues.
            </p>
          </div>

          <div>
            <label className="block font-bold text-slate-700 mb-1.5 uppercase tracking-wider text-[11px]">
              Table & Card Density
            </label>
            <div className="grid grid-cols-2 gap-2">
              {[
                { label: "Compact (Enterprise Dense)", val: "compact" },
                { label: "Standard (Comfortable)", val: "standard" }
              ].map((opt) => (
                <button
                  key={opt.val}
                  onClick={() => onDensityChange(opt.val as any)}
                  className={`py-2 px-3 rounded-lg font-bold border transition cursor-pointer text-center ${density === opt.val
                    ? "bg-blue-600 text-white border-blue-600 shadow-xs"
                    : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
                    }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="p-4 bg-slate-50 border-t border-slate-200 flex justify-end">
          <button
            onClick={onClose}
            className="px-4 py-2 rounded-lg bg-blue-600 text-white text-xs font-bold hover:bg-blue-700 transition cursor-pointer"
          >
            Apply & Close
          </button>
        </div>
      </div>
    </div>
  );
}
