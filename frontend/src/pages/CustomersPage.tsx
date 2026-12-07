import { useState, useEffect } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useCustomers, useUpdateCustomer, type CustomerDTO } from "../hooks/useCustomers";
import { useUsers, type UserAdmin } from "../hooks/useUsers";
import { useAssignmentGroups, type AssignmentGroup } from "../hooks/useAssignmentGroups";
import { useAuthStore } from "../store/authStore";
import { getUserTierInfo, formatSlaDisplayName } from "../utils/roleUtils";
import {
    Building2, Plus, Search, CheckCircle2, ShieldCheck, Mail, Globe, Users, UserCheck, Settings2, X, ChevronRight, ChevronDown,
    Layers, Info, ArrowUpRight, ShieldAlert, Clock, Sliders, Cpu, FileText, Zap, BarChart3, Wrench, PlusCircle, Activity, Lock, Eye, Power,
    Copy, Check, ExternalLink, Send, Link as LinkIcon, LayoutGrid, List, AlertTriangle, CheckCircle
} from "lucide-react";
import { api } from "../lib/api";
import { useQueryClient } from "@tanstack/react-query";
import { getCustomerUrl } from "../utils/urlUtils";
import { CustomerConfigWorkspace } from "../components/customer_config/CustomerConfigWorkspace";
import { CustomerOnboardingWizard } from "../components/customer_config/CustomerOnboardingWizard";
import { SupportConfigModal } from "../components/customer_config/SupportConfigModal";
import { ViewGroupMembersModal } from "../components/customer_config/ViewGroupMembersModal";
import { PaginationControl } from "../components/PaginationControl";

export function CustomersPage() {
    const navigate = useNavigate();
    const [searchParams, setSearchParams] = useSearchParams();
    const { data: customers, isLoading: isCustLoading } = useCustomers();
    const { data: users = [], isLoading: isUsersLoading } = useUsers();
    const { data: groups = [], isLoading: isGroupsLoading } = useAssignmentGroups();
    const updateCustomerMutation = useUpdateCustomer();
    const queryClient = useQueryClient();

    const { user: currentUser } = useAuthStore();
    const userTier = getUserTierInfo(currentUser);

    // Permissions based on Enterprise MSP Specification
    const canEditSupportConfig = userTier.isAdmin || userTier.isManager;
    const canCreateCustomer = userTier.isAdmin;

    // Workspace & Wizard State
    const [isModalOpen, setIsModalOpen] = useState(false);
    const [isOnboardingWizardOpen, setIsOnboardingWizardOpen] = useState(false);
    const [viewGroupDetailsCustomer, setViewGroupDetailsCustomer] = useState<CustomerDTO | null>(null);
    const [search, setSearch] = useState(() => searchParams.get("search") || "");
    const [statusFilter, setStatusFilter] = useState(() => searchParams.get("status") || "all");
    const [copiedCustId, setCopiedCustId] = useState<string | null>(null);
    const [invitingCustId, setInvitingCustId] = useState<string | null>(null);

    // View Format Selection: "table" | "grid" (defaults to table)
    const [viewMode, setViewMode] = useState<"table" | "grid">(() => {
        return (localStorage.getItem("customers-view-mode") as "table" | "grid") || "table";
    });

    const handleSetViewMode = (mode: "table" | "grid") => {
        setViewMode(mode);
        localStorage.setItem("customers-view-mode", mode);
    };

    const [page, setPage] = useState(1);
    const [pageSize, setPageSize] = useState(10);

    useEffect(() => {
        setPage(1);
    }, [search, statusFilter]);

    useEffect(() => {
        const s = searchParams.get("status") || "all";
        setStatusFilter(s);
        const searchQuery = searchParams.get("search");
        if (searchQuery !== null) {
            setSearch(searchQuery);
        }
    }, [searchParams]);

    // Automatically open customer configuration workspace if customer id is in query params
    useEffect(() => {
        const targetId = searchParams.get("id") || searchParams.get("customer_id");
        if (targetId && customers && customers.length > 0) {
            const found = customers.find(c => c.id === targetId || c.code.toLowerCase() === targetId.toLowerCase());
            if (found) {
                setViewGroupDetailsCustomer(found);
            }
        }
    }, [searchParams, customers]);

    // In-Place Modals State
    const [confirmActionCustomer, setConfirmActionCustomer] = useState<{ customer: CustomerDTO; action: "activate" | "deactivate" } | null>(null);
    const [configModalCustomer, setConfigModalCustomer] = useState<CustomerDTO | null>(null);
    const [configModalTab, setConfigModalTab] = useState<"all" | "groups" | "csm" | "sla" | "engineers">("all");
    const [viewGroupModalGroup, setViewGroupModalGroup] = useState<AssignmentGroup | null>(null);

    // Expandable group views on cards (map of customerId -> expanded group type: 'primary' | 'backup' | 'escalation' | null)
    const [expandedCards, setExpandedCards] = useState<Record<string, "primary" | "backup" | "escalation" | null>>({});

    // Provision Form State
    const [name, setName] = useState("");
    const [code, setCode] = useState("");
    const [codeError, setCodeError] = useState("");
    const [domain, setDomain] = useState("");
    const [domainError, setDomainError] = useState("");
    const [email, setEmail] = useState("");

    const handleCreate = async (e: React.FormEvent) => {
        e.preventDefault();
        const trimmedDomain = domain.trim().toLowerCase();
        if (trimmedDomain) {
            if (trimmedDomain.length > 100) {
                setDomainError("Primary Domain must not exceed 100 characters.");
                return;
            }
            const labels = trimmedDomain.split(".");
            if (labels.length < 2 || labels.some((lbl) => !lbl || lbl.length > 63)) {
                setDomainError("Each domain label must be between 1 and 63 characters (RFC DNS limit).");
                return;
            }
            const tld = labels[labels.length - 1];
            const labelRegex = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;
            if (!/^[a-z]{2,24}$/.test(tld) || labels.slice(0, -1).some((lbl) => !labelRegex.test(lbl))) {
                setDomainError("Invalid domain format. Must use valid labels and a 2 to 24 letter extension (e.g. company.com).");
                return;
            }
        }
        setDomainError("");
        try {
            await api.post("/customers", {
                name,
                code,
                domain: trimmedDomain || undefined,
                contact_email: email || undefined,
            });
            queryClient.invalidateQueries({ queryKey: ["customers"] });
            setIsModalOpen(false);
            setName("");
            setCode("");
            setDomain("");
            setEmail("");
            setDomainError("");
        } catch (err: any) {
            alert(err?.response?.data?.detail || "Failed to create customer organization");
        }
    };

    const handleSaveSupportConfig = async (updated: Partial<CustomerDTO>) => {
        if (!configModalCustomer) return;
        await updateCustomerMutation.mutateAsync({
            id: configModalCustomer.id,
            data: updated
        });
        setConfigModalCustomer(null);
    };

    const filtered = customers?.filter((c) => {
        const q = search.trim().toLowerCase();
        const matchesSearch = !q ||
            (c.name && c.name.toLowerCase().includes(q)) ||
            (c.code && c.code.toLowerCase().includes(q)) ||
            (c.domain && c.domain.toLowerCase().includes(q)) ||
            (c.contact_email && c.contact_email.toLowerCase().includes(q));

        if (!matchesSearch) return false;

        if (statusFilter === "active") {
            return c.is_active !== false;
        }
        if (statusFilter === "inactive") {
            return c.is_active === false;
        }
        return true;
    }) || [];

    const totalCount = filtered.length;
    const totalPages = Math.ceil(totalCount / pageSize) || 1;
    const paginatedCustomers = filtered.slice((page - 1) * pageSize, page * pageSize);

    const toggleExpandGroup = (customerId: string, groupType: "primary" | "backup" | "escalation", e: React.MouseEvent) => {
        e.stopPropagation();
        setExpandedCards((prev) => ({
            ...prev,
            [customerId]: prev[customerId] === groupType ? null : groupType
        }));
    };

    const openConfigModal = (customer: CustomerDTO, tab: "all" | "groups" | "csm" | "sla" | "engineers", e?: React.MouseEvent) => {
        if (e) e.stopPropagation();
        setConfigModalCustomer(customer);
        setConfigModalTab(tab);
    };

    const openViewGroupModal = (group: AssignmentGroup | null | undefined, e?: React.MouseEvent) => {
        if (e) e.stopPropagation();
        if (group) setViewGroupModalGroup(group);
    };

    return (
        <div className="space-y-6 w-full pb-12">
            {/* PAGE HEADER */}
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-slate-200 pb-5">
                <div>
                    <div className="flex items-center gap-2.5">
                        <h1 className="text-[24px] font-semibold text-[#2A262C] tracking-[-0.4px]">
                            Customer Configuration Center
                        </h1>
                        <span className="text-xs font-mono font-bold bg-[#EEF6FD] text-[#1B45A8] px-2.5 py-1 rounded-md border border-[#CFE3F6]">
                            MSP ITSM Architecture
                        </span>
                    </div>
                    <p className="text-[14px] text-[#69666D] mt-1">
                        Enterprise MSP Resource Assignment: Customers consume MSP Assignment Groups, SLA Contracts, Business Hours, and CSM Governance.
                    </p>
                </div>

                {canCreateCustomer && (
                    <div className="flex items-center gap-2.5">
                        <button
                            onClick={() => setIsOnboardingWizardOpen(true)}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-[#1B45A8] hover:bg-[#153784] px-3.5 py-2 text-xs font-bold text-white shadow-2xs transition cursor-pointer"
                        >
                            <PlusCircle className="h-3.5 w-3.5" /> Onboard Customer Organization
                        </button>
                    </div>
                )}
            </div>


            {/* FILTER & SEARCH */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white p-3.5 rounded-lg border border-slate-200 shadow-2xs">
                <div className="flex flex-wrap items-center gap-3 flex-1">
                    <div className="relative flex-1 max-w-md min-w-[200px]">
                        <Search className="h-4 w-4 absolute left-3 top-2.5 text-slate-400" />
                        <input
                            type="text"
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                            placeholder="Search customer organizations by name or code..."
                            className="w-full pl-9 pr-4 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold focus:ring-2 focus:ring-[#1B45A8]"
                        />
                    </div>

                    <div className="flex items-center gap-2">
                        <select
                            value={statusFilter}
                            onChange={(e) => {
                                const val = e.target.value;
                                setStatusFilter(val);
                                const p = new URLSearchParams(searchParams);
                                if (val === "all") p.delete("status");
                                else p.set("status", val);
                                setSearchParams(p);
                            }}
                            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 focus:border-[#1B45A8] focus:ring-1 focus:ring-[#1B45A8] cursor-pointer"
                        >
                            <option value="all">All Statuses</option>
                            <option value="active">Active</option>
                            <option value="inactive">Inactive</option>
                        </select>
                    </div>

                    {statusFilter && statusFilter !== "all" && (
                        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-bold bg-emerald-50 text-emerald-800 border border-emerald-200 shadow-2xs">
                            Customer Status: <span className="font-extrabold">{statusFilter === "active" ? "Active" : "Inactive"}</span>
                            <button
                                type="button"
                                onClick={() => {
                                    setStatusFilter("all");
                                    const p = new URLSearchParams(searchParams);
                                    p.delete("status");
                                    setSearchParams(p);
                                }}
                                className="hover:text-emerald-950 ml-0.5 cursor-pointer"
                                title="Remove status filter"
                            >
                                <X className="h-3 w-3" />
                            </button>
                        </span>
                    )}
                </div>
                <div className="flex items-center gap-3 shrink-0">
                    {/* View Format Selector Toggle */}
                    <div className="flex items-center bg-slate-100 p-0.5 rounded-lg border border-slate-200">
                        <button
                            type="button"
                            onClick={() => handleSetViewMode("table")}
                            className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-bold transition cursor-pointer ${
                                viewMode === "table"
                                    ? "bg-white text-[#1B45A8] shadow-2xs"
                                    : "text-slate-500 hover:text-slate-800"
                            }`}
                            title="Table View"
                        >
                            <List className="h-3.5 w-3.5" />
                            <span>Table</span>
                        </button>
                        <button
                            type="button"
                            onClick={() => handleSetViewMode("grid")}
                            className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-bold transition cursor-pointer ${
                                viewMode === "grid"
                                    ? "bg-white text-[#1B45A8] shadow-2xs"
                                    : "text-slate-500 hover:text-slate-800"
                            }`}
                            title="Grid View"
                        >
                            <LayoutGrid className="h-3.5 w-3.5" />
                            <span>Grid</span>
                        </button>
                    </div>

                    <span className="text-xs font-bold text-slate-500 shrink-0">Total Accounts: {filtered.length}</span>
                </div>
            </div>

            {/* CUSTOMER LISTING (TABLE OR GRID) */}
            {isCustLoading ? (
                <div className="p-8 text-center text-slate-500 text-xs font-medium">Loading customer organizations...</div>
            ) : filtered.length === 0 ? (
                <div className="bg-white rounded-lg border border-slate-200 p-8 text-center text-slate-500 text-sm font-medium">
                    No customer accounts found. Click "Onboard Customer Organization" above to onboard your first customer.
                </div>
            ) : viewMode === "table" ? (
                /* TABLE FORMAT VIEW */
                <div className="bg-white rounded-lg border border-slate-200 shadow-2xs overflow-hidden">
                    <div className="overflow-x-auto">
                        <table className="w-full text-left border-collapse">
                            <thead>
                                <tr className="bg-slate-50/80 border-b border-slate-200 text-[12px] font-semibold text-slate-500">
                                    <th className="px-5 py-3.5">Organization</th>
                                    <th className="px-4 py-3.5">SLA Level</th>
                                    <th className="px-4 py-3.5">Primary Support Group</th>
                                    <th className="px-4 py-3.5 text-center">Active Incidents</th>
                                    <th className="px-5 py-3.5 text-right">Actions</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 text-xs">
                                {paginatedCustomers.map((c) => {
                                    const primaryGroup = groups.find((g) => g.id === c.primary_group_id) ||
                                        groups.find((g) => g.name === c.primary_group_name) ||
                                        groups.find((g) => g.owner_type === "MSP" || !g.customer_id);
                                    const primaryName = primaryGroup ? primaryGroup.name : (c.primary_group_name || "N/A");

                                    return (
                                        <tr
                                            key={c.id}
                                            onClick={() => setViewGroupDetailsCustomer(c)}
                                            className="hover:bg-slate-50/80 transition-colors cursor-pointer group"
                                        >
                                            <td className="px-5 py-3.5">
                                                <div className="flex items-center gap-3">
                                                    <div className="h-9 w-9 rounded-lg bg-slate-100 flex items-center justify-center text-slate-700 shrink-0 border border-slate-200 group-hover:bg-blue-50 group-hover:text-brand-700 group-hover:border-blue-200 transition">
                                                        <Building2 className="h-5 w-5" />
                                                    </div>
                                                    <div className="min-w-0 max-w-[220px]">
                                                        <span className="font-extrabold text-slate-900 text-[13px] block truncate group-hover:text-brand-700 transition" title={c.name}>
                                                            {c.name}
                                                        </span>
                                                        <div className="flex items-center gap-2 text-[11px] text-slate-500 font-semibold mt-0.5">
                                                            <span className="font-mono bg-slate-100 px-1.5 py-0.2 rounded text-slate-700 font-medium">Code: {c.code}</span>
                                                            {c.domain && (
                                                                <span className="flex items-center gap-1 text-slate-400 truncate" title={c.domain}>
                                                                    <Globe className="h-3 w-3" /> {c.domain}
                                                                </span>
                                                            )}
                                                        </div>
                                                    </div>
                                                </div>
                                            </td>
                                            <td className="px-4 py-3.5 whitespace-nowrap">
                                                <span className="text-[12px] font-bold text-[#1B45A8]">
                                                    {formatSlaDisplayName(c.sla_contract)}
                                                </span>
                                            </td>
                                            <td className="px-4 py-3.5 whitespace-nowrap">
                                                <span className="font-bold text-slate-800 bg-slate-100 px-2 py-0.5 rounded-md border border-slate-200 inline-block text-[11px] max-w-[150px] truncate" title={primaryName}>
                                                    {primaryName}
                                                </span>
                                            </td>
                                            <td className="px-4 py-3.5 text-center whitespace-nowrap">
                                                <span className={`font-bold px-2 py-0.5 rounded-md border inline-block text-[11px] ${(c.open_incidents_count || 0) > 0
                                                    ? "bg-[#EEF6FD] text-[#1B45A8] border-[#CFE3F6]"
                                                    : "bg-slate-50 text-slate-600 border-slate-200"
                                                }`}>
                                                    {(c.open_incidents_count || 0)} active
                                                </span>
                                            </td>
                                            <td className="px-5 py-3.5 text-right whitespace-nowrap">
                                                <div className="flex items-center justify-end" onClick={(e) => e.stopPropagation()}>
                                                    {canCreateCustomer ? (
                                                        c.is_active !== false ? (
                                                            <button
                                                                onClick={(e) => {
                                                                    e.stopPropagation();
                                                                    setConfirmActionCustomer({ customer: c, action: "deactivate" });
                                                                }}
                                                                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 text-[11px] font-bold transition cursor-pointer"
                                                                title="Active — Click to Deactivate"
                                                            >
                                                                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
                                                                <span>Active</span>
                                                            </button>
                                                        ) : (
                                                            <button
                                                                onClick={(e) => {
                                                                    e.stopPropagation();
                                                                    setConfirmActionCustomer({ customer: c, action: "activate" });
                                                                }}
                                                                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-[11px] font-bold transition cursor-pointer"
                                                                title="Inactive — Click to Activate"
                                                            >
                                                                <span className="h-1.5 w-1.5 rounded-full bg-rose-500" />
                                                                <span>Inactive</span>
                                                            </button>
                                                        )
                                                    ) : (
                                                        c.is_active !== false ? (
                                                            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200 text-[11px] font-bold">
                                                                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" /> Active
                                                            </span>
                                                        ) : (
                                                            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-rose-50 text-rose-700 border border-rose-200 text-[11px] font-bold">
                                                                <span className="h-1.5 w-1.5 rounded-full bg-rose-500" /> Inactive
                                                            </span>
                                                        )
                                                    )}
                                                </div>
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                    {/* Pagination for Table */}
                    <div className="border-t border-slate-200 bg-slate-50/50 px-4 py-2">
                        <PaginationControl
                            currentPage={page}
                            totalPages={totalPages}
                            pageSize={pageSize}
                            totalCount={totalCount}
                            onPageChange={(p) => setPage(p)}
                            onPageSizeChange={(sz) => {
                                setPageSize(sz);
                                setPage(1);
                            }}
                            itemLabel="customer accounts"
                        />
                    </div>
                </div>
            ) : (
                /* GRID CARDS FORMAT VIEW */
                <div className="space-y-4">
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                        {paginatedCustomers.map((c) => {
                            // Primary Group object resolution
                            const primaryGroup = groups.find((g) => g.id === c.primary_group_id) ||
                                groups.find((g) => g.name === c.primary_group_name) ||
                                groups.find((g) => g.owner_type === "MSP" || !g.customer_id);
                            const primaryName = primaryGroup ? primaryGroup.name : (c.primary_group_name || "N/A");

                            return (
                                <div
                                    key={c.id}
                                    onClick={() => setViewGroupDetailsCustomer(c)}
                                    className="bg-white rounded-lg border border-slate-200 p-5 shadow-2xs hover:border-slate-300 hover:shadow-xs transition-all duration-200 cursor-pointer relative overflow-hidden flex flex-col justify-between space-y-4"
                                >
                                    {/* Card Header: Logo, Name, Code, Status Badge */}
                                    <div className="flex items-start justify-between border-b border-slate-100 pb-3 gap-3 min-w-0">
                                        <div className="flex items-center gap-3 min-w-0 flex-1">
                                            <Building2 className="h-6 w-6 text-slate-700 shrink-0" />
                                            <div className="min-w-0 flex-1">
                                                <h3 className="font-extrabold text-slate-900 text-[15px] truncate" title={c.name}>
                                                    {c.name}
                                                </h3>
                                                <div className="flex items-center gap-2 mt-0.5 text-[13px] text-slate-500 font-semibold">
                                                    <span className="font-mono bg-slate-100 px-1.5 py-0.5 rounded text-[13px] text-slate-700">Code: {c.code}</span>
                                                    {c.domain && (
                                                        <span className="flex items-center gap-1 text-[13px]">
                                                            <Globe className="h-3.5 w-3.5 text-slate-400" /> {c.domain}
                                                        </span>
                                                    )}
                                                </div>
                                            </div>
                                        </div>
                                        {c.is_active !== false ? (
                                            <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-md border border-emerald-200">
                                                <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" /> Active
                                            </span>
                                        ) : (
                                            <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-rose-700 bg-rose-50 px-2.5 py-1 rounded-md border border-rose-200">
                                                <span className="h-2 w-2 rounded-full bg-rose-500" /> Inactive
                                            </span>
                                        )}
                                    </div>

                                    {/* Summary Key-Value Grid */}
                                    <div className="grid grid-cols-2 gap-3 text-xs">
                                        <div className="space-y-1.5">
                                            <div>
                                                <span className="text-[12px] font-semibold text-slate-500 block">SLA Level</span>
                                                <span className="text-[13px] font-extrabold text-[#1B45A8]">{formatSlaDisplayName(c.sla_contract)}</span>
                                            </div>
                                            <div>
                                                <span className="text-[12px] font-semibold text-slate-500 block">Primary Support Group</span>
                                                <span className="font-bold text-slate-800 bg-slate-100 px-2 py-0.5 rounded-md border border-slate-200 inline-block text-[13px]">
                                                    {primaryName}
                                                </span>
                                            </div>
                                        </div>

                                        <div className="space-y-1.5">
                                            <div>
                                                <span className="text-[12px] font-semibold text-slate-500 block">Business Hours</span>
                                                <span className="text-[13px] font-extrabold text-slate-900">{c.business_hours || "24x7 Coverage"}</span>
                                            </div>
                                            <div>
                                                <span className="text-[12px] font-semibold text-slate-500 block">Active Incidents</span>
                                                <span className={`font-bold px-2 py-0.5 rounded-md border inline-block text-[13px] ${(c.open_incidents_count || 0) > 0
                                                        ? "bg-[#EEF6FD] text-[#1B45A8] border-[#CFE3F6]"
                                                        : "bg-slate-50 text-slate-600 border-slate-200"
                                                    }`}>
                                                    {(c.open_incidents_count || 0)} active
                                                </span>
                                            </div>
                                        </div>
                                    </div>

                                    {/* Dynamic Customer Portal URL Banner */}
                                    <div className="bg-slate-50 rounded-lg p-2.5 border border-slate-200 flex items-center justify-between gap-2 text-xs">
                                        <div className="flex items-center gap-2 overflow-hidden min-w-0">
                                            <LinkIcon className="h-3.5 w-3.5 text-[#1B45A8] shrink-0" />
                                            <span className="font-mono text-[13px] text-slate-700 truncate select-all font-semibold">
                                                {c.portal_url || getCustomerUrl(c.slug || c.code.toLowerCase())}
                                            </span>
                                        </div>
                                        <button
                                            type="button"
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                const url = c.portal_url || getCustomerUrl(c.slug || c.code.toLowerCase());
                                                navigator.clipboard.writeText(url);
                                                setCopiedCustId(c.id);
                                                setTimeout(() => setCopiedCustId(null), 2000);
                                            }}
                                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-white border border-slate-300 font-extrabold text-[13px] text-slate-700 hover:bg-slate-100 transition shrink-0 cursor-pointer shadow-2xs"
                                            title="Copy Customer Portal URL"
                                        >
                                            {copiedCustId === c.id ? (
                                                <>
                                                    <Check className="h-3 w-3 text-emerald-600" /> <span className="text-emerald-700">Copied!</span>
                                                </>
                                            ) : (
                                                <>
                                                    <Copy className="h-3 w-3 text-slate-500" /> Copy URL
                                                </>
                                            )}
                                        </button>
                                    </div>

                                    {/* Footer Actions */}
                                    <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-2 flex-wrap">
                                        {canCreateCustomer && (
                                            <button
                                                onClick={async (e) => {
                                                    e.stopPropagation();
                                                    setInvitingCustId(c.id);
                                                    try {
                                                        await api.post(`/customers/${c.id}/send-invitation`);
                                                        alert(`Onboarding invitation email sent successfully for ${c.name}!`);
                                                    } catch (err: any) {
                                                        alert(err.response?.data?.detail || "Failed to send onboarding invitation email.");
                                                    } finally {
                                                        setInvitingCustId(null);
                                                    }
                                                }}
                                                disabled={invitingCustId === c.id}
                                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#EEF6FD] text-[#1B45A8] font-bold text-[13px] border border-[#CFE3F6] hover:bg-[#dbeafe] transition cursor-pointer disabled:opacity-50"
                                                title="Send Customer Onboarding Invitation Email with portal link (Valid 24h)"
                                            >
                                                <Send className="h-3.5 w-3.5 text-[#1B45A8]" />
                                                {invitingCustId === c.id ? "Sending..." : "Send Invitation"}
                                            </button>
                                        )}
                                        <div className="flex items-center gap-2 ml-auto">
                                            {canCreateCustomer && (
                                                c.is_active !== false ? (
                                                    <button
                                                        onClick={(e) => {
                                                            e.stopPropagation();
                                                            setConfirmActionCustomer({ customer: c, action: "deactivate" });
                                                        }}
                                                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-50 text-rose-700 font-bold text-[13px] border border-rose-200 hover:bg-rose-100 hover:border-rose-300 transition shadow-2xs cursor-pointer"
                                                        title="Deactivate this customer organization"
                                                    >
                                                        <Power className="h-3.5 w-3.5 text-rose-600" /> Deactivate
                                                    </button>
                                                ) : (
                                                    <button
                                                        onClick={(e) => {
                                                            e.stopPropagation();
                                                            setConfirmActionCustomer({ customer: c, action: "activate" });
                                                        }}
                                                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[13px] shadow-2xs transition cursor-pointer"
                                                        title="Activate this customer organization"
                                                    >
                                                        <CheckCircle className="h-3.5 w-3.5" /> Activate
                                                    </button>
                                                )
                                            )}
                                            <button
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    setViewGroupDetailsCustomer(c);
                                                }}
                                                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#1B45A8] hover:bg-[#153784] text-white font-bold text-[13px] transition cursor-pointer shadow-2xs"
                                            >
                                                View Details <ChevronRight className="h-3.5 w-3.5" />
                                            </button>
                                        </div>
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                    {/* Pagination for Grid */}
                    <div className="border border-slate-200 bg-white rounded-lg px-4 py-2">
                        <PaginationControl
                            currentPage={page}
                            totalPages={totalPages}
                            pageSize={pageSize}
                            totalCount={totalCount}
                            onPageChange={(p) => setPage(p)}
                            onPageSizeChange={(sz) => {
                                setPageSize(sz);
                                setPage(1);
                            }}
                            itemLabel="customer accounts"
                        />
                    </div>
                </div>
            )}


            {/* SUPPORT CONFIGURATION MODAL (IN-PLACE) */}
            {configModalCustomer && (
                <SupportConfigModal
                    customer={configModalCustomer}
                    groups={groups}
                    users={users}
                    isOpen={!!configModalCustomer}
                    initialTab={configModalTab}
                    onClose={() => setConfigModalCustomer(null)}
                    onSave={handleSaveSupportConfig}
                />
            )}

            {/* READ-ONLY VIEW GROUP MEMBERS MODAL */}
            {viewGroupModalGroup && (
                <ViewGroupMembersModal
                    group={viewGroupModalGroup}
                    isOpen={!!viewGroupModalGroup}
                    onClose={() => setViewGroupModalGroup(null)}
                />
            )}

            {/* QUICK PROVISION CUSTOMER MODAL */}
            {isModalOpen && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4">
                    <div className="bg-white rounded-lg max-w-md w-full p-6 space-y-5 shadow-2xl border border-slate-200">
                        <h2 className="text-[15px] font-black text-slate-900">Provision Customer Account</h2>
                        <form onSubmit={handleCreate} className="space-y-4 text-[13px] font-semibold text-slate-700">
                            <div>
                                <label className="block mb-1 text-[13px]">Customer Organization Name *</label>
                                <input
                                    type="text"
                                    required
                                    value={name}
                                    onChange={(e) => setName(e.target.value)}
                                    placeholder="e.g. ABC Technologies"
                                    className="w-full p-2.5 rounded-lg border border-slate-300 font-bold text-slate-900 text-[13px]"
                                />
                            </div>
                            <div>
                                <label className="block mb-1 text-[13px] font-bold text-slate-800">
                                    Customer ID / Code <span className="text-red-500">*</span>
                                </label>
                                <input
                                    type="text"
                                    required
                                    onChange={(e) => {
                                        const raw = e.target.value.toUpperCase();
                                        setCode(raw);
                                        if (raw && !/^[A-Z0-9]+$/.test(raw)) {
                                            setCodeError("Only alphanumeric characters (A-Z, 0-9) are allowed. Spaces and symbols are not permitted.");
                                        } else if (raw && !/^(?=.*[A-Z])(?=.*[0-9])[A-Z0-9]+$/.test(raw)) {
                                            setCodeError("Customer ID must be alphanumeric and contain both letters and numbers (e.g. CUST01).");
                                        } else {
                                            setCodeError("");
                                        }
                                    }}
                                    onPaste={(e) => {
                                        const pasted = e.clipboardData.getData("text").toUpperCase();
                                        if (/[^A-Z0-9]/.test(pasted)) {
                                            setCodeError("Pasted value contained invalid characters. Only alphanumeric characters (A-Z, 0-9) are allowed.");
                                        } else if (!/^(?=.*[A-Z])(?=.*[0-9])[A-Z0-9]+$/.test(pasted)) {
                                            setCodeError("Customer ID must be alphanumeric and contain both letters and numbers (e.g. CUST01).");
                                        }
                                    }}
                                    placeholder="e.g. CUST01"
                                    className={`w-full p-2.5 rounded-lg border uppercase font-mono font-bold text-[13px] ${
                                        codeError ? "border-red-400 bg-red-50" : "border-slate-300"
                                    }`}
                                />
                                {codeError && (
                                    <p className="mt-1 text-[11px] font-bold text-red-600 flex items-center gap-1">
                                        <Info className="h-3.5 w-3.5 shrink-0" />
                                        {codeError}
                                    </p>
                                )}
                            </div>
                            <div className="min-w-0">
                                <label className="block mb-1 text-[13px]">Primary Domain (Optional)</label>
                                <input
                                    type="text"
                                    maxLength={100}
                                    value={domain}
                                    onChange={(e) => {
                                        setDomain(e.target.value.slice(0, 100));
                                        if (domainError) setDomainError("");
                                    }}
                                    placeholder="e.g. company.com"
                                    className={`w-full p-2.5 rounded-lg border text-[13px] ${
                                        domainError ? "border-red-400 bg-red-50" : "border-slate-300"
                                    }`}
                                />
                                {domainError && (
                                    <p className="mt-1 text-[11px] font-bold text-red-600 flex items-start gap-1">
                                        <Info className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                                        <span className="min-w-0 break-all [overflow-wrap:anywhere]">{domainError}</span>
                                    </p>
                                )}
                            </div>
                            <div>
                                <label className="block mb-1 font-bold text-slate-900 text-[13px]">
                                    Customer Admin Email <span className="text-red-500">*</span>
                                </label>
                                <input
                                    type="email"
                                    required
                                    value={email}
                                    onChange={(e) => setEmail(e.target.value)}
                                    placeholder="admin@company.com"
                                    className="w-full p-2.5 rounded-lg border border-slate-300 font-bold text-slate-900 text-[13px]"
                                />
                            </div>
                            <div className="flex justify-end gap-3 pt-2">
                                <button
                                    type="button"
                                    onClick={() => setIsModalOpen(false)}
                                    className="px-4 py-2 rounded-lg border border-slate-300 hover:bg-slate-50 cursor-pointer font-bold text-[13px]"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    className="px-4 py-2 rounded-lg bg-[#1B45A8] hover:bg-[#153784] text-white font-bold text-[13px] cursor-pointer shadow-2xs transition"
                                >
                                    Provision Account
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* CONFIRMATION MODAL FOR DEACTIVATE / ACTIVATE */}
            {confirmActionCustomer && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4">
                    <div className="bg-white rounded-lg shadow-2xl border border-slate-200 w-full max-w-lg overflow-hidden transform transition-all p-6 space-y-4">
                        <div className="flex items-start gap-3.5">
                            <div className={`p-2.5 rounded-full shrink-0 ${
                                confirmActionCustomer.action === "deactivate"
                                    ? "bg-rose-100 text-rose-600"
                                    : "bg-emerald-100 text-emerald-600"
                            }`}>
                                {confirmActionCustomer.action === "deactivate" ? (
                                    <AlertTriangle className="h-6 w-6" />
                                ) : (
                                    <CheckCircle2 className="h-6 w-6" />
                                )}
                            </div>
                            <div className="min-w-0 flex-1">
                                <h3 className="text-[16px] font-bold text-slate-900">
                                    {confirmActionCustomer.action === "deactivate"
                                        ? `Are you sure you want to deactivate "${confirmActionCustomer.customer.name}"?`
                                        : `Are you sure you want to activate "${confirmActionCustomer.customer.name}"?`}
                                </h3>
                                <div className="mt-2.5 text-[13px] text-slate-600 space-y-2 leading-relaxed">
                                    <p>
                                        If you are seeing the confirmation message &quot;Are you sure you want to {confirmActionCustomer.action} {confirmActionCustomer.customer.name}?&quot;, your answer depends on your intention:
                                    </p>
                                    <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-1.5 font-medium text-slate-700">
                                        <p className="flex items-center gap-1.5">
                                            <span className="text-slate-900 font-bold">• Yes / Confirm:</span> If you want to {confirmActionCustomer.action} {confirmActionCustomer.customer.name}.
                                        </p>
                                        <p className="flex items-center gap-1.5">
                                            <span className="text-slate-900 font-bold">• No / Cancel:</span> If you want to keep {confirmActionCustomer.customer.name} {confirmActionCustomer.action === "deactivate" ? "active" : "inactive"}.
                                        </p>
                                    </div>
                                </div>
                            </div>
                        </div>

                        <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100">
                            <button
                                type="button"
                                onClick={() => setConfirmActionCustomer(null)}
                                className="px-4 py-2 rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-100 font-bold text-[13px] transition cursor-pointer shadow-2xs"
                            >
                                No / Cancel
                            </button>
                            <button
                                type="button"
                                disabled={updateCustomerMutation.isPending}
                                onClick={async () => {
                                    const cust = confirmActionCustomer.customer;
                                    const isDeactivate = confirmActionCustomer.action === "deactivate";
                                    setConfirmActionCustomer(null);
                                    try {
                                        await updateCustomerMutation.mutateAsync({
                                            id: cust.id,
                                            data: { is_active: !isDeactivate }
                                        });
                                    } catch (err: any) {
                                        alert(err.response?.data?.detail || `Failed to ${isDeactivate ? "deactivate" : "activate"} customer.`);
                                    }
                                }}
                                className={`px-4 py-2 rounded-lg font-bold text-[13px] text-white transition cursor-pointer shadow-2xs ${
                                    confirmActionCustomer.action === "deactivate"
                                        ? "bg-rose-600 hover:bg-rose-700 active:bg-rose-800"
                                        : "bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800"
                                }`}
                            >
                                Yes / Confirm
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* 360-DEGREE CUSTOMER CONFIGURATION WORKSPACE */}
            {viewGroupDetailsCustomer && (
                <CustomerConfigWorkspace
                    customer={customers.find((c) => c.id === viewGroupDetailsCustomer.id) || viewGroupDetailsCustomer}
                    users={users}
                    groups={groups}
                    onClose={() => setViewGroupDetailsCustomer(null)}
                    onOpenMappingModal={() => {
                        const cust = customers.find((c) => c.id === viewGroupDetailsCustomer.id) || viewGroupDetailsCustomer;
                        openConfigModal(cust, "groups");
                    }}
                />
            )}

            {/* 11-STEP CUSTOMER ONBOARDING WIZARD */}
            {isOnboardingWizardOpen && (
                <CustomerOnboardingWizard
                    isOpen={isOnboardingWizardOpen}
                    onClose={async () => {
                        setIsOnboardingWizardOpen(false);
                        await queryClient.invalidateQueries({ queryKey: ["customers"], refetchType: "all" });
                        await queryClient.invalidateQueries({ queryKey: ["contracts"], refetchType: "all" });
                        await queryClient.refetchQueries({ queryKey: ["customers"] });
                    }}
                />
            )}
        </div>
    );
}
